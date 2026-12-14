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
   .greyscale().normalise().raw().toBuffer({resolveWithObject:true});
  // Supply dark text on a light background even for dark-theme screenshots.
  let dark=0;
  for(let i=0;i<data.length;i+=31)if(data[i]<128)dark++;
  const mono=sharp(data,{raw:info});
  if(dark*31>data.length/2)mono.negate();
  return await mono.greyscale().png().toBuffer();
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

async function readScreenshot(bytes){
 const image=await prepareImage(bytes);
 clearTimeout(idleTimer);
 let timer;
 try{
  reader??=startReader();
  const job=reader.then(worker=>worker.recognize(image,{tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'300'},{tsv:true}));
  const {data}=await Promise.race([job,new Promise((_,reject)=>{timer=setTimeout(reject,30000);})]);
  return screenshotLines(data.tsv);
 }catch{
  release();
  throw busy();
 }finally{
  clearTimeout(timer);
  idleTimer=setTimeout(release,60000);
  idleTimer.unref();
 }
}

export async function verifyScreenshot(bytes,username,platform){
 if(queued>=5)throw busy();
 queued++;
 const result=tail.then(()=>readScreenshot(bytes));
 tail=result.catch(()=>{});
 try{
  return extractComment(await result,username,platform);
 }finally{queued--;}
}
