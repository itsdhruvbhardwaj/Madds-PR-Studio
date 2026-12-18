import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';

const children=new Set();
const address=port=>'http://127.0.0.1:'+port;
let stopping=false;
export function stop(code=0){
 if(stopping)return;
 stopping=true;
 process.exitCode=code;
 for(const child of children)child.kill();
}
process.on('SIGINT',()=>stop());

async function ready(port){
 try{
  const res=await fetch(address(port)+(port===5200?'/health':'/'),{signal:AbortSignal.timeout(1000)});
  if(!res.ok)return false;
  return port===5200?(await res.json()).ok===true:(await res.text()).includes('Madds Socials');
 }catch{return false}
}

async function start(name,port,folder,script){
 if(await ready(port)){
  console.log('Using existing '+name+' at '+address(port));
  return;
 }
 const cwd=fileURLToPath(new URL(folder,import.meta.url));
 if(!existsSync(cwd+script))throw Error('Missing '+name+' in '+cwd);
 console.log('Starting '+name+'...');
 const child=spawn(process.execPath,[script,...(port===5200?['pr']:[])],{
  cwd,stdio:'inherit',windowsHide:true,
  env:{...process.env,PORT:String(port),HOST:'127.0.0.1',RENDER:'false',BACKEND_URL:address(5200)}
 });
 children.add(child);
 child.once('exit',()=>{
  children.delete(child);
  if(stopping)return;
  console.error(name+' stopped. Check the messages above.');
  stop(1);
 });
 for(let attempt=0;attempt<60;attempt++){
  await wait(500);
  if(stopping)throw Error('Startup cancelled.');
  if(await ready(port))return;
 }
 throw Error(name+' did not become ready on port '+port);
}

try{
 if(Number(process.versions.node.split('.')[0])<24)throw Error('Install Node.js 24 to run Madds Socials.');
 await start('Madds Socials API',5200,'../madds-backend/','local.mjs');
 await start('Madds Socials',5190,'./','server.mjs');
 const url=address(5190)+'/';
 console.log('Madds Socials is ready at '+url);
 if(children.size)console.log('Keep this window open. Press Ctrl+C to stop services started here.');
 if(!process.argv.includes('--no-browser')){
  const browser=spawn('explorer.exe',[url],{stdio:'ignore',windowsHide:true});
  browser.on('error',()=>console.log('Open '+url+' in your browser.'));
  browser.unref();
 }
}catch(error){
 if(!stopping)console.error(error.message);
 stop(1);
}
