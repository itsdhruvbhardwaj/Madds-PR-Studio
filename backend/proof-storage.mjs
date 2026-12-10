import { createHash, randomUUID } from 'node:crypto';

function config(){
 const cloud=process.env.CLOUDINARY_CLOUD_NAME?.trim(), key=process.env.CLOUDINARY_API_KEY?.trim(), secret=process.env.CLOUDINARY_API_SECRET?.trim();
 if(!cloud||!key||!secret)throw Object.assign(new Error('Screenshot storage is not configured. Contact the admin.'),{status:503});
 return {cloud,key,secret};
}
async function request(action,params,file){
 const {cloud,key,secret}=config();
 params.timestamp=String(Math.floor(Date.now()/1000));
 const payload=Object.keys(params).sort().map(k=>k+'='+params[k]).join('&');
 const signature=createHash('sha256').update(payload+secret).digest('hex');
 const body=new FormData();
 for(const [k,v] of Object.entries({...params,api_key:key,signature}))body.set(k,v);
 if(file)body.set('file',file);
 const response=await fetch('https://api.cloudinary.com/v1_1/'+encodeURIComponent(cloud)+'/image/'+action,{method:'POST',body,signal:AbortSignal.timeout(30000)});
 if(!response.ok){
  const detail=(await response.json().catch(()=>null))?.error?.message||'';
  let reason='upload parameters';
  let message='Screenshot storage rejected the request. Contact the admin.';
  if(/asset_folder/i.test(detail)&&/unsupported|unknown|not supported|not allowed|invalid|fixed/i.test(detail))reason='folder mode';
  else if(response.status===401||response.status===403||/signature|api key|cloud name/i.test(detail)){
   reason='authentication';
   message='Screenshot storage authorization failed. Ask the admin to check the Cloudinary credentials in Render.';
  }else if(response.status===429||response.status>=500){
   reason='service unavailable';
   message='Screenshot storage is temporarily busy. Please try again shortly.';
  }else if(/quota|limit exceeded|storage limit/i.test(detail)){
   reason='account limit';
   message='Screenshot storage has reached an account limit. Contact the admin.';
  }else if(/invalid image|unsupported image|image format/i.test(detail)){
   reason='invalid image';
   message='The image could not be read. Choose a PNG, JPEG, or WebP screenshot.';
  }
  console.warn('Cloudinary',action,response.status,reason);
  throw Object.assign(new Error(message),{status:502,reason});
 }
 return response.json();
}
export async function uploadProof(project,image){
 const folder='madds-pr/project-'+project;
 const id=folder+'/'+randomUUID();
 const split=image.indexOf(',');
 const mime=image.slice(5,image.indexOf(';'));
 const file=new Blob([Buffer.from(image.slice(split+1),'base64')],{type:mime});
 const params={public_id:id,overwrite:'false',format:'webp',transformation:'c_limit,w_1920,h_1920,q_82'};
 let result;
 try{
  result=await request('upload',{...params,asset_folder:folder},file);
 }catch(error){
  if(error.reason!=='folder mode')throw error;
  // Fixed-folder environments derive the folder from the public ID.
  result=await request('upload',params,file);
 }
 if(result.public_id!==id||!result.secure_url?.startsWith('https://'))throw new Error('Invalid screenshot upload response');
 return {id,url:result.secure_url};
}
export async function destroyProof(id){
 const result=await request('destroy',{public_id:id,invalidate:'true'});
 if(!['ok','not found'].includes(result.result))throw new Error('Screenshot deletion pending');
}
