import ExcelJS from 'exceljs';

export async function projectWorkbook(project, today, goal, tasks, submissions, posts=[]) {
 const book = new ExcelJS.Workbook();
 book.creator = 'Madds PR Studio';
 function sheet(name, columns) {
  const ws = book.addWorksheet(name, {views:[{state:'frozen', ySplit:1}]});
  ws.columns = columns.map(([header,width]) => ({header,width}));
  const heading = ws.getRow(1);
  heading.height = 24;
  heading.font = {bold:true,color:{argb:'FFFFFFFF'}};
  heading.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF5834A1'}};
  return ws;
 }
 const month = today.slice(0,7);
 const monthly = tasks.filter(t => !t.urgent_deadline && (project.duration_target!=null||t.due.startsWith(month)));
 const approved = monthly.filter(t => t.status==='Approved').length;
 const target = project.duration_target ?? goal?.target ?? monthly.length;
 const summary = sheet('Project progress',[['Metric',42],['Value',70]]);
 if(project.task_based||posts.length){
  summary.addRows([['Project',project.title],['Reporting date (IST)',today],['Assigned post tasks',new Set(posts.map(p=>p.id)).size],
   ['Task submissions',posts.filter(p=>p.proof_id).length],['Approved task submissions',posts.filter(p=>p.status==='Approved').length],
   ['Approved links',submissions.filter(s=>s.status==='Approved').length]]);
 }else summary.addRows([['Project',project.title],['Reporting date (IST)',today],['Target period',project.duration_target!=null?'Full project duration':month],
  ['Project start',project.start_date],['Project end',project.end_date],['Required links',target],
  ['Approved regular assignments in period',approved],['Remaining to target',Math.max(0,target-approved)],
  ['Target completion',target?approved/target:null],['Submission records (all dates)',submissions.length]]);
 if(!project.task_based&&!posts.length)summary.getCell('B10').numFmt='0.0%';
 const breakdown = sheet('Platforms',[['Platform (all dates)',28],['Submission records',22],['Approved',16],['Awaiting review',20],['Changes requested',22],['Rejected',16]]);
 const platforms = new Map();
 for(const t of tasks) platforms.set(t.portal,platforms.get(t.portal)??new Map());
 for(const post of posts)if(!platforms.has(post.portal))platforms.set(post.portal,new Map());
 for(const s of [...submissions,...posts.filter(post=>post.proof_id)]){
  const counts=platforms.get(s.portal);
  counts.set(s.status,(counts.get(s.status)??0)+1);
 }
 for(const [portal,counts] of [...platforms].sort(([a],[b])=>a.localeCompare(b))){
  breakdown.addRow([portal,[...counts.values()].reduce((a,b)=>a+b,0),...['Approved','Submitted','Changes requested','Rejected'].map(status=>counts.get(status)??0)]);
 }
 const linkColumns=[['Submission ID',18],['Submitted (IST)',24],['Platform',20],['Type',16],['Due date',16],['Review status',24],['Published URL',80]];
 const linkSheets={Pending:sheet('Links Pending',linkColumns),Approved:sheet('Links Approved',linkColumns),Rejected:sheet('Links Rejected',linkColumns)};
 for(const s of submissions){
  const date=new Date(Date.parse(s.created.replace(' ','T')+'Z')+330*60000);
  const group=s.status==='Approved'?'Approved':s.status==='Rejected'?'Rejected':'Pending';
  const row=linkSheets[group].addRow([s.id,date.toISOString().slice(0,19).replace('T',' '),s.portal,s.urgent_deadline?'Urgent':'Regular',s.due,s.status,{text:s.link,hyperlink:s.link}]);
  row.getCell(7).font={color:{argb:'FF5834A1'},underline:true};
 }
 for(const ws of Object.values(linkSheets))ws.autoFilter={from:'A1',to:'G1'};
 if(project.task_based||posts.length){
  const taskColumns=[['Task',32],['Platform',18],['Assigned member',24],['Target post',32],['Due date',16],['Submission ID',18],['Submitted (IST)',24],['Status',20],['Published link',28],['Screenshot proof',30]];
  const taskSheets={Pending:sheet('Tasks Pending',taskColumns),Approved:sheet('Tasks Approved',taskColumns),Rejected:sheet('Tasks Rejected',taskColumns)};
  const url=(value,label)=>value?{text:label,hyperlink:value}:null;
  for(const post of posts){
   const group=post.status==='Approved'?'Approved':post.status==='Rejected'?'Rejected':'Pending';
   const ws=taskSheets[group];
   const submitted=post.created?new Date(Date.parse(post.created.replace(' ','T')+'Z')+330*60000).toISOString().slice(0,19).replace('T',' '):null;
   const link=post.link||(post.format==='link'?post.evidence:null);
   const row=ws.addRow([post.title,post.portal,post.name,url(post.target_url,'Open target post'),post.due,post.proof_id,submitted,post.status||'Awaiting submission',url(link,'Open published link'),post.cloud_id?url(post.evidence,'View screenshot'):null]);
   const legacy=post.evidence?.match(/^data:image\/(png|jpeg);base64,(.+)$/);
   if(legacy){
    const image=book.addImage({base64:legacy[2],extension:legacy[1]});
    row.height=85;
    ws.addImage(image,{tl:{col:9,row:row.number-1},br:{col:10,row:row.number},editAs:'oneCell'});
   }
   if(post.evidence?.startsWith('data:image/webp;'))row.getCell(10).value='Legacy WebP: view in the portal';
  }
  for(const ws of Object.values(taskSheets))ws.autoFilter={from:'A1',to:'J1'};
 }
 return book.xlsx.writeBuffer();
}
