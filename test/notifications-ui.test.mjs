import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountMemberNotifications,syncNotificationDevice} from '../public/notifications.js';

test('approved notifications have no action and are marked read when viewed',async t=>{
 const previousWindow=globalThis.window,previousObserver=globalThis.IntersectionObserver;
 let observer;
 class Observer{
  constructor(callback){this.callback=callback;observer=this;}
  observe(entry){this.entry=entry;}
  unobserve(){} disconnect(){}
 }
 globalThis.window={IntersectionObserver:Observer};globalThis.IntersectionObserver=Observer;
 t.after(()=>{if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
  if(previousObserver===undefined)delete globalThis.IntersectionObserver;else globalThis.IntersectionObserver=previousObserver;});
 let removed=false;
 const entry={dataset:{approvalRead:'approved'},classList:{remove:()=>{removed=true;}},querySelector:()=>({remove(){}})};
 const heading={},refresh={};
 const root={isConnected:true,querySelector:selector=>selector==='[data-inbox-title]'?heading:selector==='[data-notification-refresh]'?refresh:null,
  querySelectorAll:selector=>selector==='[data-approval-read]'?[entry]:[]};
 const calls=[],counts=[];
 await mountMemberNotifications(root,{escape:String,onOpen:()=>{},onUnread:count=>counts.push(count),send:async(path,data)=>{
  calls.push(data?.action||'inbox');
  if(data?.action==='read')return {unread:1};
  if(data?.action==='register')return {};
  return {unread:2,items:[{id:'approved',kind:'review',title:'Submission approved',message:'Approved',created:1},
   {id:'assigned',kind:'assigned',title:'New task assigned',message:'Task',post_task:2,created:1}]};
 }});
 const articles=[...root.innerHTML.matchAll(/<article[\s\S]*?<\/article>/g)].map(match=>match[0]);
 assert.doesNotMatch(articles[0],/<button/);assert.match(articles[1],/Open task/);
 assert.equal(observer.entry,entry);
 observer.callback([{isIntersecting:true,target:entry}]);await new Promise(setImmediate);
 assert.ok(calls.includes('read'));assert.equal(removed,true);assert.equal(counts.at(-1),1);
 assert.equal(heading.textContent,'Inbox (1 unread)');
});

test('device setup recovers safely and never replaces a working subscription',async t=>{
 const props=[];
 const install=(obj,key,value)=>{
  const old=Object.getOwnPropertyDescriptor(obj,key);
  props.push(()=>old?Object.defineProperty(obj,key,old):delete obj[key]);
  Object.defineProperty(obj,key,{configurable:true,value});
 };
 t.after(()=>props.reverse().forEach(restore=>restore()));
 const storage=new Map();
 install(globalThis,'localStorage',{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
 install(globalThis,'window',{Notification:{},PushManager:{}});
 install(globalThis,'Notification',{permission:'granted'});
 let removed=0,added=0,expires=false,sub;
 const create=endpoint=>({endpoint,toJSON:()=>({endpoint}),unsubscribe:async()=>{removed++;sub=null;return true;}});
 sub=create('working');
 const manager={getSubscription:async()=>sub,subscribe:async()=>{added++;return sub=create('new');}};
 const registration={active:true,pushManager:manager};
 const sw={getRegistration:async()=>registration};
 install(navigator,'serviceWorker',sw);
 const records=[];
 const send=async(path,data)=>{
  if(!data)return {publicKey:'AA'};
  if(data.action==='testDevice')return expires?{expired:true}:{accepted:true};
  records.push(data);return {};
 };
 assert.equal((await syncNotificationDevice(send)).enabled,true);
 await syncNotificationDevice(send,'enable');
 await syncNotificationDevice(send,'test');
 assert.deepEqual([added,removed],[0,0]);
 await assert.rejects(syncNotificationDevice(async()=>{throw Error('offline');},'test'),/offline/);
 assert.deepEqual([added,removed],[0,0]);
 expires=true;
 await syncNotificationDevice(send,'test','AA');
 assert.deepEqual([added,removed],[1,1]);
 assert.equal(records.at(-1).subscription.endpoint,'new');
 sub=null;
 await syncNotificationDevice(send);
 assert.equal(added,2);
 await syncNotificationDevice(send,'disable');
 assert.equal((await syncNotificationDevice(send)).enabled,false);
 assert.equal(added,2);
 Notification.permission='denied';
 await assert.rejects(syncNotificationDevice(send,'enable'),/blocked/);
 Notification.permission='default';
 Notification.requestPermission=async()=>'default';
 await assert.rejects(syncNotificationDevice(send,'enable'),/dismissed/);
 t.mock.timers.enable({apis:['setTimeout']});
 let finish;
 Notification.requestPermission=()=>new Promise(resolve=>finish=resolve);
 const stalled=syncNotificationDevice(send,'enable');
 t.mock.timers.tick(15000);
 await assert.rejects(stalled,/Browser permission timed out/);
 finish('granted');
 await new Promise(setImmediate);
 assert.equal(added,2);
 Notification.requestPermission=async()=>Notification.permission='granted';
 assert.equal((await syncNotificationDevice(send,'enable','AA')).enabled,true);
 assert.equal(added,3);
});
