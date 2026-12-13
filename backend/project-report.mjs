import ExcelJS from 'exceljs';
import { formatReportDate } from './report-dates.mjs';

export async function projectWorkbook(project, today, _goal, _tasks, submissions, posts = []) {
 const book = new ExcelJS.Workbook();
 book.creator = 'Madds Socials';
 const approvedLinks = submissions.filter(item => item.status === 'Approved');
 const approvedTasks = posts.filter(item => item.proof_id && item.status === 'Approved');
 const sheet = (name, columns) => {
  const ws = book.addWorksheet(name, {views: [{state: 'frozen', ySplit: 1}]});
  ws.columns = columns.map(([header, width]) => ({header, width}));
  const heading = ws.getRow(1);
  heading.height = 24;
  heading.font = {bold: true, color: {argb: 'FFFFFFFF'}};
  heading.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF5834A1'}};
  return ws;
 };
 const istOffsetMinutes = 330;
 const url = (value, label) => value ? {text: label, hyperlink: value} : null;

 const summary = sheet('Summary', [['Metric', 36], ['Value', 65]]);
 summary.addRows([
  ['Project', project.title],
  ['Reporting date (IST)', today],
  ['Approved links', approvedLinks.length],
  ['Approved task proofs', approvedTasks.length]
 ]);
 formatReportDate(summary.getCell('B3'));

 const links = sheet('Approved links', [['Submission ID', 18], ['Submitted (IST)', 24], ['Platform', 20], ['Type', 16], ['Due date', 16], ['Published URL', 80]]);
 for (const item of approvedLinks) {
  const row = links.addRow([item.id, item.created, item.portal, item.urgent_deadline ? 'Urgent' : 'Regular', item.due, url(item.link, item.link)]);
  formatReportDate(row.getCell(2),istOffsetMinutes);
  formatReportDate(row.getCell(5));
  row.getCell(6).font = {color: {argb: 'FF5834A1'}, underline: true};
 }
 links.autoFilter = {from: 'A1', to: 'F1'};

 if (project.task_based || posts.length) {
  const tasks = sheet('Approved tasks', [['Task', 32], ['Platform', 18], ['Assigned member', 24], ['Target post', 32], ['Due date', 16], ['Submission ID', 18], ['Submitted (IST)', 24], ['Published link', 28], ['Screenshot proof', 30]]);
  for (const item of approvedTasks) {
   const link = item.link || (item.format === 'link' ? item.evidence : null);
   const row = tasks.addRow([item.title, item.portal, item.name, url(item.target_url, 'Open target post'), item.due, item.proof_id, item.created, url(link, 'Open published link'), item.cloud_id ? url(item.evidence, 'View screenshot') : null]);
   formatReportDate(row.getCell(5));
   formatReportDate(row.getCell(7),istOffsetMinutes);
   const legacy = item.evidence?.match(/^data:image\/(png|jpeg);base64,(.+)$/);
   if (legacy) {
    const image = book.addImage({base64: legacy[2], extension: legacy[1]});
    row.height = 85;
    tasks.addImage(image, {tl: {col: 8, row: row.number - 1}, br: {col: 9, row: row.number}, editAs: 'oneCell'});
   }
   if (item.evidence?.startsWith('data:image/webp;')) row.getCell(9).value = 'Legacy WebP: view in the portal';
  }
  tasks.autoFilter = {from: 'A1', to: 'I1'};
 }
 return book.xlsx.writeBuffer();
}
