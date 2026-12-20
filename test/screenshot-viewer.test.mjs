import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('screenshot viewer closes on the backdrop and keeps clicks inside open',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=source.indexOf('function showScreenshot(');
 assert.ok(start>=0);
 const handlers={},classes=new Set();
 const image={removeAttribute(name){delete this[name];}};
 const frame={classList:{remove:name=>classes.delete(name),toggle(name){
  if(classes.has(name)){classes.delete(name);return false;}
  classes.add(name);return true;
 }},scrollTo(){}};
 const status={},retry={},size={setAttribute(name,value){this[name]=value;}},close={};
 const elements={'img':image,'.screenshot-frame':frame,'[role=status]':status,
  '[data-screenshot-retry]':retry,'[data-screenshot-size]':size,'[data-screenshot-close]':close};
 let closed=false,removed=false,focused=false,opened=false;
 const dialog={setAttribute(){},querySelector:key=>elements[key],
  addEventListener:(name,fn)=>handlers[name]=fn,
  getBoundingClientRect:()=>({left:20,right:220,top:20,bottom:320}),
  showModal(){opened=true;},close(){closed=true;handlers.close();},remove(){removed=true;}};
 const context={document:{createElement:()=>dialog},app:{append(){}}};
 runInNewContext(source.slice(start,source.indexOf('\n}',start)+2),context);
 context.showScreenshot({href:'/api/engagement-evidence?id=1',isConnected:true,focus(){focused=true;}});
 assert.equal(opened,true);
 assert.match(dialog.innerHTML,/aria-label="Close screenshot viewer"/);
 assert.equal(image.src,'/api/engagement-evidence?id=1');
 image.onload();size.onclick();assert.ok(classes.has('actual-size'));
 size.onclick();assert.equal(classes.has('actual-size'),false);
 handlers.click({target:dialog,clientX:30,clientY:30});assert.equal(closed,false);
 handlers.click({target:frame,clientX:5,clientY:5});assert.equal(closed,false);
 handlers.click({target:dialog,clientX:5,clientY:5});
 assert.equal(closed,true);assert.equal(removed,true);assert.equal(focused,true);
});
