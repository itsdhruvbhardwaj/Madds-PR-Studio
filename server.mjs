import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import {createHash} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
const hosted=process.env.RENDER==='true';
const upstream=new URL(process.env.BACKEND_URL||(hosted?'https://madds-pr-api.onrender.com':'http://127.0.0.1:5200'));
if(upstream.protocol!=='https:' && !(upstream.protocol==='http:' && ['localhost','127.0.0.1'].includes(upstream.hostname)))throw Error('Use HTTPS for the API');
const firebase={authDomain:process.env.FIREBASE_AUTH_DOMAIN};
const files = {
 '/': ['index.html','text/html'], '/team': ['index.html','text/html'], '/admin': ['index.html','text/html'], '/theme.js':['theme.js','text/javascript'], '/app.js':['app.js','text/javascript'], '/team-mail.js':['team-mail.js','text/javascript'], '/member-profile.js':['member-profile.js','text/javascript'], '/finance.js':['finance.js','text/javascript'], '/notifications.js':['notifications.js','text/javascript'], '/style.css':['style.css','text/css'], '/madds-loader.css':['madds-loader.css','text/css'], '/madds-logo.png':['madds-logo.png','image/png'], '/headername.webp':['headername.webp','image/webp'], '/instagram.png':['instagram.png','image/png'], '/Icon5.webp':['Icon5.webp','image/webp'], '/icon-192.png':['icon-192.png','image/png'], '/icon-512.png':['icon-512.png','image/png'], '/notification-badge.png':['notification-badge.png','image/png'], '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'], '/service-worker.js':['service-worker.js','text/javascript']
};
// Change the worker URL's contents whenever a public asset changes, so a cached
// interface cannot pin users to an old build. Only public files go into the hash.
const readPublic=file=>readFileSync(new URL('./public/'+file,import.meta.url));
const release=createHash('sha256');
for(const file of new Set(Object.values(files).map(([file])=>file)))release.update(readPublic(file));
const serviceWorker=readPublic('service-worker.js').toString('utf8').replace('__SHELL_VERSION__',release.digest('hex').slice(0,16));

export function createPortal(){return createServer((req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; img-src 'self' https://res.cloudinary.com; frame-src https://*.firebaseapp.com https://accounts.google.com"+(firebase.authDomain && /^[a-z0-9.-]+$/i.test(firebase.authDomain) ? ' https://'+firebase.authDomain : '')+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
 const path=req.url.split('?')[0];
  if (req.method === 'GET' && Object.hasOwn(files,path)) {
   const [file,type] = files[path];
   res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});
   return res.end(file==='service-worker.js'?serviceWorker:readPublic(file));
  }
 if(!['POST','GET'].includes(req.method)||!(path==='/health'||path.startsWith('/api/'))){
  res.writeHead(404);return res.end();
 }
 const headers={};
 for(const key of ['cookie','content-type','content-length','origin','x-pr-portal','x-pr-activity']){
  if(req.headers[key]!==undefined)headers[key]=req.headers[key];
 }
 function unavailable(){
  if(res.headersSent)return res.destroy();
  res.writeHead(502,{'Content-Type':'application/json'});
  res.end(JSON.stringify({error:'PR service unavailable. Please retry shortly.'}));
 }
 const request=upstream.protocol==='https:'?httpsRequest:httpRequest;
 const proxy=request(upstream,{method:req.method,path:req.url,headers},response=>{
  res.setHeader('X-Madds-API',upstream.hostname);
  for(const key of ['set-cookie','content-type','content-disposition','cache-control','retry-after','access-control-allow-origin']){
   if(response.headers[key])res.setHeader(key,response.headers[key]);
  }
  if(path==='/api/engagement-evidence'){
   if(response.headers.location)res.setHeader('Location',response.headers.location);
   res.setHeader('Cache-Control','private, no-store');
  }
  res.writeHead(response.statusCode);
  response.on('error',()=>res.destroy());
  response.pipe(res);
 });
 proxy.setTimeout(120000,()=>proxy.destroy(new Error('API timeout')));
 proxy.on('error',unavailable);
 req.on('error',()=>proxy.destroy());
 req.pipe(proxy);
});}
if(import.meta.main)createPortal().listen(Number(process.env.PORT||5190),hosted?'0.0.0.0':process.env.HOST||'127.0.0.1',()=>console.log('PR portal ready'));
