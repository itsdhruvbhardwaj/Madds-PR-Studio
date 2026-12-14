import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createWorker, OEM, PSM } from 'tesseract.js';
import english from '@tesseract.js-data/eng';
import hindi from '@tesseract.js-data/hin';
import { extractComment, screenshotLines } from './comment-text.mjs';

const busy=()=>Object.assign(new Error('Screenshot verification is busy. Please submit again in a moment.'),{status:503});

async function startReader(){
 // Tesseract expects a single language directory. Use packaged models only.
 const langPath=await mkdtemp(join(tmpdir(),'madds-ocr-'));
 try{
  for(const {code,langPath:source} of [english,hindi]){
   const file=code+'.traineddata.gz';
   await copyFile(join(source+'_best_int',file),join(langPath,file));
  }
  return await createWorker('eng+hin',OEM.LSTM_ONLY,{
   langPath,cacheMethod:'none',errorHandler:()=>{} // Job failures are handled by verifyScreenshot.
  },{load_system_dawg:'0',load_freq_dawg:'0'});
 }finally{
  await rm(langPath,{recursive:true,force:true});
 }
}

async function prepareImage(bytes){
 try{
  const image=sharp(bytes,{limitInputPixels:16000000,failOn:'error'});
  const {format,width,height,pages}=await image.metadata();
  if(!['jpeg','png','webp'].includes(format)||pages>1||!width||!height)throw new Error();
  const scale=Math.min(2,1500/width,2500/height,Math.max(1,960/width));
  const {data,info}=await image.rotate().flatten({background:'#fff'}).resize(Math.round(width*scale),Math.round(height*scale),{fit:'inside'})
   .greyscale().raw().toBuffer({resolveWithObject:true});
  // Supply dark text on a light background even for dark-theme screenshots.
  let dark=0,lightest=0,darkest=255;
  for(let i=0;i<data.length;i+=31){
   if(data[i]<128)dark++;
   lightest=Math.max(lightest,data[i]);
   darkest=Math.min(darkest,data[i]);
  }
  const mono=sharp(data,{raw:info});
  // Skip a full contrast pass for already high-contrast screenshots.
  if(lightest-darkest<200)mono.normalise();
  if(dark*31>data.length/2)mono.negate();
  return await mono.greyscale().png({compressionLevel:1}).toBuffer();
 }catch{
  throw Object.assign(new Error('We could not read this image. Upload a clear, single screenshot in PNG, JPG or WebP format.'),{status:422});
 }
}

// A shared, serial worker bounds memory and keeps OCR out of database transactions.
let reader, idleTimer, queued=0, tail=Promise.resolve();
function release(){
 const old=reader;
 reader=undefined;
 if(old)void old.then(worker=>worker.terminate()).catch(()=>{});
}

function scheduleRelease(){
 clearTimeout(idleTimer);
 idleTimer=setTimeout(release,5*60_000);
 idleTimer.unref();
}

// Load the local language models while an authenticated member's upload is in transit.
export function warmScreenshotReader(){
 if(reader)return;
 const starting=startReader();
 reader=starting;
 starting.catch(()=>{if(reader===starting)reader=undefined;});
 scheduleRelease();
}

async function readScreenshot(bytes){
 const image=await prepareImage(bytes);
 clearTimeout(idleTimer);
 let timer;
 try{
  reader??=startReader();
  const job=reader.then(worker=>worker.recognize(image,{tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'300'},{text:false,tsv:true}));
  const {data}=await Promise.race([job,new Promise((_,reject)=>{timer=setTimeout(reject,30000);})]);
  return screenshotLines(data.tsv);
 }catch{
  release();
  throw busy();
 }finally{
  clearTimeout(timer);
  scheduleRelease();
 }
}

// Only reuse OCR lines, never a verification decision. A corrected username must
// still match the author, and every retry goes through the normal quota checks.
const recent=new Map();
function forget(member){
 clearTimeout(recent.get(member)?.timer);
 recent.delete(member);
}

export async function verifyScreenshot(bytes,username,platform,member,imageHash){
 const last=recent.get(member);
 if(last&&imageHash&&last.imageHash===imageHash)return extractComment(await last.lines,username,platform);
 if(queued>=5)throw busy();
 queued++;
 const lines=tail.then(()=>readScreenshot(bytes)).finally(()=>{queued--;});
 // The queue itself must not retain the last screenshot's text past expiry.
 tail=lines.then(()=>undefined,()=>{if(recent.get(member)?.lines===lines)forget(member);});
 if(member&&imageHash){
  forget(member);
  if(recent.size>=10)forget(recent.keys().next().value);
  const timer=setTimeout(()=>forget(member),60_000);
  timer.unref();
  recent.set(member,{imageHash,lines,timer});
 }
 return extractComment(await lines,username,platform);
}
