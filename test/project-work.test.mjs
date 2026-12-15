import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { studio } from '../test-support/studio.mjs';

// Exercise the real OCR worker with generated, high-contrast task proof images.
async function screenshot(author,comment='Great post!',dark=false,format='png'){
 const image=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="840" height="310">
  <rect width="100%" height="100%" fill="${dark?'#151515':'#fff'}"/>
  <g font-family="Arial, sans-serif" font-size="36" fill="${dark?'white':'black'}">
   <text x="85" y="82" font-weight="bold">${author}  2h</text>
   <text x="85" y="145">${comment}</text>
   <text x="85" y="215" font-size="30">Reply</text>
  </g></svg>`)).toFormat(format).toBuffer();
 return 'data:image/'+format+';base64,'+image.toString('base64');
}

async function setup(t){
 const server=await studio();
 t.after(server.close);
 async function call(id,path,body,status=200){
  const response=await server.api(id,path,body);
  const value=await response.json();
  assert.equal(response.status,status,path+' '+(value.error||''));
  return value;
 }
 return {...server,call};
}

test('only admins can unlink a revoked email, keeping the member and their records',async t=>{
 const {call,db}=await setup(t);
 const email={member:2,email:'riya@example.com'};
 db.prepare("UPDATE users SET firebase_uid='old-google-id' WHERE id=2").run();
 await call(1,'deleteMemberEmail',email,409);
 await call(1,'memberAccess',{member:2,active:false});
 await call(2,'state',undefined,401);
 await call(3,'deleteMemberEmail',email,403);
 await call(1,'deleteMemberEmail',{...email,email:'old@example.com'},409);
 await call(1,'deleteMemberEmail',email);
 const row=db.prepare('SELECT * FROM users WHERE id=2').get();
 assert.equal(row.email,null);
 assert.equal(row.firebase_uid,null);
 assert.equal(row.active,0);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_members WHERE member=2').get().n,2);
 await call(1,'memberAccess',{member:2,active:true},409);
 await call(1,'members',{member:2,email:'new@example.com'});
 await call(1,'memberAccess',{member:2,active:true});
 assert.equal(db.prepare('SELECT email FROM users WHERE id=2 AND active=1').get().email,'new@example.com');
 await call(2,'state',undefined,401);
});

const timedTask={campaign:10,title:'Timed post',portal:'Instagram',targetUrl:'https://www.instagram.com/p/example/',
 submissionLimit:3,commentsPerId:1,members:[2,3],expiryMode:'hours',expiryHours:'25'};

test('assignment changes skip revoked members and retain their earlier proof and memberships',async t=>{
 const {call,db,today}=await setup(t);
 const {taskKey}=await call(1,'engagementTask',timedTask);
 const task=db.prepare('SELECT id FROM engagement_tasks WHERE task_key=? AND member=3').get(taskKey);
 db.prepare("INSERT INTO engagement_submissions(task,format,evidence,evidence_hash,status) VALUES(?,'screenshot','photo','proof','Approved')").run(task.id);
 await call(1,'teamGroup',{name:'Social',members:[2,3]});
 const groupId=db.prepare("SELECT id FROM team_groups WHERE name='Social'").get().id;
 await call(1,'memberAccess',{member:3,active:false});
 await call(1,'teamGroup',{name:'New group',members:[3]},400);
 await call(1,'editProject',{campaign:20,month:today.slice(0,7),taskBased:true,members:[3]},400);
 await call(1,'engagementTask',{...timedTask,members:[3]},400);
 await call(1,'editEngagementTask',{...timedTask,taskKey,members:[2],instructions:'Updated'});
 await call(1,'teamGroup',{groupId,name:'Social',members:[2]});
 await call(1,'editProject',{campaign:10,month:today.slice(0,7),taskBased:true,members:[]});
 const admin=await call(1,'state');
 assert.ok(admin.teamGroups.find(group=>group.id===groupId).members.includes(3));
 assert.ok(admin.campaigns.find(project=>project.id===10).roster.includes(3));
 assert.ok(admin.engagementTasks.some(row=>row.id===task.id&&row.member===3));
 assert.equal(admin.engagementSubmissions.find(proof=>proof.task===task.id).status,'Approved');
});

test('elapsed hours use one deadline for all members, preserved on edit and bounded by project dates',async t=>{
 const {call,db,today}=await setup(t);
 const before=Date.now();
 const {taskKey}=await call(1,'engagementTask',timedTask);
 const after=Date.now();
 const [task]=(await call(2,'state')).engagementTasks;
 const created=Date.parse(task.expires_at)-25*3600000;
 assert.ok(created>=before && created<=after);
 assert.equal(task.urgent_deadline,null);
 assert.equal((await call(3,'state')).engagementTasks[0].expires_at,task.expires_at);
 await call(1,'editEngagementTask',{...timedTask,taskKey,expiryMode:'keep',expiryHours:undefined,instructions:'Read the post.'});
 assert.equal((await call(2,'state')).engagementTasks[0].expires_at,task.expires_at);
 await call(1,'editEngagementTask',{...timedTask,taskKey,expiryMode:'date',startDate:today,endDate:today});
 assert.equal((await call(2,'state')).engagementTasks[0].expires_at,null);
 for(const expiryHours of [0,-1,1.5,undefined,'abc'])await call(1,'engagementTask',{...timedTask,expiryHours},400);
 db.prepare('UPDATE campaigns SET end_date=? WHERE id=10').run(today);
 await call(1,'engagementTask',timedTask,400);
 await call(1,'urgentTask',{...timedTask,kind:'link'},400);
});

test('expired posts and urgent links leave the task lists but retain private project history',async t=>{
 const {call,db}=await setup(t);
 await call(1,'urgentTask',{...timedTask,kind:'post'});
 await call(1,'urgentTask',{...timedTask,kind:'link'});
 const {tasks:[link],engagementTasks:[post]}=await call(2,'state');
 for(const task of [link,post]){
  assert.ok(task.urgent_deadline);
  assert.ok(Date.parse(task.expires_at)>Date.now()+24*3600000);
 }
 db.prepare("INSERT INTO submissions(task,link,canonical,summary) VALUES(?,'https://example.com','example.com','')").run(link.id);
 db.prepare("INSERT INTO engagement_submissions(task,format,evidence,evidence_hash,status,username,comment_text) VALUES(?,'screenshot','photo','hash','Approved','@riya','Nice')").run(post.id);
 db.exec("UPDATE engagement_tasks SET expires_at='2000-01-01T00:00:00Z'; UPDATE tasks SET expires_at='2000-01-01T00:00:00Z'");
 const member=await call(2,'state');
 assert.equal(member.tasks.length+member.engagementTasks.length,0);
 assert.equal(member.submissions[0].status,'Submitted');
 assert.equal(member.engagementSubmissions[0].status,'Approved');
 for(const row of [member.submissions[0],member.engagementSubmissions[0]]){
  assert.equal(row.member,2);
  assert.equal(row.campaign,10);
  assert.equal(row.campaignTitle,'Summer campaign');
 }
 const other=await call(3,'state');
 assert.equal(other.submissions.length+other.engagementSubmissions.length,0);
 const admin=await call(1,'state');
 assert.equal(admin.tasks.length+admin.engagementTasks.length,4);
 await call(2,'submitEngagement',{task:post.id,username:'@riya'},409);
 await call(2,'submit',{task:link.id,link:'https://www.instagram.com/p/example/'},409);
});

test('admins can add, edit and clear instructions on every assigned copy of a post task',async t=>{
 const {call,today}=await setup(t);
 const draft={campaign:10,title:'Post review',portal:'Instagram',targetUrl:'https://www.instagram.com/p/example/',
  startDate:today,endDate:today,submissionLimit:2,members:[2]};
 const instructions='Read the whole post.\nInclude your username & full comment in the screenshot.';
 const {taskKey}=await call(1,'engagementTask',{...draft,instructions});
 const tasks=async id=>(await call(id,'state')).engagementTasks.filter(t=>t.task_key===taskKey);
 assert.equal((await tasks(2))[0].instructions,instructions);
 assert.equal((await tasks(3)).length,0);
 const edit={...draft,taskKey,members:[2,3]};
 await call(2,'editEngagementTask',{...edit,instructions:'Changed'},403);
 await call(1,'editEngagementTask',{...edit,instructions:'x'.repeat(1501)},400);
 await call(1,'editEngagementTask',{...edit,instructions:[]},400);
 await call(1,'editEngagementTask',edit);
 assert.equal((await tasks(3))[0].instructions,instructions);
 await call(1,'editEngagementTask',{...edit,instructions:'  Show your full comment.  '});
 for(const id of [2,3])assert.equal((await tasks(id))[0].instructions,'Show your full comment.');
 await call(1,'editEngagementTask',{...edit,instructions:''});
 assert.deepEqual((await tasks(1)).map(t=>t.instructions),['','']);
});

test('binary proof uploads check the selected author on retries and return the saved workspace row',async t=>{
 const {call,today,db}=await setup(t);
 const {taskKey}=await call(1,'engagementTask',{campaign:10,title:'Comments',portal:'Instagram',
  targetUrl:'https://www.instagram.com/p/example/',startDate:today,endDate:today,submissionLimit:3,commentsPerId:2,members:[2]});
 const task=db.prepare('SELECT id FROM engagement_tasks WHERE member=2 AND task_key=?').get(taskKey).id;
 await call(2,'saveProfile',{mobile:'',accounts:[{platform:'Instagram',username:'@Demo'},{platform:'Instagram',username:'Other'}]});
 const form=new FormData();
 const image=Buffer.from((await screenshot('Demo')).split(',')[1],'base64');
 form.set('task',String(task));
 form.set('username','@Demo');
 form.set('preparedProof','forged');
 form.set('screenshotFile',new Blob([image],{type:'image/jpeg'}),'proof.jpg');
 await call(2,'submitEngagement',form,400);
 form.set('screenshotFile',new Blob([Buffer.alloc(2*1024*1024+1)],{type:'image/png'}),'proof.png');
 await call(2,'submitEngagement',form,400);
 form.set('screenshotFile',new Blob([image],{type:'image/png'}),'proof.png');
 await call(2,'saveProfile',form,415);
 form.set('username','Other');
 await call(2,'submitEngagement',form,422);
 form.set('username','@Demo');
 const result=await call(2,'submitEngagement',form);
 const view=await call(2,'state');
 assert.equal(result.accountUsage,1);
 assert.equal(result.proof.comment_text,'Great post!');
 assert.equal(result.proof.evidence,null);
 assert.deepEqual(result.proof,view.engagementSubmissions[0]);
 assert.equal(result.proof.task_status,'Submitted');
 assert.equal(result.proof.cloud_id,undefined);
 form.set('username','Other');
 await call(2,'submitEngagement',form,422);
 form.delete('username');
 form.delete('task');
 form.set('submission',String(result.proof.id));
 const edited=await call(2,'editEngagement',form);
 assert.equal(edited.accountUsage,1);
 assert.deepEqual(edited.proof,(await call(2,'state')).engagementSubmissions[0]);
 db.prepare('UPDATE campaigns SET stopped=1 WHERE id=10').run();
 await call(2,'editEngagement',form,409);
});

test('post proofs require a profile handle and screenshot and enforce the shared per-task cap atomically',async t=>{
 const {db,today,call,api}=await setup(t);
 const draft={campaign:10,title:'Comments',portal:'Instagram',targetUrl:'https://www.instagram.com/p/example/',
  startDate:today,endDate:today,submissionMode:'screenshot',submissionLimit:6,commentsPerId:2,members:[2,3],taskPay:'4.35'};
 await call(1,'engagementTask',{...draft,commentsPerId:0},400);
 const {taskKey}=await call(1,'engagementTask',draft);
 const rows=db.prepare('SELECT id FROM engagement_tasks ORDER BY member').all();
 const task=rows[0].id;
 await call(2,'saveProfile',{mobile:'',accounts:[{platform:'Instagram',username:'@Demo'},{platform:'YouTube',username:'video'}]});
 await call(3,'saveProfile',{mobile:'',accounts:[{platform:'Instagram',username:'DEMO'}]});
 const proof={task,username:'@Demo',screenshot:await screenshot('Demo')};
 await call(2,'submitEngagement',{task,username:proof.username},400);
 await call(2,'submitEngagement',{...proof,username:''},400);
 await call(2,'submitEngagement',{...proof,username:'video'},403);
 await call(2,'submitEngagement',{...proof,username:'fake'},403);
 await call(2,'submitEngagement',proof);
 const submission=db.prepare('SELECT id FROM engagement_submissions').get().id;
 await call(2,'editEngagement',{submission,username:'other'},409);
 await call(2,'editEngagement',{submission});
 const simultaneous=await Promise.all([api(2,'submitEngagement',proof),api(2,'submitEngagement',proof)]);
 assert.deepEqual(simultaneous.map(response=>response.status).sort(),[200,409]);
 const blocked=await call(3,'submitEngagement',{...proof,task:rows[1].id,username:'DEMO'},409);
 assert.match(blocked.error,/already made 2 comments/);
 assert.equal((await call(3,'state')).commentAccounts[0].usage[taskKey],2);
 await call(1,'editEngagementTask',{...draft,taskKey,commentsPerId:1},409);
 await call(1,'reviewEngagement',{submission,status:'Approved'});
 await call(1,'editEngagementTask',{...draft,taskKey,taskPay:'20'});
 assert.equal((await call(1,'finance?project=10')).earned,435);
 await call(1,'reviewEngagement',{submission,status:'Rejected',feedback:'Incorrect'});
 assert.equal((await call(1,'finance?project=10')).earned,0);
 await call(2,'submitEngagement',proof,409);
 await call(1,'engagementTask',{...draft,title:'Another task',commentsPerId:1,submissionMode:'both'});
 const next=db.prepare('SELECT MAX(id) AS id FROM engagement_tasks WHERE member=2').get().id;
 assert.equal(db.prepare('SELECT submission_mode FROM engagement_tasks WHERE id=?').get(next).submission_mode,'screenshot');
 // Older Instagram tasks may still be set to require both a link and a screenshot.
 db.prepare("UPDATE engagement_tasks SET submission_mode='both' WHERE id=?").run(next);
 const nextProof={...proof,task:next};
 await call(2,'submitEngagement',nextProof);
 const saved=(await call(2,'state')).engagementSubmissions.find(row=>row.task===next);
 assert.equal(saved.format,'screenshot');
 assert.equal(saved.link,null);
 await call(2,'editEngagement',{submission:saved.id});
 assert.match((await call(2,'submitEngagement',nextProof,409)).error,/already made 1 comment/);
 await call(2,'saveProfile',{mobile:'',accounts:[]});
 assert.equal((await call(1,'state')).engagementSubmissions[0].username,'@Demo');
});

test('OCR rejects a different ID before saving and only stores the matched comment on submit and edit',async t=>{
 const {db,today,api,call}=await setup(t);
 const {taskKey}=await call(1,'engagementTask',{campaign:10,title:'Comment',portal:'Instagram',
  targetUrl:'https://instagram.com/p/demo/',startDate:today,endDate:today,submissionMode:'screenshot',
  submissionLimit:3,commentsPerId:1,members:[2]});
 const username='@riya.office';
 await call(2,'saveProfile',{mobile:'',accounts:[{platform:'Instagram',username},{platform:'Instagram',username:'@Other'}]});
 const task=(await call(2,'state')).engagementTasks[0].id;
 const forged={task,username,comment_text:'Made up',preparedProof:{comment:'Made up',accountKey:'riya.office'}};
 const wrong=await screenshot('Other','Great post!');
 const error=await call(2,'submitEngagement',{...forged,screenshot:wrong},422);
 assert.match(error.error,/@riya\.office as the comment author/);
 await call(2,'submitEngagement',{...forged,evidence:await screenshot('Other','Thanks @riya.office')},422);
 await call(2,'submitEngagement',{...forged,screenshot:'data:image/png;base64,iVBORw0KGgo='},422);
 assert.equal((await call(2,'state')).commentAccounts[0].usage[taskKey],undefined);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM engagement_submissions').get().n,0);
 await call(2,'submitEngagement',{...forged,screenshot:await screenshot('riya.office','Great post!',true)});
 const saved=(await call(1,'state')).engagementSubmissions[0];
 assert.equal(saved.comment_text,'Great post!');
 const submission=saved.id;
 await call(2,'editEngagement',{submission,screenshot:wrong},422);
 await call(2,'editEngagement',{submission,comment_text:'Replacement'});
 assert.equal((await call(2,'state')).engagementSubmissions[0].comment_text,'Great post!');
 const updated='Thank you for sharing!';
 await call(2,'editEngagement',{submission,screenshot:await screenshot('riya.office',updated,false,'jpeg')});
 const view=await call(2,'state');
 assert.equal(view.commentAccounts[0].usage[taskKey],1);
 assert.equal(view.engagementSubmissions[0].comment_text,updated);
 await call(1,'reviewEngagement',{submission,status:'Approved'});
 for(const [path,sheet,column] of [['project-report?project=10','Instagram',11],['member-report?member=2','Post tasks',20]]){
  const response=await api(1,path);
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await response.arrayBuffer());
  assert.equal(book.getWorksheet(sheet).getRow(2).getCell(column).value,updated);
 }
});

test('urgent posts and existing link-only posts require account and screenshot for new work',async t=>{
 const {db,call,today}=await setup(t);
 const tomorrow=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
 const draft={campaign:10,kind:'post',portal:'YouTube',title:'Video comment',targetUrl:'https://youtu.be/example',
  deadline:tomorrow+'T12:00',submissionMode:'screenshot',submissionLimit:6,commentsPerId:3,instructions:'Watch the video first.'};
 await call(1,'urgentTask',draft);
 const {engagementTasks}=await call(2,'state');
 assert.equal(engagementTasks[0].instructions,draft.instructions);
 assert.equal(engagementTasks[0].comments_per_id,3);
 const proof={task:engagementTasks[0].id,username:'@Video',screenshot:await screenshot('@Video','Thank you for sharing!',true,'webp')};
 await call(2,'submitEngagement',proof,403);
 await call(2,'saveProfile',{mobile:'',accounts:[{platform:'YouTube',username:'@Video'}]});
 await call(2,'submitEngagement',proof);
 assert.equal((await call(2,'state')).engagementSubmissions[0].comment_text,'Thank you for sharing!');
 db.exec(`INSERT INTO engagement_tasks(id,campaign,member,task_key,portal,title,target_url,due,submission_mode,submission_limit)
  VALUES (40,10,2,'old','YouTube','Video','https://youtu.be/example','2099-03-10','link',5);
  INSERT INTO engagement_submissions(id,task,format,evidence,evidence_hash) VALUES(45,40,'link','https://youtu.be/example?lc=1','hash');`);
 const old={task:40,link:'https://youtu.be/example?lc=2',username:'@Video'};
 await call(2,'submitEngagement',old,400);
 await call(2,'submitEngagement',{task:40,username:'@Video',screenshot:proof.screenshot},400);
 await call(2,'submitEngagement',{...old,screenshot:proof.screenshot});
 await call(2,'editEngagement',{submission:45,username:'@Video',screenshot:proof.screenshot},409);
 const work=(await call(2,'state')).engagementSubmissions.filter(item=>item.task===40);
 assert.deepEqual(work.map(item=>item.format),['both','link']);
 assert.equal(work[1].evidence,'https://youtu.be/example?lc=1');
 // The disabled proof selector is omitted from urgent Instagram form submissions.
 const {submissionMode,...urgent}=draft;
 await call(1,'urgentTask',{...urgent,portal:'Instagram',targetUrl:'https://instagram.com/p/test/'});
 const instagram=(await call(2,'state')).engagementTasks.find(row=>row.portal==='Instagram');
 assert.equal(instagram.submission_mode,'screenshot');
});

test('Finance separates cash and approved costs, project shares of a paid month, and voided entries',async t=>{
 const {db,today,call}=await setup(t);
 const get=()=>call(1,'finance?project=10');
 const receipt={campaign:10,entryId:randomUUID(),amount:'500.35',postedOn:today,kind:'receipt'};
 const expense={...receipt,entryId:randomUUID(),kind:'expense',note:'Design',amount:'100.10'};
 await call(2,'finance?project=10',undefined,403);
 await call(2,'recordTransaction',receipt,403);
 for(const amount of ['-1','0','0.001','NaN'])await call(1,'recordTransaction',{...receipt,amount},400);
 await call(1,'recordTransaction',{...receipt,postedOn:'2025-02-30'},400);
 await call(1,'recordTransaction',receipt);
 await call(1,'recordTransaction',receipt,409);
 await call(1,'recordTransaction',expense);
 db.exec(`INSERT INTO tasks(id,campaign,member,portal,title,due) VALUES(1,10,2,'Medium','Blog','2025-05-01'),(2,20,2,'Medium','Other','2025-05-01');
  INSERT INTO submissions(task,link,canonical,summary,status,approved_month) VALUES
  (1,'a','a','','Approved','2025-05'),(2,'b','b','','Approved','2025-05'),(1,'c','c','','Rejected',NULL);
  INSERT INTO salary_months VALUES(2,'2025-05',2,500);`);
 const pending=await get();
 assert.deepEqual([pending.received,pending.spent,pending.owed,pending.cash,pending.remaining],[50035,10010,250,40025,39775]);
 await call(2,'claimSalary',{month:'2025-05',bank:'HDFC Bank',holder:'Test',accountNumber:'12345678',ifsc:'HDFC0000001',branch:'Test'});
 assert.equal((await get()).paid,0);
 await call(1,'markSalaryPaid',{id:db.prepare('SELECT claim_id FROM salary_claims').get().claim_id});
 const paid=await get();
 assert.deepEqual([paid.paid,paid.spent,paid.owed,paid.cash,paid.remaining],[250,10260,0,39775,39775]);
 assert.equal((await call(1,'finance?project=20')).received,0);
 await call(2,'voidTransaction',expense,403);
 await call(1,'voidTransaction',{...expense,campaign:20},409);
 await call(1,'voidTransaction',expense);
 assert.equal((await get()).remaining,49785);
 assert.equal((await get()).entries.length,2);
});

test('client workbook combines approved tasks and links on each platform and preserves proof links',async t=>{
 const {db,api}=await setup(t);
 db.exec(`INSERT INTO tasks(id,campaign,member,portal,title,due) VALUES
  (1,10,2,'Instagram','Link','2025-05-01'),(2,10,2,'X / Twitter','Link','2025-05-01'),(3,10,3,'YouTube','Video','2025-05-01');
  INSERT INTO submissions(task,link,canonical,summary,status) VALUES
  (1,'https://instagram.com/example','a','','Approved'),(2,'https://x.com/example','b','','Approved'),
  (1,'hidden','c','','Rejected'),(3,'https://youtube.com/video','d','','Approved');
  INSERT INTO engagement_tasks(id,campaign,task_key,member,portal,title,target_url,due) VALUES
  (8,10,'group1',2,'Instagram','Comment','https://instagram.com/p/test','2025-05-01');
  INSERT INTO engagement_submissions(task,format,evidence,evidence_hash,status,cloud_id,username) VALUES
  (8,'screenshot','https://example.com/image','aa','Approved','asset','@Example'),
  (8,'screenshot','https://example.com/pending','bb','Submitted','other','@Hidden');`);
 const response=await api(1,'project-report?project=10');
 assert.equal(response.status,200);
 const book=new ExcelJS.Workbook();
 await book.xlsx.load(await response.arrayBuffer());
 assert.deepEqual(book.worksheets.map(ws=>ws.name),['Summary','Instagram','X','YouTube']);
 const sheet=book.getWorksheet('Instagram');
 assert.equal(sheet.rowCount,3);
 const row=[sheet.getRow(2),sheet.getRow(3)].find(row=>row.getCell(2).value==='Task');
 assert.equal(row.getCell(4).value,'@Example');
 assert.equal(row.getCell(8).hyperlink,'https://example.com/image');
 assert.equal(book.worksheets[0].lastRow.getCell(4).value,4);
});
