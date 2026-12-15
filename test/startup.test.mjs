import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {studio} from '../test-support/studio.mjs';

test('returning visits use the public Madds Socials shell even if the host would return startup HTML',async t=>{
 const {api,close}=await studio();
 t.after(close);
 const {origin}=new URL((await api(2,'state')).url);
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
 assert.equal(await visit('/style.css'),shell.get('/style.css'));
 for(const path of ['/api/state','/api/engagement-evidence?id=8','/api/firebase-config','/health','https://example.com/app.js']){
  assert.equal(visit(path),undefined);
 }
 assert.equal(visit('/api/submitEngagement','POST'),undefined);
 assert.equal(visit('/','POST'),undefined);
});

test('the website can check readiness anonymously without cross-origin access to member data',async t=>{
 const {api,close}=await studio();
 t.after(close);
 const {origin}=new URL((await api(2,'state')).url);
 const headers={Origin:'https://workspace.maddsofficial.com'};
 const health=await fetch(origin+'/health',{headers});
 assert.equal(health.headers.get('access-control-allow-origin'),'*');
 assert.equal(health.headers.get('access-control-allow-credentials'),null);
 assert.deepEqual(await health.json(),{ok:true});
 const data=await fetch(origin+'/api/state',{headers});
 assert.equal(data.status,401);
 assert.equal(data.headers.get('access-control-allow-origin'),null);
});
