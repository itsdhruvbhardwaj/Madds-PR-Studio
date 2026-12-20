import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountMemberNotifications} from '../public/notifications.js';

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
