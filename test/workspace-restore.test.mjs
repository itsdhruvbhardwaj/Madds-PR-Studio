import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('const lastPortalKey='),source.indexOf('async function readWorkspace('));
function workspace(role=null){
 const saved=new Map(), calls=[];
 const context={
  selectedRole:role,document:{hidden:false},window:{history:{replaceState:(_,__,path)=>context.path=path}},
  localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},
  state:{user:{id:1,role:'team'},campaigns:[{id:7}]},tab:'Submissions',projectId:'7',
  sendRequest:async(path,data,signal,portal)=>{
   calls.push(portal);
   if(portal==='team')throw Object.assign(new Error('Expired'),{status:401});
   return {user:{role:portal}};
  }
 };
 runInNewContext(helpers,context);
 return {context,calls};
}
test('root tries the last portal and falls back only on unauthorized responses',async()=>{
 const {context,calls}=workspace();
 context.rememberView();
 await context.verifiedWorkspace();
 assert.deepEqual(calls,['team','admin']);
 assert.equal(context.path,'/admin');
 context.selectedRole=null;
 context.sendRequest=async()=>{throw Object.assign(new Error('Unavailable'),{status:503});};
 await assert.rejects(context.verifiedWorkspace(),{status:503});
 assert.equal(context.portalOrder()[0],'team');
});
test('an explicit team link never falls through to admin',async()=>{
 const {context,calls}=workspace('team');
 await assert.rejects(context.verifiedWorkspace(),{status:401});
 assert.deepEqual(calls,['team']);
});
test('views are account-specific and missing projects and sign-out reset navigation',()=>{
 const {context:c}=workspace('team');
 c.rememberView();
 c.state.user.id=2;
 assert.equal(c.restoreView(),false);
 assert.equal(c.projectId,'');
 c.state.user.id=1;
 assert.equal(c.restoreView(),true);
 assert.equal(c.projectId,'7');
 c.state.campaigns=[];
 c.restoreView();
 assert.equal(c.tab,'My Projects');
 c.forgetPortal();
 assert.equal(c.restoreView(),false);
});
