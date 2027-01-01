import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('team overview renders rosters once and editors only offer current or free members',()=>{
 const group={id:1,name:'A',members:[1,4]};
 const state={teamGroups:[group,{id:2,name:'B',members:[2]}],
  members:['Alice','Bob','Cara','Archived'].map((name,i)=>({id:i+1,name,active:i!==3}))};
 const ui=view(['teamGroupsPanel','teamGroupEditor','membershipIndex','groupRoster'],{
  state,memberIdentity:m=>m.name,escape:String,panel:(_,body)=>body,form:()=>'',empty:String,input:()=>''
 });
 const html=ui.teamGroupsPanel();
 assert.doesNotMatch(html,/checkbox|Archived/);
 for(const name of ['Alice','Bob','Cara'])assert.equal(html.split(name).length,2);
 const edit=ui.teamGroupEditor(group,ui.membershipIndex());
 assert.match(edit,/value="1" checked/);
 assert.match(edit,/Cara/);
 assert.doesNotMatch(edit,/Bob|Archived/);
 const create=ui.teamGroupEditor(null,ui.membershipIndex());
 assert.match(create,/Cara/);
 assert.doesNotMatch(create,/Alice|Bob|Archived/);
});
test('notification destination navigates to home, project submission, or the member task',async()=>{
 const start=source.indexOf('async function openNotification(');
 assert.ok(start>=0);
 const calls=[];
 const context={state:{campaigns:[{id:10}],engagementTasks:[{id:5,campaign:10}],tasks:[]},tab:'Notifications',projectId:'',historyPage:1,
  sendRequest:async()=>context.item,setNotificationUnread:()=>{},render:()=>{},setWorkspaceTime:()=>{},
  app:{querySelector:selector=>selector==='[data-post-task="5"]'?{scrollIntoView(){}}:null},
  recordTaskOpen:async(type,id)=>calls.push([type,id]),message:()=>{}};
 runInNewContext(source.slice(start,source.indexOf('\n}',start)+2),context);
 context.item={destination:'home',unread:0};await context.openNotification('one');assert.equal(context.tab,'My Projects');
 context.item={destination:'submissions',project:10,unread:0};await context.openNotification('two');assert.equal(context.tab,'Submissions');assert.equal(context.projectId,'10');
 context.item={destination:'task',post_task:5,unread:0};await context.openNotification('three');assert.deepEqual(calls,[['post',5]]);
});
function view(names,context){
 const functions=names.map(name=>{
  const start=source.indexOf('function '+name+'(');
  assert.ok(start>=0);
  return source.slice(source.slice(start-6,start)==='async '?start-6:start,source.indexOf('\n}',start)+2);
 });
 runInNewContext(functions.join('\n'),context);
 return context;
}

test('submitted proofs omit successful AI scan notices and retain useful review information',()=>{
 const ui=view(['extractedComment'],{state:{user:{role:'admin'}},escape:String});
 const proof={status:'Submitted',ai_scan:'matched',comment_text:'Keep going'};
 const html=ui.extractedComment(proof);
 assert.doesNotMatch(html,/scan-note|AI found the selected username/);
 assert.match(html,/AI transcription/);
 assert.match(html,/Keep going/);
 assert.match(ui.extractedComment({...proof,ai_scan:'uncertain'}),/AI could not confirm the comment/);
});

test('assignments initially select and match submitted work',()=>{
 const initial=source.match(/let assignmentStatus='([^']+)'/)[1];
 const ui=view(['assignmentResults','reviewStatus','statusKey','reviewPlatform','socialLogo','platformKey','instructionButton','matchesAssignmentStatus','sortAssignmentSubmissions','assignmentSubmissionTimestamp'],{
  escape:String,assignmentStatus:initial,assignmentSort:'newest',assignmentProject:'',assignmentMember:'',assignmentGroup:'',assignmentTitle:'',
  assignmentCategory:'',assignmentCategoryKeys:new Set(),reviewFilters:{},
  state:{campaigns:[],teamGroups:[],engagementSubmissions:[],tasks:[],submissions:[]},
  taskGroups:()=>[],assignmentTaskSelector:()=>'',listPage:()=>({items:[],nav:'',bottomNav:''}),
  empty:()=>'',reviewQueue:()=>'',linkAssignments:()=>''
 });
 assert.equal(initial,'Submitted');
 assert.match(ui.assignmentResults(),/<option selected>Submitted<\/option>/);
 assert.match(ui.assignmentResults(),/<option value="newest" selected>Submission time · newest first<\/option>/);
 assert.equal(ui.matchesAssignmentStatus({status:'Submitted'}),true);
 assert.equal(ui.matchesAssignmentStatus({status:'Approved'}),false);
});

test('assignment sorting orders all results by timestamp or natural task name before pagination',()=>{
 const ui=view(['sortAssignmentSubmissions','assignmentSubmissionTimestamp','listPage'],{listPages:{posts:0}});
 const rows=[
  {id:1,title:'Reel 10',created:'2026-12-20 10:00:00'},
  {id:2,title:'Reel 2',created:'2026-12-20T09:00:00Z'},
  {id:3,title:'Reel 2',created:'2026-12-20 11:00:00'}
 ];
 assert.deepEqual(Array.from(ui.sortAssignmentSubmissions(rows,'newest'),r=>r.id),[3,1,2]);
 assert.deepEqual(Array.from(ui.sortAssignmentSubmissions(rows,'oldest'),r=>r.id),[2,1,3]);
 assert.deepEqual(Array.from(ui.sortAssignmentSubmissions(rows,'task-asc'),r=>r.id),[3,2,1]);
 assert.deepEqual(Array.from(ui.sortAssignmentSubmissions(rows,'task-desc'),r=>r.id),[1,3,2]);
 const many=Array.from({length:20},(_,i)=>({id:i+1,title:'Reel '+(20-i),created:'2026-12-20 10:00:00'}));
 const page=ui.listPage(ui.sortAssignmentSubmissions(many,'task-asc'),'posts');
 assert.equal(page.items[0].title,'Reel 1');
 assert.equal(page.items[14].title,'Reel 15');
 assert.deepEqual(rows.map(r=>r.id),[1,2,3]);
});

test('archived members appear only in the archive directory and have no access controls',()=>{
 const ui=view(['membershipIndex','directoryRows'],{
  state:{members:[{id:1,name:'Active Member',email:'active@example.com',active:1},
   {id:2,name:'Archived Member',email:'archived@example.com',active:0,archived_at:'2026-12-20T10:00:00Z'}],
   teamGroups:[{id:1,name:'Editors',members:[1,2]}]},
  teamSearch:'',directoryGroup:'',directoryView:'current',teamPage:0,escape:String,empty:String
 });
 const current=ui.directoryRows();
 assert.match(current,/Active Member/);
 assert.match(current,/data-action="archiveMember"/);
 assert.doesNotMatch(current,/Archived Member|deleteMember/);
 ui.directoryView='archived';
 const archived=ui.directoryRows();
 assert.match(archived,/Archived Member/);
 assert.match(archived,/View profile/);
 assert.match(archived,/data-action="restoreMember".*Restore member/);
 assert.doesNotMatch(current,/data-action="restoreMember"/);
 assert.doesNotMatch(archived,/Active Member|data-action="memberAccess"|data-action="archiveMember"/);
});

test('pagination supplies matching top and bottom controls only for multiple pages',()=>{
 const ui=view(['listPage'],{listPages:{posts:0,links:0,progress:0}});
 const items=Array.from({length:16},(_,i)=>i);
 const first=ui.listPage(items,'posts');
 assert.match(first.nav,/data-list-position="top"/);
 assert.match(first.bottomNav,/data-list-position="bottom"/);
 assert.match(first.bottomNav,/data-index="-1" disabled/);
 assert.match(first.bottomNav,/data-index="1"/);
 ui.listPages.posts=1;
 const last=ui.listPage(items,'posts');
 assert.equal(last.start,15);
 assert.match(last.bottomNav,/16–16 of 16/);
 assert.match(last.bottomNav,/data-index="2" disabled/);
 assert.equal(ui.listPage([1],'links').bottomNav,'');
});

test('member portal counts individual proofs and allows additional Instagram usernames',()=>{
 const task={id:5,task_key:'ig2-example',portal:'Instagram',username_limit:2,comments_per_id:2,submission_limit:4,submission_mode:'screenshot'};
 const state={engagementSubmissions:['a','b'].map((username,id)=>({task:5,id,username,status:'Submitted'})),
  commentAccounts:['a','b','c'].map(username=>({platform:'Instagram',username,usage:{[task.task_key]:username==='c'?0:1}}))};
 const ui=view(['engagementEntry','engagementMode','proofProgress','select','form','input'],{state,escape:String,proofIcon:String});
 assert.equal(ui.proofProgress(task,state.engagementSubmissions).remaining,2);
 const html=ui.engagementEntry(task);
 assert.match(html,/a \(1\/2 used\)/);
 assert.match(html,/b \(1\/2 used\)/);
 assert.match(html,/value="c"/);
 state.engagementSubmissions[1].status='Rejected';
 assert.match(ui.engagementEntry(task),/value="c"/);
});

test('a full task with requested changes stays ongoing without opening a new slot',()=>{
 const task={id:1,campaign:10,submission_limit:1,portal:'Instagram',comments_per_id:1,task_key:'demo'};
 const project={id:10,title:'Demo',taskBased:true};
 const proof={task:1,campaign:10,member:2,status:'Changes requested',username:'first'};
 const state={user:{id:2},campaigns:[project],engagementTasks:[task],engagementSubmissions:[proof],
  commentAccounts:['first','second'].map(username=>({platform:'Instagram',username,usage:{}}))};
 const ui=view(['postProofs','proofProgress','engagementTaskCards','engagementTaskCard','engagementEntry','engagementMode','form','select'],{
  state,escape:String,taskWindowOpen:()=>true,taskCardEnd:()=>1,taskEnd:()=>1,
  socialLogo:()=>'',proofIcon:()=>'',taskProofHistory:()=>'',salaryMoney:String
 });
 const html=ui.engagementTaskCards([task],project);
 assert.match(html,/needs-changes/);
 assert.match(html,/<span class="task-name">/);
 assert.doesNotMatch(html,/<h3><a/);
 assert.doesNotMatch(html,/Submit Your Proof/);
 assert.match(ui.engagementEntry(task,proof),/value="second"/);
 task.submission_limit=2;
 assert.match(ui.engagementTaskCards([task],project),/Submit Your Proof/);
 proof.status='Submitted';
 task.submission_limit=1;
 assert.match(ui.engagementEntry(task,proof),/data-original-account="first"/);
 assert.match(ui.engagementEntry(task,proof),/value="second"/);
 proof.status='Approved';
 assert.doesNotMatch(ui.engagementEntry(task,proof),/data-original-account/);
});

test('home and project summaries show submission counts and distinguish approvals from completed submissions',()=>{
 const ui=view(['teamHomeMetrics','homeMetric','myProjects','activeProjectCounts'],{
  state:{campaigns:[
   {id:1,title:'First',taskBased:true,teamMetrics:{assigned:8,completed:4,approved:3,changes:1,rejected:2}},
   {id:2,title:'Second',taskBased:true,teamMetrics:{assigned:2,completed:2,approved:2,changes:0,rejected:0}}
  ],engagementTasks:[],engagementSubmissions:[],drafts:{}},escape:String,empty:()=>'',proofIcon:()=>'<svg></svg>'
 });
 assert.equal(ui.teamHomeMetrics().rate,60);
 assert.equal(ui.teamHomeMetrics(1).rate,50);
 const html=ui.myProjects();
 assert.equal(ui.teamHomeMetrics().approved,5);
 assert.equal((html.match(/0 submissions left/g)||[]).length,2);
 for(const label of ['Assigned projects','Submissions assigned','Submissions completed','Completion rate','Changes requested','Rejected','My projects','Approved','Completed'])assert.ok(html.includes(label));
 assert.equal((html.match(/class="home-metric"/g)||[]).length,18);
 assert.equal((html.match(/class="member-project-open"/g)||[]).length,2);
 assert.match(html,/<progress aria-label="Completion rate" value="60" max="100">/);
});

test('a correction stays visible after expiry only until its deadline',()=>{
 const ui=view(['taskWindowOpen','taskEnd','taskVisible','taskCardEnd','correctionOpen'],{clockOffset:0});
 const now=Date.now(),task={expires_at:new Date(now-1000).toISOString(),correction_until:now+60000};
 const project={};
 assert.equal(ui.taskWindowOpen(task,project),false);
 assert.equal(ui.taskVisible(task,project),true);
 assert.equal(ui.correctionOpen({status:'Changes requested',correction_until:now+60000}),true);
 task.correction_until=now-1;
 assert.equal(ui.taskVisible(task,project),false);
 assert.equal(ui.taskVisible({...task,correction_until:now+60000},{stopped:true}),false);
});

test('team and task filters intersect and update dashboard counts',()=>{
 const items=[{member:1,title:'Reel 1'},{member:2,title:'Reel 1'},{member:1,title:'Reel 2'}]
  .map((row,id)=>({...row,id,task:id,task_key:row.title,campaign:1,name:'Member '+row.member,status:'Approved',created:'2026-12-17'}));
 const ui=view(['listPage','assignments','assignmentResults','reviewStatus','statusKey','reviewPlatform','socialLogo','platformKey','instructionButton','taskTitleLink','matchesAssignment','matchesAssignmentStatus','reviewablePosts','engagementMode','taskGroups','assignmentTaskKey','taskGroupStatus','sortedTaskGroups','taskGroupCounts','assignmentTaskSelector','taskEnd','sortAssignmentSubmissions','assignmentSubmissionTimestamp','assignmentSubmissionTime'],{
  state:{campaigns:[],tasks:[],submissions:[],teamGroups:[{id:3,name:'Editors',members:[1]}],engagementTasks:items,engagementSubmissions:items},
  clockOffset:0,listPages:{posts:0,links:0},assignmentSearch:'',assignmentGroup:'3',assignmentTitle:JSON.stringify(['post',1,'Reel 1']),assignmentMember:'',assignmentProject:'',assignmentStatus:'Approved',assignmentSort:'newest',indiaTimestamp:String,assignmentCategory:'',assignmentCategoryKeys:new Set(),
  reviewFilters:{},escape:String,reviewDecision:()=>'',reviewedTaskTitle:t=>t.title,commentName:()=>'',platformChip:()=>'',badge:()=>'',extractedComment:()=>'',empty:()=>'',reviewQueue:()=>'',linkAssignments:()=>''
 });
 assert.match(ui.assignments(),/1 approved/);
 assert.doesNotMatch(ui.assignments(),/Review pending submissions|assignment-review/);
 assert.match(ui.assignments(),/row-number">1</);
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
 ui.assignmentStatus='Needs review';
 assert.equal(ui.matchesAssignmentStatus({status:'Submitted'}),true);
 assert.equal(ui.matchesAssignmentStatus({status:'Changes requested'}),true);
 assert.equal(ui.matchesAssignmentStatus({status:'Approved'}),false);
});

test('only Instagram displays and submits the username limit',()=>{
 const ui=view(['limitInput','commentLimitInput','syncProofSelector'],{limitFieldId:0});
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
 const task={id:1,campaign:10,task_key:'demo',portal:'Instagram',title:'Demo',comments_per_id:1,submission_limit:1};
 const project={id:10};
 const state={campaigns:[project],engagementTasks:[task],engagementSubmissions:[],today:'2026-12-19'};
 const ui=view(['projectPostTasks','taskGroups','assignmentTaskKey','taskGroupStatus','sortedTaskGroups','taskGroupCounts','taskEnd'],{state,taskSectionSort:new Map(),clockOffset:0,taskExpiry:String,displayDate:String,escape:String,platformKey:String,socialLogo:String,salaryMoney:String,empty:String});
 const render=()=>ui.projectPostTasks(project);
 assert.match(render(),/>Pause</);
 state.engagementTasks.push({...task,id:2,task_key:'other',title:'Another task'});
 assert.match(render(),/data-task-sort="10:active"/);
 ui.taskSectionSort.set('10:active','oldest');
 assert.match(render(),/oldest" selected[\s\S]*Demo[\s\S]*Another task/);
 ui.taskSectionSort.set('10:active','newest');
 assert.match(render(),/newest" selected[\s\S]*Another task[\s\S]*Demo/);
 state.engagementTasks.pop();
 assert.match(render(),/>Stop</);
 assert.match(render(),/data-delete-task/);
 task.task_state='Paused';
 assert.match(render(),/>Resume</);
 task.task_state='Stopped';
 assert.doesNotMatch(render(),/changeTaskState|data-edit-task/);
 assert.doesNotMatch(render(),/data-delete-task/);
 assert.match(render(),/data-duplicate-task/);
 assert.match(render(),/data-task-category="completed"\s*><summary>Completed tasks \(1\)/);
 task.task_state='Active';
 task.expires_at='2020-01-01T00:00:00Z';
 assert.match(render(),/data-edit-task="1" data-extend/);
 assert.match(render(),/data-duplicate-task/);
 project.stopped=true;
 assert.doesNotMatch(render(),/data-edit-task/);
 project.stopped=false;
 project.end_date='2020-01-01';
 assert.doesNotMatch(render(),/data-edit-task/);
 delete project.end_date;
 for(const status of ['Submitted','Changes requested','Approved','Rejected']){
  state.engagementSubmissions=[{task:1,campaign:10,task_key:'demo',status,created:'2019-12-31'}];
  const html=render();
  assert.doesNotMatch(html,/changeTaskState|data-delete-task/);
  if(status==='Approved')assert.doesNotMatch(html,/data-edit-task/);
  else assert.match(html,/data-edit-task="1" data-extend/);
  assert.match(html,new RegExp(status==='Submitted'||status==='Changes requested'?'Needs review \\(1\\)':'Completed tasks \\(1\\)'));
 }
 task.expires_at='2099-01-01T00:00:00Z';
 state.engagementSubmissions[0].status='Approved';
 assert.match(render(),/Completed tasks \(1\)/);
 assert.match(render(),/Fulfilled/);
 state.engagementSubmissions[0].status='Rejected';
 assert.match(render(),/Active tasks \(1\)/);
 assert.match(render(),/>Pause</);
 // An open post shared by multiple members belongs under Active even while
 // some members' proofs are pending. The Review button still opens that queue.
 state.engagementTasks.push({...task,id:2,member:2});
 state.engagementSubmissions[0].status='Submitted';
 const openHtml=render();
 assert.match(openHtml,/Active tasks \(1\)/);
 assert.match(openHtml,/Needs review \(0\)/);
 assert.match(openHtml,/1 submitted/);
 assert.match(openHtml,/progress aria-label="Approved submissions"/);
 assert.match(openHtml,/data-task-status="review">Review</);
 state.engagementSubmissions.push({task:2,campaign:10,task_key:'demo',status:'Submitted',created:'2019-12-31'});
 assert.match(render(),/Needs review \(1\)/);
 // With a correction requested the task can accept work again.
 state.engagementSubmissions[1].status='Changes requested';
 assert.match(render(),/Active tasks \(1\)/);
 for(const assignment of state.engagementTasks)assignment.expires_at='2020-01-01T00:00:00Z';
 assert.match(render(),/Needs review \(1\)/);
});

test('selector retains deleted proofs and separates equally named post tasks',()=>{
 const base={title:'Same title',campaign:1,portal:'Instagram',submission_limit:1};
 const tasks=[
  {...base,id:1,task_key:'one',member:1,expires_at:'2020-01-01T00:00:00Z'},
  {...base,id:2,task_key:'two',member:2,expires_at:'2099-01-01T00:00:00Z'},
  {...base,id:3,task_key:'three',member:1,expires_at:'2099-01-01T00:00:00Z'}
 ];
 const proofs=[
  {...base,task:1,task_key:'one',member:1,status:'Submitted',created:'2019-12-30'},
  {...base,task:3,task_key:'three',member:1,status:'Approved',created:'2020-01-01'},
  {...base,task:4,task_key:'deleted',member:2,status:'Changes requested',task_deleted:true,created:'2019-12-31'}
 ];
 const ui=view(['taskGroups','assignmentTaskKey','taskGroupStatus','sortedTaskGroups','taskGroupCounts','assignmentTaskSelector','taskEnd','matchesAssignment'],{
  state:{campaigns:[{id:1}],engagementTasks:tasks,engagementSubmissions:proofs,tasks:[],submissions:[],teamGroups:[]},
  clockOffset:0,escape:String,taskExpiry:task=>task.expires_at,assignmentTitle:'',assignmentCategory:'',assignmentCategoryKeys:new Set(),assignmentGroup:'',assignmentSearch:''
 });
 const groups=ui.taskGroups('',true).map(group=>({...group,summary:ui.taskGroupStatus(group)}));
 assert.equal(groups.length,4);
 assert.equal(ui.sortedTaskGroups(groups,'review').length,2);
 assert.equal(ui.sortedTaskGroups(groups,'active').length,1);
 assert.equal(ui.sortedTaskGroups(groups,'completed').length,1);
 const html=ui.assignmentTaskSelector(groups);
 assert.match(html,/Needs review \(2\)/);
 assert.match(html,/Completed \(1\)/);
 assert.match(html,/data-task-search=/);
 assert.match(html,/class="secondary task-picker-option"/);
 ui.assignmentTitle=ui.assignmentTaskKey(tasks[0]);
 assert.equal(ui.matchesAssignment(proofs[0]),true);
 assert.equal(ui.matchesAssignment(proofs[1]),false);
 ui.assignmentTitle='';
 ui.assignmentCategory='review';
 ui.assignmentCategoryKeys=new Set(groups.filter(group=>group.summary.category==='review').map(group=>group.key));
 assert.equal(ui.matchesAssignment(proofs[2]),true);
 assert.equal(ui.matchesAssignment(proofs[1]),false);
});

test('assignment picker balances remaining submissions including corrections',()=>{
 const task={campaign:10,member:2,submission_limit:3};
 const state={members:[{id:2,active:true}],teamGroups:[],tasks:[],
  engagementTasks:[1,2,3,4].map(id=>({...task,id,task_key:String(id)})),engagementSubmissions:[]};
 const ui=view(['taskRecipients','proofProgress'],{state,memberIdentity:()=>'',memberSearch:'',memberSelection:'',taskWindowOpen:()=>true});
 const render=()=>ui.taskRecipients({id:10,roster:[2]});
 assert.match(render(),/data-level="high">12 pending submissions/);
 assert.doesNotMatch(render(),/→|after assignment/);
 state.engagementSubmissions=['Approved','Submitted','Changes requested','Rejected'].map((status,i)=>({task:i+1,status}));
 assert.match(render(),/data-open="10"/);
 assert.match(render(),/10 pending submissions/);
 state.engagementTasks.length=1;
 state.engagementTasks[0].submission_limit=2;
 assert.match(render(),/>1 pending submission</);
});

test('all-project workload includes only live slots and actionable corrections',()=>{
 const project={id:1,roster:[2]};
 const state={campaigns:[project,{id:2},{id:3,stopped:true}],members:[{id:2,active:true}],teamGroups:[],
  tasks:[{member:2,campaign:1,status:'Assigned'}],
  engagementTasks:[1,2,3,4,5].map(id=>({id,member:2,campaign:id===3?3:2,task_key:String(id),submission_limit:2,
   task_state:id===4?'Paused':'Active',due:id===5?'2000-01-01':undefined})),
  engagementSubmissions:[{task:1,status:'Submitted'},{task:2,status:'Approved'},
   {task:5,status:'Changes requested',correction_until:Date.now()+60000}]};
 const ui=view(['taskRecipients','proofProgress','taskWindowOpen','taskEnd','correctionOpen'],{state,clockOffset:0,memberIdentity:()=>'',memberSearch:'',memberSelection:''});
 assert.match(ui.taskRecipients(project),/data-open="4"/);
 state.engagementSubmissions[2].correction_until=0;
 assert.match(ui.taskRecipients(project),/data-open="3"/);
});

test('live preview uses selected members, default or custom pay and Instagram capacity',()=>{
 const panel={dataset:{price:200},append(note){this.note=note.textContent}};
 const input=value=>({value,validity:{valid:true}});
 const calculation={};
 const form={querySelector:key=>key==='[data-limit-total]'?calculation:panel,elements:{submissionLimit:input(2),taskPay:input(''),portal:input('Instagram'),commentsPerId:input(1)}};
 const members=Array.from({length:5},(_,id)=>({id,instagram:['user'+id]}));
 const boxes=members.map(({id})=>({value:String(id),checked:true,dataset:{open:'3'}}));
 const ui=view(['assignmentPreview'],{state:{members},salaryMoney:String,document:{createElement:()=>({})}});
 ui.assignmentPreview(form,boxes);
 assert.match(panel.textContent,/5 members × 2 each = 10 submissions · 20 est. · Max 1 per username/);
 assert.match(panel.note,/5 of 10/);
 assert.equal(calculation.textContent,'2 IDs × 1 comment = 2 submissions per member');
 boxes[0].checked=false;
 form.elements.taskPay.value='2.50';
 ui.assignmentPreview(form,boxes);
 assert.match(panel.textContent,/8 submissions · 20 est/);
 form.elements.commentsPerId.value=2;
 ui.assignmentPreview(form,boxes);
 assert.match(panel.textContent,/16 submissions · 40 est/);
 form.elements.submissionLimit.hasAttribute=()=>true;
 ui.assignmentPreview(form,boxes);
 assert.match(panel.textContent,/8 submissions · 20 est/);
});

test('least busy first preserves choices, ties and original order on reset',()=>{
 const boxes=[4,1,1].map((open,order)=>({dataset:{open,order},checked:order!==1,closest:s=>s==='label'?order:null}));
 const order=[];
 const toggle={parentElement:{querySelector:()=>({})}};
 const form={dataset:{},querySelectorAll:s=>s.includes('input')?boxes:[],querySelector:s=>({
  '[data-select-members]':toggle,'[data-load-sort]':true,'.engagement-members':{append:i=>order.push(i)}
 })[s]};
 const ui=view(['syncMemberSelection'],{});
 for(const value of ['least','name'])ui.syncMemberSelection(form,{value,matches:s=>s==='[data-load-sort]'});
 assert.deepEqual(order,[1,2,0,0,1,2]);
 assert.deepEqual(boxes.map(b=>b.checked),[true,false,true]);
});

test('member progress measures individual proof slots on active tasks',()=>{
 const state={campaigns:[{id:1,taskBased:true,roster:[2]}],teamGroups:[],members:[{id:2,active:1,name:'Member'}],
  engagementTasks:[{id:7,campaign:1,member:2,submission_limit:4},{id:8,campaign:1,member:2,submission_limit:5}],
  engagementSubmissions:['Submitted','Approved','Changes requested','Rejected'].map(status=>({task:7,status}))};
 const ui=view(['activeMemberRows','progressTable'],{state,progressFilters:{search:''},taskWindowOpen:t=>t.id===7,
  listPage:items=>({items,start:15,nav:''}),memberIdentity:m=>m.name});
 const [r]=ui.activeMemberRows();
 assert.deepEqual([r.active,r.submitted,r.approved,r.rejected,r.revisions,r.complete],[4,1,1,1,1,2]);
 assert.match(ui.progressTable(),/50%/);
 assert.match(ui.progressTable(),/row-number">16</);
});

test('monthly salary separates claims from unpaid balances and retains historical payment labels',()=>{
 const rows=[{member:2,month:'2026-12',paise:250,status:'Paid',claim_id:'a'},
  {member:3,month:'2026-12',paise:300,status:'In progress',claim_id:'b'},
  {member:4,month:'2026-12',paise:200,status:null}];
 const ctx={state:{today:'2027-01-04',closedThrough:'2026-12',claims:[],payroll:rows},
  salaryMonth:'',salaryFilter:'',salaryQuery:'',escape:String,displayDate:String,salaryMoney:String};
 const ui=view(['payrollTotals','payrollPeriod','reportButton','approvalOption','reportFields','statementDialog','reportTools','paymentDetail','paymentDialog'],ctx);
 assert.deepEqual({...ui.payrollTotals(rows)},{earned:750,claimed:550,unclaimed:200,paid:250,pending:300,outstanding:500});
 assert.equal(ui.payrollPeriod(rows).month,'2026-12');
 ctx.state.user={owner:false};
 assert.doesNotMatch(ui.reportTools(rows[0],{status:'Paid',id:'a'}),/Send test/);
 ctx.state.user.owner=true;
 assert.equal(ui.reportTools(rows[0],null),'');
 ctx.state.salaryReports=true;
 assert.doesNotMatch(ui.reportTools(rows[0],null),/Preview Excel|data-attach-excel/);
 ctx.state.salaryExcel=true;
 const paid={status:'Paid',id:'a',months:['2026-12'],amount:2.5};
 assert.match(ui.reportTools(rows[0],paid),/Send test/);
 const testDialog=ui.reportTools(rows[0],null);
 assert.match(testDialog,/aria-haspopup="dialog".*Test statement.*<dialog.*Preview Excel.*data-attach-excel checked/);
 assert.doesNotMatch(testDialog,/<details|Email member/);
 ctx.form=(action,fields,label)=>action+fields+label;
 const payment=ui.paymentDialog(rows[1],{id:'b',months:['2026-12'],amount:3,preference:'UPI'});
 assert.match(payment,/data-statement-open>Mark as paid.*data-payment-dialog.*markSalaryPaid.*data-receipt required.*Mark as paid &amp; email/);
 assert.doesNotMatch(payment,/UTR|data-pay-reference|Paid externally/);
 ctx.state.user.owner=false;
 assert.doesNotMatch(ui.reportTools(rows[0],paid),/Send test/);
 assert.match(ui.paymentDetail({id:'a',status:'Paid'}),/Download PDF/);
 assert.match(ui.paymentDetail({status:'Paid',date:'2024-01-30'}),/reference unavailable/);
 assert.match(ui.paymentDetail({status:'Paid',date:'2024-01-30',paidOn:'2024-01-31',method:'UPI',reference:'UTR123'}),/UTR123/);
});

test('project badges count active slots and corrections only within their project',()=>{
 const task={campaign:1,submission_limit:4,task_state:'Active'};
 const expired={...task,expires_at:'2001-01-01'};
 const until=Date.now()+60000;
 const state={campaigns:[{id:1,taskBased:true},{id:2,taskBased:true},{id:3,taskBased:true,stopped:true}],
  engagementTasks:[{...task,id:1},{...expired,id:2,correction_until:until},{...task,id:3,campaign:2},
   {...task,id:4,task_state:'Paused'},{...task,id:5,urgent_deadline:'2099-01-01T10:00'},
   {...task,id:6,campaign:3},{...expired,id:7}],
  engagementSubmissions:[...['Approved','Submitted','Rejected','Changes requested'].map(status=>({task:1,status})),
   {task:2,status:'Changes requested',correction_until:until}]};
 const ui=view(['activeProjectCounts','taskVisible','taskWindowOpen','correctionOpen','taskEnd','proofProgress'],{state,clockOffset:0});
 const counts=ui.activeProjectCounts();
 assert.equal(counts.get(1),3);
 assert.equal(counts.get(2),4);
 assert.equal(counts.has(3),false);
});

test('Social Accounts excludes archived members from rows, totals and search until restored',()=>{
 const archived={id:2,name:'Former',archived_at:123,instagram:['hidden_one','hidden_two']};
 const ui=view(['instagramRows','membershipIndex'],{
  state:{members:[{id:1,name:'Current',active:true,instagram:['shown']},archived],teamGroups:[]},
  socialSearch:'',memberIdentity:m=>m.name,escape:String,empty:String
 });
 const html=ui.instagramRows();
 assert.match(html,/1 Instagram handle</);
 assert.doesNotMatch(html,/Former|hidden_one|hidden_two/);
 ui.socialSearch='@hidden_one';
 assert.equal(ui.instagramRows(),'No members or handles match your search.');
 archived.archived_at=null;
 assert.match(ui.instagramRows(),/@hidden_one/);
});
test('review labels and icons keep permissions and accessible names',()=>{
 const ui=view(['reviewStatus','statusKey','reviewPlatform','socialLogo','platformKey','instructionButton'],{escape:String});
 for(const status of ['Submitted','Approved','Rejected','Changes requested']){
  assert.ok(ui.reviewStatus(status).includes('aria-label="'+status+'"'));
 }
 for(const platform of ['Instagram','X / Twitter','YouTube']){
  assert.match(ui.reviewPlatform(platform),/social-logo/);
  assert.ok(ui.reviewPlatform(platform).includes('aria-label="'+platform+'"'));
 }
 assert.equal(ui.instructionButton({instructions:'  '}),'');
 assert.match(ui.instructionButton({id:44,title:'Reel',instructions:'Comment'}),/data-instructions="44"/);
});

test('Instagram distribution uses displayed member order and rejects repeats and extra lines',()=>{
 const members=[{id:2,name:'A'},{id:3,name:'B'}];
 const ui=view(['planComments','commentKey'],{state:{members},escape:String});
 const area={value:'1. First\n2. Second\n• तीसरा ❤️\n FIRST\nFourth'};
 const fields={'[data-plan-body]':{},'[data-assign-comments]':{checked:true},textarea:area,'[data-plan-count]':{},'[data-plan-preview]':{}};
 const section={querySelector:key=>fields[key],querySelectorAll:()=>[]};
 const form={elements:{portal:{value:'Instagram'},submissionLimit:{value:'1',hasAttribute:()=>false},commentsPerId:{value:'2'}},
  querySelector:()=>section,querySelectorAll:()=>[{value:'3'},{value:'2'}]};
 assert.match(ui.planComments(form).error,/1 duplicates/);
 const result=ui.planComments(form,true);
 assert.equal(result.error,'');
 assert.equal(JSON.stringify(result.plan.map(e=>[e.member,...e.lines])),JSON.stringify([[3,'First','Second'],[2,'तीसरा ❤️','Fourth']]));
 area.value+='\nExtra';
 assert.match(ui.planComments(form).error,/1 extra/);
 form.elements.portal.value='YouTube';
 assert.equal(ui.planComments(form),undefined);
 assert.equal(section.hidden,true);
});

test('assigned comment cards collapse only completed uploads and retain copy controls',()=>{
 const ui=view(['memberComments','copyableComment','commentSlots','extractedComment'],{
  state:{user:{role:'admin'}},escape:String,engagementEntry:()=>'<form></form>'
 });
 const statuses=['Submitted','Approved','Changes requested','Rejected','Pending'];
 const task={id:2,assigned_comments:JSON.stringify(statuses)};
 const proofs=statuses.slice(0,4).map(status=>({task:2,status,assigned_comment:status}));
 const html=ui.memberComments(task,proofs,true);
 assert.deepEqual(Array.from(html.matchAll(/<details class="comment-slot" (open)?>/g),m=>!!m[1]),[false,false,true,true,true]);
 assert.equal(html.match(/data-copy-comment/g).length,5);
 assert.equal(html.match(/<form>/g).length,2);
 const proof={assigned_comment:'Great!',comment_text:'Great',status:'Submitted'};
 assert.match(ui.extractedComment({...proof,ai_scan:'comment_matched'}),/Comment matched/);
 assert.match(ui.extractedComment({...proof,ai_scan:'comment_unverified'}),/Username unverified/);
 assert.match(ui.extractedComment({...proof,comment_text:null,ai_scan:'unavailable'}),/Manual verification required/);
});

test('task sorting keeps categories separate and preserves the original order',()=>{
 const ui=view(['sortedTaskGroups'],{});
 const rows=['Reel 10','Reel 2','Review'].map((title,id)=>({task:{title,id},summary:{
  category:id===2?'review':'active',approved:id*2,pending:id,corrections:0,target:5,end:id+1,firstPending:''}}));
 for(const order of ['name','pending','progress','newest'])assert.deepEqual(ui.sortedTaskGroups(rows,'active',order),[rows[1],rows[0]]);
 for(const order of ['remaining','oldest','deadline','default'])assert.deepEqual(ui.sortedTaskGroups(rows,'active',order),rows.slice(0,2));
 assert.deepEqual(ui.sortedTaskGroups(rows,'review','name'),[rows[2]]);
 assert.equal(rows[0].task.title,'Reel 10');
});

test('proof retry keeps assignment fields and only converts once on a decoder token',async()=>{
 const token='a'.repeat(48);
 const failure={status:422,pngRetry:token};
 const fields=new FormData();
 fields.set('assignedComment','slot');
 fields.set('screenshotFile',new Blob(['original'],{type:'image/jpeg'}),'proof.jpg');
 const calls=[];
 const ctx={request:async(action,data)=>{
  calls.push([action,data.get('assignedComment'),data.get('screenshotFile').type,data.get('pngRetry')]);
  throw calls.length===1?{status:422}:failure;
 },screenshotPng:async()=>new Blob(['converted'],{type:'image/png'})};
 runInNewContext(source.slice(source.indexOf('async function submitScreenshot('),source.indexOf('function request(')),ctx);
 await assert.rejects(ctx.submitScreenshot('submitEngagement',fields,{}));
 assert.equal(calls.length,1);
 await assert.rejects(ctx.submitScreenshot('editEngagement',fields,{}));
 assert.deepEqual(calls.slice(1),[['editEngagement','slot','image/jpeg',null],['editEngagement','slot','image/png',token]]);
});

test('owner can pause and resume global claims while delegates see status only',()=>{
 const state={user:{owner:true},claimsPaused:false};
 const ui=view(['salaryClaimControl'],{state,badge:String});
 assert.match(ui.salaryClaimControl(),/aria-checked="true"/);
 assert.match(ui.salaryClaimControl(),/value="off"/);
 state.claimsPaused=true;
 assert.match(ui.salaryClaimControl(),/value="on"/);
 assert.match(ui.salaryClaimControl(),/Paused for all months/);
 state.user.owner=false;
 assert.doesNotMatch(ui.salaryClaimControl(),/<button/);
});

test('voting review requires manual pay and keeps regular review unchanged',()=>{
 const ui=view(['reviewDecision','extractedComment','proofProgress'],{escape:String,form:(action,body)=>body,options:()=>'',state:{user:{role:'admin'},commentAccounts:[{platform:'Instagram',usage:{'vote-x':1}},{platform:'Instagram',usage:{}}]}});
 const proof={task_key:'vote-x',ai_scan:'vote_count:8'};
 const render=(p,status='Submitted')=>ui.reviewDecision('reviewEngagement',1,status,false,p);
 assert.match(render(proof),/name="approvalAmount" type="number" min="1" max="15"/);
 assert.doesNotMatch(render({task_key:'ig2-test'}),/approvalAmount/);
 assert.match(render({...proof,voting_paise:800},'Approved'),/₹8 approved/);
 assert.match(ui.extractedComment(proof),/8 visible/);
 assert.equal(ui.proofProgress(proof,[{status:'Submitted'}]).remaining,1);
});

test('salary claims offer UPI or cash and restrict QR actions to pending admin review',()=>{
 const state={user:{role:'team'}};
 const ui=view(['claimFields','paymentDetail'],{state,escape:String,displayDate:String});
 const html=ui.claimFields('2026-12',7500);
 assert.match(html,/value="UPI"/);
 assert.match(html,/value="Cash"/);
 assert.match(html,/data-qr-file/);
 assert.doesNotMatch(html,/bank|ifsc|accountNumber/i);
 const claim={id:'a',status:'In progress',preference:'UPI'};
 assert.doesNotMatch(ui.paymentDetail(claim),/data-salary-qr/);
 state.user.role='admin';
 assert.match(ui.paymentDetail(claim),/data-salary-qr="a"/);
 assert.doesNotMatch(ui.paymentDetail({...claim,status:'Paid'}),/data-salary-qr/);
 assert.doesNotMatch(ui.paymentDetail({...claim,preference:'Cash'}),/data-salary-qr/);
});

test('salary confirmation requires explicit approval and previews only UPI screenshots',async()=>{
 for(const choice of ['Cash','UPI']){
  const cancel={},confirm={},image={};
  const dialog={setAttribute(){},querySelector:q=>q==='canvas'?image:q==='button'?cancel:confirm,
   showModal(){},remove(){},close(value){this.returnValue=value;this.onclose();}};
  const ui=view(['confirmSalaryClaim'],{drawSalaryQr:(canvas,qr)=>{canvas.src=qr;},document:{createElement:()=>dialog,body:{append(){}}},escape:String,displayDate:String,salaryMoney:String});
  const result=ui.confirmSalaryClaim({month:'2026-12',expectedPaise:'4560',preference:choice,qr:choice==='UPI'?'preview':undefined});
  assert.match(dialog.innerHTML,/2026-12.*45\.6/);
  assert.equal(image.src,choice==='UPI'?'preview':undefined);
  await Promise.resolve();
  (choice==='Cash'?cancel:confirm).onclick();
  assert.equal(await result,choice==='UPI');
 }
});
