import {instagram} from './instagram.mjs';
import ExcelJS from 'exceljs';

const dayMs=86400000;
export const dayAt=(offset=0)=>new Date(Date.now()+19800000+offset*dayMs).toISOString().slice(0,10);
function reject(message,status=400){throw Object.assign(new Error(message),{status})}
function count(value){
 if(!Number.isSafeInteger(value)||value<0)reject('Enter a non-negative whole number for each metric.');
 return value;
}
function validDay(day){
 return /^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day);
}

export async function clientReports(db,accounts=[],fetcher=fetch,env=process.env){
 const {exec,run,all,get}=db;
 // One-time copy. Reporting rows must survive deletion of the original Socials campaign.
 const exists=async name=>!!await get(db.postgres?
  'SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() AND table_name=?':
  "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",name);
 const firstRun=!await exists('client_projects');
 const dailySchema=`CREATE TABLE IF NOT EXISTS report_daily(
 campaign INTEGER REFERENCES client_projects(id) ON DELETE CASCADE, handle TEXT, day TEXT,
 followers BIGINT, views BIGINT, likes BIGINT, comments BIGINT,
 source TEXT NOT NULL, updated TEXT NOT NULL, PRIMARY KEY(campaign,handle,day));`;
 await exec(`
 CREATE TABLE IF NOT EXISTS client_projects(
 id INTEGER PRIMARY KEY, title TEXT NOT NULL, client TEXT NOT NULL, description TEXT NOT NULL,
 start_date TEXT,end_date TEXT);

 CREATE TABLE IF NOT EXISTS report_settings(
 campaign INTEGER PRIMARY KEY REFERENCES client_projects(id) ON DELETE CASCADE, title TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS report_pages(
 campaign INTEGER REFERENCES client_projects(id) ON DELETE CASCADE, handle TEXT, enabled INTEGER NOT NULL,
 status TEXT, checked TEXT, PRIMARY KEY(campaign,handle));
 CREATE TABLE IF NOT EXISTS report_access(
 campaign INTEGER REFERENCES client_projects(id) ON DELETE CASCADE, email TEXT NOT NULL, PRIMARY KEY(campaign,email));
 ${dailySchema}
 CREATE TABLE IF NOT EXISTS report_media(
 campaign INTEGER REFERENCES client_projects(id) ON DELETE CASCADE, handle TEXT, media TEXT, day TEXT,
 link TEXT, views BIGINT, likes BIGINT, comments BIGINT, updated TEXT, PRIMARY KEY(campaign,media));`);
 if(firstRun&&await exists('campaigns')){
  const old=[];
  for(const suffix of ['access','settings','pages','daily','media']){
   if(await exists('client_'+suffix))old.push(suffix);
  }
  const ids=new Set(accounts.map(a=>a.campaign).filter(Number.isSafeInteger));
  for(const suffix of old){
   for(const {campaign} of await all('SELECT DISTINCT campaign FROM client_'+suffix))ids.add(campaign);
  }
  for(const id of ids)await run(`INSERT INTO client_projects(id,title,client,description,start_date,end_date)
   SELECT id,title,'','',start_date,end_date FROM campaigns WHERE id=?`,id);
  for(const suffix of old)await exec(`INSERT INTO report_${suffix} SELECT * FROM client_${suffix}
   WHERE campaign IN (SELECT id FROM client_projects)`);
  await exec(`INSERT INTO report_pages(campaign,handle,enabled)
   SELECT DISTINCT campaign,handle,1 FROM report_daily WHERE source='Manual'
   ON CONFLICT(campaign,handle) DO NOTHING`);
 }
 // Existing installations required all three activity counts, even for a follower snapshot.
 // Startup runs inside the database transaction.
 if(db.postgres){
  if(await get("SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='report_daily' AND column_name='views' AND is_nullable='NO'")){
   await exec('ALTER TABLE report_daily ALTER COLUMN views DROP NOT NULL, ALTER COLUMN likes DROP NOT NULL, ALTER COLUMN comments DROP NOT NULL');
  }
 }else if((await all('PRAGMA table_info(report_daily)')).some(c=>c.name==='views'&&c.notnull)){
  await exec(`ALTER TABLE report_daily RENAME TO report_daily_previous;
   ${dailySchema}
   INSERT INTO report_daily SELECT * FROM report_daily_previous;
   DROP TABLE report_daily_previous;`);
 }
 const ig=await instagram(db,fetcher,env);
 await exec('INSERT INTO ig_library(handle) SELECT DISTINCT handle FROM report_pages WHERE enabled=1 ON CONFLICT(handle) DO NOTHING');
 async function library(){
  const pages=await all('SELECT handle,account_id IS NOT NULL AS connected FROM ig_library ORDER BY handle');
  const assignments=await all('SELECT handle,campaign FROM report_pages WHERE enabled=1');
  return pages.map(p=>({...p,projects:assignments.filter(a=>a.handle===p.handle).map(a=>a.campaign)}));
 }
 async function save(id,handle,day,{followers,views,likes,comments},source){
  if(!/^[a-z0-9._]{1,30}$/.test(handle)||!validDay(day)||day>dayAt())reject('Check the Instagram handle and date.');
  const activity=value=>source==='Instagram'&&value==null?null:count(value);
  await run(`INSERT INTO report_daily VALUES(?,?,?,?,?,?,?,?,?)
   ON CONFLICT(campaign,handle,day) DO UPDATE SET followers=COALESCE(excluded.followers,report_daily.followers),
   views=COALESCE(excluded.views,report_daily.views), likes=COALESCE(excluded.likes,report_daily.likes),
   comments=COALESCE(excluded.comments,report_daily.comments),source=excluded.source,updated=excluded.updated
   WHERE report_daily.source=excluded.source OR
   (excluded.views IS NOT NULL AND excluded.likes IS NOT NULL AND excluded.comments IS NOT NULL)`,
   id,handle,day,followers===null?null:count(followers),activity(views),activity(likes),activity(comments),source,new Date().toISOString());
 }
 async function connections(campaign){
  const settings=await all('SELECT handle,enabled,status,checked FROM report_pages WHERE campaign=?',campaign);
  const authorized=await all('SELECT handle FROM ig_connections WHERE campaign=? UNION SELECT handle FROM ig_assignments WHERE campaign=?',campaign,campaign);
  const available=authorized.map(a=>({...a,oauth:true,campaign})).concat(
   accounts.filter(a=>(a.campaign===campaign||a.campaign==null)&&!authorized.some(p=>p.handle===a.handle)));
  const manual=settings.filter(r=>r.enabled&&!available.some(a=>a.handle===r.handle))
   .map(r=>({handle:r.handle,manual:true,enabled:true}));
  return manual.concat(available.map(a=>{
   const row=settings.find(r=>r.handle===a.handle);
   return {handle:a.handle,oauth:!!a.oauth,enabled:row?!!row.enabled:a.campaign===campaign,status:row?.status,checked:row?.checked};
  }));
 }
 async function sync(account){
  const {campaign:id,token}=account;
  const project=await get('SELECT start_date,end_date FROM client_projects WHERE id=?',id);
  if(!project||!token)return;
  const graph=async(path,params)=>{
   const host=account.unified?'https://graph.facebook.com/':'https://graph.instagram.com/';
   const url=new URL(host+(env.IG_VERSION||'v24.0')+'/'+path);
   url.search=new URLSearchParams(params);
   const response=await fetcher(url.href,{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
   if(!response.ok){
    const code=(await response.json().catch(()=>null))?.error?.code;
    const detail=Number.isInteger(code)?'Meta error '+code:'HTTP '+response.status;
    throw Object.assign(Error('Instagram request failed'),{detail,code});
   }
   return response.json();
  };
  const me=await graph(account.unified?account.accountId:'me',{fields:'id,username,followers_count'});
  const handle=me.username.toLowerCase();
  if((account.accountId&&String(me.id)!==account.accountId)||handle!==account.handle||!/^\d+$/.test(me.id))reject('Instagram account mismatch.');
  const issues=new Set();
  const valid=v=>Number.isSafeInteger(v)&&v>=0;
  const names=['views','likes','comments'];
  for(let n=0;n<7;n++){
   const day=dayAt(-n);
   if(day<project.start_date||day>project.end_date)continue;
   const since=(Date.parse(day)-19800000)/1000;
   const metrics={followers:n===0&&valid(me.followers_count)?me.followers_count:null};
   if(n===0&&metrics.followers===null)issues.add('followers unavailable');
   const read=async metric=>{
    const {data}=await graph(me.id+'/insights',{metric,period:'day',metric_type:'total_value',since,until:Math.min(since+86400,Math.floor(Date.now()/1000))});
    for(const m of data){
     const value=m.total_value?.value??(m.values?.length===1?m.values[0].value:null);
     if(names.includes(m.name)&&valid(value))metrics[m.name]=value;
    }
   };
   try{await read(names.join(','))}
   catch(error){
    // Meta can reject the whole batch for one unsupported metric.
    if(error.code===100){
     for(const name of names){
      try{await read(name)}catch(e){issues.add(e.detail||'Insights request failed')}
     }
    }else issues.add(error.detail||'Insights request failed');
   }
   for(const name of names)if(metrics[name]==null)issues.add(name+' unavailable');
   if(Object.values(metrics).some(valid))await save(id,handle,day,metrics,'Instagram');
  }
  const {data}=await graph(me.id+'/media',{fields:'id,media_product_type,permalink,timestamp,like_count,comments_count',limit:25});
  for(const item of data){
   if(item.media_product_type!=='REELS'||!/^https:\/\/www\.instagram\.com\//.test(item.permalink))continue;
   const day=new Date(Date.parse(item.timestamp)+19800000).toISOString().slice(0,10);
   if(day<project.start_date||day>project.end_date)continue;
   const insights=await graph(item.id+'/insights',{metric:'views'});
   await run(`INSERT INTO report_media VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(campaign,media) DO UPDATE SET
    handle=excluded.handle,views=excluded.views,likes=excluded.likes,comments=excluded.comments,updated=excluded.updated`,
    id,handle,item.id,day,item.permalink,count(insights.data[0].values[0].value),count(item.like_count),count(item.comments_count),new Date().toISOString());
  }
  return issues.size?'Partial - '+[...issues].join(', '):'Synced';
 }
 const jobs=new Map();
 function refreshPage(id,page){
  const key=id+':'+page.handle;
  if(jobs.has(key))return jobs.get(key);
  const job=(async()=>{
   let status;
   try{
    const account=page.oauth?await ig.credentials(id,page.handle):
     accounts.find(a=>a.handle===page.handle&&(a.campaign==null||a.campaign===id));
    status=await sync({...account,campaign:id});
   }catch(error){status=error.detail?'Failed - '+error.detail:page.oauth?'Failed - check permissions or reconnect':'Failed'}
   await run(`INSERT INTO report_pages VALUES(?,?,1,?,?) ON CONFLICT(campaign,handle)
    DO UPDATE SET status=excluded.status,checked=excluded.checked WHERE report_pages.enabled=1`,
    id,page.handle,status||'Failed',new Date().toISOString());
  })().catch(()=>console.warn('Instagram sync interrupted')).finally(()=>jobs.delete(key));
  jobs.set(key,job);
  return job;
 }
 async function refresh(){
  for(const {id} of await all('SELECT id FROM client_projects')){
   for(const page of await connections(id)){
    if(page.enabled&&!page.manual)await refreshPage(id,page);
   }
  }
 }
 async function instagramAction(email,data){
  const {campaign,action}=data;
  if(action==='instagramSync'){
   if(!Number.isSafeInteger(campaign))reject('Unknown project.');
   const page=(await connections(campaign)).find(p=>p.handle===data.handle&&p.enabled&&!p.manual);
   if(!page)reject('Connect this page first.');
   void refreshPage(campaign,page);
   return {queued:true};
  }
  const result=await ig.authorize(email,data);
  if(action==='instagramFinish'&&campaign!==null)void refreshPage(campaign,{handle:result.handle,oauth:true});
  return result;
 }
 async function admin({campaign,action,email,handle,day,...metrics}){
  if(action==='removeGlobal'){
   if(typeof handle!=='string'||await get('SELECT 1 FROM report_pages WHERE enabled=1 AND handle=?',handle))reject('Remove the page from its projects first.');
   await run('DELETE FROM ig_pending WHERE handle=?',handle);
   await run('DELETE FROM ig_library WHERE handle=?',handle);
   return {};
  }
  if(action==='addGlobal'||action==='library'){
   if(action==='addGlobal'){
    handle=String(handle??'').trim().replace(/^@/,'').toLowerCase();
    if(!/^[a-z0-9._]{1,30}$/.test(handle))reject('Enter an Instagram username without a URL.');
    await run('INSERT INTO ig_library(handle) VALUES(?) ON CONFLICT DO NOTHING',handle);
   }
   return {library:await library(),instagramReady:ig.ready};
  }
  const {start_date:start,end_date:end}=metrics;
  if(action==='create'||action==='updateDates'){
   const valid=value=>typeof value==='string'&&validDay(value)&&new Date(value).toISOString().slice(0,10)===value;
   if(!valid(start)||!valid(end)||start>end)reject('Select a valid project date range.');
  }
  if(action==='create'){
   const text=(v,max,required=true)=>{
    if(typeof v!=='string'||(required&&!v.trim())||v.trim().length>max)reject('Check the project name, client and description.');
    return v.trim();
   };
   // Admin mutations run in the shared serialized transaction.
   const {next}=await get('SELECT COALESCE(MAX(id),0)+1 AS next FROM client_projects');
   campaign=Number(next);
   while(accounts.some(a=>a.campaign===campaign))campaign++;
   await run('INSERT INTO client_projects(id,title,client,description,start_date,end_date) VALUES(?,?,?,?,?,?)',
    campaign,text(metrics.title,160),text(metrics.client,160),text(metrics.description??'',2000,false),start,end);
  }
  if(action==='projects'||action==='create')return {campaign,projects:await all(`SELECT c.id,c.title,c.client,c.description,s.title AS label,c.start_date,c.end_date
   FROM client_projects c LEFT JOIN report_settings s ON s.campaign=c.id ORDER BY c.title`)};
  const project=Number.isSafeInteger(campaign)&&await get('SELECT * FROM client_projects WHERE id=?',campaign);
  if(!project)reject('Unknown project.');
  if(action==='updateDates'){
   await run('UPDATE client_projects SET start_date=?,end_date=? WHERE id=?',start,end,campaign);
  }else if(action==='rename'){
   const title=String(metrics.title??'').trim();
   if(!title||title.length>160)reject('Enter a campaign title of up to 160 characters.');
   await run('INSERT INTO report_settings VALUES(?,?) ON CONFLICT(campaign) DO UPDATE SET title=excluded.title',campaign,title);
  }else if(action==='connect'||action==='disconnect'||action==='addPage'||action==='assignPage'){
   handle=String(handle??'').trim().replace(/^@/,'').toLowerCase();
   if(!/^[a-z0-9._]{1,30}$/.test(handle))reject('Enter an Instagram username without a URL.');
   const page=(await connections(campaign)).find(p=>p.handle===handle);
   if(action==='addPage'&&page)reject('This fanpage is already listed. Use its connection controls.');
   if(action==='addPage')await run('INSERT INTO ig_library(handle) VALUES(?) ON CONFLICT DO NOTHING',handle);
   if(action==='assignPage'){
    const saved=await get('SELECT account_id FROM ig_library WHERE handle=?',handle);
    if(!saved)reject('Unknown library page.');
    if(page?.enabled&&!page.manual)reject('Already connected.');
    if(saved.account_id)await run('INSERT INTO ig_assignments VALUES(?,?) ON CONFLICT DO NOTHING',campaign,handle);
   }else if(action!=='addPage'&&!page)reject('Unknown Instagram page.');
   if(action==='disconnect'){
    await run('DELETE FROM ig_assignments WHERE campaign=? AND handle=?',campaign,handle);
    await run('DELETE FROM ig_connections WHERE campaign=? AND handle=?',campaign,handle);
    await run('DELETE FROM ig_pending WHERE campaign=? AND handle=?',campaign,handle);
   }
   await run(`INSERT INTO report_pages VALUES(?,?,?,NULL,NULL) ON CONFLICT(campaign,handle)
    DO UPDATE SET enabled=excluded.enabled,status=NULL,checked=NULL`,campaign,handle,Number(action!=='disconnect'));
  }else if(action==='grant'||action==='revoke'){
   email=String(email||'').trim().toLowerCase();
   if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>254)reject('Enter a valid Google email.');
   await run(action==='grant'?'INSERT INTO report_access VALUES(?,?) ON CONFLICT DO NOTHING':'DELETE FROM report_access WHERE campaign=? AND email=?',campaign,email);
  }else if(action==='save'){
   handle=String(handle||'').trim().replace(/^@/,'').toLowerCase();
   if(await get("SELECT 1 FROM report_daily WHERE campaign=? AND handle=? AND day=? AND source='Instagram'",campaign,handle,day))reject('Instagram records cannot be overwritten manually.');
   const page=(await connections(campaign)).find(p=>p.enabled&&p.handle===handle);
   if(!page)reject('Add this fanpage to the project first.');
   if(!page.manual)reject('This page syncs automatically.');
   if(day<project.start_date||day>project.end_date)reject('Choose a date within the project.');
   count(metrics.followers);
   await save(campaign,handle,day,metrics,'Manual');
  }else if(action==='remove'){
   await run("DELETE FROM report_daily WHERE campaign=? AND handle=? AND day=? AND source='Manual'",campaign,handle,day);
  }else if(action!=='list')reject('Unknown action.');
  const links=await connections(campaign);
  return {library:await library(),instagramReady:ig.ready,links,today:dayAt(),access:await all('SELECT email FROM report_access WHERE campaign=?',campaign),
   pages:links.filter(a=>a.enabled).map(a=>a.handle),
   rows:await all('SELECT * FROM report_daily WHERE campaign=? ORDER BY day DESC,handle',campaign)};
 }
 async function report(email,{campaign,overall=false,from=dayAt(-6),to=dayAt()}){
  const projects=await all('SELECT c.id,COALESCE(s.title,c.title) AS title FROM client_projects c JOIN report_access a ON a.campaign=c.id LEFT JOIN report_settings s ON s.campaign=c.id WHERE a.email=? ORDER BY c.title',email);
  const id=campaign??projects[0]?.id;
  if(!projects.some(p=>p.id===id))reject('Ask your project administrator for client access.',403);
  if(overall===true){
   const first=await get(`SELECT MIN(day) AS first_day FROM (
    SELECT MIN(day) AS day FROM report_daily WHERE campaign=?
    UNION ALL SELECT MIN(day) AS day FROM report_media WHERE campaign=?
   ) AS history`,id,id);
   to=dayAt();
   from=first.first_day||to;
  }
  if(!validDay(from)||!validDay(to)||from>to||to>dayAt()||(overall!==true&&Date.parse(to)-Date.parse(from)>365*dayMs))reject('Choose up to 366 days ending today or earlier.');
  const read=async(table,fields)=>all('SELECT '+fields+' FROM '+table+' JOIN report_access USING(campaign) WHERE email=? AND campaign=? AND day BETWEEN ? AND ? ORDER BY day DESC,handle',email,id,from,to);
  const pages=await all('SELECT handle FROM report_pages JOIN report_access USING(campaign) WHERE campaign=? AND email=? AND enabled=1 ORDER BY handle',id,email);
  return {projects,id,from,to,pages:pages.map(p=>p.handle),today:dayAt(),daily:await read('report_daily','day,handle,followers,views,likes,comments,source,updated'),
   reels:await read('report_media','day,handle,link,views,likes,comments,updated')};
 }
 return {admin,report,refresh,instagramAction};
}

export async function workbook(report){
 const book=new ExcelJS.Workbook();
 for(const [name,rows,keys] of [
  ['Daily metrics',report.daily,['day','handle','followers','views','likes','comments','source','updated']],
  ['Reels - lifetime',report.reels,['day','handle','link','views','likes','comments','updated']]
 ]){
  const sheet=book.addWorksheet(name);
  sheet.columns=keys.map(key=>({key,header:key,width:key==='link'?55:24}));
  sheet.getRow(1).font={bold:true};
  for(const row of rows)sheet.addRow(Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v!=null&&['views','likes','comments','followers'].includes(k)?Number(v):v])));
 }
 return book.xlsx.writeBuffer();
}
