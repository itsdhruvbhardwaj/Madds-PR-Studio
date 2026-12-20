import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountFinance} from '../public/finance.js';

test('finance starts with all projects and switches to a single project',async()=>{
 const picker={},view={},date={},dateLabel={},hint={},editor={},notice={};
 const body={querySelectorAll:()=>[]};
 const buttons=[{},{}];
 const elements={'#finance-project':picker,'#finance-view':view,'#finance-date':date,
  '#finance-date-label':dateLabel,'#finance-all-hint':hint,'.finance-editor':editor,
  '.finance-notice':notice,'.finance-body':body};
 const root={isConnected:true,querySelector:key=>elements[key],querySelectorAll:()=>buttons};
 const requests=[];
 await mountFinance(root,{campaigns:[{id:10,title:'Campaign'}],today:'2026-12-20'},
  {request:async path=>{requests.push(path);return {entries:[],costs:[{name:'Member',links:1,proofs:2,earned:750}],
   received:0,expenses:0,earned:750,paid:0,owed:750,spent:0,cash:0,remaining:-750};},
   escape:String,dateField:()=>'',displayDate:String,salaryMoney:String});
 assert.match(root.innerHTML,/value="all">All projects/);
 assert.equal(requests[0],'finance?project=all');
 assert.equal(hint.hidden,false);assert.ok(buttons.every(button=>button.disabled));
 assert.match(body.innerHTML,/across all projects/);
 picker.value='10';picker.onchange();await new Promise(setImmediate);
 assert.equal(requests[1],'finance?project=10');
 assert.equal(hint.hidden,true);assert.ok(buttons.every(button=>!button.disabled));
});
