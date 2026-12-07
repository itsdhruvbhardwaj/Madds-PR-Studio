import ExcelJS from 'exceljs';

export async function projectWorkbook(project, today, goal, tasks, submissions) {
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
 summary.addRows([['Project',project.title],['Reporting date (IST)',today],['Target period',project.duration_target!=null?'Full project duration':month],
  ['Project start',project.start_date],['Project end',project.end_date],['Required links',target],
  ['Approved regular assignments in period',approved],['Remaining to target',Math.max(0,target-approved)],
  ['Target completion',target?approved/target:null],['Submission records (all dates)',submissions.length]]);
 summary.getCell('B10').numFmt='0.0%';
 const breakdown = sheet('Platforms',[['Platform (all dates)',28],['Submission records',22],['Approved',16],['Awaiting review',20],['Changes requested',22],['Rejected',16]]);
 const platforms = new Map();
 for(const t of tasks) platforms.set(t.portal,platforms.get(t.portal)??new Map());
 for(const s of submissions){
  const counts=platforms.get(s.portal);
  counts.set(s.status,(counts.get(s.status)??0)+1);
 }
 for(const [portal,counts] of [...platforms].sort(([a],[b])=>a.localeCompare(b))){
  breakdown.addRow([portal,[...counts.values()].reduce((a,b)=>a+b,0),...['Approved','Submitted','Changes requested','Rejected'].map(status=>counts.get(status)??0)]);
 }
 const links=sheet('Submitted links',[['Submission ID',18],['Submitted (IST)',24],['Platform',20],['Type',16],['Due date',16],['Review status',24],['Published URL',80]]);
 for(const s of submissions){
  const date=new Date(Date.parse(s.created.replace(' ','T')+'Z')+330*60000);
  const row=links.addRow([s.id,date.toISOString().slice(0,19).replace('T',' '),s.portal,s.urgent_deadline?'Urgent':'Regular',s.due,s.status,{text:s.link,hyperlink:s.link}]);
  row.getCell(7).font={color:{argb:'FF5834A1'},underline:true};
 }
 links.autoFilter={from:'A1',to:'G1'};
 return book.xlsx.writeBuffer();
}
