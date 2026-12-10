import { createHash, randomUUID } from 'node:crypto';

function config(){
 const cloud=process.env.CLOUDINARY_CLOUD_NAME, key=process.env.CLOUDINARY_API_KEY, secret=process.env.CLOUDINARY_API_SECRET;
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
 if(!response.ok)throw Object.assign(new Error('Screenshot storage request failed. Please retry.'),{status:502});
 return response.json();
}
export async function uploadProof(project,image){
 const folder='madds-pr/project-'+project;
 const id=folder+'/'+randomUUID();
 const result=await request('upload',{public_id:id,asset_folder:folder,overwrite:'false',format:'webp',transformation:'c_limit,w_1920,h_1920,q_82'},image);
 if(result.public_id!==id||!result.secure_url?.startsWith('https://'))throw new Error('Invalid screenshot upload response');
 return {id,url:result.secure_url};
}
export async function destroyProof(id){
 const result=await request('destroy',{public_id:id,invalidate:'true'});
 if(!['ok','not found'].includes(result.result))throw new Error('Screenshot deletion pending');
}
