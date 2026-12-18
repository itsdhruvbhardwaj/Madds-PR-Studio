import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function view(names,context){
 const functions=names.map(name=>{
  const start=source.indexOf('function '+name+'(');
  assert.ok(start>=0);
  return source.slice(start,source.indexOf('\n}',start)+2);
 });
 runInNewContext(functions.join('\n'),context);
 return context;
}

test('a full task with requested changes stays ongoing without opening a new slot',()=>{
 const task={id:1,campaign:10,submission_limit:1,portal:'Instagram',comments_per_id:1,task_key:'demo'};
 const project={id:10,title:'Demo',taskBased:true};
 const proof={task:1,campaign:10,member:2,status:'Changes requested',username:'first'};
 const state={user:{id:2},campaigns:[project],engagementTasks:[task],engagementSubmissions:[proof],
  commentAccounts:['first','second'].map(username=>({platform:'Instagram',username,usage:{}}))};
 const ui=view(['myProjects','postProofs','proofProgress','engagementTaskCards','engagementTaskCard','engagementEntry','engagementMode','form','select'],{
  state,escape:String,taskTitleLink:t=>t.title,taskWindowOpen:()=>true,projectDates:()=>'',projectApproved:()=>0,taskEnd:()=>1,
  socialLogo:()=>'',proofIcon:()=>'',taskProofHistory:()=>'',salaryMoney:String
 });
 assert.match(ui.myProjects(),/1 ongoing task<.*1 remaining submission /);
 const html=ui.engagementTaskCards([task],project);
 assert.match(html,/needs-changes/);
 assert.doesNotMatch(html,/Submit Your Proof/);
 assert.match(ui.engagementEntry(task,proof),/value="second"/);
 task.submission_limit=2;
 assert.match(ui.engagementTaskCards([task],project),/Submit Your Proof/);
 proof.status='Submitted';
 task.submission_limit=1;
 assert.match(ui.myProjects(),/0 ongoing tasks/);
 assert.doesNotMatch(ui.engagementEntry(task,proof),/data-original-account/);
});

test('team and task filters intersect and update dashboard counts',()=>{
 const items=[{member:1,title:'Reel 1'},{member:2,title:'Reel 1'},{member:1,title:'Reel 2'}]
  .map((row,id)=>({...row,id,campaign:1,name:'Member '+row.member,status:'Approved',created:'2026-12-17'}));
 const ui=view(['listPage','assignments','assignmentResults','taskTitleLink','matchesAssignment','reviewablePosts','engagementMode'],{
  state:{campaigns:[],tasks:[],submissions:[],teamGroups:[{id:3,name:'Editors',members:[1]}],engagementTasks:items,engagementSubmissions:items},
  listPages:{posts:0,links:0},assignmentSearch:'',assignmentGroup:'3',assignmentTitle:'Reel 1',assignmentMember:'',assignmentProject:'',assignmentStatus:'Approved',
  reviewFilters:{},escape:String,reviewDecision:()=>'',reviewedTaskTitle:t=>t.title,commentName:()=>'',platformChip:()=>'',badge:()=>'',extractedComment:()=>'',empty:()=>'',reviewQueue:()=>'',linkAssignments:()=>''
 });
 assert.match(ui.assignments(),/1 approved/);
 ui.assignmentTitle='';
 assert.match(ui.assignments(),/2 approved/);
 ui.assignmentGroup='';
 assert.match(ui.assignments(),/3 approved/);
 ui.assignmentSearch='  REEL 1 ';
 assert.match(ui.assignments(),/2 approved/);
 ui.assignmentSearch='member 2';
 assert.match(ui.assignments(),/1 approved/);
 const link=ui.taskTitleLink({title:'Reel',target_url:'https://instagram.com/p/test/'});
 assert.match(link,/href="https:\/\/instagram.com\/p\/test\/"/);
 assert.match(link,/target="_blank"/);
 assert.equal(ui.taskTitleLink({title:'Reel',target_url:'javascript:alert()'}),'Reel');
});

test('only Instagram displays and submits the username limit',()=>{
 const ui=view(['commentLimitInput','syncProofSelector'],{});
 assert.match(ui.commentLimitInput(),/disabled/);
 assert.match(ui.commentLimitInput({portal:'Instagram',comments_per_id:3}),/value="3"/);
 const label={style:{}};
 const fields={commentsPerId:{closest:()=>label},portal:{},submissionMode:{querySelector:()=>({})}};
 for(const platform of ['Instagram','YouTube','Twitter','Instagram']){
  fields.portal.value=platform;
  ui.syncProofSelector(fields);
  assert.equal(fields.commentsPerId.disabled,platform!=='Instagram');
  assert.equal(label.style.display,platform==='Instagram'?'':'none');
 }
});

test('X link-only proof needs just a comment URL for submission and correction',()=>{
 const ui=view(['engagementEntry','engagementMode','form','input'],{state:{commentAccounts:[]},escape:String});
 const task={id:4,portal:'X / Twitter',submission_mode:'link_only'};
 for(const prior of [null,{id:7,status:'Changes requested',link:'https://x.com/demo/status/123'}]){
  const html=ui.engagementEntry(task,prior);
  assert.match(html,/Comment link<input name="link" type="url"/);
  assert.doesNotMatch(html,/username|profile|screenshot/i);
  if(prior)assert.ok(html.includes(prior.link));
 }
});

test('project controls reflect active, paused and stopped states',()=>{
 const task={id:1,campaign:10,task_key:'demo',portal:'Instagram',title:'Demo',comments_per_id:1};
 const ui=view(['projectPostTasks','reviewedTaskTitle'],{state:{engagementTasks:[task]},displayDate:String,escape:String,platformKey:String,socialLogo:String,salaryMoney:String});
 const render=()=>ui.projectPostTasks({id:10});
 assert.match(render(),/>Pause</);
 assert.match(render(),/>Stop</);
 task.task_state='Paused';
 assert.match(render(),/>Resume</);
 task.task_state='Stopped';
 assert.doesNotMatch(render(),/changeTaskState|data-edit-task/);
 assert.match(render(),/data-delete-task/);
});

test('assignment picker balances remaining submissions including corrections',()=>{
 const task={campaign:10,member:2,submission_limit:3};
 const state={members:[{id:2,active:true}],teamGroups:[],tasks:[],
  engagementTasks:[1,2,3,4].map(id=>({...task,id,task_key:String(id)})),engagementSubmissions:[]};
 const ui=view(['taskRecipients','proofProgress'],{state,memberIdentity:()=>'',memberSearch:'',memberSelection:'',taskWindowOpen:()=>true});
 const render=()=>ui.taskRecipients({id:10,roster:[2]});
 assert.match(render(),/12 pending submissions/);
 state.engagementSubmissions=['Approved','Submitted','Changes requested','Rejected'].map((status,i)=>({task:i+1,status}));
 assert.match(render(),/data-open="10"/);
 assert.match(render(),/10 pending submissions/);
 state.engagementTasks.length=1;
 state.engagementTasks[0].submission_limit=2;
 assert.match(render(),/>1 pending submission</);
});
