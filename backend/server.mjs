import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const directory = process.env.PR_DATA_DIR
 ? resolve(process.env.PR_DATA_DIR)
 : fileURLToPath(new URL('../data/', import.meta.url));
mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(join(directory,'desk.sqlite'));
db.exec(`
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL, password TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, client TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, campaign INTEGER NOT NULL REFERENCES campaigns(id), member INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, portal TEXT NOT NULL, due TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Assigned');
 CREATE TABLE IF NOT EXISTS submissions(id INTEGER PRIMARY KEY, task INTEGER NOT NULL REFERENCES tasks(id), link TEXT NOT NULL, canonical TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Submitted', feedback TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS oauth_sessions(token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
 PRAGMA foreign_keys=ON;
`);

const portals = {
 Medium: ['medium.com'], Quora: ['quora.com'], 'X / Twitter': ['x.com','twitter.com'],
 Reddit: ['reddit.com','redd.it'], Pinterest: ['pinterest.com','pin.it'],
 Instagram: ['instagram.com'], YouTube: ['youtube.com','youtu.be'],
 Careers360: ['careers360.com'], Shiksha: ['shiksha.com'],
 CollegeDekho: ['collegedekho.com'], LinkedIn: ['linkedin.com'], Other: [],
};
const get = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function field(value, label, max = 160) {
 const text = typeof value === 'string' ? value.trim() : '';
 if (!text || text.length > max) fail(label + ' must contain 1–' + max + ' characters.');
 return text;
}

const firebase = {apiKey:process.env.FIREBASE_API_KEY, authDomain:process.env.FIREBASE_AUTH_DOMAIN, projectId:process.env.FIREBASE_PROJECT_ID, appId:process.env.FIREBASE_APP_ID};
const configured = Object.values(firebase).every(Boolean);
const admins = new Set((process.env.PR_ADMIN_EMAILS ?? '').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean));
const port = Number(process.env.PORT || process.env.PR_PORT || 5190);
const hosted = process.env.RENDER === 'true';
const deployedOrigin = hosted ? process.env.RENDER_EXTERNAL_URL : process.env.PR_ORIGIN;
const temporaryPreview = hosted && process.env.PR_TEMPORARY_PREVIEW === 'true' && !process.env.PR_DATA_DIR;
if (hosted && (!deployedOrigin || (!temporaryPreview && !process.env.PR_DATA_DIR) || !configured || !admins.size)) {
 throw new Error('Hosted deployment requires a public origin, persistent data directory, Firebase configuration and an admin email.');
}
const origin = deployedOrigin ? new URL(deployedOrigin).origin : 'http://127.0.0.1:'+port;
const cookieFlags = '; HttpOnly; SameSite=Strict; Path=/' + (origin.startsWith('https:') ? '; Secure' : '');
if (!all('PRAGMA table_info(users)').some(column=>column.name==='email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email IS NOT NULL');

const campaignColumns=all('PRAGMA table_info(campaigns)').map(column=>column.name);
if(!campaignColumns.includes('daily_limit'))db.exec('ALTER TABLE campaigns ADD COLUMN daily_limit INTEGER');
if(!campaignColumns.includes('demo'))db.exec('ALTER TABLE campaigns ADD COLUMN demo INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_demo_project ON campaigns(demo) WHERE demo=1');
run("INSERT OR IGNORE INTO campaigns(client,title,brief,daily_limit,demo) VALUES(?,?,?,?,1)",
 'Sample client','Campus Awareness Demo','Practice assigning platform tasks for a fictional campus. Use sample links only.',3);
function projectUsage(id) {
 return get("SELECT COUNT(*) AS used FROM submissions s JOIN tasks t ON t.id=s.task WHERE t.campaign=? AND date(s.created,'+330 minutes')=date('now','+330 minutes')",id).used;
}
function dailyLimit(value) {
 const limit=Number(value);
 if(!Number.isInteger(limit)||limit<1||limit>1000)fail('Choose a daily limit from 1 to 1,000.');
 return limit;
}
function emailField(value) {
 const email=field(value,'Google email',254).toLowerCase();
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a valid Google account email.');
 return email;
}

async function googleEmail(idToken) {
 let claims;
 try { claims=JSON.parse(Buffer.from(idToken.split('.')[1],'base64url').toString('utf8')); }
 catch { fail('Invalid Firebase sign-in token.',401); }
 if (claims?.aud!==firebase.projectId || claims.iss!=='https://securetoken.google.com/'+firebase.projectId ||
     !claims.sub || claims.firebase?.sign_in_provider!=='google.com') fail('Use Google sign-in for this Firebase project.',401);
 let response;
 try {
  response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(firebase.apiKey),{
   method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({idToken}), signal:AbortSignal.timeout(8000)
  });
 } catch { fail('Firebase is unreachable. Try again.',503); }
 if(response.status>=500)fail('Firebase is temporarily unavailable.',503);
 if(!response.ok)fail('Firebase could not verify your sign-in.',401);
 const identity=(await response.json()).users?.[0];
 if(identity?.localId!==claims.sub || identity.disabled || identity.emailVerified!==true ||
    !identity.providerUserInfo?.some(provider=>provider.providerId==='google.com'))fail('Use a verified Google account.',403);
 return emailField(identity.email);
}
function canonicalize(value, portal) {
 let url;
 try { url = new URL(value); } catch { fail('Enter a valid public link.'); }
 if (url.protocol !== 'https:' || url.username || url.password || url.port) fail('Use a standard HTTPS link.');
 const host = url.hostname.toLowerCase().replace(/\.$/, '');
 if (portal !== 'Other' && !portals[portal].some(domain => host === domain || host.endsWith('.' + domain))) fail('This URL does not match the assigned portal.');
 if (!host.includes('.') || !/[a-z]/i.test(host.split('.').at(-1)) || host.endsWith('.localhost') || host.endsWith('.local')) fail('Use a public website URL.');
 for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
 url.searchParams.sort();
 return host.replace(/^www\./,'') + url.pathname.replace(/\/+$/,'') + url.search;
}
async function body(req) {
 if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail('Expected JSON.',415);
 let data = '';
 for await (const chunk of req.iterator({ destroyOnReturn:false })) {
  data += chunk;
  if (data.length > 44000) { req.resume(); fail('Request is too large.',413); }
 }
 let parsed;
 try { parsed = JSON.parse(data); } catch { fail('Invalid JSON.'); }
 if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail('Invalid request.');
 return parsed;
}
function json(res, status, result) {
 res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store' });
 res.end(JSON.stringify(result));
}
const mutations = {

 members(data) {
  const email=emailField(data.email);
  if(admins.has(email))fail('This email has Admin access. Use a different Google account to grant Team access.',409);
  if(get('SELECT id FROM users WHERE email=?',email))fail('This email is already linked to a workspace account.',409);
  if(data.member){
   const existing=get("SELECT id FROM users WHERE role='team' AND email IS NULL AND id=?",Number(data.member));
   if(!existing)fail('Choose an existing team member without a Google email.');
   run('UPDATE users SET email=? WHERE id=?',email,existing.id);
  }else{
   const name=field(data.name,'Name',60);
   if(get('SELECT id FROM users WHERE lower(name)=lower(?)',name))fail('That name already exists.');
   run("INSERT INTO users(name,role,password,email) VALUES(?,'team','',?)",name,email);
  }
 },
 campaigns(data) {
  run('INSERT INTO campaigns(client,title,brief,daily_limit) VALUES(?,?,?,?)',field(data.client,'Client'),field(data.title,'Project'),field(data.brief,'Brief',3000),dailyLimit(data.limit));
 },
 limits(data) {
  const result=run('UPDATE campaigns SET daily_limit=? WHERE id=?',dailyLimit(data.limit),Number(data.campaign));
  if(!result.changes)fail('Project unavailable.',404);
 },
 tasks(data) {
  const member = get("SELECT id FROM users WHERE id=? AND role='team'",Number(data.member));
  if (!member || !get('SELECT id FROM campaigns WHERE id=?',Number(data.campaign))) fail('Choose a campaign and team member.');
  const platforms = [...new Set(Array.isArray(data.platforms) ? data.platforms : [data.portal])];
  if(!platforms.length || platforms.some(portal=>typeof portal!=='string'||!Object.hasOwn(portals,portal)))fail('Choose at least one platform.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.due) || !Number.isFinite(Date.parse(data.due)) || new Date(data.due).toISOString().slice(0,10)!==data.due) fail('Choose a valid due date.');
  const title=field(data.title,'Task instructions',1500);
  for(const portal of platforms)run('INSERT INTO tasks(campaign,member,title,portal,due) VALUES(?,?,?,?,?)',Number(data.campaign),member.id,title,portal,data.due);
 },
 submit(data,user) {
  const task = get('SELECT * FROM tasks WHERE id=? AND member=?',Number(data.task),user.id);
  if (!task) fail('Task unavailable.',404);
  if (!['Assigned','Changes requested'].includes(task.status)) fail('This task is not open for submissions.',409);
  const {daily_limit:limit}=get('SELECT daily_limit FROM campaigns WHERE id=?',task.campaign);
  if(limit!==null && projectUsage(task.campaign)>=limit)fail('This project has reached its daily submission limit. Try again tomorrow (India time).',409);
  const link = field(data.link,'Live URL',1800);
  const canonical = canonicalize(link,task.portal);
  const summary = '';
  run("INSERT INTO submissions(task,link,canonical,summary) VALUES(?,?,?,?)",task.id,link,canonical,summary);
  run("UPDATE tasks SET status='Submitted' WHERE id=?",task.id);
 },
 submitProject(data,user) {
  const task=get("SELECT id FROM tasks WHERE campaign=? AND member=? AND portal=? AND status IN ('Assigned','Changes requested') ORDER BY CASE status WHEN 'Changes requested' THEN 0 ELSE 1 END,due,id LIMIT 1",Number(data.project),user.id,field(data.portal,'Portal'));
  if(!task)fail('There is no open assignment for this portal in your project.',409);
  mutations.submit({task:task.id,link:data.link},user);
 },
 editLink(data,user) {
  const submission=get('SELECT s.id,s.status,t.portal FROM submissions s JOIN tasks t ON t.id=s.task WHERE s.id=? AND t.member=?',Number(data.submission),user.id);
  if(!submission)fail('Submission unavailable.',404);
  if(submission.status!=='Submitted')fail('Only links awaiting review can be edited.',409);
  const link=field(data.link,'Live URL',1800);
  run('UPDATE submissions SET link=?,canonical=? WHERE id=?',link,canonicalize(link,submission.portal),submission.id);
 },
 submitBatch(data,user) {
  if(!Array.isArray(data.rows)||!data.rows.length||data.rows.length>20)fail('Submit between 1 and 20 links.');
  for(const [index,row] of data.rows.entries()){
   if(!row || typeof row!=='object')fail('Invalid submission row.');
   try { mutations.submit(row,user); }
   catch(error){if(error.status)fail('Row '+(index+1)+': '+error.message,error.status);throw error;}
  }
 },
 review(data) {
  const submission = get("SELECT * FROM submissions WHERE id=? AND status='Submitted'",Number(data.submission));
  if (!submission) fail('This submission is no longer awaiting review.',409);
  if (!['Approved','Changes requested','Rejected'].includes(data.status)) fail('Choose a review decision.');
  const feedback = data.status === 'Approved' && !data.feedback?.trim() ? '' : field(data.feedback,'Feedback',1500);
  run('UPDATE submissions SET status=?,feedback=? WHERE id=?',data.status,feedback,submission.id);
  run('UPDATE tasks SET status=? WHERE id=?',data.status,submission.task);
 },
};
const files = {
 '/': ['index.html','text/html'], '/team': ['index.html','text/html'], '/admin': ['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css']
};
const server = createServer(async (req,res) => {
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com; frame-src https://*.firebaseapp.com https://accounts.google.com"+(firebase.authDomain && /^[a-z0-9.-]+$/i.test(firebase.authDomain) ? ' https://'+firebase.authDomain : '')+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
 try {
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method==='GET'&&path==='/api/firebase-config')return json(res,200,{firebase:configured?firebase:null,temporaryPreview});
  if (req.method === 'GET' && path === '/health') return json(res,200,{ok:true});
  if (req.method === 'GET' && Object.hasOwn(files,path)) {
   const [file,type] = files[path];
   res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});
   return res.end(readFileSync(new URL('../frontend/public/'+file,import.meta.url)));
  }
  const token=req.headers.cookie?.match(/(?:^|;\s*)pr_google_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? '';
  if(req.method==='POST'){
   if(req.headers.origin!==origin)fail('Use the dashboard origin.',403);
   if(path==='/api/login'){
    if(!configured)fail('Firebase Google sign-in is not configured.',503);
    const data=await body(req);
    if(!['admin','team'].includes(data.role))fail('Choose a portal.');
    const email=await googleEmail(field(data.idToken,'Firebase token',10000));
    let user=get('SELECT id,role FROM users WHERE email=?',email);
    if(data.role==='admin'&&admins.has(email)&&!user){
     run("INSERT INTO users(name,role,password,email) VALUES(?,'admin','',?)",email,email);
     user=get('SELECT id,role FROM users WHERE email=?',email);
    }
    if(data.role==='team' && admins.has(email))fail('This Google account has Admin access. Choose Admin login, or use a Google account granted Team access.',403);
    if(user?.role!==data.role || (user.role==='admin')!==admins.has(email)){
     fail(data.role==='team' ? 'Ask an admin to grant Team access to this Google account.' : 'This Google account is not on the Admin access list.',403);
    }
    const session=randomBytes(32).toString('hex');
    const now=Date.now();
    db.exec('BEGIN IMMEDIATE');
    try{
     run('DELETE FROM oauth_sessions WHERE expires<=? OR token=?',now,token);
     run('INSERT INTO oauth_sessions VALUES(?,?,?)',session,user.id,now+8*3600000);
     db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    res.setHeader('Set-Cookie','pr_google_session='+session+cookieFlags+'; Max-Age=28800');
    return json(res,200,{ok:true});
   }
  }
  const user=get('SELECT u.id,u.name,u.role,u.email FROM users u JOIN oauth_sessions s ON s.user=u.id WHERE s.token=? AND s.expires>?',token,Date.now());
  if(!user?.email || (user.role==='admin')!==admins.has(user.email))fail('Sign in to continue.',401);
  const admin = user.role === 'admin';
  if (req.method === 'GET' && path === '/api/state') {
   const scope = admin ? [] : [user.id];
   return json(res,200,{
    user, portals:Object.keys(portals),
    members:admin ? all("SELECT id,name,email FROM users WHERE role='team' ORDER BY name") : [],
    today:get("SELECT date('now','+330 minutes') AS today").today,
    campaigns:(admin ? all('SELECT * FROM campaigns ORDER BY demo DESC,id DESC') :
     all('SELECT c.* FROM campaigns c WHERE EXISTS(SELECT 1 FROM tasks t WHERE t.campaign=c.id AND t.member=?) ORDER BY c.id DESC',user.id)
    ).map(project=>({...project,used:projectUsage(project.id),...get("SELECT COUNT(*) AS total,COUNT(CASE WHEN status='Approved' THEN 1 END) AS approved FROM tasks WHERE campaign=?",project.id)})),
    tasks:all('SELECT t.*,c.client,c.title AS campaignTitle,c.brief,u.name FROM tasks t JOIN campaigns c ON t.campaign=c.id JOIN users u ON t.member=u.id '+(admin?'':'WHERE t.member=? ')+'ORDER BY t.id DESC',...scope),
    submissions:all('SELECT s.*, '+(admin?'EXISTS(SELECT 1 FROM submissions d WHERE d.canonical=s.canonical AND d.task<>s.task)':'0')+' AS duplicate FROM submissions s JOIN tasks t ON t.id=s.task '+(admin?'':'WHERE t.member=? ')+'ORDER BY s.id DESC',...scope)
   });
  }
  if (req.method === 'POST' && path === '/api/logout') {
   run('DELETE FROM oauth_sessions WHERE token=?',token);
   res.setHeader('Set-Cookie','pr_google_session='+cookieFlags+'; Max-Age=0');
   return json(res,200,{ok:true});
  }
  const action = path.slice(5);
  if (req.method !== 'POST' || !path.startsWith('/api/') || !Object.hasOwn(mutations,action)) fail('Page not found.',404);
  if (['submit','submitBatch','submitProject','editLink'].includes(action) === admin) fail('This action is unavailable for your role.',403);
  const data = await body(req);
  db.exec('BEGIN IMMEDIATE');
  try {
   const result = mutations[action](data,user);
   db.exec('COMMIT');
   return json(res,200,result ?? {ok:true});
  } catch (error) { db.exec('ROLLBACK'); throw error; }
 } catch (error) {
  if (!error.status) console.error(error);
  json(res,error.status ?? 500,{error:error.status ? error.message : 'Something went wrong. Try again.'});
 }
});

server.listen(port,hosted?'0.0.0.0':'127.0.0.1',() => console.log('Madds PR Studio: '+origin+'/'));
