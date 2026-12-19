import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {createPortal} from '../server.mjs';
import {once} from 'node:events';

test('returning visits use the public Madds Socials shell even if the host would return startup HTML',async t=>{
 const server=createPortal().listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const worker=await (await fetch(origin+'/service-worker.js')).text();
 assert.doesNotMatch(worker,/__SHELL_VERSION__/);
 const handlers={},shell=new Map();
 let version;
 runInNewContext(worker,{
  URL,
  self:{location:{origin},addEventListener:(name,fn)=>{handlers[name]=fn;},skipWaiting(){}},
  caches:{
   async open(name){
    version=name;
    return {async addAll(paths){
     for(const path of paths){
      assert.doesNotMatch(path,/^\/(api|health|admin|team)(\/|$)/);
      const response=await fetch(origin+path);
      assert.ok(response.ok,path);
      shell.set(path,await response.text());
     }
    }};
   },
   async match(key,{cacheName}){assert.equal(cacheName,version);return shell.get(key);}
  },
  fetch:async ()=>'Hosting provider loading page'
 });
 let ready;
 handlers.install({waitUntil:p=>{ready=p;}});
 await ready;
 const visit=(path,method='GET')=>{
  let response;
  handlers.fetch({request:{method,url:new URL(path,origin).href},respondWith:p=>{response=p;}});
  return response;
 };
 for(const path of ['/','/admin','/team?source=shortcut']){
  assert.match(await visit(path),/<title>Madds Socials<\/title>/);
 }
 assert.equal(await visit('/app.js'),shell.get('/app.js'));
 assert.equal(await visit('/notifications.js'),shell.get('/notifications.js'));
 const badge=await fetch(origin+'/notification-badge.png');
 assert.equal(badge.status,200);
 assert.match(badge.headers.get('content-type'),/image\/png/);
 assert.equal(await visit('/style.css'),shell.get('/style.css'));
 for(const path of ['/api/state','/api/engagement-evidence?id=8','/api/firebase-config','/health','https://example.com/app.js']){
  assert.equal(visit(path),undefined);
 }
 assert.equal(visit('/api/submitEngagement','POST'),undefined);
 assert.equal(visit('/','POST'),undefined);
});

test('push notifications carry an inbox reference and open the team portal',async()=>{
 const worker=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../public/service-worker.js',import.meta.url),'utf8'));
 const handlers={};let shown,opened;
 runInNewContext(worker,{URL,self:{location:{origin:'https://socials.maddsofficial.com'},addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,options)=>{shown={title,options}}},clients:{matchAll:async()=>[],openWindow:async url=>{opened=url}}}});
 let promise;
 handlers.push({data:{json:()=>({id:'notice-id',title:'Task assigned',body:'Open your task'})},waitUntil:value=>{promise=value}});
 await promise;assert.equal(shown.title,'Task assigned');assert.equal(shown.options.tag,'notice-id');
 assert.equal(shown.options.icon,'/icon-192.png');assert.equal(shown.options.badge,'/notification-badge.png');
 assert.deepEqual(Array.from(shown.options.vibrate),[180]);
 handlers.push({data:{json:()=>({id:'regular',title:'Task assigned',body:'Open your task',kind:'assigned',urgent:false})},waitUntil:value=>{promise=value}});
 await promise;assert.deepEqual(Array.from(shown.options.vibrate),[180,120,180]);
 handlers.push({data:{json:()=>({id:'urgent',title:'Urgent task',body:'Open your task',kind:'assigned',urgent:true})},waitUntil:value=>{promise=value}});
 await promise;assert.deepEqual(Array.from(shown.options.vibrate),[200,120,200,120,200]);
 handlers.notificationclick({notification:{data:{id:'notice-id'},close(){}},waitUntil:value=>{promise=value}});
 await promise;assert.equal(opened,'/team?notification=notice-id');
});
