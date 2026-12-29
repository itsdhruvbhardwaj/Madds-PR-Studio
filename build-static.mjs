import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';

// Publish only the portal assets. Never copy server configuration or credentials.
const files=[
 "Icon5.webp",
 "app.js",
 "finance.js",
 "headername.webp",
 "icon-192.png",
 "icon-512.png",
 "index.html",
 "instagram.png",
 "madds-loader.css",
 "madds-logo.png",
 "manifest.webmanifest",
 "member-profile.js",
 "notification-badge.png",
 "notifications.js",
 "service-worker.js",
 "style.css",
 "team-mail.js",
 "theme.js"
];
const release=createHash('sha256');
const output=new URL('./dist/',import.meta.url);
mkdirSync(output,{recursive:true});
for(const file of files){
 const bytes=readFileSync(new URL('./public/'+file,import.meta.url));
 release.update(file).update(bytes);
 if(file!=='service-worker.js')writeFileSync(new URL(file,output),bytes);
}
const worker=readFileSync(new URL('./public/service-worker.js',import.meta.url),'utf8');
if(!worker.includes('__SHELL_VERSION__'))throw Error('Missing worker version placeholder');
writeFileSync(new URL('service-worker.js',output),worker.replace('__SHELL_VERSION__',release.digest('hex').slice(0,16)));
