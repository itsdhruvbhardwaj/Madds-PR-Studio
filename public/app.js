import {notificationDevice,syncNotificationDevice,mountMemberNotifications,mountAdminNotifications} from './notifications.js';
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
 navigator.serviceWorker.register('/service-worker.js').catch(() => {});
}
const themeToggle = document.querySelector('#theme-toggle');
function setTheme(theme) {
 document.documentElement.dataset.theme = theme;
 themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
 themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
 themeToggle.textContent = theme === 'dark' ? '☀' : '☾';
}
setTheme(document.documentElement.dataset.theme || 'light');
themeToggle.addEventListener('click', () => {
 const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
 try{localStorage.setItem('madds-pr-theme', theme);}catch{}
 setTheme(theme);
});const app = document.querySelector('#app');
const account = document.querySelector('#account');
const notice = document.querySelector('#notice');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
// Format calendar values as entered. Only UTC submission timestamps need a time-zone conversion.
function displayDate(value){
 return String(value??'').replace(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/,(_,year,month,day,time)=>
  day+'/'+month+'/'+year+(time?' '+time:'')
 ).replace(/^(\d{4})-(\d{2})$/,'$2/$1');
}
const options = (items, value, label) => items.map(item=>'<option value="'+escape(value(item))+'">'+escape(label(item))+'</option>').join('');
let state;
let selectedRole = location.pathname === '/admin' ? 'admin' : location.pathname === '/team' ? 'team' : null;
let tab = selectedRole === 'team' ? 'My Projects' : 'Overview';
let filter = 'All statuses';
let pending = false;
let projectId = '';
let historyPage=0;
let pendingNotification=new URLSearchParams(location.search).get('notification');
const openedTasks=new Set();
function setNotificationUnread(count){
 if(!state||state.user.role!=='team')return;
 state.notificationUnread=count;
 const badge=document.querySelector('[data-notification-count]');
 if(badge){badge.textContent=count>99?'99+':String(count);badge.hidden=!count;}
}
async function recordTaskOpen(type,id){
 if(!state||state.user.role!=='team')return;
 const key=state.user.id+'/'+type+'/'+id;
 if(openedTasks.has(key))return;
 openedTasks.add(key);
 try{const result=await sendRequest('notifications',{action:'open',type,task:Number(id)});setNotificationUnread(result.unread);}
 catch{openedTasks.delete(key);}
}
async function openNotification(id,fromPush=false){
 const item=await sendRequest('notifications',{action:'read',id});
 setNotificationUnread(item.unread);
 const type=item.post_task?'post':item.link_task?'link':null;
 if(!type){
  if(item.destination==='salary'){salaryMonth='';tab='Salary';render();return true;}
  if(item.destination==='home'){
   projectId='';tab='My Projects';render();return true;
  }
  if(item.destination==='submissions'){
   if(item.project&&!state.campaigns.some(project=>project.id===item.project)){
    state=await sendRequest('state');setWorkspaceTime(state);
   }
   projectId=state.campaigns.some(project=>project.id===item.project)?String(item.project):'';
   tab='Submissions';historyPage=0;render();return true;
  }
  if(item.destination==='task'){tab='Notifications';render();message('This task is no longer available.');return true;}
  if(fromPush){tab='Notifications';render();}
  return fromPush;
 }
 const taskId=item.post_task||item.link_task;
 const findTask=()=> (type==='post'?state.engagementTasks:state.tasks).find(task=>task.id===taskId);
 let task=findTask();
 if(!task){
  state=await sendRequest('state');setWorkspaceTime(state);task=findTask();
 }
 if(!task){tab='Notifications';render();message('This task is no longer available.');return true;}
 projectId=String(task.campaign);tab=task.urgent_deadline?'Urgent tasks':'Submissions';
 render();
 const card=app.querySelector('[data-'+type+'-task="'+taskId+'"]');
 if(card){card.open=true;card.scrollIntoView({block:'center'});await recordTaskOpen(type,taskId);}
 else message('This task is no longer open. Check your submission history.');
 return true;
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
 if(event.data?.type!=='madds-notification'||selectedRole!=='team')return;
 if(!state)pendingNotification=event.data.id;
 else openNotification(event.data.id,true).catch(error=>message(error.message));
});

// A modal covers existing dialogs too. Share it across overlapping foreground operations.
let loadingCount=0,loadingDialog;
function beginLoading(label='Loading…'){
 if(!loadingDialog){
  loadingDialog=document.createElement('dialog');
  loadingDialog.className='workspace-loading';
  loadingDialog.setAttribute('aria-label','Loading');
  loadingDialog.innerHTML='<div class="madds-loader" aria-hidden="true"><div class="madds-mark"></div><div class="madds-bar"><i></i></div></div>';
  loadingDialog.oncancel=event=>event.preventDefault();
  document.body.append(loadingDialog);
 }
 if(++loadingCount===1){
  loadingDialog.setAttribute('aria-label',label);
  loadingDialog.firstElementChild.classList.toggle('on-light',document.documentElement.dataset.theme!=='dark');
  loadingDialog.showModal();
 }
 return ()=>{if(--loadingCount===0)loadingDialog.close();};
}
async function withLoading(work,label){
 const finish=beginLoading(label);
 try{return await work();}finally{finish();}
}
async function screenshotPng(file){
 const url=URL.createObjectURL(file);
 let canvas;
 try{
  const image=new Image();
  image.src=url;
  try{await image.decode()}catch{throw new Error('This device cannot open this screenshot. Export it as PNG or JPG.')}
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h)throw new Error("Empty screenshot. Take a new screenshot.");
  if(w*h>40000000)throw new Error('Screenshot exceeds 40 megapixels. Crop to the username and full comment.');
  const scale=Math.min(1,Math.sqrt(4200000/(w*h)),6400/Math.max(w,h));
  if(scale<1&&Math.min(w,h)*scale<480)throw new Error('Crop this long screenshot around the username and full comment.');
  canvas=document.createElement('canvas');
  canvas.width=Math.floor(w*scale);
  canvas.height=Math.floor(h*scale);
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Cannot open this image. Try a cropped PNG or JPG.');
  context.imageSmoothingQuality='high';
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!png||png.size>15*1024*1024)throw new Error('Could not convert this screenshot to a PNG under 15 MB. Crop the image and retry.');
  return png;
 }finally{if(canvas)canvas.width=canvas.height=0;URL.revokeObjectURL(url);}
}

async function submitScreenshot(action,fields,button){
 try{return await request(action,fields)}
 catch(error){
  if(error.status!==422||!/^[a-f0-9]{48}$/.test(error.pngRetry||''))throw error;
  button.textContent='Retrying as PNG…';
  const png=await screenshotPng(fields.get('screenshotFile'));
  fields.set('screenshotFile',png,'proof.png');
  fields.set('pngRetry',error.pngRetry);
  return request(action,fields);
 }
}

function request(path,data,signal){
 const send=()=>sendRequest(path,data,signal);
 if(path==='revision'||path==='saveDraft')return send();
 return withLoading(send,['editEngagement','submitEngagement'].includes(path)?'Submitting proof…':undefined);
}
let lastInteraction=0;
for(const type of ['pointerdown','keydown','wheel','input']){
 document.addEventListener(type,event=>{
  if(event.isTrusted)lastInteraction=Date.now();
 },{capture:true,passive:true});
}
async function sendRequest(path, data, signal, portal=selectedRole) {
 const headers = {Accept:'application/json'};
 if(portal)headers['X-PR-Portal']=portal;
 if((path==='state'&&!state)||Date.now()-lastInteraction<60000)headers['X-PR-Activity']='1';
 const multipart=data instanceof FormData;
 const response = await fetch('/api/'+path, data === undefined ? {headers,signal} : {
  method:'POST', signal:path==='notifications'?signal:undefined, headers:multipart?headers:{...headers,'Content-Type':'application/json'}, body:multipart?data:JSON.stringify(data)
 });
 if(!response.headers.get('content-type')?.includes('application/json')){
  const reason=data===undefined?'The server is still starting.':'The server did not confirm this request. Check its status before trying again.';
  throw Object.assign(new Error(reason),{status:response.ok?503:response.status});
 }
 const payload = await response.json();
 if (!response.ok) throw Object.assign(new Error(payload.error),{status:response.status,pngRetry:payload.pngRetry});
 return payload;
}
const alertTimers=new WeakMap();
function flash(element,text){
 clearTimeout(alertTimers.get(element));
 element.textContent=text;
 if(text)alertTimers.set(element,setTimeout(()=>{element.textContent='';alertTimers.delete(element);},5000));
}
function message(text){flash(notice,text);}
function showSubmissionResult({proof,count=1,error}={}){
 const dialog=document.createElement('dialog');
 dialog.className='submission-result';
 if(error){dialog.classList.add('is-error');dialog.setAttribute('role','alertdialog');}
 dialog.setAttribute('aria-labelledby','submission-result-title');
 dialog.setAttribute('aria-describedby','submission-result-description');
 const title=error?'Submission issue':count>1?count+' links submitted successfully':'Task submitted successfully';
 const details=proof?[proof.title,proof.username].filter(Boolean).join(' · '):'';
 const assignedNote=proof?.assigned_comment&&proof.ai_scan?
  (proof.ai_scan==='comment_matched'?'Comment matched. Pending admin review.':
   proof.ai_scan==='comment_unverified'?'Comment matched. An admin will check the username.':
   'An admin will verify your assigned comment and username manually.'):'';
 const icon=error?'M28 16v15 M28 39v.2':'m16 28 8 8 16-16';
 dialog.innerHTML='<svg aria-hidden="true" width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="28" fill="currentColor" opacity=".14"/><path d="'+icon+'" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>'+
  '<h2 id="submission-result-title">'+title+'</h2>'+
  '<div id="submission-result-description">'+(details?'<strong>'+escape(details)+'</strong>':'')+
  '<p>'+(error?escape(error):assignedNote||(proof?.ai_scan&&proof.ai_scan!=='matched'?'Username unverified. An admin will check your screenshot.':'Pending admin review. You can track the status in Submission history.'))+'</p></div>'+
  '<button type="button" autofocus>'+(error?'Got it':'Done')+'</button>';
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 dialog.showModal();
}
function input(label,name,extra='') {
 return '<label>'+label+'<input name="'+name+'" '+extra+' required></label>';
}
// Browser date fields follow the device locale. Keep the native picker and ISO
// form value, but use the same day-first format for typing and reading.
function dateField(label,{name,type='date',value='',min='',max='',filter}){
 const format=type==='month'?'MM/YYYY':type==='date'?'DD/MM/YYYY':'DD/MM/YYYY HH:mm';
 const attributes=name?'name="'+name+'" required':filter?'data-review-filter="'+filter+'"':'data-salary-month';
 return '<div class="date-field"><label>'+label+
  '<input type="text" data-date-text inputmode="numeric" autocomplete="off" placeholder="'+format+'" maxlength="'+format.length+'" value="'+escape(displayDate(value))+'"'+(name?' required':'')+'></label>'+
  '<span class="date-picker"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/></svg>'+
  '<input type="'+type+'" '+attributes+' tabindex="-1" aria-label="Choose '+escape(label)+'" value="'+escape(value)+'" min="'+escape(min)+'" max="'+escape(max)+'"></span></div>';
}
function syncDateField(event){
 const field=event.target.closest('.date-field');
 if(!field)return;
 const text=field.querySelector('[data-date-text]');
 const picker=field.querySelector('.date-picker input');
 if(event.target===picker){
  text.value=displayDate(picker.value);
  text.setCustomValidity('');
  return;
 }
 if(event.target!==text)return;
 const format=text.placeholder;
 const digits=text.value.replace(/\D/g,'');
 const before=text.value.slice(0,text.selectionStart).replace(/\D/g,'').length;
 let value='',index=0,caret=0;
 for(const char of format){
  if(index>=digits.length)break;
  value+=/[DMYHm]/.test(char)?digits[index++]:char;
  if(index===before)caret=value.length;
 }
 text.value=value;
 text.setSelectionRange(caret,caret);
 const parts=value.split(/[\/ :]/);
 const type=picker.getAttribute('type');
 const iso=type==='month'?parts[1]+'-'+parts[0]:
  parts[2]+'-'+parts[1]+'-'+parts[0]+(type==='datetime-local'?'T'+parts[3]+':'+parts[4]:'');
 picker.value=value.length===format.length?iso:'';
 const invalid=value&&(displayDate(picker.value)!==value||(type==='month'&&!/^(0[1-9]|1[0-2])\//.test(value)));
 text.setCustomValidity(invalid?'Enter a valid '+(type==='month'?'month':'date')+' in '+format+' format.':'');
 if(event.type!=='change'||picker.name)return;
 if(!text.reportValidity()||!picker.reportValidity())return;
 picker.dispatchEvent(new Event('change',{bubbles:true}));
}
app.addEventListener('input',syncDateField);
app.addEventListener('change',syncDateField);
app.addEventListener('keydown',event=>{
 if(event.altKey&&event.key==='ArrowDown'&&event.target.matches('[data-date-text]')){
  const picker=event.target.closest('.date-field').querySelector('.date-picker input');
  if(picker.showPicker){event.preventDefault();picker.showPicker();}
 }
});
function textarea(label,name,max) {
 return '<label>'+label+'<textarea name="'+name+'" maxlength="'+max+'" required></textarea></label>';
}
function select(label,name,items){
 return '<label>'+label+'<select name="'+name+'" required><option value="">Choose '+label.toLowerCase()+'</option>'+items+'</select></label>';
}
function form(action, body, label) {
 return '<form data-action="'+action+'">'+body+'<button type="submit">'+label+'</button></form>';
}
function panel(title, body) { return '<section class="panel"><h2>'+title+'</h2>'+body+'</section>'; }
function empty(text){return '<p class="empty">'+text+'</p>'}
function statusKey(status){return status.toLowerCase().replaceAll(' ','-')}
function badge(status){const key=statusKey(status);return '<span class="badge status-badge status-'+key+' '+key+'">'+escape(status)+'</span>'}
function platformKey(platform){return ({'Instagram':'instagram','YouTube':'youtube','Reddit':'reddit','Quora':'quora','X / Twitter':'twitter','Medium':'medium','Pinterest':'pinterest','LinkedIn':'linkedin','Shiksha':'shiksha','CollegeDekho':'collegedekho','Careers360':'careers360','Bluesky':'bluesky','WordPress':'wordpress','Blogger':'blogger','Substack':'substack','Other':'other'})[platform]||'other'}
function platformChip(platform){return '<span class="platform-chip platform-'+platformKey(platform)+'">'+escape(platform)+'</span>'}
function socialLogo(platform){
 if(platform==='X / Twitter')return '<svg class="social-logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 3h5.5L21 21h-5.5zM21 3l-7.6 8.1M3 21l7.6-8.1"/></svg>';
 if(platform==='Instagram')return '<img class="social-logo" src="/instagram.png" alt="">';
 if(platform==='YouTube')return '<svg class="social-logo" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="1.5" y="4.5" width="21" height="15" rx="4" fill="currentColor"/><path d="m10 8 6 4-6 4z" fill="var(--social-play,#fff)"/></svg>';
 return '<svg class="social-logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M4 12h16M12 3c-3 3-3 15 0 18m0-18c3 3 3 15 0 18"/></svg>';
}
function landing() {
 const adminIcon='<path d="M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/>';
 const teamIcon='<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4v3h6V4M9 12h6m-6 4h6"/>';
 function portal(path,title,description,icon){
  return '<a class="panel portal-card" href="'+path+'"><span class="portal-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+icon+'</svg></span><h2>'+title+'</h2><p>'+description+'</p><span class="portal-action" aria-hidden="true">&rarr;</span></a>';
 }
 app.innerHTML='<section class="portal-home"><div class="portal-intro"><h1>Madds Socials</h1><p>Choose your workspace</p></div><div class="portal-grid">'+portal('/admin','Admin login','Manage campaigns, assign tasks, and review submissions.',adminIcon)+portal('/team','Team login','View assignments, submit links, and read feedback.',teamIcon)+'</div></section>';
}
function googleError(error) {
 const messages={
  'auth/unauthorized-domain':'Google sign-in is not enabled for '+location.hostname+'. Add this hostname in Firebase Authentication → Settings → Authorized domains.',
  'auth/operation-not-allowed':'Enable the Google provider in Firebase Authentication → Sign-in method.',
  'auth/popup-blocked':'Allow popups for this site or open the portal in Chrome or Edge and try again.',
  'auth/popup-closed-by-user':'The Google window closed before sign-in finished. Open this portal in Chrome or Edge, allow popups, and try again.',
  'auth/operation-not-supported-in-this-environment':'Open this portal in a regular browser to continue with Google.',
  'auth/web-storage-unsupported':'This browser is blocking storage that Google sign-in needs. Try Chrome or Edge.',
 };
 return messages[error.code] ?? error.message ?? 'Google sign-in could not finish.';
}
async function login(reason='') {
 forgetPortal();
 state=undefined;
 account.innerHTML='';
 const title=selectedRole==='admin'?'Admin login':'Team login';
 app.innerHTML='<section class="login panel"><a href="/?portals">Choose a portal</a><h1>'+title+'</h1><p>'+(reason||'Use the Google account that has access to this portal.')+'</p><button id="google-sign-in" disabled>Continue with Google</button><p id="login-status" role="status">Checking sign-in setup…</p></section>';
 const button=document.querySelector('#google-sign-in');
 const status=document.querySelector('#login-status');
 try {
  const {firebase}=await request('firebase-config');
  if(!firebase){status.textContent='Google sign-in is awaiting Firebase configuration.';return;}
  const [{initializeApp,getApps},{getAuth,GoogleAuthProvider,signInWithPopup,signOut}]=await withLoading(()=>Promise.all([
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'),
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js'),
  ]));
  const auth=getAuth(getApps()[0]??initializeApp(firebase));
  const provider=new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  status.textContent='';
  button.disabled=false;
  button.addEventListener('click',async ()=>{
   button.disabled=true;
   const finish=beginLoading('Signing in...');
   status.textContent='Waiting for Google sign-in…';
   try {
    const {user}=await signInWithPopup(auth,provider);
    status.textContent='Google account selected. Checking portal access…';
    try { await request('login',{role:selectedRole,idToken:await user.getIdToken()}); }
    finally { await signOut(auth).catch(()=>{}); }
    await load();
   } catch(error){
    status.textContent=googleError(error);
   } finally {finish();button.disabled=false;}
  });
 } catch(error){status.textContent='Google sign-in could not load. '+error.message;}
}
function history(task,admin){
 const submissions=state.submissions.filter(item=>item.task===task.id);
 return submissions.map(item=>{
  const link='<a target="_blank" rel="noopener noreferrer" href="'+escape(item.link)+'">Open submitted link</a>';
  const review=admin&&item.status==='Submitted' ? form('review','<input type="hidden" name="submission" value="'+item.id+'">'+select('Decision','status',options(['Approved','Changes requested','Rejected'],s=>s,s=>s))+'<label>Feedback<textarea name="feedback" maxlength="1500" placeholder="Required for changes or rejection"></textarea></label>','Save decision') : '';
  return '<div class="submission">'+badge(item.status)+' '+link+(item.duplicate?' <span class="warning">Duplicate link on another task</span>':'')+'<p>'+escape(item.summary)+'</p>'+(item.feedback?'<p><strong>Feedback</strong> '+escape(item.feedback)+'</p>':'')+review+'</div>';
 }).join('');
}
function taskCard(task,admin) {
 const submit=!admin&&['Assigned','Changes requested'].includes(task.status) ? form('submit','<input type="hidden" name="task" value="'+task.id+'">'+input('Live URL','link','type="url" maxlength="1800" placeholder="https://"'),'Submit link'):'';
 return '<article class="task platform-task platform-card-'+platformKey(task.portal)+' platform-'+platformKey(task.portal)+'"><div class="task-top"><span>'+escape(task.campaignTitle)+'</span>'+badge(task.status)+'</div><h3>'+escape(task.title)+'</h3><p>'+platformChip(task.portal)+' <span class="due-label">Due '+escape(displayDate(task.due))+'</span>'+(admin?' <span class="task-assignee">'+escape(task.name)+'</span>':'')+'</p><details><summary>Campaign brief</summary><p>'+escape(task.brief)+'</p></details>'+history(task,admin)+submit+'</article>';
}
// Retain submitted work in review filters after the assignment is deleted.
function reviewablePosts(projectId){
 const inProject=row=>!projectId||String(row.campaign)===String(projectId);
 const records=new Map(state.engagementTasks.filter(inProject).map(task=>[task.id,task]));
 for(const proof of state.engagementSubmissions){
  if(proof.task_deleted&&inProject(proof))records.set(proof.task,proof);
 }
 return [...records.values()];
}
function reviewedTaskTitle(row){
 return escape(row.title)+(row.task_deleted?' (deleted)':row.task_state&&row.task_state!=='Active'?' ('+escape(row.task_state)+')':'');
}
function taskTitleLink(row){
 const label=reviewedTaskTitle(row);
 if(!/^https?:\/\//i.test(row.target_url||''))return label;
 return '<a class="assignment-post" href="'+escape(row.target_url)+'" target="_blank" rel="noopener noreferrer" title="Open original post in a new tab">'+label+'<span aria-hidden="true"> &#8599;</span></a>';
}
function monthLabel(){
 return displayDate(state.today.slice(0,7));
}
function postProofs(project,member=null){
 return state.engagementSubmissions.filter(proof=>proof.campaign===project.id&&(member==null||String(proof.member)===String(member)));
}
function engagementProjectProgress(project,member=null){
 const tasks=(state.engagementTasks||[]).filter(task=>task.campaign===project.id&&(member==null||String(task.member)===String(member)));
 const submissions=postProofs(project,member);
 const approvedTasks=new Set(submissions.filter(item=>!item.task_deleted&&item.status==='Approved').map(item=>item.task));
 const approvedProofs=submissions.filter(item=>item.status==='Approved').length;
 const percent=tasks.length?Math.round(100*approvedTasks.size/tasks.length):0;
 const platforms=[...new Set([...tasks.map(task=>task.portal),...(member==null?Object.keys(project.portalLimits||{}):[])])].sort();
 const tiles=platforms.map(portal=>{
  const assigned=tasks.filter(task=>task.portal===portal),taskIds=new Set(assigned.map(task=>task.id));
  const proofRows=submissions.filter(item=>taskIds.has(item.task));
  const done=new Set(proofRows.filter(item=>item.status==='Approved').map(item=>item.task)).size;
  const submitted=new Set(proofRows.map(item=>item.task)).size;
  const ratio=assigned.length?Math.round(100*done/assigned.length):0;
  return '<div class="platform-tile platform-'+platformKey(portal)+'"><strong>'+platformChip(portal)+'</strong><span>'+ratio+'%</span><div><b>'+done+'</b> / '+assigned.length+' posts approved <small>'+proofRows.length+' proof submissions</small></div><progress aria-label="'+escape(portal)+' task progress" value="'+ratio+'" max="100"></progress></div>';
 }).join('');
 return '<section class="engagement-progress"><div class="engagement-progress-summary"><div><span>Assigned post tasks</span><strong>'+tasks.length+'</strong></div><div><span>Submitted proofs</span><strong>'+submissions.length+'</strong></div><div><span>Approved proofs</span><strong>'+approvedProofs+'</strong></div><div><span>Approved task progress</span><strong>'+percent+'%</strong></div></div>'+(tiles?'<div class="platform-grid">'+tiles+'</div>':empty('No post tasks have been assigned yet.'))+'<small class="task-progress-note">Counts are for this project'+(member==null?' and all assigned members.':'.')+' Repeat submissions are included in proof totals.</small></section>';
}
function memberProgress(project,selected=''){
 if(project.taskBased){
  const ids=[...new Set([...(project.roster||[]),...reviewablePosts(project.id).map(task=>task.member)])];
  const rows=ids.map(id=>{
   if(selected&&String(id)!==selected)return '';
   const member=state.members.find(person=>String(person.id)===String(id));
   const tasks=(state.engagementTasks||[]).filter(task=>task.campaign===project.id&&String(task.member)===String(id));
   const proofs=postProofs(project,id);
   const approved=proofs.filter(item=>item.status==='Approved').length;
   const breakdown=[...new Set([...tasks,...proofs].map(task=>task.portal))].map(portal=>escape(portal)+': '+projectApproved(project,id,portal)).join('<br>');
   return '<tr><th scope="row">'+escape(member?.name||'Team member')+'</th><td>'+tasks.length+'</td><td>'+new Set(proofs.filter(item=>!item.task_deleted).map(item=>item.task)).size+'</td><td>'+proofs.length+'</td><td>'+approved+'</td><td><details><summary>By platform</summary>'+breakdown+'</details></td></tr>';
  }).join('');
  return '<div class="table-scroll"><table class="workspace-table task-progress-table"><thead><tr><th>Member</th><th>Assigned posts</th><th>Posts submitted</th><th>Total proof submissions</th><th>Approved proofs</th><th>Platform progress</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
 }
 const month=state.today.slice(0,7);
 const tasks=state.tasks.filter(t=>!t.urgent_deadline && t.campaign===project.id && (project.duration_target!=null||t.due.startsWith(month)));
 const ids=[...new Set([...(project.roster||[]),...tasks.filter(t=>t.status==='Approved').map(t=>t.member)])];
 const rows=ids.map((id,index)=>{
  if(selected && String(id)!==selected)return '';
  const member=state.members.find(m=>m.id===id);
  const assigned=tasks.filter(t=>t.member===id);
  const target=!(project.roster||[]).includes(id)?assigned.filter(t=>t.status==='Approved').length:project.memberPlans?.[id]?.target??(project.monthlyTarget==null?assigned.length:Math.floor(project.monthlyTarget/project.roster.length)+Number(index<project.monthlyTarget%project.roster.length));
  const approved=assigned.filter(t=>t.status==='Approved').length;
  const allow=project.memberPlans?.[id]?.platforms??Object.keys(project.portalLimits);
  const limits=Object.fromEntries(Object.entries(project.portalLimits).filter(([name])=>allow.includes(name)&&(project.roster||[]).includes(id)));
  const breakdown=Object.keys(project.portalLimits).map(portal=>escape(portal)+': '+projectApproved(project,id,portal)).join('<br>');
  return '<tr><th scope="row">'+escape(member?.name)+(project.roster.includes(id)?'':' (former member)')+'</th><td>'+approved+'</td><td>'+target+'</td><td>'+(target?Math.round(100*approved/target)+'%' :'&mdash;')+'</td><td><details><summary>By platform</summary>'+breakdown+'</details></td></tr>';
 }).join('');
 return '<div class="table-scroll"><table class="workspace-table"><thead><tr><th>Member</th><th>Approved</th><th>Target</th><th>Progress</th><th>Platforms</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function projectTeam(project){
 const members=state.members.filter(m=>project.roster.includes(m.id));
 const selector='<label>Filter by member<select data-member-filter="'+project.id+'"><option value="">All project members</option>'+options(members,m=>m.id,m=>m.name+' ('+(m.email||'ID '+m.id)+')')+'</select></label>';
 return '<section class="project-team">'+((members.length||state.tasks.some(t=>t.campaign===project.id&&t.status==='Approved')||reviewablePosts(project.id).length)?'<details class="member-progress"><summary>Member progress <span>('+members.length+')</span></summary>'+selector+'<div data-member-results>'+memberProgress(project)+'</div></details>':empty('No members assigned to this project.'))+'</section>';
}
let activeHelp;
function closeLimitHelp(){
 if(!activeHelp)return;
 const {button,tip}=activeHelp;
 activeHelp=null;
 button.setAttribute('aria-expanded','false');
 if(tip.hidePopover)tip.hidePopover();
 else tip.style.display='none';
}
function openLimitHelp(button,pinned=false){
 if(activeHelp?.button===button){
  if(pinned)activeHelp.pinned=true;
  return;
 }
 closeLimitHelp();
 const tip=button.nextElementSibling;
 if(tip.showPopover)tip.showPopover();
 else tip.style.display='block';
 activeHelp={button,tip,pinned};
 button.setAttribute('aria-expanded','true');
 const rect=button.getBoundingClientRect();
 tip.style.left=Math.max(10,Math.min(innerWidth-tip.offsetWidth-10,rect.left+rect.width/2-tip.offsetWidth/2))+'px';
 tip.style.top=(rect.bottom+tip.offsetHeight+12>innerHeight?rect.top-tip.offsetHeight-5:rect.bottom+5)+'px';
}
document.addEventListener('pointerover',event=>{
 if(event.pointerType==='mouse'&&event.target.matches('.limit-info'))openLimitHelp(event.target);
});
document.addEventListener('pointerout',event=>{
 if(event.target===activeHelp?.button&&!activeHelp.pinned&&event.pointerType==='mouse')closeLimitHelp();
});
document.addEventListener('focusin',event=>{
 if(event.target.matches('.limit-info:focus-visible'))openLimitHelp(event.target);
});
document.addEventListener('focusout',event=>{
 if(event.target===activeHelp?.button)closeLimitHelp();
});
document.addEventListener('click',event=>{
 if(!event.target.matches('.limit-info')||(activeHelp?.button===event.target&&activeHelp.pinned))closeLimitHelp();
 else openLimitHelp(event.target,true);
},true);
document.addEventListener('keydown',event=>{
 if(activeHelp&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closeLimitHelp()}
},true);
document.addEventListener('scroll',closeLimitHelp,true);
window.addEventListener('resize',closeLimitHelp);

let limitFieldId=0;
function limitInput(name,title,hint,attributes,hidden=false){
 const id='task-limit-'+(++limitFieldId);
 return '<div class="limit-field"'+(hidden?' style="display:none"':'')+'>'+
  '<div class="limit-heading"><label for="'+id+'">'+title+'</label>'+
  '<button type="button" class="secondary limit-info"'+(name==='submissionLimit'?' hidden':'')+' aria-label="About '+title+'" aria-describedby="'+id+'-tip" aria-expanded="false">'+
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="8.5"/><path d="M10 9.4v4.4"/><circle cx="10" cy="6.2" r="1.1" fill="currentColor" stroke="none"/></svg></button>'+
  '<span id="'+id+'-tip" class="limit-tip" role="tooltip" popover="manual">'+hint+'</span></div>'+
  '<input id="'+id+'" name="'+name+'" '+attributes+' required></div>';
}
function submissionLimitInput(attributes){
 return limitInput('submissionLimit','Submissions per member','The fewest Instagram accounts each member needs to complete the task. They can use more IDs if they prefer.',attributes);
}
function commentLimitInput(task){
 const enabled=task?.portal==='Instagram';
 return limitInput('commentsPerId','Max comments per ID','The most comments a member can submit from one Instagram account for this task.',
  'type="number" min="1" max="1000000" value="'+(enabled?task.comments_per_id:1)+'"'+(enabled?'':' disabled'),!enabled)+
  '<output class="limit-total" data-limit-total hidden></output>';
}
function proofSelector(){
 return '<label>Required proof<select name="submissionMode" required><option value="screenshot">Screenshot</option><option value="link_only">Link only</option><option value="both">Link and screenshot</option></select></label>';
}
function syncVoting(form){
 const fields=form.elements;
 const voting=fields.taskType.value==='voting';
 if(voting){
  fields.portal.value='Instagram';
  fields.submissionMode.value='screenshot';
 }
 fields.portal.disabled=voting||fields.portal.hasAttribute('data-platform-locked');
 syncProofSelector(fields);
 fields.taskPay.disabled=fields.submissionLimit.disabled=voting;
 if(voting)fields.commentsPerId.disabled=true;
 fields.portal.closest('.task-field-pair').hidden=voting;
 fields.taskPay.closest('.task-field-pair').hidden=voting;
 fields.commentsPerId.closest('.limit-field').hidden=voting;
 form.querySelector('[data-vote-note]').hidden=!voting;
 form.querySelector('[data-limit-total]').hidden=true;
 syncMemberSelection(form);
}
function syncProofSelector(fields){
 if(!fields?.submissionMode)return;
 const instagram=fields.portal.value==='Instagram';
 if(fields.submissionLimit){
  const field=fields.submissionLimit;
  const heading=field.previousElementSibling;
  const show=instagram&&!field.hasAttribute('data-legacy');
  const title=show?'Minimum IDs':'Submissions per member';
  heading.querySelector('label').textContent=title;
  const help=heading.querySelector('button');
  help.hidden=!show;
  help.setAttribute('aria-label','About '+title);
 }
 if(fields.commentsPerId){
  fields.commentsPerId.disabled=!instagram;
  fields.commentsPerId.closest('.limit-field').style.display=instagram?'':'none';
 }
 fields.submissionMode.querySelector('[value="both"]').disabled=instagram;
 if(instagram&&fields.submissionMode.value==='both')fields.submissionMode.value='screenshot';
 fields.submissionMode.disabled=fields.portal.disabled;
}
function taskInstructionsField(task){
 return '<label>Task instructions (optional)<textarea name="instructions" rows="3" maxlength="1500" placeholder="Describe what members should do and what to include in their proof.">'+escape(task?.instructions)+'</textarea></label>';
}
const indiaClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function indiaTimestamp(value){
 return indiaClock.format(new Date(value))+' IST';
}
function taskExpiry(task){
 if(task.expires_at)return indiaTimestamp(task.expires_at);
 if(task.urgent_deadline)return displayDate(task.urgent_deadline)+' IST';
 return displayDate(task.end_date||task.due);
}
function expiryFields(dates,task){
 const keep=task?.expires_at;
 return '<div class="expiry-fields"><label>Task expiry<select name="expiryMode">'+
  (keep?'<option value="keep">Keep '+escape(taskExpiry(task))+'</option>':'')+
  '<option value="date">Set dates</option><option value="hours">After a number of hours</option></select></label>'+
  '<fieldset data-expiry-mode="date" '+(keep?'hidden disabled':'')+'>'+dates+'</fieldset>'+
  '<fieldset data-expiry-mode="hours" hidden disabled><label>Expires after (hours)<input type="number" name="expiryHours" min="1" step="1" required placeholder="e.g. 25">'+
  '<small>Starts when you save. The deadline must fall within the project dates.</small></label></fieldset></div>';
}
function changeExpiryMode(select){
 for(const fields of select.closest('.expiry-fields').querySelectorAll('[data-expiry-mode]')){
  fields.hidden=fields.disabled=fields.dataset.expiryMode!==select.value;
 }
}
function urgentTaskForm(project){
 const base='<input type="hidden" name="campaign" value="'+project.id+'">';
 const deadline=expiryFields(dateField('Deadline (India time)',{name:'deadline',type:'datetime-local'}))+taskRecipients(project);
 const link=base+'<input type="hidden" name="kind" value="link">'+textarea('Client instructions','title',1500)+select('Platform','portal',options(state.portals,p=>p,p=>p))+deadline;
 const post=base+'<input type="hidden" name="kind" value="post">'+input('Task name','title','maxlength="160"')+taskInstructionsField()+select('Platform','portal',options(state.portals,p=>p,p=>p))+input('Target post URL','targetUrl','type="url" maxlength="1800" placeholder="https://" required')+proofSelector()+'<label '+(state.user?.tabs&&!state.user.tabs.includes('Finance')?'hidden':'')+'>Task pay per approved proof (Rs)<input name="taskPay" type="number" min="0.01" max="100000" step="0.01" placeholder="Default Rs 2.50"></label>'+submissionLimitInput('type="number" min="1" max="1000000" value="1"')+commentLimitInput()+deadline+assignmentSummary(project)+commentEditor();
 return '<details class="urgent-create"><summary>Add urgent task</summary><div class="urgent-task-choices"><section><h3>Link request</h3>'+form('urgentTask',link,'Assign link request')+'</section><section><h3>Post proof request</h3>'+form('urgentTask',post,'Assign post request')+'</section></div></details>';
}
function engagementMode(task){
 if(task.format)return task.format;
 if(task.submission_mode==='link_only')return 'link_only';
 return task.portal==='Instagram'||task.submission_mode==='screenshot'?'screenshot':'both';
}
function commentName(proof){
 return proof.username?'<span class="proof-username">'+escape(proof.username)+'</span>':'';
}
function extractedComment(proof){
 if(proof.task_key?.startsWith('vote-')&&state.user.role==='admin'){
  const count=/^vote_count:(\d+)$/.exec(proof.ai_scan)?.[1];
  return '<small>'+(count?'AI estimate · '+count+' visible for this ID':'Count unavailable')+' · Verify screenshot</small>';
 }
 const labels={pending:'AI scan pending',not_found:'AI did not find the selected username',uncertain:'AI could not confirm the comment',unavailable:'AI scan unavailable'};
 const note=state.user.role==='admin'&&labels[proof.ai_scan]&&proof.status==='Submitted'
  ?'<div class="scan-note">'+labels[proof.ai_scan]+'. Check the screenshot before approving.</div>':'';
 const expected=proof.assigned_comment;
 const comparison=proof.ai_scan==='comment_matched'?'<span class="scan-match">✓ Comment matched</span>':
  proof.ai_scan==='comment_unverified'?'<span class="scan-caution">Comment matched · Username unverified</span>':
  expected&&proof.comment_text?(commentKey(expected)===commentKey(proof.comment_text)?'Matched':'Mismatch · Check proof'):
  expected&&proof.ai_scan?'<span class="scan-caution">Manual verification required</span>':'';
 const assigned=expected?'<div class="proof-text"><strong>Assigned comment</strong><span>'+escape(expected)+'</span><small>'+comparison+'</small></div>':'';
 return assigned+note+(proof.comment_text?'<div class="proof-text"><strong>'+(proof.ai_scan?'AI transcription':'Comment from screenshot')+'</strong><span>'+escape(proof.comment_text)+'</span></div>':'');
}
function commentSlots(task,proofs){
 const statuses=new Map();
 for(const p of proofs){
  if(p.task===task.id&&p.assigned_comment&&(!statuses.has(p.assigned_comment)||p.status!=='Rejected'))
   statuses.set(p.assigned_comment,p.status);
 }
 return JSON.parse(task.assigned_comments).map(line=>({line,status:statuses.get(line)||'Pending'}));
}
function copyableComment(line){
 return `<div class="comment-copy"><span>${escape(line)}</span><button type="button" class="secondary" data-copy-comment>Copy</button></div>`;
}
app.addEventListener('click',async event=>{
 const button=event.target.closest('[data-copy-comment]');
 if(!button)return;
 const text=button.previousElementSibling;
 try{
  await navigator.clipboard.writeText(text.textContent);
  button.textContent='Copied ✓';
  setTimeout(()=>button.textContent='Copy',1600);
 }catch{
  window.getSelection()?.selectAllChildren(text);
  message('Comment selected. Use your device’s Copy option.');
 }
});
function memberComments(task,proofs,canSubmit){
 const slots=commentSlots(task,proofs);
 const rows=slots.map(({line,status},i)=>{
  const available=canSubmit&&['Pending','Rejected'].includes(status);
  const collapsed=status==='Submitted'||status==='Approved';
  return `<details class="comment-slot" ${collapsed?'':'open'}><summary><strong>Comment ${i+1} · ${escape(status)}</strong></summary>
   ${copyableComment(line)}
   ${available?`<details class="proof-entry"><summary><span>Submit proof</span><span>Close form</span></summary>${engagementEntry(task,null,line)}</details>`:''}</details>`;
 }).join('');
 return `<section class="proof-submit"><h4>Your assigned comments (${slots.length})</h4>${rows}</section>`;
}
function commentTracking(group){
 const rows=group.tasks.flatMap(t=>commentSlots(t,group.proofs).map(s=>({...s,name:t.name})));
 const left=rows.filter(r=>['Pending','Rejected'].includes(r.status)).length;
 return `<details class="comment-tracker"><summary>Comments · ${left} of ${rows.length} unfilled</summary>
  <input type="search" placeholder="Member or comment" aria-label="Find assigned comment">
  <select aria-label="Comment status"><option value="">All statuses</option>${['Pending','Submitted','Changes requested','Approved','Rejected'].map(s=>`<option>${s}</option>`).join('')}</select>
  <div class="slot-list">${rows.map(r=>`<div data-slot-status="${escape(r.status)}"><strong>${escape(r.name)} · ${escape(r.status)}</strong><p>${escape(r.line)}</p></div>`).join('')}</div></details>`;
}
app.addEventListener('input',event=>{
 const tracker=event.target.closest('.comment-tracker');
 if(!tracker)return;
 const query=tracker.querySelector('input').value.trim().toLowerCase(),status=tracker.querySelector('select').value;
 for(const row of tracker.querySelectorAll('[data-slot-status]'))
  row.hidden=!!(status&&status!==row.dataset.slotStatus)||!row.textContent.toLowerCase().includes(query);
});

function engagementEntry(task,prior=null,assigned=''){
 const limit=task.portal==='Instagram'?task.comments_per_id:Infinity;
 const needsAccount=task.portal==='Instagram'||engagementMode(task)!=='link_only';
 const key=name=>name.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g,'').trim().replace(/^@+/,'').trim().toLowerCase();
 const own=task.username_limit?state.engagementSubmissions.filter(p=>p.task===task.id&&p.status!=='Rejected'&&p.username):[];
 const accounts=needsAccount?state.commentAccounts.filter(account=>{
  if(account.platform!==task.portal)return false;
  if(!task.username_limit)return true;
  const handle=key(account.username);
  return !account.usage[task.task_key]||own.some(p=>key(p.username)===handle);
 }):[];
 const used=account=>account.usage[task.task_key]||0;
 const exhausted=accounts.filter(account=>used(account)>=limit);
 let fields='';
 if(!task.task_key?.startsWith('vote-')&&prior?.username&&['Submitted','Changes requested'].includes(prior.status)&&task.portal==='Instagram'){
  const options=accounts.filter(a=>key(a.username)!==key(prior.username)).map(a=>
   '<option value="'+escape(a.username)+'" '+(used(a)>=limit?'disabled':'')+'>'+escape(a.username)+' ('+used(a)+'/'+limit+' used)</option>').join('');
  fields='<label>Instagram account<select required name="username" data-original-account="'+escape(prior.username)+'"><option selected value="'+escape(prior.username)+'">'+escape(prior.username)+' (current)</option>'+options+'</select></label>'+(engagementMode(task)==='link_only'?'':'<small>Changing accounts requires a new screenshot.</small>');
 }else if(needsAccount&&prior?.username){
  fields='<div class="comment-account">Commented as <strong>'+escape(prior.username)+'</strong></div>';
 }else if(needsAccount){
  const choices=accounts.map(account=>{
   if(task.portal!=='Instagram')return '<option value="'+escape(account.username)+'">'+escape(account.username)+'</option>';
   const count=used(account);
   if(task.task_key?.startsWith('vote-'))return '<option value="'+escape(account.username)+'" '+(count?'disabled':'')+'>'+escape(account.username)+(count?' (proof submitted)':'')+'</option>';
   return '<option value="'+escape(account.username)+'" '+(count>=limit?'disabled':'')+'>'+escape(account.username)+' ('+count+'/'+limit+' used)</option>';
  }).join('');
  const picker=choices?select(task.task_key?.startsWith('vote-')?'Instagram ID':'Comment from account','username',choices).replace('Choose comment from account','Choose username'):'';
  if(exhausted.length===accounts.length){
   const help='Add '+(accounts.length?'another username':'a username')+' for '+escape(task.portal)+' in your profile to submit proof.';
   return '<div class="comment-unavailable">'+picker+'<p>'+help+'</p><button type="button" class="secondary" data-tab="Profile">Open profile</button></div>';
  }
  fields=picker;
 }
 const mode=engagementMode(task);
 if(mode!=='screenshot')fields+=input('Comment link','link','type="url" maxlength="1800" placeholder="https://" value="'+escape(prior?.link||prior?.evidence||'')+'"');
 const keepImage=prior&&['both','screenshot'].includes(prior.format)&&prior.status!=='Rejected';
 if(mode!=='link_only')fields+='<label class="comment-image">Screenshot proof<span class="proof-upload">'+proofIcon('upload')+
  '<span><strong>Upload screenshot</strong><small>PNG, JPG, WebP or supported HEIC &middot; Max 15 MB · 40 MP</small></span>'+
  '<input type="file" name="screenshotFile" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp" '+(keepImage?'':'required data-new-proof')+'></span></label>'+
  '<small class="proof-note">'+proofIcon('info')+(keepImage?'Leave blank to keep the current proof with the same account.':task.task_key?.startsWith('vote-')?'Show your Instagram ID and all eligible comments together in one readable screenshot.':assigned?'Show the full assigned comment and your Instagram username.':'Show your username and full comment. '+(task.portal==='Instagram'?'An admin will review the screenshot if the username cannot be verified.':'An admin will check the screenshot.'))+'</small>';
 if(assigned)fields='<input type="hidden" name="assignedComment" value="'+escape(assigned)+'">'+fields;
 if(prior?.assigned_comment)fields='<div class="comment-slot">'+copyableComment(prior.assigned_comment)+'</div>'+fields;
 const id=prior?'name="submission" value="'+prior.id+'"':'name="task" value="'+task.id+'"';
 return form(prior?'editEngagement':'submitEngagement','<input type="hidden" '+id+'>'+fields,prior?'Save and resubmit':'Submit proof');
}
let clockOffset=0,expiryTimer;
function setWorkspaceTime(snapshot){
 clockOffset=snapshot.serverTime?snapshot.serverTime-Date.now():0;
}
function taskEnd(task){
 if(task.expires_at)return Date.parse(task.expires_at);
 if(task.urgent_deadline)return Date.parse(task.urgent_deadline+':00+05:30');
 if(!task.end_date&&task.due)return Date.parse(task.due+'T00:00:00+05:30')+86400000;
 return task.end_date?Date.parse(task.end_date+'T00:00:00+05:30')+86400000:Infinity;
}
function taskWindowOpen(task,project){
 if(task.task_state&&task.task_state!=='Active')return false;
 const now=Date.now()+clockOffset;
 const today=new Date(now+330*60000).toISOString().slice(0,10);
 return (!project.start_date||today>=project.start_date)&&(!project.end_date||today<=project.end_date)&&(!task.start_date||today>=task.start_date)&&now<taskEnd(task);
}
function correctionOpen(proof){
 return proof?.status==='Changes requested'&&Number(proof.correction_until)>Date.now()+clockOffset;
}
function taskVisible(task,project){
 return !project.stopped&&(!task.task_state||task.task_state==='Active')&&
  (taskWindowOpen(task,project)||Number(task.correction_until)>Date.now()+clockOffset);
}
function taskCardEnd(task,project){
 const projectEnd=project.end_date?Date.parse(project.end_date+'T00:00:00+05:30')+86400000:Infinity;
 return Math.max(Math.min(taskEnd(task),projectEnd),Number(task.correction_until)||0);
}
// Remove expired cards even when the user has a form open and polling is paused.
// Keep other in-progress proof files and drafts intact.
function scheduleExpiry(){
 clearTimeout(expiryTimer);
 const admin=state?.user.role==='admin';
 if(admin?!['Projects','Tasks','Submissions'].includes(tab):state?.user.role!=='team'||!['My Projects','Submissions','Urgent tasks'].includes(tab))return;
 const now=Date.now()+clockOffset;
 let next=Infinity;
 for(const task of [...state.engagementTasks,...state.tasks]){
  const end=taskEnd(task);
  if(end>now&&end<next)next=end;
  const correctionEnd=Number(task.correction_until);
  if(correctionEnd>now&&correctionEnd<next)next=correctionEnd;
 }
 for(const project of state.campaigns){
  const end=project.end_date?Date.parse(project.end_date+'T00:00:00+05:30')+86400000:Infinity;
  if(end>now&&end<next)next=end;
 }
 if(!Number.isFinite(next))return;
 expiryTimer=setTimeout(admin?refreshTaskCategories:expireCards,Math.min(next-now+25,2147483647));
}
function refreshTaskCategories(){
 if(state?.user.role!=='admin'||!['Projects','Tasks','Submissions'].includes(tab))return;
 if(pending||app.querySelector('dialog[open]')||(tab==='Submissions'&&editingWorkspace())){
  expiryTimer=setTimeout(refreshTaskCategories,5000);
  return;
 }
 if(tab==='Submissions')render();
 else for(const section of app.querySelectorAll('.project-post-tasks')){
  const project=state.campaigns.find(row=>String(row.id)===section.closest('[data-project-id]')?.dataset.projectId);
  if(!project)continue;
  const completedOpen=section.querySelector('[data-task-category="completed"]')?.open;
  const template=document.createElement('template');
  template.innerHTML=projectPostTasks(project);
  const replacement=template.content.firstElementChild;
  if(replacement){
   replacement.querySelector('[data-task-category="completed"]').open=Boolean(completedOpen);
   section.closest('[data-project-id]').querySelector('.campaign-stats').innerHTML=campaignStats(project);
   section.replaceWith(replacement);
  }
 }
 scheduleExpiry();
}
function expireCards(){
 if(state?.user.role!=='team')return;
 if(tab==='My Projects'){render();return;}
 const now=Date.now()+clockOffset;
 let removed=false;
 for(const card of app.querySelectorAll('[data-task-end]')){
  if(Number(card.dataset.taskEnd)<=now){card.remove();removed=true;}
 }
 if(removed&&!editingWorkspace())render();
 else scheduleExpiry();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)expireCards();});
function proofIcon(name){
 const paths={
  bulb:'M9 18h6m-5 3h4M9 15a7 7 0 1 1 6 0v1H9z',
  check:'M5 12l5 5L20 7',
  send:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  history:'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  down:'m6 9 6 6 6-6',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  upload:'M7 18H5a4 4 0 0 1-1-7.9A7 7 0 0 1 17.8 9 4.6 4.6 0 0 1 19 18h-2M12 21V10m-4 4 4-4 4 4',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5',
  wallet:'M3 7l14-4 1 4M3 7h17v13H3zM20 11h-6v5h6',
  calendar:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1',
  open:'M14 3h7v7m0-7L10 14m0-9H4v15h15v-6'
 };
 return '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
function proofDate(value,time=false){
 return new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',
  ...(time?{hour:'numeric',minute:'2-digit',hour12:true}:{year:'numeric'})}).replace(/am|pm/g,m=>m.toUpperCase());
}
function deleteProofForm(item,label='Delete submission'){
 if(item.task_key?.startsWith('vote-'))return '';
 if(item.status==='Approved')return '';
 return form('deleteEngagement','<input type="hidden" name="submission" value="'+item.id+'"><input type="hidden" name="proofHash" value="'+escape(item.evidence_hash)+'">',label);
}
function taskProofHistory(task,submissions,project){
 const canEdit=!project.stopped&&taskWindowOpen(task,project);
 const approved=submissions.filter(item=>item.status==='Approved').length;
 const headings=['Submission','Account','Comment','Proof','Status & feedback','Actions'];
 const rows=submissions.map(item=>{
  const mode=engagementMode(item);
  const link=['link','both'].includes(mode)&&item.evidence?'<a target="_blank" rel="noopener noreferrer" href="'+escape(item.evidence)+'">Open link</a>':'';
  const image=['screenshot','both'].includes(mode)?'<a href="/api/engagement-evidence?id='+item.id+'&amp;portal=team" data-view-screenshot>Screenshot</a>':'';
  const editable=!project.stopped&&(canEdit||correctionOpen(item))&&['Submitted','Changes requested'].includes(item.status);
  const editor='proof-editor-'+item.id;
  const edit=editable?'<button type="button" aria-expanded="false" aria-controls="'+editor+'" data-edit-proof>Edit</button>':'';
  const comment=item.comment_text?'<small>'+(item.ai_scan?'AI transcription':'Transcription')+'</small>'+escape(item.comment_text):'&mdash;';
  const cells=[
   '<strong>#'+item.id+'</strong><small>'+escape(indiaTimestamp(item.created.replace(' ','T')+'Z'))+'</small>',
   item.username?'<strong>'+escape(item.username)+'</strong>':'&mdash;',
   comment,
   image+link+(item.duplicate?'<small class="warning">Possible duplicate</small>':''),
   badge(item.status)+(item.voting_paise?' · '+salaryMoney(item.voting_paise/100):'')+(item.feedback?'<small>'+escape(item.feedback)+'</small>':'')+
    (correctionOpen(item)?'<small>Correct by '+escape(proofDate(Number(item.correction_until),true))+' IST</small>':''),
   edit||item.status!=='Approved'?'<div class="proof-actions">'+edit+deleteProofForm(item,'Delete')+'</div>':'&mdash;'
  ];
  const row='<tr>'+cells.map((value,i)=>'<td data-label="'+headings[i]+'"><div>'+value+'</div></td>').join('')+'</tr>';
  return row+(editable?'<tr hidden class="proof-editor" id="'+editor+'"><td colspan="6">'+engagementEntry(task,item)+'</td></tr>':'');
 }).join('');
 return '<details class="submission-history" '+(submissions.some(correctionOpen)?'open':'')+'><summary>'+proofIcon('history')+'<strong>Submission History</strong><span class="history-count">'+submissions.length+'</span>'+(approved?'<span class="history-hint">'+approved+' approved</span>':'')+proofIcon('down')+'</summary>'+
  (rows?'<div class="proof-ledger"><table aria-label="Submission history for '+escape(task.title)+'"><thead><tr>'+headings.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>':'<p class="no-proof">No submissions yet.</p>')+'</details>';
}
function proofProgress(task,submissions){
 const used=submissions.filter(item=>item.status!=='Rejected').length;
 let remaining=Math.max(0,task.submission_limit-used);
 if(task.task_key?.startsWith('vote-')){
  remaining=state.commentAccounts?state.commentAccounts.filter(a=>a.platform==='Instagram'&&!a.usage[task.task_key]).length:
   Math.max(0,task.submission_limit-submissions.length);
 }
 const revisions=submissions.filter(item=>item.status==='Changes requested').length;
 return {remaining,revisions,done:!remaining&&!revisions};
}
function engagementTaskCards(tasks,project){
 const byTask=new Map(tasks.map(task=>[task.id,[]]));
 for(const item of state.engagementSubmissions||[])byTask.get(item.task)?.push(item);
 const active=[],completed=[];
 for(const task of tasks.slice().sort((a,b)=>taskEnd(a)-taskEnd(b))){
  const submissions=byTask.get(task.id).sort((a,b)=>a.id-b.id);
  const {remaining,revisions:revision,done}=proofProgress(task,submissions);
  (done?completed:active).push(engagementTaskCard(task,project,submissions,remaining,revision,done));
 }
 return active.concat(completed).join('');
}
function engagementTaskCard(task,project,submissions,remaining,revision,done){
 const voting=task.task_key?.startsWith('vote-');
 const history=taskProofHistory(task,submissions,project);
 const open=!project.stopped&&taskWindowOpen(task,project);
 const canSubmit=open&&(remaining>0||voting&&!submissions.length);
 const submissionForm=canSubmit?(task.assigned_comments?'':engagementEntry(task)):'<p class="task-limit-message">'+(project.stopped?'This campaign is stopped.':'The submission window for this task has ended.')+'</p>';
 const instructions=task.instructions?'<div class="task-note">'+proofIcon('bulb')+'<div><h4>Task Instructions</h4><p>'+escape(task.instructions)+'</p></div></div>':'';
 const expires=task.expires_at||task.urgent_deadline?proofDate(taskEnd(task),true):(task.end_date||task.due?proofDate(task.end_date||task.due):'');
 const portal=escape(task.portal);
 const postLink='href="'+escape(task.target_url)+'" target="_blank" rel="noopener noreferrer"';
 const logo=socialLogo(task.portal);
 const assignedPost=`<a class="proof-post" ${postLink}>${logo}Open ${portal} Post${proofIcon('open')}</a>`;
 const submit=done&&!(voting&&!submissions.length)?'<p class="task-finished">'+proofIcon('check')+'You have completed this task.</p>':
  revision&&(!remaining||!open)?'':
  `<section class="proof-submit">
  <div class="proof-intro"><span class="cloud-mark">${proofIcon('upload')}</span>
   <div><h4>Submit Your Proof</h4>${canSubmit?(engagementMode(task)==='link_only'?'<p>Paste the link to your '+portal+' comment.</p>':'<p>After completing the '+portal+' task, upload your screenshot here.</p>'):''}</div>
   ${open?'<span class="remaining-count">'+remaining+' remaining</span>':''}
  </div>
  ${canSubmit?'<details class="proof-entry"><summary><span>'+proofIcon('send')+'Submit Proof'+proofIcon('arrow')+'</span><span>Close form</span></summary>'+
   submissionForm+'</details><small>'+proofIcon('info')+' Your submission will be reviewed for approval.</small>':submissionForm}
 </section>`;
 return `<details name="post-tasks" data-task-end="${taskCardEnd(task,project)}" data-post-task="${task.id}" class="proof-card${revision?' needs-changes':''}">
  <summary class="task-overview">
   <div class="proof-top"><span>${logo}${portal} ${voting?"voting ":""}task</span>${expires?'<time title="India Standard Time">'+proofIcon('clock')+' Expires '+expires+'</time>':''}</div>
   <h3><span class="task-name">${escape(task.title)}</span>${proofIcon('down')}</h3>
   <p class="proof-description">${voting?'One screenshot per Instagram ID · Up to ₹15 per proof':task.username_limit?task.submission_limit+' submission'+(task.submission_limit===1?'':'s')+' · Max '+task.comments_per_id+' per username':task.portal==='Instagram'?task.comments_per_id+' comment'+(task.comments_per_id===1?'':'s')+' per username':task.submission_limit+' submission'+(task.submission_limit===1?'':'s')+' per member'}.</p>
   <div class="proof-stats"><span>${proofIcon('wallet')}${voting?'<b>₹1</b> per comment':'<b>'+salaryMoney((task.effective_pay_paise??250)/100)+'</b> per approval'}</span>
    <strong class="${done?'task-status-completed':revision?'task-status-revision':'task-status-remaining'}">${proofIcon(done?'check':'clock')}${voting&&!remaining&&!submissions.length?'No available IDs':done?'Completed':revision?'Changes requested':remaining+' submission'+(remaining===1?'':'s')+' left'}</strong></div>
  </summary>
  <section class="task-content">${assignedPost}${instructions}</section>
  ${revision?'<p class="task-finished">Changes requested. Open Submission History to review feedback and edit your proof.</p>':''}
  ${task.assigned_comments?memberComments(task,submissions,canSubmit)+(canSubmit?'':submit):submit}${history}</details>`;
}
function urgentTasks(){
 const urgent=state.tasks.filter(task=>task.urgent_deadline).sort((a,b)=>a.urgent_deadline.localeCompare(b.urgent_deadline));
 const projects=state.campaigns.map(project=>{
  const tasks=urgent.filter(task=>task.campaign===project.id&&taskVisible(task,project));
  const posts=(state.engagementTasks||[]).filter(task=>task.campaign===project.id&&task.urgent_deadline&&taskVisible(task,project));
  if(!tasks.length&&!posts.length)return '';
  return panel(escape(project.title),tasks.map(task=>{
   const deadline=escape(taskExpiry(task));
   const open=['Assigned','Changes requested'].includes(task.status);
   const retry=task.status==='Rejected'&&!project.stopped?state.submissions.filter(row=>row.task===task.id).sort((a,b)=>b.id-a.id)[0]:null;
   const entry=retry?form('editLink','<input type="hidden" name="submission" value="'+retry.id+'">'+input('Published link','link','type="url" maxlength="1800" value="'+escape(retry.link)+'"'),'Resubmit for review'):open?form('submit','<input type="hidden" name="task" value="'+task.id+'">'+input('Published link','link','type="url" maxlength="1800" placeholder="https://"'),'Submit link'):'';
   return '<details class="task" data-link-task="'+task.id+'" data-task-end="'+taskCardEnd(task,project)+'"><summary><strong>'+escape(task.title)+'</strong> &middot; '+deadline+' '+badge(task.status)+'</summary><p>'+escape(task.portal)+'</p>'+history(task,false)+entry+'</details>';
  }).join('')+engagementTaskCards(posts,project));
 }).join('');
 return projects||empty('No urgent requests for your projects.');
}
function availableFor(member,start,end,exclude){
 const own=state.bookings.filter(row=>row.member===member.id&&row.project!==exclude&&row.start<=end&&row.end>=start);
 if(own.some(row=>row.finished))return 0;
 const peak=Math.max(0,...own.map(row=>own.filter(other=>other.start<=row.start&&other.end>=row.start).reduce((sum,item)=>sum+item.amount,0)));
 return Math.max(0,member.monthly_capacity-peak);
}
const memberSelection='<label class="member-select-all"><input type="checkbox" data-select-members> Select all <small aria-hidden="true"></small></label>';
function syncMemberSelection(form,source){
 const toggle=form.querySelector('[data-select-members]');
 if(!toggle)return;
 const boxes=[...form.querySelectorAll('input[name="members"]')];
 if(form.querySelector('[data-load-sort]')&&source?.matches('[data-load-sort]')){
  const list=form.querySelector('.engagement-members');
  const ordered=boxes.slice().sort((a,b)=>
   (source.value==='least'?Number(a.dataset.open??Infinity)-Number(b.dataset.open??Infinity):0)||
   Number(a.dataset.order)-Number(b.dataset.order));
  for(const box of ordered)list.append(box.closest('label'));
  list.scrollTop=0;
 }
 const groups=form.querySelectorAll('[data-task-group]');
 if(source?.matches('[data-task-group]')){
  const selected=new Set([...groups].filter(g=>g.checked).flatMap(g=>g.dataset.taskGroup.split(',')));
  for(const box of boxes)if(!box.disabled)box.checked=selected.has(box.value);
  form.querySelector('[data-member-search]').value='';
  for(const box of boxes)box.closest('label').hidden=false;
 }else if(source===toggle||source?.name==='members'){
  for(const group of groups)group.checked=false;
 }
 if(source?.matches('[data-member-search]')){
  const query=source.value.trim().toLowerCase();
  const people=new Map(state.members.map(m=>[String(m.id),m]));
  for(const box of boxes){
   const member=people.get(box.value);
   box.closest('label').hidden=!(member.name+' '+(member.email||'')).toLowerCase().includes(query);
  }
 }
 if(source===toggle){
  const selectable=boxes.filter(box=>!box.disabled&&!box.closest('tr[hidden],label[hidden]'));
  for(const box of selectable){
   box.checked=toggle.checked;
   box.dataset.manual=String(box.checked);
  }
  // Clearing a filtered list must not clear the other members of a selected group.
  if(!toggle.checked){
   for(const group of form.querySelectorAll('[data-team-group]:checked')){
    const ids=new Set(group.dataset.groupMembers.split(','));
    if(!selectable.some(box=>ids.has(box.value)))continue;
    group.checked=false;
    for(const box of boxes)if(ids.has(box.value)&&box.checked)box.dataset.manual='true';
   }
  }
 }
 if(form.querySelector('[data-roster-filter]'))updateRoster(form,boxes);
 const visible=boxes.filter(box=>!box.closest('tr[hidden],label[hidden]'));
 const eligible=visible.filter(box=>!box.disabled);
 const checked=eligible.filter(box=>box.checked).length;
 toggle.disabled=!eligible.length;
 toggle.checked=eligible.length>0&&checked===eligible.length;
 toggle.indeterminate=checked>0&&checked<eligible.length;
 const count=visible.filter(box=>box.checked).length;
 toggle.parentElement.querySelector('small').textContent=count+' of '+visible.length+' selected'+(visible.length<boxes.length?' (filtered)':'');
 if(form.querySelector('[data-assignment-summary]')){assignmentPreview(form,boxes);planComments(form)}
}
function commentKey(line){
 return line.normalize('NFKC').replace(/[\u200B\uFEFF]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
}
function commentEditor(rows=[]){
 const existing=rows.filter(t=>t.assigned_comments);
 const proofs=(state.engagementSubmissions||[]).filter(p=>rows.some(t=>t.id===p.task));
 if(!existing.length&&proofs.length)return '';
 const locked=new Set(proofs.map(p=>p.assigned_comment));
 const inputs=existing.map(t=>JSON.parse(t.assigned_comments).map((line,index)=>
  `<label>${escape(t.name)} · ${index+1}${locked.has(line)?' · Proof on file':''}<input data-slot="${t.member}" value="${escape(line)}" maxlength="2200" ${locked.has(line)?'readonly':''}></label>`).join('')).join('');
 return `<section class="comment-plan" hidden>
  <label><input type="checkbox" data-assign-comments ${existing.length?'checked disabled':''}> Assign individual comments</label>
  <div data-plan-body hidden>
   ${inputs?`<details><summary>Existing comments</summary><div class="slot-list">${inputs}</div></details>`:''}
   <label>${inputs?'Additional comments':'Paste comments'}<textarea data-bulk-comments rows="5" placeholder="One comment per line"></textarea></label>
   <small>Assigned in selected member order. Numbering and bullets are removed. Instructions remain available.</small>
   <div class="comment-tools"><button type="button" class="secondary" data-clean-comments>Remove duplicates</button><button type="button" class="secondary" data-clear-comments>Clear input</button></div>
   <strong role="status" data-plan-count></strong>
   <details><summary>Preview distribution</summary><div class="slot-list" data-plan-preview></div></details>
  </div></section>`;
}
function planComments(form,clean=false){
 const section=form.querySelector('.comment-plan');
 if(!section)return;
 section.hidden=form.elements.taskType?.value==='voting'||form.elements.portal.value!=='Instagram';
 const body=section.querySelector('[data-plan-body]');
 body.hidden=!section.querySelector('[data-assign-comments]').checked;
 if(section.hidden||body.hidden)return;
 const units=form.elements.submissionLimit;
 const limit=Number(units.value)*(units.hasAttribute('data-legacy')?1:Number(form.elements.commentsPerId.value));
 const ids=new Set(Array.from(form.querySelectorAll('[name=members]:checked'),b=>Number(b.value)));
 const names=new Map(state.members.map(m=>[m.id,m.name]));
 const slots=new Map(),keys=new Set(),similar=new Set(),duplicates=[],warnings=[];
 let invalid=false;
 function check(line,label){
  const key=commentKey(line);
  if(!key||line.length>2200)invalid=true;
  if(keys.has(key)){duplicates.push(label);return false}
  keys.add(key);
  const words=key.replace(/[^\p{L}\p{N}\p{M}]/gu,'');
  if(words&&similar.has(words))warnings.push(label);
  similar.add(words);
  return true;
 }
 for(const input of section.querySelectorAll('[data-slot]')){
  const id=Number(input.dataset.slot);
  if(!form.querySelector(`[name=members][value="${id}"]`))ids.add(id);
  if(!slots.has(id))slots.set(id,[]);
  slots.get(id).push(input);
 }
 const plan=Array.from(ids,member=>({member,lines:[],original:[]}));
 for(const [id,inputs] of slots){
  const entry=plan.find(e=>e.member===id);
  let free=limit-inputs.filter(i=>i.readOnly).length;
  if(entry&&free<0)invalid=true;
  for(const input of inputs){
   input.parentElement.hidden=!entry||(!input.readOnly&&free--<=0);
   if(!entry)continue;
   entry.original.push(input.defaultValue);
   if(input.parentElement.hidden)continue;
   entry.lines.push(input.value.trim());
   check(input.value.trim(),names.get(id)||String(id));
  }
 }
 const area=section.querySelector('textarea'),lines=[],raw=[];
 area.value.split(/\r?\n/).forEach((value,i)=>{
  const line=value.trim().replace(/^(?:\d+[.)]|[-*•])\s+/,'').trim();
  if(!line)return;
  lines.push(line);
  if(check(line,String(i+1)))raw.push(value);
 });
 if(clean){area.value=raw.join('\n');return planComments(form)}
 const needed=ids.size*limit;
 let cursor=0;
 for(const e of plan){
  const n=Math.max(0,limit-e.lines.length);
  e.lines.push(...lines.slice(cursor,cursor+n));
  cursor+=n;
 }
 const diff=needed-keys.size;
 const count=section.querySelector('[data-plan-count]');
 count.textContent=`${keys.size} / ${needed} unique · ${diff<0?-diff+' extra':diff+' remaining'} · ${duplicates.length} duplicates`+
  (duplicates.length?' at '+duplicates.join(', '):'')+(warnings.length?' · Similar wording at '+warnings.join(', '):'')+
  (invalid?' · Check blank or long comments (2,200 max) and locked proofs.':'');
 section.querySelector('[data-plan-preview]').innerHTML=plan.map(e=>`<div><strong>${escape(names.get(e.member)||'Member #'+e.member)}</strong>${e.lines.map(l=>'<p>'+escape(l)+'</p>').join('')}</div>`).join('');
 return {plan,error:invalid||duplicates.length||diff||!needed?count.textContent:''};
}
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-clean-comments],[data-clear-comments]');
 if(!button)return;
 if(button.hasAttribute('data-clear-comments'))button.form.querySelector('[data-bulk-comments]').value='';
 button.form.dataset.edited='true';
 planComments(button.form,button.hasAttribute('data-clean-comments'));
});

function assignmentSummary(project){
 return '<div role="status" data-assignment-summary data-price="'+(project.pay_paise??250)+'"></div>';
}
function assignmentPreview(form,boxes){
 const panel=form.querySelector('[data-assignment-summary]');
 if(form.elements.taskType?.value==='voting'){
  const count=Array.from(boxes).filter(box=>box.checked).length;
  panel.textContent=count+' member'+(count===1?'':'s')+' · One proof per Instagram ID · Manual approval';
  return;
 }
 const {taskPay,submissionLimit,portal,commentsPerId}=form.elements;
 const units=submissionLimit.validity.valid?Number(submissionLimit.value):0;
 const price=taskPay.value===''?Number(panel.dataset.price):Math.round(Number(taskPay.value)*100);
 const instagram=portal.value==='Instagram';
 const perId=Number(commentsPerId.value);
 const byUsername=instagram&&!submissionLimit.hasAttribute?.('data-legacy');
 const limit=units*(byUsername?perId:1);
 const calculation=form.querySelector('[data-limit-total]');
 if(calculation){
  calculation.hidden=!byUsername||!commentsPerId.validity.valid||limit<=0||limit>1000000;
  calculation.textContent=calculation.hidden?'':units+' ID'+(units===1?'':'s')+' × '+perId+' comment'+(perId===1?'':'s')+' = '+limit+' submission'+(limit===1?'':'s')+' per member';
 }
 const members=new Map(state.members.map(m=>[String(m.id),m]));
 let selected=0,capacity=0;
 const owners=new Set();
 let shared=false;
 for(const box of boxes){
  if(!box.checked)continue;
  selected++;
  if(instagram){
   const handles=new Set((members.get(box.value)?.instagram||[]).map(h=>h.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g,'').trim().replace(/^@+/,'').trim().toLowerCase()).filter(Boolean));
   for(const handle of handles){
    if(owners.has(handle))shared=true;
    owners.add(handle);
   }
   capacity+=Math.min(limit,handles.size*perId);
  }
 }
 const total=selected*limit;
 const valid=limit>0&&limit<=1000000&&taskPay.validity.valid&&(!instagram||(commentsPerId.validity.valid&&perId>0));
 const breakdown=limit+' each';
 panel.textContent=valid?selected+' member'+(selected===1?'':'s')+' × '+breakdown+' = '+total+' submission'+(total===1?'':'s')+(state.user?.tabs&&!state.user.tabs.includes('Finance')?'':' · '+salaryMoney(total*price/100)+' est.')+(byUsername?' · Max '+perId+' per username':''):'Check the submission limits and pay.';
 if(valid&&instagram&&selected){
  capacity=Math.min(capacity,owners.size*perId);
  if(capacity<total||shared){
   const note=document.createElement('small');
   note.textContent=(capacity<total?'Current usernames support at most '+capacity+' of '+total+'. ':'')+(shared?'Shared usernames count once. Check availability.':'Add usernames or adjust limits.');
   panel.append(note);
  }
 }
}
function updateRoster(form,boxes){
 const project=state.campaigns.find(p=>p.id===Number(form.elements.campaign?.value));
 const from=project?.start_date||form.elements.start?.value||state.today;
 const until=project?.end_date||form.elements.end?.value||from;
 const filter=form.querySelector('[data-roster-filter]').value;
 const query=form.querySelector('[data-roster-search]').value.trim().toLowerCase();
 const enabled=new Set(Array.from(form.querySelectorAll('[data-plan-limit]:enabled'),el=>el.dataset.planLimit));
 const members=new Map(state.members.map(member=>[member.id,member]));
 const booked=new Set(state.bookings.filter(b=>b.project!==project?.id&&b.start<=until&&b.end>=from).map(b=>b.member));
 for(const box of boxes){
  const member=members.get(Number(box.value));
  const row=box.closest('tr');
  const available=!booked.has(member.id)?member.monthly_capacity:availableFor(member,from,until,project?.id);
  box.disabled=!box.hasAttribute('data-existing')&&!available;
  if(box.disabled)box.checked=false;
  const rank=!available?'2':booked.has(member.id)?'1':'0';
  row.hidden=!(member.name+' '+(member.email||'')).toLowerCase().includes(query)||
   (filter==='selected'?!box.checked:filter!==''&&filter!==rank);
  for(const el of row.querySelectorAll('[data-member-platform]')){
   el.disabled=!enabled.has(el.dataset.memberPlatform);
   el.parentElement.hidden=el.disabled;
  }
 }
}
function groupPicker(project){
 const groups=state.teamGroups||[];
 if(!groups.length)return '<p class="group-help">Create a group in Team Management to assign members together.</p>';
 const choices=groups.map(group=>{
  const activeMembers=state.members.filter(member=>member.active&&group.members.includes(member.id));
  if(!activeMembers.length)return '';
  return '<label class="group-option"><input type="checkbox" data-team-group data-group-members="'+activeMembers.map(member=>member.id).join(',')+'">'+'<b>'+escape(group.name)+'</b><span>'+activeMembers.length+(activeMembers.length===1?' member':' members')+'</span></label>';
 }).join('');
 return '<div class="roster-groups"><strong>Assign by team</strong><div class="group-options">'+(choices||'<span>No groups have active members.</span>')+'</div><small>Members without available capacity stay unselected.</small></div>';
}
function memberRows(project){
 const rows=state.members.filter(m=>m.active).map(m=>{
  const existing=project?.roster.includes(m.id);
  const assigned=project?.memberPlans?.[m.id]?.platforms;
  const platforms=state.portals.map(p=>'<label class="platform-option" '+(project?.portalLimits[p]?'':'hidden')+'><input type="checkbox" data-member-platform="'+escape(p)+'" '+(!assigned||assigned.includes(p)?'checked':'')+'>'+escape(p)+'</label>').join('');
  return '<tr data-staff="'+m.id+'"><td><label><input type="checkbox" name="members" value="'+m.id+'" data-manual="'+(existing?'true':'false')+'" '+(existing?'checked data-existing':'')+'><span class="roster-person">'+memberIdentity(m)+'</span></label></td><td data-member-platforms><details class="platform-picker"><summary>Platforms</summary><div class="platform-options">'+platforms+'</div></details></td></tr>';
 }).join('');
 return groupPicker(project)+'<div class="roster-filter"><label>Find member<input type="search" data-roster-search placeholder="Name or email"></label><label>Show<select data-roster-filter><option value="">All members</option><option value="selected">Selected</option><option value="0">Full capacity</option><option value="1">Shared capacity</option><option value="2">Unavailable</option></select></label></div>'+memberSelection+'<div class="table-scroll"><table class="workspace-table"><thead><tr><th>Member</th><th data-member-platforms>Assigned platforms</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function memberIdentity(member){
 return escape(member.name)+' <small class="member-identity">'+escape(member.email||'ID '+member.id)+'</small>';
}

document.addEventListener('click',event=>{
 const button=event.target.closest('[data-balance]');
 if(!button)return;
 const form=button.form;
 const candidates=[...form.querySelectorAll('[data-open]:checked:not(:disabled)')];
 if(!candidates.length)return message('Select a team or individual members first.');
 const minimum=Math.min(...candidates.map(box=>Number(box.dataset.open)));
 for(const box of candidates)box.checked=Number(box.dataset.open)===minimum;
 for(const group of form.querySelectorAll('[data-task-group]'))group.checked=false;
 form.querySelector('[data-member-search]').value='';
 for(const box of form.querySelectorAll('[name=members]'))box.closest('label').hidden=false;
 syncMemberSelection(form);
});

// Saved teams are shortcuts for selecting individual project members.
// Save the reviewed IDs so later team changes never redistribute existing work.
function taskRecipients(project,assignments=[],counts=new Map()){
 const assigned=new Set(assignments.map(row=>row.member));
 const eligible=new Set(project.roster.filter(id=>state.members.some(m=>m.id===id&&m.active)));
 const groups=state.teamGroups.map(group=>{
  const ids=group.members.filter(id=>eligible.has(id));
  return '<label><input type="checkbox" data-task-group="'+ids.join(',')+'" '+(ids.length?'':'disabled')+'>'+
   '<span>'+escape(group.name)+'</span><small>'+ids.length+' eligible</small></label>';
 }).join('');
 const workload=new Map();
 const add=(id,count=1)=>workload.set(id,(workload.get(id)||0)+count);
 const proofs=new Map();
 for(const proof of state.engagementSubmissions){
  if(!proofs.has(proof.task))proofs.set(proof.task,[]);
  proofs.get(proof.task).push(proof);
 }
 const projects=new Map((state.campaigns||[project]).map(p=>[p.id,p]));
 for(const task of state.engagementTasks){
  const owner=projects.get(task.campaign);
  if(!owner||owner.stopped||task.member_archived_at||(task.task_state&&task.task_state!=='Active'))continue;
  if(assignments.length&&task.campaign===project.id&&task.task_key===assignments[0].task_key)continue;
  const items=proofs.get(task.id)||[];
  const {remaining,revisions}=proofProgress(task,items);
  add(task.member,taskWindowOpen(task,owner)?remaining+revisions:items.filter(correctionOpen).length);
 }
 for(const task of state.tasks){
  const owner=projects.get(task.campaign);
  if(owner&&!owner.stopped&&['Assigned','Changes requested'].includes(task.status)&&taskWindowOpen(task,owner))add(task.member);
 }
 const members=state.members.filter(m=>m.active&&(eligible.has(m.id)||assigned.has(m.id))).map((m,index)=>{
  const checked=!assignments.length||assigned.has(m.id);
  const pendingSubmissions=workload.get(m.id)||0;
  return '<label><input type="checkbox" name="members" value="'+m.id+'" data-order="'+index+'" '+(checked?'checked ':'')+(eligible.has(m.id)?'data-open="'+pendingSubmissions+'" ':'')+(counts.has(m.id)?'disabled':'')+'>'+
   '<span class="roster-person">'+memberIdentity(m)+'</span><small data-load data-level="'+(pendingSubmissions<=2?'low':pendingSubmissions<=5?'medium':'high')+'">'+(eligible.has(m.id)?pendingSubmissions+' pending submission'+(pendingSubmissions===1?'':'s'):'Former member')+'</small></label>';
 }).join('');
 const teams=groups?'<div class="task-teams"><strong>Saved teams</strong><div class="team-choices">'+groups+'</div>'+
  '<small>Choosing teams replaces the selection with their active project members. You can adjust individual names below.</small></div>':'';
 return '<fieldset class="task-recipients"><legend>Assign to project members</legend>'+
  (members?teams+'<div class="load-tools">'+memberSearch+'<label>Sort<select data-load-sort><option value="name">Name</option><option value="least">Least busy first</option></select></label></div><small>Pending submissions across all projects'+(assignments.length?' (excluding this task)':'')+' · Includes corrections</small><button type="button" class="secondary" data-balance>Keep least busy among selected</button><small>Includes ties. Members with proof stay assigned.</small>'+memberSelection+
   '<div class="engagement-members">'+members+'</div>':empty('Add active members to this project first.'))+'</fieldset>';
}
const memberSearch='<label class="member-search">Find member<input type="search" data-member-search placeholder="Name or email"></label>';
function postTaskFields(project,assignments=[]){
 const task=assignments[0];
 const counts=new Map();
 if(task)for(const proof of state.engagementSubmissions){
  if(proof.campaign===project.id&&proof.task_key===task.task_key)counts.set(proof.member,(counts.get(proof.member)||0)+Number(proof.status!=='Rejected'));
 }
 const minLimit=task?.username_limit?1:Math.max(1,...counts.values());
 const firstDay=project.start_date>state.today?project.start_date:state.today;
 const max=project.end_date||'';
 const dates=dateField('Start date',{name:'startDate',min:task?.start_date<firstDay?task.start_date:firstDay,max,value:task?.start_date||firstDay})+
  (task?.urgent_deadline?dateField('Deadline (India time)',{name:'urgentDeadline',type:'datetime-local',value:task.urgent_deadline}):
   dateField('End date',{name:'endDate',min:task?.end_date<firstDay?task.end_date:firstDay,max,value:task?.end_date||firstDay}));
 const price=task?.pay_paise==null?'':(task.pay_paise/100).toFixed(2);
 return '<input type="hidden" name="campaign" value="'+project.id+'">'+
  (task?'<input type="hidden" name="taskKey" value="'+escape(task.task_key)+'">':'')+
  (task?'':'<div class="post-fields">')+
  '<label>Task type<select name="taskType" '+(task?'disabled':'')+'><option value="regular">Regular</option><option value="voting" '+(task?.task_key?.startsWith('vote-')?'selected':'')+'>Voting</option></select></label>'+
  '<small data-vote-note hidden>Instagram voting · One screenshot per ID. Reviewers approve ₹1 per eligible comment, up to ₹15 per proof.</small>'+
  input('Task name','title','maxlength="160" value="'+escape(task?.title||'')+'"')+
  taskInstructionsField(task)+
  '<div class="task-field-pair">'+select('Platform','portal',options(state.portals,p=>p,p=>p))+
  proofSelector()+'</div>'+
  input('Target post URL','targetUrl','type="url" maxlength="1800" placeholder="https://" value="'+escape(task?.target_url||'')+'" '+(counts.size?'data-has-proofs':''))+
  (counts.size?'<small>Changing the link updates it for everyone. Existing proofs and approved pay stay on this task.</small>':'')+
  expiryFields('<div class="task-field-pair">'+dates+'</div>',task)+
  '<div class="task-field-pair"><label '+(state.user?.tabs&&!state.user.tabs.includes('Finance')?'hidden':'')+'>Pay per approval (₹)<input name="taskPay" type="number" min="0.01" max="100000" step="0.01" value="'+price+'" placeholder="Default '+salaryMoney((project.pay_paise??250)/100)+'"></label>'+
  submissionLimitInput('type="number" min="'+minLimit+'" max="1000000" value="'+(task?.username_limit??task?.submission_limit??1)+'"'+(task&&!task.username_limit?' data-legacy':''))+'</div>'+
  commentLimitInput(task)+(task?'':'</div>')+
  taskRecipients(project,assignments,counts)+assignmentSummary(project)+commentEditor(assignments);
}
function engagementTaskForm(project){
 return '<details class="engagement-create"><summary>Create post task</summary>'+form('engagementTask',postTaskFields(project),'Assign task')+'</details>';
}
function assignmentTaskKey(row){
 return JSON.stringify(row.task_key!=null?['post',row.campaign,row.task_key]:['link',row.campaign,row.title]);
}
function taskGroups(projectId='',includeLinks=false){
 const groups=new Map();
 const projects=new Map(state.campaigns.map(project=>[project.id,project]));
 function groupFor(row){
  const key=assignmentTaskKey(row);
  if(!groups.has(key))groups.set(key,{key,task:row,tasks:[],proofs:[],project:projects.get(row.campaign)||{}});
  return groups.get(key);
 }
 const inProject=row=>!projectId||String(row.campaign)===String(projectId);
 for(const task of state.engagementTasks.filter(inProject))groupFor(task).tasks.push(task);
 for(const proof of state.engagementSubmissions.filter(inProject))groupFor(proof).proofs.push(proof);
 if(includeLinks){
  const links=new Map();
  for(const task of state.tasks.filter(inProject)){
   const group=groupFor(task);
   group.tasks.push(task);
   links.set(task.id,group);
  }
  for(const proof of state.submissions)links.get(proof.task)?.proofs.push(proof);
 }
 return [...groups.values()];
}
function taskGroupStatus(group,now=Date.now()+clockOffset){
 const {tasks,proofs,project}=group;
 const today=new Date(now+330*60000).toISOString().slice(0,10);
 const post=group.task.task_key!=null;
 const byTask=new Map();
 for(const proof of proofs){
  if(!byTask.has(proof.task))byTask.set(proof.task,[]);
  byTask.get(proof.task).push(proof);
 }
 const deadline=task=>Math.min(taskEnd(task),project.end_date?Date.parse(project.end_date+'T00:00:00+05:30')+86400000:Infinity);
 const pending=proofs.filter(proof=>proof.status==='Submitted').length;
 const corrections=proofs.filter(proof=>proof.status==='Changes requested').length;
 const approved=proofs.filter(proof=>proof.status==='Approved').length;
 const target=tasks.reduce((sum,task)=>sum+(post?Number(task.submission_limit||1):1),0);
 const open=tasks.filter(task=>!task.member_archived_at&&!project.stopped&&task.task_state!=='Stopped'&&now<deadline(task));
 const available=open.filter(task=>{
  const reviews=byTask.get(task.id)||[];
  return reviews.some(proof=>proof.status==='Changes requested')||reviews.filter(proof=>task.task_key?.startsWith('vote-')||proof.status!=='Rejected').length<(post?Number(task.submission_limit||1):1);
 });
 const category=pending||corrections?'review':available.length?'active':'completed';
 const ends=tasks.map(deadline).filter(Number.isFinite);
 const end=ends.length?Math.max(...ends):Infinity;
 const firstPending=proofs.filter(proof=>proof.status==='Submitted'||proof.status==='Changes requested').map(proof=>proof.created||'').sort()[0]||'';
 const lastProof=Math.max(0,...proofs.map(proof=>Date.parse((proof.created||'').replace(' ','T')+'Z')).filter(Number.isFinite));
 const completedAt=target&&approved>=target?lastProof:now>=end?end:lastProof;
 const closedLabel=!tasks.length?'Deleted':tasks.every(task=>task.task_state==='Stopped')?'Stopped':project.stopped?'Campaign stopped':target&&approved>=target?'Fulfilled':now>=end?(proofs.length?(approved?'Expired · partially fulfilled':'Expired'):'Expired · no submissions'):'Closed';
 const label=available.length?(available.every(task=>task.task_state==='Paused')?'Paused':available.every(task=>(task.start_date||project.start_date||'')>today)?'Scheduled':'Active'):open.length&&pending&&!corrections?'Awaiting review':closedLabel;
 const expired=now>=end&&approved<target&&!project.stopped&&tasks.every(task=>task.task_state!=='Stopped');
 return {category,pending,corrections,approved,target,available:available.length>0,expired,end,completedAt,firstPending,label};
}
const taskSectionSort=new Map();
function sortedTaskGroups(groups,category,order='default'){
 const remaining=s=>Math.max(0,s.target-s.approved-s.pending-s.corrections);
 return groups.filter(group=>group.summary.category===category).sort((a,b)=>{
  let diff=0;
  switch(order){
   case 'newest': case 'oldest': {
    const created=g=>g.task.created||'';
    diff=(created(a).localeCompare(created(b))||a.task.id-b.task.id)*(order==='newest'?-1:1);
    break;
   }
   case 'name':diff=a.task.title.localeCompare(b.task.title,undefined,{numeric:true,sensitivity:'base'});break;
   case 'deadline':diff=a.summary.end-b.summary.end;break;
   case 'remaining':diff=remaining(b.summary)-remaining(a.summary);break;
   case 'pending':diff=b.summary.pending-a.summary.pending;break;
   case 'progress':diff=b.summary.approved/b.summary.target-a.summary.approved/a.summary.target;break;
  }
  if(diff)return diff;
  if(category==='review')return a.summary.firstPending.localeCompare(b.summary.firstPending)||a.summary.end-b.summary.end;
  return (category==='active'?a.summary.end-b.summary.end:b.summary.completedAt-a.summary.completedAt)||a.task.title.localeCompare(b.task.title,undefined,{numeric:true});
 });
}
function taskGroupCounts(summary){
 return [summary.pending?summary.pending+' pending':'',summary.corrections?summary.corrections+' corrections':''].filter(Boolean).join(' · ');
}
function projectPostTasks(project){
 // Projects prioritize actionable work. Submissions prioritizes outstanding reviews.
 const groups=taskGroups(project.id).filter(group=>group.tasks.length).map(group=>{
  const summary=taskGroupStatus(group);
  if(summary.available)summary.category='active';
  return {...group,summary};
 });
 if(!groups.length)return '';
 const row=group=>{
  const task=group.task;
  const summary=group.summary;
  const rate=Number(task.effective_pay_paise??project.pay_paise??250);
  const estimate=group.proofs.reduce((sum,p)=>p.status==='Approved'?sum+Number(p.awarded_paise??rate)-rate:sum,summary.target*rate);
  const current=task.task_state||'Active';
  const paused=current==='Paused';
  const controls=!summary.available?'':`<form data-action="changeTaskState" class="task-state-controls">
   <input type="hidden" name="campaign" value="${project.id}">
   <input type="hidden" name="taskKey" value="${escape(task.task_key)}">
   <input type="hidden" name="from" value="${current}">
   <button type="submit" class="secondary" value="${paused?'Active':'Paused'}" aria-label="${paused?'Resume':'Pause'} ${escape(task.title)}">${paused?'Resume':'Pause'}</button>
   <button type="submit" class="secondary" value="Stopped" aria-label="Stop ${escape(task.title)}">Stop</button>
  </form>`;
  const dates=(task.urgent_deadline?'Urgent · ':'')+(task.expires_at||task.urgent_deadline?'Expires '+taskExpiry(task):displayDate(task.start_date)+' to '+displayDate(task.end_date));
  const needsReview=summary.pending>0||summary.corrections>0;
  const review=state.user?.tabs&&!state.user.tabs.includes('Submissions')?'':'<button type="button" class="secondary" data-task-review="'+escape(group.key)+'" data-task-project="'+project.id+'" data-task-status="'+(needsReview?'review':summary.category)+'">'+(needsReview?'Review':'View details')+'</button>';
  const projectOpen=!project.stopped&&(!project.end_date||project.end_date>=state.today);
  const extend=summary.expired&&projectOpen;
  const menu=[
   summary.available||extend?'<button type="button" class="secondary" data-edit-task="'+task.id+'"'+(extend?' data-extend':'')+'>'+(extend?'Edit task · Extend deadline':'Edit task')+'</button>':'',
   summary.available?'<button type="button" class="secondary" data-delete-task="'+task.id+'">Delete task</button>':'',
   summary.category==='completed'&&projectOpen?'<button type="button" class="secondary" data-duplicate-task="'+task.id+'">Duplicate task</button>':''
  ].join('');
  return '<li class="platform-'+platformKey(task.portal)+'"><span class="task-platform-mark">'+socialLogo(task.portal)+'</span>'+
   '<div><strong>'+escape(task.title)+' <span class="task-lifecycle">'+summary.label+'</span></strong><small>'+escape(task.portal)+' &middot; '+escape(dates)+'</small><small>'+group.tasks.length+' members · '+(task.username_limit?task.submission_limit+' per member · Max '+task.comments_per_id+' per username · ':'')+(task.task_key?.startsWith('vote-')?'Voting · One proof per ID · Manual approval':summary.target+' submissions'+(state.user?.tabs&&!state.user.tabs.includes('Finance')?'':' · '+salaryMoney(rate/100)+' each · '+salaryMoney(estimate/100)+' est.'))+'</small>'+(task.assigned_comments?commentTracking(group):'')+'</div>'+
   '<div class="task-assignment-info">'+summary.approved+' / '+summary.target+' approved · '+Math.round(100*summary.approved/summary.target)+'%<progress aria-label="Approved submissions" value="'+summary.approved+'" max="'+summary.target+'"></progress><small>'+summary.pending+' submitted · '+Math.max(0,summary.target-summary.approved-summary.pending-summary.corrections)+' '+(summary.available?'remaining':'unfilled')+(summary.corrections?' · '+summary.corrections+' corrections':'')+'</small></div>'+
   '<div class="post-task-actions">'+controls+review+(menu?'<details class="task-action-menu"><summary aria-label="More actions for '+escape(task.title)+'">⋯</summary><div>'+menu+'</div></details>':'')+'</div></li>';
 };
 const sections=[['active','Active tasks'],['review','Needs review'],['completed','Completed tasks']].map(([category,label])=>{
  const key=project.id+':'+category;
  const order=taskSectionSort.get(key)||'default';
  const items=sortedTaskGroups(groups,category,order);
  const choices={default:'Default',newest:'Newest first',oldest:'Oldest first',name:'Name A–Z',deadline:'Earliest expiry',remaining:'Most remaining',pending:'Most submitted',progress:'Highest approval %'};
  const sort=items.length<2?'':'<label class="task-sort">Sort<select aria-label="Sort '+label.toLowerCase()+'" data-task-sort="'+key+'" data-sort-project="'+project.id+'">'+
   Object.entries(choices).map(([value,text])=>'<option value="'+value+'"'+(order===value?' selected':'')+'>'+text+'</option>').join('')+'</select></label>';
  return '<details class="task-category" data-task-category="'+category+'" '+(category==='completed'?'':'open')+'><summary>'+label+' ('+items.length+')</summary>'+sort+(items.length?'<ul>'+items.map(row).join('')+'</ul>':empty('No '+label.toLowerCase()+'.'))+'</details>';
 }).join('');
 return '<section class="project-post-tasks"><h3>Post tasks ('+groups.length+')</h3>'+sections+'</section>';
}
function confirmTaskDeletion(id){
 const task=state.engagementTasks.find(t=>t.id===id);
 const count=state.engagementTasks.filter(t=>t.campaign===task.campaign&&t.task_key===task.task_key).length;
 const dialog=document.createElement('dialog');
 dialog.className='delete-dialog task-delete-dialog';
 dialog.setAttribute('aria-labelledby','task-delete-title');
 dialog.setAttribute('aria-describedby','task-delete-info');
 dialog.innerHTML='<h2 id="task-delete-title">Delete “'+escape(task.title)+'”?</h2>'+
  '<p>'+escape(task.campaignTitle)+' &middot; <a href="'+escape(task.target_url)+'" target="_blank" rel="noopener noreferrer">Open '+escape(task.portal)+' post ↗</a></p>'+
  '<p id="task-delete-info">This removes the task and closes submissions for '+count+' assigned member'+(count===1?'':'s')+'. Existing proofs stay in Submissions. Approved earnings won’t change.</p>'+
  '<form data-action="deleteEngagementTask"><input type="hidden" name="campaign" value="'+task.campaign+'"><input type="hidden" name="taskKey" value="'+escape(task.task_key)+'">'+
  '<p role="alert" class="delete-error"></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-delete autofocus>Cancel</button><button type="submit" class="secondary confirm-delete">Delete task</button></div></form>';
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 app.append(dialog);
 dialog.showModal();
}
function openTaskEditor(id,extend=false){
 const task=state.engagementTasks.find(t=>t.id===id);
 const project=state.campaigns.find(p=>p.id===task.campaign);
 const assignments=state.engagementTasks.filter(t=>t.campaign===project.id&&t.task_key===task.task_key);
 const dialog=document.createElement('dialog');
 dialog.className='task-editor';
 dialog.setAttribute('aria-labelledby','task-editor-title');
 dialog.innerHTML='<h2 id="task-editor-title" tabindex="-1" autofocus>Edit task</h2><p>'+escape(project.title)+'</p>'+
  '<form data-action="editEngagementTask"><div class="task-editor-fields">'+postTaskFields(project,assignments)+'</div>'+
  '<p class="task-edit-error" role="alert"></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-task-edit>Cancel</button><button type="submit">Save changes</button></div></form>';
 const taskForm=dialog.querySelector('form');
 syncMemberSelection(taskForm);
 const fields=taskForm.elements;
 fields.portal.value=task.portal;
 fields.submissionMode.value=engagementMode(task);
 fields.portal.disabled=!!task.assigned_comments||!!task.username_limit||fields.targetUrl.hasAttribute('data-has-proofs');
 if(extend){
  fields.expiryMode.value='hours';
  changeExpiryMode(fields.expiryMode);
 }
 fields.portal.toggleAttribute('data-platform-locked',fields.portal.disabled);
 syncVoting(taskForm);
 dialog.querySelector('[data-cancel-task-edit]').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 app.append(dialog);
 dialog.showModal();
 if(extend)fields.expiryHours.focus();
}
function duplicatePostTask(id,button){
 const task=state.engagementTasks.find(row=>row.id===id);
 const project=state.campaigns.find(row=>row.id===task?.campaign);
 const editor=button.closest('[data-project-id]')?.querySelector('.engagement-create');
 if(!task||!project||project.stopped||!editor)return;
 const taskForm=editor.querySelector('form');
 if(taskForm.dataset.edited&&!window.confirm('Replace the current unsaved task draft with a copy?'))return;
 taskForm.reset();
 const fields=taskForm.elements;
 changeExpiryMode(fields.expiryMode);
 fields.title.value=task.title;
 fields.instructions.value=task.instructions||'';
 fields.portal.value=task.portal;
 fields.submissionMode.value=engagementMode(task);
 fields.targetUrl.value=task.target_url||'';
 fields.taskPay.value=task.pay_paise==null?'':(task.pay_paise/100).toFixed(2);
 fields.submissionLimit.value=task.username_limit||task.submission_limit||1;
 fields.commentsPerId.value=task.portal==='Instagram'&&!task.username_limit?1:task.comments_per_id||1;
 fields.taskType.value=task.task_key.startsWith('vote-')?'voting':'regular';
 syncVoting(taskForm);
 taskForm.dataset.edited='true';
 editor.open=true;
 fields.title.focus();
 editor.scrollIntoView({block:'nearest'});
}
function projectApproved(project,member,portal){
 const links=state.submissions.filter(s=>s.status==='Approved'&&s.campaign===project.id&&(!portal||s.portal===portal)&&(member==null||s.member===member)).length;
 const proofs=postProofs(project,member).filter(proof=>proof.status==='Approved'&&(!portal||proof.portal===portal)).length;
 return links+' approved links &middot; '+proofs+' approved task submissions';
}
function projectCard(project){
 const fixed=false;
 const checks=fixed?project.roster.map(id=>{
  const member=state.members.find(m=>m.id===id);
  const assigned=project.memberPlans?.[id]?.platforms??Object.keys(project.portalLimits);
  const choices=state.portals.map(portal=>'<label class="platform-option" '+(project.portalLimits[portal]?'':'hidden')+'><input type="checkbox" data-member-platform="'+escape(portal)+'" '+(assigned.includes(portal)?'checked ':'')+(project.portalLimits[portal]?'':'disabled')+'>'+escape(portal)+'</label>').join('');
  return '<details class="platform-picker" data-fixed-member="'+id+'"><summary>'+escape(member?.name||'Team member')+'</summary><div class="platform-options">'+choices+'</div></details>';
 }).join(''):memberRows(project);
 const duration=inclusiveDays(project.start_date,project.end_date)||new Date(Date.UTC(Number(state.today.slice(0,4)),Number(state.today.slice(5,7)),0)).getUTCDate();
 const fields='<input type="hidden" name="campaign" value="'+project.id+'"><input type="hidden" name="month" value="'+state.today.slice(0,7)+'"><label class="task-mode-toggle"><input type="checkbox" name="taskBased" value="true" '+(project.taskBased?'checked':'')+'> Task-based project (create post tasks instead of link targets)</label><fieldset data-project-platforms '+(project.taskBased?'hidden':'')+'><legend>Platforms and daily limits</legend><div class="platform-options">'+platformInputs(project.portalLimits)+'</div></fieldset><fieldset class="setup-team"><legend>'+(fixed?'Platforms by team member':'Project members')+'</legend>'+(checks||empty('No assigned members.'))+'</fieldset>';
 const manageTasks=!state.user.tabs||state.user.tabs.includes('Tasks');
 const actions='<div class="project-actions"><details class="project-setup edit-setup"><summary class="add-task">Edit project</summary>'+form('editProject',fields,'Save project changes')+'</details>'+(manageTasks?urgentTaskForm(project):'')+(project.taskBased?form('campaignStatus','<input type="hidden" name="campaign" value="'+project.id+'"><input type="hidden" name="stop" value="'+(project.stopped?'0':'1')+'">',project.stopped?'Resume campaign':'Stop campaign')+(!manageTasks||project.stopped?'':engagementTaskForm(project)):'')+'</div>';
 return '<section class="panel project-card"><div class="task-top">'+(project.demo?'<span class="badge">Sample project</span>':'')+'</div><h2>'+escape(project.title)+'</h2>'+(project.brief?'<p>'+escape(project.brief)+'</p>':'')+projectTeam(project)+'<div class="project-toolbar"><button type="button" class="secondary" data-report="'+project.id+'">Download client report (.xlsx)</button>'+actions+'</div>'+(manageTasks?projectPostTasks(project):'')+'<div class="delete-project"><button type="button" class="delete-trigger" data-delete-dialog aria-haspopup="dialog">Delete project</button><dialog class="delete-dialog" aria-labelledby="delete-title-'+project.id+'"><h2 id="delete-title-'+project.id+'">Delete '+escape(project.title)+'?</h2><p>This permanently deletes the project, its assignments, drafts, submissions and finance entries. Recorded salary history stays intact.</p><form data-action="deleteProject"><input type="hidden" name="campaign" value="'+project.id+'">'+input('Type the project name to confirm','confirmation','autocomplete="off"')+'<p role="alert" class="delete-error"></p><div class="dialog-actions"><button type="button" class="secondary" data-cancel-delete autofocus>Cancel</button><button type="submit" class="confirm-delete" disabled>Delete permanently</button></div></form></dialog></div></section>';
}
function projectDates(project){
 const {start_date:start,end_date:end}=project;
 if(!start||!end)return '<p>Project dates have not been set.</p>';
 const days=inclusiveDays(start,end);
 return '<p>Project duration &middot; '+escape(displayDate(start))+' to '+escape(displayDate(end))+' &middot; '+days+' calendar '+(days===1?'day':'days')+'</p>';
}
function inclusiveDays(start,end){
 return Math.max(0,(Date.parse(end)-Date.parse(start))/86400000+1)||0;
}
function platformInputs(limits){
 return state.portals.filter(p=>!['Other','Careers360','CollegeDekho'].includes(p)).map(p=>{
  const selected=Object.hasOwn(limits,p);
  return '<div class="portal-setting"><label class="platform-option"><input type="checkbox" data-plan-platform '+(selected?'checked':'')+'>'+escape(p)+'</label><label '+(selected?'':'hidden')+'>Links per member per day<input required '+(selected?'':'disabled')+' type="number" min="1" max="1000" value="'+escape(limits[p]??5)+'" data-plan-limit="'+escape(p)+'"></label></div>';
 }).join('');
}
function taskWorkspace(){
 const projects=state.campaigns;
 if(!projects.length)return panel('Project',empty('No projects available.'));
 const project=projects.find(p=>String(p.id)===projectId)||
  projects.find(p=>p.taskBased&&campaignPhase(p)==='Active')||
  projects.find(p=>campaignPhase(p)==='Active')||projects[0];
 projectId=String(project.id);
 const phase=campaignPhase(project);
 const picker=projects.map(p=>`<option value="${p.id}">${escape(p.title)} · ${campaignPhase(p)}</option>`).join('');
 const canCreate=phase==='Active'||phase==='Scheduled';
 const actions=canCreate?`<div class="project-toolbar"><div class="project-actions">
  ${project.taskBased?engagementTaskForm(project):''}${urgentTaskForm(project)}
 </div></div>`:'';
 const note=!canCreate?'This project is '+phase.toLowerCase()+'. New tasks are unavailable.':
  !project.taskBased?'This project uses link targets. Enable task-based work in Projects to create post tasks.':'';
 return `<section class="panel task-workspace" data-project-id="${project.id}">
  <div class="task-workspace-head">
   <label>Project<select id="workspace-project">${picker}</select></label>
   <div class="campaign-stats">${campaignStats(project)}</div>
  </div>
  ${note?'<p class="muted">'+note+'</p>':''}${actions}
  ${projectPostTasks(project)||empty('No post tasks in this project yet.')}
 </section>`;
}
function campaigns(){
 const choices=memberRows(null);
 const platformFields=platformInputs({});
 const dates='<div class="project-dates">'+dateField('Start date',{name:'start',min:state.today,value:state.today})+dateField('End date',{name:'end',min:state.today})+'</div><output class="duration" aria-live="polite">Select an end date to see the duration.</output>';
 const brief='<section class="setup-section"><h3>Project details</h3>'+input('Project name','title','maxlength="160"')+textarea('Project brief','brief',3000)+'</section>';
 const schedule='<section class="setup-section"><h3>Schedule</h3>'+dates+'<div class="project-dates"><label class="task-mode-toggle"><input type="checkbox" name="taskBased" value="true" checked> Task-based project (assign post tasks instead of link targets)</label></div></section>';
 const platforms='<section class="setup-section" data-project-platforms hidden><h3>Platforms and daily limits</h3><div class="setup-platforms">'+platformFields+'</div></section>';
 const team='<section class="setup-section setup-team"><h3>Assign members</h3>'+choices+'</section>';
 const fields='<input type="hidden" name="month" value="'+state.today.slice(0,7)+'"><div class="setup-grid"><div>'+brief+schedule+'</div><div>'+platforms+team+'</div></div>';
 const create='<details class="panel create-project project-setup"><summary>Create project</summary><form data-action="campaigns">'+fields+'<div class="setup-footer"><button type="submit">Create project</button></div></form></details>';
 const search='<label class="project-search">Find a project<input type="search" data-project-search placeholder="Search by project name"></label>';
 const tabs=['All','Active','Completed','Stopped','Scheduled'].map(label=>
  `<button type="button" class="secondary" data-phase="${label}" aria-pressed="${label==='All'}">${label}${label==='All'?' ('+state.campaigns.length+')':''}</button>`).join('');
 const board=state.campaigns.map(project=>{
  const phase=campaignPhase(project);
  return `<details class="project-record" data-life="${phase}" data-project-id="${project.id}" data-record="${escape(project.title.toLowerCase())}">
   <summary><span class="campaign-head">${campaignIdentity(project)}<span class="campaign-state">${phase}</span></span>
   <span class="campaign-stats">${campaignStats(project)}</span><span class="manage-strip">View details <b>Manage →</b></span></summary>
   <p class="campaign-approved">${projectApproved(project)}</p>${projectCard(project)}</details>`;
 }).join('');
 return create+`<section class="project-catalog">${search}<div class="campaign-tools">${tabs}
 <select data-campaign-order aria-label="Sort projects"><option value="new">Newest</option><option value="old">Oldest</option><option value="name">Name</option></select></div>
 <div class="project-records">${board}</div><p data-empty-projects ${board?'hidden':''}>No projects found.</p></section>`;
}
function campaignPhase(project){
 if(project.stopped)return 'Stopped';
 if(project.end_date&&project.end_date<state.today)return 'Completed';
 return project.start_date>state.today?'Scheduled':'Active';
}
function campaignStats(project){
 const groups=taskGroups(project.id).filter(group=>group.tasks.length);
 const stages=groups.map(group=>{
  const info=taskGroupStatus(group);
  return info.available?'active':info.category;
 });
 return [['Post tasks',groups.length],['Completed',stages.filter(x=>x==='completed').length],['To review',stages.filter(x=>x==='review').length]]
  .map(([label,count])=>`<span><b>${count}</b>${label}</span>`).join('');
}
function filterCatalog(catalog){
 const term=catalog.querySelector('[data-project-search]').value.trim().toLowerCase();
 const phase=catalog.querySelector('[data-phase][aria-pressed=true]').dataset.phase;
 for(const record of catalog.querySelectorAll('[data-record]')){
  record.hidden=!record.dataset.record.includes(term)||(phase!=='All'&&record.dataset.life!==phase);
 }
 catalog.querySelector('[data-empty-projects]').hidden=Boolean(catalog.querySelector('[data-record]:not([hidden])'));
}
app.addEventListener('input',event=>{
 if(event.target.matches('[data-project-search]'))filterCatalog(event.target.closest('.project-catalog'));
});
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-phase]');
 if(!button)return;
 const catalog=button.closest('.project-catalog');
 for(const item of catalog.querySelectorAll('[data-phase]'))item.setAttribute('aria-pressed',String(item===button));
 filterCatalog(catalog);
});
function sortCatalog(catalog){
 const order=catalog.querySelector('[data-campaign-order]').value;
 const list=catalog.querySelector('.project-records');
 const records=[...list.children];
 records.sort((a,b)=>order==='name'?a.dataset.record.localeCompare(b.dataset.record,undefined,{numeric:true}):
  (Number(a.dataset.projectId)-Number(b.dataset.projectId))*(order==='old'?1:-1));
 list.append(...records);
}
app.addEventListener('change',event=>{
 if(event.target.matches('[data-campaign-order]'))sortCatalog(event.target.closest('.project-catalog'));
});
;
function linkAssignments(){
 const groups=new Map();
 for(const task of state.tasks){
  if(!matchesAssignment(task))continue;
  if(task.urgent_deadline)continue;
  if(filter!=='All statuses' && task.status!==filter)continue;
  const key=JSON.stringify([task.campaign,task.member,task.due,task.title]);
  if(!groups.has(key))groups.set(key,{task,platforms:new Map()});
  const {platforms}=groups.get(key);
  const label=task.portal+' / '+task.status;
  platforms.set(label,(platforms.get(label)??0)+1);
 }
 const rows=Array.from(groups.values(),({task,platforms})=>{
  const coverage=Array.from(platforms,([label,count])=>'<li>'+escape(label)+(count>1?' &times; '+count:'')+'</li>').join('');
  return '<tr><td><strong>'+escape(task.campaignTitle)+'</strong><p>'+escape(task.title)+'</p></td><td>'+escape(task.name)+'</td><td>'+escape(displayDate(task.due))+'</td><td><ul class="coverage">'+coverage+'</ul></td></tr>';
 }).join('');
 const statuses=['All statuses','Assigned','Submitted','Changes requested','Approved','Rejected'];
 const selector='<label class="filter">Status<select id="status-filter">'+options(statuses,s=>s,s=>s)+'</select></label>';
 return '<section class="panel">'+selector+(rows?'<div class="table-scroll"><table class="workspace-table allocation"><thead><tr><th>Project and instructions</th><th>Team member</th><th>Due date</th><th>Platform and status</th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('No matching assignments.'))+'</section>';
}

let assignmentProject='';
let assignmentMember='';
let assignmentStatus='Submitted';
let assignmentSort='newest';
let assignmentGroup='',assignmentTitle='',assignmentSearch='';
let assignmentCategory='',assignmentCategoryKeys=new Set();
function matchesAssignment(row,includeSearch=true){
 const term=assignmentSearch.trim().toLowerCase();
 if(includeSearch&&term&&![row.title,row.name].some(name=>name?.toLowerCase().includes(term)))return false;
 const group=assignmentGroup&&state.teamGroups.find(g=>String(g.id)===assignmentGroup);
 const key=assignmentTaskKey(row);
 return (!assignmentGroup||group?.members.includes(row.member))&&(!assignmentTitle||key===assignmentTitle)&&(!assignmentCategory||assignmentCategoryKeys.has(key));
}
function matchesAssignmentStatus(row){
 return assignmentStatus==='All statuses'||row.status===assignmentStatus||assignmentStatus==='Needs review'&&['Submitted','Changes requested'].includes(row.status);
}
function assignmentSubmissionTimestamp(item){
 const value=String(item.created||'').replace(' ','T');
 return Date.parse(value.includes('T')&&!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)?value+'Z':value);
}
function sortAssignmentSubmissions(items,sort,titleFor=item=>item.title){
 const byTime=(a,b)=>(assignmentSubmissionTimestamp(b)||0)-(assignmentSubmissionTimestamp(a)||0)||Number(b.id||0)-Number(a.id||0);
 const byTask=(a,b)=>String(titleFor(a)||'').localeCompare(String(titleFor(b)||''),undefined,{numeric:true,sensitivity:'base'});
 return items.slice().sort((a,b)=>{
  if(sort==='oldest')return byTime(b,a);
  if(sort==='task-asc')return byTask(a,b)||byTime(a,b);
  if(sort==='task-desc')return byTask(b,a)||byTime(a,b);
  return byTime(a,b);
 });
}
function assignmentSubmissionTime(item){
 const timestamp=assignmentSubmissionTimestamp(item);
 if(!Number.isFinite(timestamp))return '';
 return '<time class="assignment-submitted-time" datetime="'+new Date(timestamp).toISOString()+'">'+escape(indiaTimestamp(timestamp))+'</time>';
}
function assignmentTaskSelector(groups){
 const selected=groups.find(group=>group.key===assignmentTitle);
 const title=selected?selected.task.title:'All tasks';
 const choices=[['review','Needs review'],['active','Active'],['completed','Completed']];
 const quick=choices.map(([key,label])=>'<button type="button" class="secondary" data-assignment-category="'+key+'" title="Task groups'+(key==='review'?' with submissions or requested changes':'')+'" aria-pressed="'+(assignmentCategory===key)+'">'+label+' ('+groups.filter(g=>g.summary.category===key).length+')</button>').join('');
 const categories=choices.map(([key,label])=>{
  const rows=sortedTaskGroups(groups,key);
  const buttons=rows.map(group=>{
   const task=group.task;
   const date=task.expires_at||task.urgent_deadline||task.end_date||task.due;
   const info=[task.campaignTitle||group.project.title,task.portal,date&&taskExpiry(task),group.summary.label,taskGroupCounts(group.summary)].filter(Boolean).join(' · ');
   return '<button type="button" class="secondary task-picker-option" data-assignment-task="'+escape(group.key)+'" data-task-status="'+group.summary.category+'" data-task-search="'+escape((task.title+' '+info).toLowerCase())+'" aria-pressed="'+(group.key===assignmentTitle)+'"><strong>'+escape(task.title)+'</strong><small>'+escape(info)+'</small></button>';
  }).join('');
  return '<details class="task-picker-group" '+(key==='completed'?'':'open')+'><summary>'+label+' ('+rows.length+')</summary><div>'+buttons+'</div></details>';
 }).join('');
 return '<div class="assignment-task-selector"><span>Task name</span><details class="task-picker"><summary aria-label="Choose task">'+escape(title)+'</summary><div class="task-picker-options"><input type="search" data-task-picker-search aria-label="Search tasks" placeholder="Search tasks or projects"><button type="button" class="secondary task-picker-option" data-assignment-task="" aria-pressed="'+(!assignmentTitle)+'">All tasks</button>'+categories+'<p data-task-picker-empty hidden>No matching tasks.</p></div></details></div>'+
  '<div class="assignment-category-filters"><button type="button" class="secondary" data-assignment-category="" aria-pressed="'+(!assignmentCategory)+'">All tasks ('+groups.length+')</button>'+quick+'</div>';
}
function reviewDecision(action,id,status,deleted=false,proof=null){
 const choices=['Approved','Changes requested','Rejected'].filter(value=>value!==status&&!(deleted&&value==='Changes requested'));
 const hash=proof?'<input type="hidden" name="proofHash" value="'+escape(proof.evidence_hash)+'">':'';
 const voting=proof?.task_key?.startsWith('vote-');
 const amount=voting?(status==='Approved'?'<strong>Voting · ₹'+Number(proof.voting_paise)/100+' approved</strong>':
  '<label class="vote-amount">Voting · Approval amount (₹)<input name="approvalAmount" type="number" min="1" max="15" step="1" inputmode="numeric" placeholder="₹1–15"><small>₹1 per verified comment · Max ₹15</small></label>'):'';
 const quick=status==='Submitted'?'<button type="button" data-approve>Approve</button>':'';
 const previous='<input type="hidden" name="previousStatus" value="'+escape(status)+'">';
 return form(action,previous+hash+amount+'<input type="hidden" name="submission" value="'+id+'">'+quick+'<select required name="status" aria-label="New status"><option value="">Choose status</option>'+options(choices,x=>x,x=>x)+'</select><input hidden disabled name="feedback" maxlength="1500" aria-label="Feedback" placeholder="Required feedback">','Save');
}
const listPages={posts:0,links:0,progress:0};
function listPage(items,key){
 const size=15,total=items.length,last=Math.max(0,Math.ceil(total/size)-1);
 const page=listPages[key]=Math.max(0,Math.min(last,listPages[key]));
 const start=page*size;
 const button=(label,index,position)=>'<button type="button" class="secondary" data-list="'+key+'" data-list-position="'+position+'" data-index="'+index+'" '+(index<0||index>last?'disabled':'')+'>'+label+'</button>';
 const navigation=position=>last?'<div class="review-pages" role="navigation" aria-label="'+({posts:'Task submissions',links:'Links',progress:'Member progress'}[key]||'Results')+' '+position+' pagination"><span>'+(start+1)+'–'+Math.min(start+size,total)+' of '+total+' · Page '+(page+1)+' of '+(last+1)+'</span>'+button('Previous',page-1,position)+button('Next',page+1,position)+'</div>':'';
 return {start,items:items.slice(start,start+size),nav:navigation('top'),bottomNav:navigation('bottom')};
}

const progressFilters={project:'',group:'',member:'',status:'',search:''};
function activeMemberRows(){
 const f=progressFilters;
 const projects=new Map(state.campaigns.filter(p=>p.taskBased&&!p.stopped&&(!f.project||String(p.id)===f.project)).map(p=>[p.id,p]));
 const eligible=new Set([...projects.values()].flatMap(p=>p.roster));
 const group=state.teamGroups.find(g=>String(g.id)===f.group);
 const rows=new Map();
 for(const m of state.members){
  if(!m.active||!eligible.has(m.id)||(f.group&&!group?.members.includes(m.id)))continue;
  rows.set(m.id,{member:m,active:0,submitted:0,complete:0,revisions:0,approved:0,rejected:0});
 }
 const proofs=new Map();
 for(const proof of state.engagementSubmissions){
  if(!proofs.has(proof.task))proofs.set(proof.task,[]);
  proofs.get(proof.task).push(proof);
 }
 for(const task of state.engagementTasks){
  const project=projects.get(task.campaign),row=rows.get(task.member);
  if(!row||!project||task.urgent_deadline||!project.roster.includes(task.member)||!taskWindowOpen(task,project))continue;
  const items=proofs.get(task.id)||[];
  row.active+=Math.max(1,Number(task.submission_limit)||1);
  for(const item of items){
   if(item.status==='Submitted')row.submitted++;
   if(item.status==='Approved')row.approved++;
   if(item.status==='Changes requested')row.revisions++;
   if(item.status==='Rejected')row.rejected++;
  }
  row.complete=row.submitted+row.approved;
 }
 return [...rows.values()].sort((a,b)=>(b.active-b.complete)-(a.active-a.complete)||a.member.name.localeCompare(b.member.name));
}
function progressTable(rows=activeMemberRows()){
 const f=progressFilters;
 const matches=rows.filter(({member:m,active,approved,rejected,complete,revisions})=>{
  if(f.member&&String(m.id)!==f.member)return false;
  if(![m.name,m.email].some(v=>v?.toLowerCase().includes(f.search.trim().toLowerCase())))return false;
  return !f.status||({'Pending':active>complete,'All complete':active>0&&active===complete,'No submissions':active>0&&!complete&&!revisions&&!rejected,'Changes requested':revisions>0,'No active tasks':!active})[f.status];
 });
 if(!matches.length)return empty('No members match these filters.');
 const page=listPage(matches,'progress');
 const body=page.items.map((r,index)=>'<tr><td class="row-number">'+(page.start+index+1)+'</td><td>'+memberIdentity(r.member)+'</td><td>'+r.active+'</td><td>'+r.submitted+'</td><td>'+r.approved+'</td><td>'+r.rejected+'</td><td>'+Math.max(0,r.active-r.complete)+'</td><td>'+r.revisions+'</td><td>'+(r.active?Math.round(100*r.complete/r.active)+'%':'—')+'</td></tr>').join('');
 return page.nav+'<div class="table-scroll"><table class="workspace-table"><thead><tr><th class="row-number" scope="col">#</th><th>Member</th><th>Assigned</th><th>Submitted</th><th>Approved</th><th>Rejected</th><th>Pending</th><th>Needs changes</th><th>Completion</th></tr></thead><tbody>'+body+'</tbody></table></div>';
}
function activeMemberProgress(){
 const f=progressFilters;
 function filter(key,label,all,choices){
  if(!choices.some(([id])=>String(id)===f[key]))f[key]='';
  return '<label>'+label+'<select data-progress-filter="'+key+'"><option value="">'+all+'</option>'+choices.map(([id,name])=>'<option value="'+escape(String(id))+'" '+(String(id)===f[key]?'selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label>';
 }
 const project=filter('project','Project','All projects',state.campaigns.filter(p=>p.taskBased&&!p.stopped).map(p=>[p.id,p.title]));
 const group=filter('group','Team','All teams',state.teamGroups.map(g=>[g.id,g.name]));
 const rows=activeMemberRows();
 const member=filter('member','Member','All members',rows.map(({member:m})=>[m.id,m.name+' · '+(m.email||m.id)]));
 const status=filter('status','Progress','All members',['Pending','All complete','No submissions','Changes requested','No active tasks'].map(x=>[x,x]));
 return '<section class="panel"><div class="assignment-filters">'+project+group+member+status+'<label>Search<input type="search" id="progress-search" placeholder="Name or email" value="'+escape(f.search)+'"></label></div><p>Active My Tasks only, excluding urgent work. Completion = (submitted + approved) / assigned submissions. Pending includes corrections and unfilled slots.</p><div id="progress-table">'+progressTable(rows)+'</div></section>';
}

function assignments(){
 return '<label class="assignment-search">Search by name<input id="assignment-search" type="search" placeholder="Task or member name" value="'+escape(assignmentSearch)+'"></label><div id="assignment-results">'+assignmentResults()+'</div>';
}
function reviewStatus(status){
 const mark={'Submitted':'✓','Approved':'✓','Rejected':'✓','Changes requested':'↻'}[status];
 if(!mark)return badge(status);
 return `<span class="review-mark mark-${statusKey(status)}" role="img" title="${escape(status)}" aria-label="${escape(status)}">${mark}</span>`;
}
function reviewPlatform(platform){
 return `<span class="review-platform platform-${platformKey(platform)}" role="img" title="${escape(platform)}" aria-label="${escape(platform)}">${socialLogo(platform)}</span>`;
}
function instructionButton(task){
 if(!task?.instructions?.trim())return '';
 return `<button type="button" class="secondary review-instructions" data-instructions="${task.id}" aria-haspopup="dialog" aria-label="View instructions for ${escape(task.title)}">Instructions</button>`;
}
function openInstructions(id){
 const task=state.engagementTasks.find(t=>String(t.id)===id);
 if(!task)return;
 const dialog=document.createElement('dialog');
 dialog.className='review-instruction-sheet';
 dialog.setAttribute('aria-labelledby','instruction-heading');
 dialog.innerHTML=`<div class="instruction-head"><h2 id="instruction-heading">Task instructions</h2><button type="button" class="secondary" autofocus>Close</button></div>
  <strong>${escape(task.title)}</strong><p>${escape(task.instructions)}</p>`;
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 app.append(dialog);
 dialog.showModal();
}
function assignmentResults(){
 const projects=state.campaigns;
 const project=projects.find(item=>String(item.id)===assignmentProject);
 const projectSelect='<label>Project<select data-assignment-filter="project"><option value="">All projects</option>'+projects.map(item=>'<option value="'+item.id+'" '+(String(item.id)===assignmentProject?'selected':'')+'>'+escape(item.title)+'</option>').join('')+'</select></label>';
 if(!state.teamGroups.some(g=>String(g.id)===assignmentGroup))assignmentGroup='';
 const team=state.teamGroups.find(g=>String(g.id)===assignmentGroup);
 const inTeam=row=>!team||team.members.includes(row.member);
 const groups=taskGroups(assignmentProject,true).map(group=>({...group,tasks:group.tasks.filter(inTeam),proofs:group.proofs.filter(inTeam)})).filter(group=>group.tasks.length||group.proofs.length).map(group=>({...group,summary:taskGroupStatus(group)}));
 assignmentCategoryKeys=new Set(groups.filter(group=>group.summary.category===assignmentCategory).map(group=>group.key));
 if(assignmentTitle&&!groups.some(group=>group.key===assignmentTitle))assignmentTitle='';
 const available=groups.flatMap(group=>[...group.tasks,...group.proofs.filter(proof=>proof.name)]);
 const groupSelect='<label>Team / group<select data-assignment-filter="group"><option value="">All teams</option>'+state.teamGroups.map(g=>'<option value="'+g.id+'" '+(String(g.id)===assignmentGroup?'selected':'')+'>'+escape(g.name)+'</option>').join('')+'</select></label>';
 const titleSelect=assignmentTaskSelector(groups);
 const votingSelected=groups.find(g=>g.key===assignmentTitle)?.task.task_key?.startsWith('vote-');
 const votingHelp=votingSelected?'<p class="vote-review-note"><strong>Instagram voting</strong> · Verify the visible comments for each ID. Enter ₹1 per eligible comment, up to ₹15 per proof. AI counts are estimates.</p>':'';
 const members=[...new Map(available.filter(row=>matchesAssignment(row,false)).map(task=>[task.member,task.name])).entries()];
 if(!members.some(([id])=>String(id)===assignmentMember))assignmentMember='';
 const memberSelect='<label>Member<select data-assignment-filter="member"><option value="">All members</option>'+members.map(([id,name])=>'<option value="'+id+'" '+(String(id)===assignmentMember?'selected':'')+'>'+escape(name)+'</option>').join('')+'</select></label>';
 const statusSelect='<label>Status<select data-assignment-filter="status">'+['Submitted','Needs review','Changes requested','Approved','Rejected','All statuses'].map(value=>'<option '+(value===assignmentStatus?'selected':'')+'>'+value+'</option>').join('')+'</select></label>';
 const sortSelect='<label>Sort by<select data-assignment-filter="sort">'+
  [['newest','Submission time · newest first'],['oldest','Submission time · oldest first'],['task-asc','Task name · A–Z'],['task-desc','Task name · Z–A']]
   .map(([value,label])=>'<option value="'+value+'" '+(value===assignmentSort?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
 const proofs=state.engagementSubmissions.filter(proof=>matchesAssignment(proof)&&(!assignmentProject||String(proof.campaign)===assignmentProject)&&(!assignmentMember||String(proof.member)===assignmentMember));
 const statusCount=proofs.filter(matchesAssignmentStatus).length;
 const posts=listPage(sortAssignmentSubmissions(proofs.filter(matchesAssignmentStatus),assignmentSort),'posts');
 const instructions=new Map((state.engagementTasks||[]).map(task=>[task.id,task]));
 const legend='<div class="review-legend" aria-label="Submission status key">'+['Submitted','Approved','Rejected','Changes requested'].map(status=>'<span>'+reviewStatus(status)+status+'</span>').join('')+'</div>';
 const rows=posts.items.map((proof,index)=>{
  const mode=engagementMode(proof);
  const link=(mode==='link'||mode==='both')&&proof.evidence?'<a href="'+escape(proof.evidence)+'" target="_blank" rel="noopener noreferrer">Open link</a>':'';
  const image=(mode==='screenshot'||mode==='both')?'<a href="/api/engagement-evidence?id='+proof.id+'&amp;portal=admin" data-view-screenshot>View screenshot</a>':'';
  const decision=reviewDecision('reviewEngagement',proof.id,proof.status,proof.task_deleted,proof);
  return '<tr><td class="row-number">'+(posts.start+index+1)+'</td><td>'+escape(proof.campaignTitle)+'</td><td>'+taskTitleLink(proof)+instructionButton(instructions.get(proof.task))+'</td><td>'+escape(proof.name)+commentName(proof)+'</td><td>'+reviewPlatform(proof.portal)+'</td><td>'+reviewStatus(proof.status)+'</td><td>'+link+' '+image+assignmentSubmissionTime(proof)+extractedComment(proof)+'</td><td>'+decision+'</td></tr>';
 }).join('');
 const correctionHint=assignmentStatus==='Submitted'&&proofs.some(proof=>proof.status==='Changes requested')?' Requested changes are available under Needs review.':'';
 const table=rows?'<div class="table-scroll"><table class="workspace-table review-grid"><thead><tr><th class="row-number" scope="col">#</th><th>Project</th><th>Task</th><th>Member</th><th>Platform</th><th class="review-status-heading">Status</th><th>Proof</th><th>Change status</th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('No task submissions match these filters.'+correctionHint);
 const summary='<section class="panel"><div class="assignment-filters">'+projectSelect+groupSelect+titleSelect+memberSelect+statusSelect+sortSelect+'</div>'+votingHelp+'<div class="assignment-summary"><p><strong>'+statusCount+' '+(assignmentStatus==='All statuses'?'matching':assignmentStatus.toLowerCase())+'</strong> &middot; '+proofs.length+' task submissions</p><button type="button" class="secondary" data-member-report '+(assignmentMember?'':'disabled title="Select a member first"')+'>Download member breakdown (.xlsx)</button></div>'+legend+posts.nav+table+posts.bottomNav+'</section>';
 const linkTasks=state.tasks.filter(row=>matchesAssignment(row)).filter(task=>!assignmentProject||String(task.campaign)===assignmentProject).filter(task=>!assignmentMember||String(task.member)===assignmentMember);
 const linkTasksById=new Map(linkTasks.map(task=>[task.id,task]));
 const links=listPage(sortAssignmentSubmissions(state.submissions.filter(item=>linkTasksById.has(item.task)&&matchesAssignmentStatus(item)),assignmentSort,item=>linkTasksById.get(item.task)?.title),'links');
 const linkRows=links.items.map((item,index)=>{
  const task=linkTasksById.get(item.task);
  return '<tr><td class="row-number">'+(links.start+index+1)+'</td><td>'+escape(task.campaignTitle)+'</td><td>'+escape(task.title)+'</td><td>'+escape(task.name)+'</td><td>'+reviewPlatform(task.portal)+'</td><td><a href="'+escape(item.link)+'" target="_blank" rel="noopener noreferrer">Open link</a>'+assignmentSubmissionTime(item)+'</td><td>'+reviewStatus(item.status)+'</td><td>'+reviewDecision('review',item.id,item.status)+'</td></tr>';
 }).join('');
 const linksPanel='<section class="panel"><h2>Links</h2>'+links.nav+(linkRows?'<div class="table-scroll"><table class="workspace-table review-grid"><thead><tr><th class="row-number" scope="col">#</th><th>Project</th><th>Task</th><th>Member</th><th>Platform</th><th>Link</th><th class="review-status-heading">Status</th><th>Change status</th></tr></thead><tbody>'+linkRows+'</tbody></table></div>':empty('No links match these filters.'))+links.bottomNav+'</section>';
 return summary+linksPanel+'<details class="assignment-legacy"><summary>Link assignments</summary>'+linkAssignments()+'</details>';
}
function monthlyProgress(project){
 if(project.taskBased)return engagementProjectProgress(project);
 if(project.duration_target==null&&project.monthlyTarget==null&&project.monthlyRequired===0)return '';
 const approved=project.personal?.approved??project.monthlyApproved;
 const target=project.personal?.target??project.monthlyRequired;
 const label=project.progressLabel??(project.personal?'Your project share':'Project progress');
 const percent=target?Math.min(100,Math.round(100*approved/target)):0;
 return '<div class="monthly-progress"><div class="task-top"><span>'+label+' &middot; '+(project.duration_target!=null?'Full project duration':monthLabel())+'</span><strong>'+percent+'%</strong></div><progress value="'+percent+'" max="100" aria-label="'+label+'"></progress><p>'+approved+' of '+target+' required links approved</p></div>';
}
function platformProgress(project,member=state.user.id){
 const tasks=state.tasks.filter(task=>task.campaign===project.id && task.member===member && !task.urgent_deadline &&
  (project.duration_target!=null ? task.due>=project.start_date && task.due<=project.end_date : task.due.startsWith(state.today.slice(0,7))));
 const limits=project.portalLimits||{};
 const platforms=[...new Set([...Object.keys(limits),...tasks.map(task=>task.portal)])].sort();
 if(!platforms.length)return empty('No platform assignments.');
 const weighted=project.platform_plan && project.monthlyTarget!=null && Object.keys(limits).length>0;
 const weight=Object.values(limits).reduce((sum,n)=>sum+Number(n),0);
 const cards=platforms.map(portal=>{
  const assigned=tasks.filter(task=>task.portal===portal);
  const protectedCount=t=>['Approved','Submitted','Changes requested'].includes(t.status);
  const fixed=assigned.filter(protectedCount).length;
  const numerator=project.personal.target*(limits[portal]||0);
  return {portal,fixed,approved:assigned.filter(task=>task.status==='Approved').length,
   target:weighted?Math.floor(numerator/weight):project.roster&&!project.roster.includes(member)?fixed:assigned.length,remainder:weighted?numerator%weight:0};
 });
 if(weighted){
  const leftover=project.personal.target-cards.reduce((sum,card)=>sum+card.target,0);
  [...cards].sort((a,b)=>b.remainder-a.remainder).slice(0,leftover).forEach(card=>card.target++);
  let excess=0;
  for(const card of cards){excess+=Math.max(0,card.fixed-card.target);card.target=Math.max(card.fixed,card.target);}
  for(const card of [...cards].sort((a,b)=>(b.target-b.fixed)-(a.target-a.fixed))){
   const take=Math.min(excess,card.target-card.fixed);card.target-=take;excess-=take;
  }
 }
 return '<section class="member-platforms"><h3>Platform targets</h3>'+
 (weighted?'<p>Planned split of your project share, based on daily platform limits.</p>':'')+
 '<div class="platform-grid">'+cards.map(({portal,target,approved})=>{
  const percent=target?Math.min(100,Math.round(100*approved/target)):0;
  return '<div class="platform-tile platform-'+platformKey(portal)+'"><strong>'+platformChip(portal)+'</strong><span>'+(target?percent+'%':'&mdash;')+'</span><div><b>'+approved+'</b> / '+target+' approved</div><progress aria-label="'+escape(portal)+' progress" value="'+percent+'" max="100"></progress></div>';
 }).join('')+'</div></section>';
}
function teamMonthlyProgress(){
 if(!state.campaigns.length)return panel('Project progress',empty('Project progress appears here after an admin assigns you work.'));
 const projectIds=new Set(state.campaigns.map(project=>project.id));
 const approvedLinks=state.submissions.filter(item=>item.status==='Approved'&&item.member===state.user.id&&projectIds.has(item.campaign)).length;
 const approvedProofs=state.engagementSubmissions.filter(item=>item.status==='Approved'&&item.member===state.user.id&&projectIds.has(item.campaign)).length;
 const total=panel('Total approved across all projects','<strong class="salary-amount">'+(approvedLinks+approvedProofs)+'</strong><p>'+approvedLinks+' approved links &middot; '+approvedProofs+' approved task submissions</p>');
 return total+state.campaigns.map(project=>panel(escape(project.title),projectDates(project)+'<p>'+projectApproved(project,state.user.id)+'</p>')).join('');
}
function teamHomeMetrics(projectId=null){
 const projects=state.campaigns.filter(p=>projectId==null||p.id===projectId);
 const {assigned,completed,approved,changes,rejected}=projects.reduce((total,p)=>{
  for(const key of Object.keys(total))total[key]+=Number(p.teamMetrics?.[key])||0;
  return total;
 },{assigned:0,completed:0,approved:0,changes:0,rejected:0});
 return {projects:projects.length,assigned,completed,approved,rate:assigned?Math.min(100,Math.round(100*completed/assigned)):0,changes,rejected};
}
function homeMetric(label,value,{icon='',tone='',hint='',progress=null}={}){
 const details=hint?' title="'+escape(hint)+'"':'';
 const marker=icon?'<span class="home-metric-icon" aria-hidden="true">'+proofIcon(icon)+'</span>':'';
 const bar=progress===null?'':'<div class="home-metric-progress"><small>'+progress.completed+' / '+progress.assigned+'</small><progress aria-label="'+escape(label)+'" value="'+progress.rate+'" max="100"></progress></div>';
 return '<div class="home-metric" data-tone="'+tone+'"'+details+'><div class="home-metric-copy"><span>'+label+'</span><strong>'+value+'</strong></div>'+marker+bar+'</div>';
}
function activeProjectCounts(){
 const projects=new Map(state.campaigns.map(project=>[project.id,project]));
 const counts=new Map();
 const proofs=new Map();
 for(const item of state.engagementSubmissions){
  if(!proofs.has(item.task))proofs.set(item.task,[]);
  proofs.get(item.task).push(item);
 }
 for(const task of state.engagementTasks){
  const project=projects.get(task.campaign);
  if(!project?.taskBased||task.urgent_deadline||!taskVisible(task,project))continue;
  const items=proofs.get(task.id)||[];
  // After expiry only the specific corrections are still actionable.
  const open=taskWindowOpen(task,project);
  const {remaining,revisions}=proofProgress(task,items);
  const pending=open?remaining+revisions:items.filter(correctionOpen).length;
  counts.set(project.id,(counts.get(project.id)||0)+pending);
 }
 for(const project of state.campaigns){
  if(project.taskBased||project.stopped)continue;
  const available=project.platform_plan
   ?(taskWindowOpen({},project)?Object.values(project.remaining).reduce((sum,n)=>sum+Number(n),0):0)
   :state.tasks.filter(t=>t.campaign===project.id&&!t.urgent_deadline&&taskVisible(t,project)&&
     (t.status==='Changes requested'||(t.status==='Assigned'&&taskWindowOpen(t,project)))).length;
  counts.set(project.id,Math.max(0,Math.min(available,project.personal?.availableToday??Infinity)));
 }
 return counts;
}
function myProjects(){
 const activeCounts=activeProjectCounts();
 const total=teamHomeMetrics();
 const completedHint='Submitted for review or approved. Excludes rejected proofs and outstanding corrections.';
 const rateHint='Completed submissions divided by assigned submissions.';
 const summary='<section class="panel member-home-summary" aria-label="Overall analysis"><div class="member-home-heading"><h2>Analysis</h2><span>All projects</span></div><div class="member-home-grid">'+
  homeMetric('Assigned projects',total.projects,{icon:'calendar'})+
  homeMetric('Submissions assigned',total.assigned,{icon:'history'})+
  homeMetric('Submissions completed',total.completed,{icon:'check',tone:'success',hint:completedHint})+
  homeMetric('Completion rate',total.rate+'%',{hint:rateHint,progress:total})+
  homeMetric('Changes requested',total.changes,{icon:'clock',tone:'warning'})+
  homeMetric('Rejected',total.rejected,{icon:'info',tone:'danger'})+'</div></section>';
 const projects=state.campaigns.map(project=>{
  const metrics=teamHomeMetrics(project.id);
  const left=activeCounts.get(project.id)||0;
  return '<article class="panel member-project"><div class="member-home-heading"><h3>'+escape(project.title)+'</h3><span class="project-remaining" title="Active submissions including corrections, excluding urgent tasks">'+left+' submission'+(left===1?'':'s')+' left</span></div>'+
   '<div class="member-project-metrics">'+
   homeMetric('Assigned',metrics.assigned)+homeMetric('Completed',metrics.completed,{hint:completedHint})+
   homeMetric('Approved',metrics.approved,{tone:'success'})+homeMetric('Rejected',metrics.rejected,{tone:'danger'})+
   homeMetric('Rate',metrics.rate+'%',{hint:rateHint,progress:metrics})+
   homeMetric('Changes requested',metrics.changes,{tone:'warning'})+'</div>'+
   '<button class="member-project-open" data-project="'+project.id+'"><span>'+(project.taskBased?'Open project tasks':state.drafts[project.id]?.length?'Resume draft':'Submit a link')+'</span>'+proofIcon('arrow')+'</button></article>';
 }).join('');
 return summary+'<section class="member-home-projects"><h2>My projects</h2>'+(projects?'<div class="member-projects">'+projects+'</div>':empty('Projects appear here after an admin assigns you work.'))+'</section>';
}
let teamSearch='',directoryGroup='',directoryView='current';
let teamPage=0;
async function openProfile(root,memberId){
 if(!memberId)root.textContent='Loading profile...';
 try{
  const {showProfile}=await withLoading(()=>import('./member-profile.js'));
  if(root.isConnected&&tab===(memberId?'Team':'Profile'))await showProfile(root,memberId,request,escape,socialLogo,flash);
 }catch(error){
  if(error.status===401){await login();return;}
  if(memberId)message(error.message);
  else root.textContent=error.message;
 }
}
function membershipIndex(){
 const groups=new Map(state.members.map(m=>[m.id,[]]));
 for(const group of state.teamGroups)for(const id of group.members)groups.get(id)?.push(group);
 return groups;
}
function directoryRows(){
 const query=teamSearch.trim().toLowerCase();
 const groups=membershipIndex();
 const matches=state.members.filter(m=>{
  if(Boolean(m.archived_at)!==(directoryView==='archived'))return false;
  const teams=groups.get(m.id);
  if(directoryGroup==='none'&&teams.length)return false;
  if(directoryGroup&&directoryGroup!=='none'&&!teams.some(g=>String(g.id)===directoryGroup))return false;
  return [m.name,m.email].some(v=>v?.toLowerCase().includes(query));
 });
 if(!matches.length)return empty(query||directoryGroup?'No matching members.':directoryView==='archived'?'No archived members yet.':'No team members yet.');
 const size=5;
 teamPage=Math.min(teamPage,Math.ceil(matches.length/size)-1);
 const start=teamPage*size;
 const rows=matches.slice(start,start+size).map(m=>{
  const id='<input type="hidden" name="member" value="'+m.id+'">';
  const access=!m.archived_at&&(m.active||m.email)?'<form data-action="memberAccess">'+id+'<input type="hidden" name="active" value="'+(!m.active)+'"><button type="submit" class="secondary '+(m.active?'revoke-access':'restore-access')+'">'+(m.active?'Revoke access':'Restore access')+'</button></form>':'';
  const archive='<form data-action="'+(m.archived_at?'restoreMember':'archiveMember')+'">'+id+
   '<input type="hidden" name="email" value="'+escape(m.email)+'"><input type="hidden" name="confirmation" value="'+escape(m.name)+'">'+
   (m.archived_at?'<input type="hidden" name="archived_at" value="'+escape(m.archived_at)+'"><button type="submit" class="secondary restore-access">Restore member</button>':'<button type="submit" class="secondary archive-member">Archive</button>')+'</form>';
  const profile='<button type="button" class="secondary" data-member-profile="'+m.id+'" aria-label="View profile for '+escape(m.name)+'">View profile</button>';
  const names=groups.get(m.id).map(g=>g.name).join(', ');
  const status=m.archived_at?'Archived':m.active?'Active':'Revoked';
  return '<tr><th scope="row">'+escape(m.name)+'<small class="directory-teams">'+escape(names||'No team')+'</small></th><td>'+escape(m.email||'No email linked')+'</td><td>'+status+'</td><td><div class="directory-actions">'+profile+access+archive+'</div></td></tr>';
 }).join('');
 const pages=matches.length>size?'<div class="review-pages"><span>'+ (start+1)+'&ndash;'+Math.min(start+size,matches.length)+' of '+matches.length+'</span><button class="secondary" data-team-page="-1" '+(!start?'disabled':'')+'>Previous</button><button class="secondary" data-team-page="1" '+(start+size>=matches.length?'disabled':'')+'>Next</button></div>':'';
 return '<div class="table-scroll"><table class="workspace-table team-directory"><thead><tr><th>Name</th><th>Google email</th><th>Access</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+pages;
}

function groupRoster(members){
 return members.length?'<ul class="group-roster">'+members.map(m=>'<li>'+memberIdentity(m)+'</li>').join('')+'</ul>':empty('No active members.');
}
function teamGroupsPanel(){
 const index=membershipIndex();
 const active=state.members.filter(m=>m.active);
 const free=active.filter(m=>!index.get(m.id).length);
 const groups=state.teamGroups.map(group=>{
  const members=active.filter(m=>group.members.includes(m.id));
  return '<details class="team-group-item"><summary><strong>'+escape(group.name)+'</strong><span>'+members.length+' active</span></summary>'+
   '<div data-group-view>'+groupRoster(members)+
   '<div class="group-actions"><button type="button" class="secondary" data-edit-group="'+group.id+'">Edit group</button>'+
   form('deleteTeamGroup','<input type="hidden" name="groupId" value="'+group.id+'">','Delete group')+'</div></div></details>';
 }).join('');
 return panel('Team groups','<div class="group-board"><div class="group-actions"><small>'+state.teamGroups.length+' groups · '+free.length+' unassigned</small>'+
  '<button type="button" data-edit-group="" '+(free.length?'':'disabled')+'>+ Create group</button></div>'+
  '<small>One group per member. Existing assignments stay unchanged.</small>'+
  '<div data-create-slot></div><details class="unassigned-members"><summary>Unassigned members <span>'+free.length+'</span></summary>'+
  (free.length?groupRoster(free):empty('No unassigned active members.'))+'</details><div class="team-group-list">'+(groups||empty('No groups yet.'))+'</div></div>');
}
function teamGroupEditor(group,index){
 const rows=state.members.filter(m=>m.active&&(group?.members.includes(m.id)||!index.get(m.id).length)).map(m=>
  '<label class="group-person"><input type="checkbox" name="members" value="'+m.id+'" '+(group?.members.includes(m.id)?'checked':'')+'><span>'+memberIdentity(m)+'</span></label>').join('');
 return '<form data-action="teamGroup">'+(group?'<input type="hidden" name="groupId" value="'+group.id+'">':'')+
  input('Group name','name','maxlength="60" value="'+escape(group?.name||'')+'"')+
  '<fieldset class="group-member-list"><legend data-selected-count></legend><div class="group-people" data-picked>'+rows+'</div>'+
  '<small data-selection-hint></small></fieldset>'+
  '<div class="group-actions"><label>Available members<input type="search" data-group-search placeholder="Name or email"></label>'+
  '<button type="button" class="secondary" data-add-shown>Add shown</button></div>'+
  '<div class="group-people" data-available></div><small data-no-results></small>'+
  '<div class="group-actions"><button type="button" class="secondary" data-cancel-group>Cancel</button><button type="submit">'+(group?'Save group':'Create group')+'</button></div></form>';
}
function updateGroupEditor(editor){
 const picked=editor.querySelector('[data-picked]'),available=editor.querySelector('[data-available]');
 const query=editor.querySelector('[data-group-search]').value.trim().toLowerCase();
 let selected=0,shown=0,total=0;
 for(const box of editor.querySelectorAll('[name=members]')){
  const row=box.closest('label'),dest=box.checked?picked:available;
  if(row.parentElement!==dest)dest.append(row);
  row.hidden=!box.checked&&!row.textContent.toLowerCase().includes(query);
  if(box.checked)selected++;
  else {total++;if(!row.hidden)shown++;}
 }
 editor.querySelector('[data-selected-count]').textContent='Selected ('+selected+')';
 editor.querySelector('[data-selection-hint]').textContent=selected?'Uncheck to remove from this group.':'Choose at least one member below.';
 editor.querySelector('[data-no-results]').textContent=shown?'':total?'No matching members.':'No more unassigned members.';
 const add=editor.querySelector('[data-add-shown]');
 add.textContent='Add shown ('+shown+')';
 add.disabled=!shown;
 editor.querySelector('[type=submit]').disabled=!selected;
}
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-edit-group],[data-cancel-group],[data-add-shown]');
 if(!button)return;
 const board=button.closest('.group-board');
 if(button.hasAttribute('data-add-shown')){
  const editor=button.form;
  for(const box of editor.querySelectorAll('[data-available] label:not([hidden]) input'))box.checked=true;
  editor.dataset.edited='true';
  updateGroupEditor(editor);
  return;
 }
 const old=board.querySelector('form[data-action=teamGroup]');
 if(old){
  if(old.dataset.edited&&!confirm('Discard unsaved group changes?'))return;
  const host=old.closest('.team-group-item');
  old.remove();
  if(host)host.querySelector('[data-group-view]').hidden=false;
  board.querySelector('[data-edit-group=""]').hidden=false;
  if(button.hasAttribute('data-cancel-group')){
   (host||board).querySelector('[data-edit-group]').focus();
   return;
  }
 }
 const group=state.teamGroups.find(g=>String(g.id)===button.dataset.editGroup);
 const host=button.closest('.team-group-item')||board.querySelector('[data-create-slot]');
 if(group)host.querySelector('[data-group-view]').hidden=true;
 else button.hidden=true;
 host.insertAdjacentHTML('beforeend',teamGroupEditor(group,membershipIndex()));
 const editor=host.querySelector('form[data-action=teamGroup]');
 updateGroupEditor(editor);
 editor.elements.namedItem('name').focus();
});
app.addEventListener('input',event=>{
 const editor=event.target.form;
 if(editor?.dataset.action==='teamGroup'&&event.target.matches('[name=members],[data-group-search]'))updateGroupEditor(editor);
});

let socialSearch='';
function instagramRows(){
 const query=socialSearch.trim().toLowerCase();
 const groups=membershipIndex();
 const rows=[];
 let count=0;
 for(const member of state.members){
  if(member.archived_at)continue;
  const match=[member.name,member.email,'#'+member.id].some(value=>String(value||'').toLowerCase().includes(query));
  const handles=(member.instagram||[]).map(value=>value.replace(/^@+/,'')).filter(handle=>match||('@'+handle).toLowerCase().includes(query));
  if(!match&&!handles.length)continue;
  count+=handles.length;
  const teams=groups.get(member.id).map(group=>group.name).join(', ')||'Unassigned';
  for(const handle of handles.length?handles:[null]){
   let profile='<span class="missing-handle">Not provided</span>';
   if(handle){
    const label=escape('@'+handle);
    profile=/^[a-zA-Z0-9_][a-zA-Z0-9_.]{0,29}$/.test(handle)?
     '<a href="https://www.instagram.com/'+handle+'/" target="_blank" rel="noopener noreferrer">'+label+'</a>':label;
   }
   rows.push('<tr><th scope="row">'+memberIdentity(member)+(member.active?'':' <small>Inactive</small>')+'</th><td>'+escape(teams)+'</td><td>'+profile+'</td></tr>');
  }
 }
 if(!rows.length)return empty(query?'No members or handles match your search.':'No members yet.');
 return '<p role="status">'+count+' Instagram '+(count===1?'handle':'handles')+'</p><div class="table-scroll"><table class="workspace-table instagram-table" aria-label="Member Instagram accounts"><thead><tr><th>Member</th><th>Team</th><th>Instagram handle</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
function socialAccounts(){
 return panel('Instagram accounts','<label class="social-search">Search members or handles<input type="search" id="social-search" placeholder="Name, email or @handle" value="'+escape(socialSearch)+'"></label><div id="instagram-results">'+instagramRows()+'</div>');
}
function team(){
 const existing=state.members.filter(member=>!member.email&&!member.archived_at);
 const email=input('Google email','email','type="email" maxlength="254"');
 const link=existing.length ? '<h2>Link existing team member</h2>'+form('members',select('Team member','member',options(existing,m=>m.id,m=>m.name+' (ID '+m.id+')'))+email,'Link Google account') : '';
 const add='<details class="panel create-project"><summary>Add team member</summary>'+form('members',input('Name','name','maxlength="60"')+email,'Grant team access')+link+'</details>';
 if(directoryGroup!=='none'&&!state.teamGroups.some(g=>String(g.id)===directoryGroup))directoryGroup='';
 const filter='<label>Team<select id="directory-group"><option value="">All teams</option><option value="none" '+(directoryGroup==='none'?'selected':'')+'>No team</option>'+
  state.teamGroups.map(g=>'<option value="'+g.id+'" '+(directoryGroup===String(g.id)?'selected':'')+'>'+escape(g.name)+'</option>').join('')+'</select></label>';
 const archived=state.members.filter(member=>member.archived_at).length;
 const views='<div class="directory-views" role="group" aria-label="Member directory">'+
  '<button type="button" class="secondary" data-directory-view="current" aria-pressed="'+(directoryView==='current')+'">Current members ('+(state.members.length-archived)+')</button>'+
  '<button type="button" class="secondary" data-directory-view="archived" aria-pressed="'+(directoryView==='archived')+'">Archived members ('+archived+')</button></div>';
 return add+teamGroupsPanel()+panel('Team directory',views+'<div class="directory-filters">'+filter+'<label class="filter">Search members<input id="team-search" type="search" placeholder="Name or email" value="'+escape(teamSearch)+'"></label></div><div id="team-results">'+directoryRows()+'</div>');

}
function overview(){
 const stages=['Assigned','Submitted','Changes requested','Approved','Rejected'];
 const counts=stages.map(stage=>state.tasks.filter(task=>task.status===stage).length);
 const posts=stages.slice(1).map(stage=>state.engagementSubmissions.filter(row=>row.status===stage).length);
 const legend=stages.map((stage,i)=>'<li><span class="stage-dot stage-'+i+'"></span>'+stage+'<strong>'+counts[i]+'</strong></li>').join('');
 const projects=state.campaigns.slice(0,4).map(project=>`
  <li><details><summary>${campaignIdentity(project)}<span class="expand-mark">⌄</span></summary>
  <p>${projectApproved(project)}</p><button class="secondary" data-tab="Projects" data-open-campaign="${project.id}">Manage project →</button></details></li>`).join('');
 return `<div class="overview-grid">
  <section class="panel"><div class="dash-title">${navigationIcon('Projects')}<div><h2>Project directory</h2><small>Manage your campaigns</small></div>
  <button class="secondary" data-tab="Projects">Manage projects →</button></div>
  ${projects?'<ul class="directory">'+projects+'</ul>':empty('Create your first project to start assigning work.')}</section>
  <section class="panel"><div class="dash-title">${navigationIcon('Member progress')}<div><h2>Assignment progress</h2><small>Track link assignments by status</small></div></div>
  <div class="dash-progress"><ul class="stage-list">${legend}</ul>${adminArt('Submissions')}</div></section>
  </div><section class="panel dash-posts"><h2>Post submissions</h2><div class="pay-cards">${posts.map((count,i)=>`<div><small>${stages[i+1]}</small><strong>${count}</strong></div>`).join('')}</div></section>
  <button class="secondary dash-tip" data-tab="Submissions">${navigationIcon('Review queue')}<span>Review submissions<small>Check proofs and update assignment status</small></span>›</button>`;
}
const adminDescriptions={
 'Sub-admins':'Choose who can manage each workspace tab',
 Overview:'Here’s what’s happening with your campaigns.',
 Projects:'Manage and track your campaigns',
 Tasks:'Create and manage tasks by project',
 Submissions:'Review and manage submissions',
 'Member progress':'Track team performance',
 'Urgent tasks':'Handle time-sensitive tasks first',
 Team:'Manage your team and groups',
 'Social Accounts':'Manage Instagram handles',
 Notifications:'Send alerts and check device access',
 Email:'Send messages to your team',
 Salary:'Track monthly earnings and payouts',
 Finance:'Manage income and expenses'
};
function adminArt(name){
 const shapes={
  Overview:'<path d="M48 10Q52 38 75 41Q52 45 48 71Q44 45 21 41Q44 38 48 10M81 56Q83 69 94 71Q83 73 81 86Q79 73 68 71Q79 69 81 56"/>',
  Projects:'<path d="M8 31Q8 21 18 21H40L50 30H83Q92 30 92 40V79H8Z"/><rect x="8" y="37" width="84" height="48" rx="9" fill="var(--art-light)"/>',
  Submissions:'<rect x="18" y="15" width="63" height="75" rx="9"/><rect x="24" y="21" width="51" height="62" rx="5" fill="var(--theme-panel)"/><rect x="35" y="9" width="29" height="16" rx="5"/><path d="M32 38l3 3 6-7m6 4h19M32 53l3 3 6-7m6 4h19M32 68l3 3 6-7" fill="none" stroke="var(--art-light)" stroke-width="4"/><circle cx="76" cy="69" r="17"/><path d="M68 69l6 6 10-12" stroke="white" stroke-width="4" fill="none"/>',
  Team:'<circle cx="23" cy="38" r="12"/><circle cx="77" cy="38" r="12"/><rect x="5" y="53" width="90" height="27" rx="13"/><circle cx="50" cy="31" r="16"/><rect x="30" y="49" width="40" height="35" rx="15"/>',
  'Member progress':'<path d="M10 85V66H26V85M36 85V51H52V85M62 85V35H78V85M5 53L37 28L51 34L75 13L69 7L94 5L89 29L82 21L53 45L38 39L10 61"/>',
  'Urgent tasks':'<circle cx="50" cy="54" r="36"/><circle cx="50" cy="54" r="28" fill="var(--theme-panel)"/><path d="M8 32Q6 3 34 9ZM92 32Q94 3 66 9ZM47 33H53V56L38 68L34 63L47 53Z"/>',
  Notifications:'<path d="M17 76Q10 74 20 60L24 37Q28 17 45 17V10H55V17Q72 17 76 37L80 60Q90 74 83 76ZM38 79H62Q50 103 38 79"/><circle cx="74" cy="23" r="12" fill="#f44c80"/>',
  Email:'<rect x="7" y="23" width="86" height="57" rx="8"/><path d="M10 28L50 56L90 28" stroke="var(--art-light)" stroke-width="5" fill="none"/>',
  Salary:'<rect x="9" y="25" width="77" height="60" rx="10"/><circle cx="53" cy="26" r="21" fill="#ffbe57"/><text x="43" y="36" font-size="27" fill="#75420d">₹</text><rect x="9" y="38" width="77" height="49" rx="9"/><rect x="60" y="50" width="34" height="22" rx="9" fill="var(--art-light)"/><circle cx="72" cy="61" r="5" fill="white"/>'
 };
 const gradient='art-'+name.replaceAll(' ','-');
 if(name==='Sub-admins')name='Team';
 if(name==='Tasks')name='Submissions';
 const art=name==='Social Accounts'?socialLogo('Instagram'):`<svg viewBox="0 0 100 100" fill="url(#${gradient})">
  <defs><linearGradient id="${gradient}" x2="75%" y2="100%"><stop stop-color="var(--art-light)"/><stop offset="1" stop-color="currentColor"/></linearGradient></defs>
  ${shapes[name]||shapes.Salary}</svg>`;
 return '<span class="dash-art" aria-hidden="true">'+art+'</span>';
}
function campaignIdentity(project){
 const dates=project.start_date&&project.end_date?displayDate(project.start_date)+' – '+displayDate(project.end_date):'Dates not set';
 const instagram=/instagram/i.test(project.title)||state.engagementTasks.some(t=>t.campaign===project.id&&t.portal==='Instagram');
 return `<span class="campaign-icon">${instagram?socialLogo('Instagram'):navigationIcon('Projects')}</span><span class="campaign-name"><strong>${escape(project.title)}</strong><small>${escape(dates)}</small></span>`;
}
let saveChain=Promise.resolve();
let draftTimer;
let queuedDraft;
function draftKey(project){return 'pr-draft:'+state.user.email+':'+project;}
function flushDraft(){
 clearTimeout(draftTimer);
 const change=queuedDraft;
 queuedDraft=null;
 if(change)saveChain=saveChain.then(async()=>{
  try{
   await request('saveDraft',change.payload);
   if(localStorage.getItem(change.key)===change.snapshot)localStorage.removeItem(change.key);
  }catch{message('Draft sync interrupted. Your browser will retry on the next edit or sign-in.');}
 });
 return saveChain;
}
function queueDraft(project,rows){
 if(queuedDraft && queuedDraft.payload.project!==project)flushDraft();
 const key=draftKey(project);
 const snapshot=JSON.stringify(rows);
 state.drafts[project]=rows;
 try{localStorage.setItem(key,snapshot);}catch{message('Browser storage unavailable. Keep this page open until the draft syncs.');}
 queuedDraft={key,snapshot,payload:{project,rows}};
 clearTimeout(draftTimer);
 draftTimer=setTimeout(flushDraft,450);
}
function captureDraft(form){
 const rows=Array.from(form.querySelector('tbody').rows,row=>({link:row.querySelector('input').value,portal:row.querySelector('select').value}));
 queueDraft(projectId,rows.length===1&&!rows[0].link&&!rows[0].portal?[]:rows);
}
app.addEventListener('input',event=>{
 if(event.target.closest('.comment-plan')){planComments(event.target.form);return}
 if(event.target.matches('[data-plan-platform]')){
  const limit=event.target.closest('.portal-setting').querySelector('[data-plan-limit]');
  limit.disabled=!event.target.checked;
  limit.parentElement.hidden=limit.disabled;
 }
 const form=event.target.form;
 if(!form)return;
 if(event.target.matches('[data-select-members],[name=members],[data-task-group],[data-member-search],[data-load-sort],[name=submissionLimit],[name=taskPay],[name=commentsPerId],[name=portal]')&&form.querySelector('[data-select-members]')&&!form.querySelector('[data-roster-filter]')){
  syncMemberSelection(form,event.target);
  return;
 }
 if(!['campaigns','editProject'].includes(form.dataset.action))return;
 if(form.dataset.action==='campaigns'&&event.target.closest('.date-field')){
  const start=form.elements.start,end=form.elements.end;
  end.min=start.value||state.today;
  const duration=start.validity.valid&&end.validity.valid?inclusiveDays(start.value,end.value):0;
  form.querySelector('.duration').textContent=duration?'Project duration: '+duration+' calendar '+(duration===1?'day.':'days.'):'Select an end date to see the duration.';
 }
 if(event.target.matches('[data-team-group]')){
  const selected=new Set(Array.from(form.querySelectorAll('[data-team-group]:checked')).flatMap(group=>group.dataset.groupMembers.split(',').map(Number)));
  for(const box of form.querySelectorAll('[name=members]:not([data-existing])'))box.checked=box.dataset.manual==='true'||selected.has(Number(box.value));
 }else if(event.target.matches('[name=members]:not([data-existing])')){
  event.target.dataset.manual=String(event.target.checked);
 }
 syncMemberSelection(form,event.target);
});
app.addEventListener('input',event=>{
 const form=event.target.closest('form[data-action="submitBatch"]');
 if(form&&!pending)captureDraft(form);
});
app.addEventListener('click',event=>{
 if(event.target.closest('.task-overview .task-name'))event.preventDefault();
},true);
app.addEventListener('toggle',event=>{
 if(!event.target.open)return;
 if(event.target.matches('[data-post-task]'))void recordTaskOpen('post',event.target.dataset.postTask);
 if(event.target.matches('[data-link-task]'))void recordTaskOpen('link',event.target.dataset.linkTask);
 const form=event.target.querySelector(':scope > form');
 if(form?.elements.taskType)syncVoting(form);
 else if(form){syncProofSelector(form.elements);syncMemberSelection(form)}
 if(event.target.matches('.urgent-create'))for(const request of event.target.querySelectorAll('form'))syncMemberSelection(request);
},true);
function submissionLimits(project,proofLabel='links'){
 const badges=Object.entries(project.portalLimits).map(([portal,max])=>{
  const left=project.remaining[portal];
  return '<li class="quota-pill platform-'+platformKey(portal)+(left===0?' quota-full':'')+'"><strong>'+platformChip(portal)+'</strong> '+project.usedToday[portal]+' / '+max+' <span>'+(left===0?'Limit reached':left+' left')+'</span></li>';
 }).join('');
 const scheduled=project.personal?.availableToday;
 const platformTotal=Object.values(project.portalLimits).reduce((sum,max)=>sum+max,0);
 const platformLeft=Object.values(project.remaining).reduce((sum,left)=>sum+left,0);
 const available=Math.min(platformLeft,scheduled??Infinity);
 const allowance=(project.platform_plan||project.taskBased)?'<p><strong>'+available+' more '+(available===1?proofLabel.replace(/s$/,''):proofLabel)+' available today</strong> &middot; Combined platform limit: '+platformTotal+(scheduled!=null?' &middot; Project schedule allows '+scheduled+' more':'')+'</p>':'';
 return '<section class="submission-limits" aria-label="Daily submission limits"><h3>Submission limits today <small>IST</small></h3>'+(badges?'<ul aria-label="'+(project.platform_plan||project.taskBased?'Your platform limits':'Shared project platform limits')+'">'+badges+'</ul>':'')+allowance+'</section>';
}
function linkEditor(project,portals,capacity){
 const date=escape(displayDate(state.today));
 const saved=state.drafts[project.id]??[];
 const drafts=saved.length?saved:[{link:'',portal:''}];
 const row=drafts.map((draft,index)=>'<tr><td>'+date+'</td><td><span class="row-number">'+(index+1)+'</span></td><td><input required type="url" name="link" maxlength="1800" aria-label="Published link" placeholder="https://" value="'+escape(draft.link)+'"></td><td><select required name="portal" aria-label="Platform"><option value="">Select platform</option>'+portals.map(p=>'<option '+(p===draft.portal?'selected':'')+' value="'+escape(p)+'">'+escape(p)+(project.portalLimits[p]!=null?' ('+project.usedToday[p]+'/'+project.portalLimits[p]+' submitted)':'')+'</option>').join('')+'</select></td><td><button type="button" class="secondary" data-remove '+(drafts.length===1?'hidden':'')+' aria-label="Remove row">&times;</button></td></tr>').join('');
 return '<form data-action="submitBatch" data-capacity="'+capacity+'"><input type="hidden" name="project" value="'+project.id+'"><div class="table-scroll"><table class="workspace-table link-editor"><thead><tr><th>Date</th><th>Sr.</th><th>Link</th><th>Platform</th><th></th></tr></thead><tbody>'+row+'</tbody></table></div><div class="entry-actions"><button type="button" class="secondary" data-add '+(capacity<=drafts.length?'disabled':'')+'>+ Add row</button><button type="submit">'+(drafts.length===1?'Submit link':'Submit '+drafts.length+' links')+'</button></div></form>';
}
function updateLinkRows(button){
 const form=button.form;
 const body=form.querySelector('tbody');
 if(button.hasAttribute('data-add')){
  if(body.rows.length>=Number(form.dataset.capacity))return;
  const row=body.rows[0].cloneNode(true);
  row.querySelector('input').value='';
  row.querySelector('select').value='';
  body.append(row);
  row.querySelector('input').focus();
 }else if(body.rows.length>1){
  button.closest('tr').remove();
  body.rows[body.rows.length-1].querySelector('input').focus();
 }
 Array.from(body.rows).forEach((row,index)=>{
  row.querySelector('.row-number').textContent=index+1;
  row.querySelector('[data-remove]').hidden=body.rows.length===1;
 });
 form.querySelector('[data-add]').disabled=body.rows.length>=Number(form.dataset.capacity);
 form.querySelector('[type=submit]').textContent=body.rows.length===1?'Submit link':'Submit '+body.rows.length+' links';
}
let historyProject='',historyStatus='',submissionPage=0;
function submissionHistory(){
 // Keep historical submissions available after the assignment closes or is removed.
 const projects=new Map(state.campaigns.map(p=>[String(p.id),p.title]));
 const work=[];
 for(const [items,kind] of [[state.submissions,'Link'],[state.engagementSubmissions,'Post task']]){
  for(const item of items){
   if(item.member!==state.user.id)continue;
   const id=String(item.campaign);
   projects.set(id,item.campaignTitle);
   if(id===historyProject)work.push({item,kind});
  }
 }
 if(!projects.has(historyProject))historyProject='';
 const statuses=['Submitted','Approved','Changes requested','Rejected'];
 const selectProject='<label>Project<select id="history-project"><option value="">Choose project</option>'+
  [...projects].map(([id,title])=>'<option value="'+escape(id)+'" '+(id===historyProject?'selected':'')+'>'+escape(title)+'</option>').join('')+'</select></label>';
 const status='<label>Review status<select id="history-status" '+(historyProject?'':'disabled')+'><option value="">All statuses</option>'+
  statuses.map(s=>'<option value="'+s+'" '+(s===historyStatus?'selected':'')+'>'+(s==='Submitted'?'Pending review':s)+'</option>').join('')+'</select></label>';
 const filters='<div class="history-controls">'+selectProject+status+'</div>';
 const panelBody=body=>'<section class="panel member-history">'+filters+body+'</section>';
 if(!historyProject)return panelBody(empty(projects.size?'Choose a project to see your submissions.':'You have no projects yet.'));
 const matches=work.filter(({item})=>!historyStatus||item.status===historyStatus)
  .sort((a,b)=>b.item.created.localeCompare(a.item.created)||b.item.id-a.item.id);
 const size=15;
 submissionPage=Math.min(submissionPage,Math.max(0,Math.ceil(matches.length/size)-1));
 const offset=submissionPage*size;
 const summary='<p class="history-summary">'+work.length+' submitted &middot; '+work.filter(({item})=>item.status==='Approved').length+' approved</p>';
 if(!matches.length)return panelBody(summary+empty(work.length?'No submissions match this status.':'No submissions for this project yet.'));
 const rows=matches.slice(offset,offset+size).map(({item,kind})=>{
  const timestamp=indiaTimestamp(item.created.replace(' ','T')+'Z');
  const link=item.link||(item.format==='link'?item.evidence:null);
  const proof=link?'<a target="_blank" rel="noopener noreferrer" href="'+escape(link)+'">Open link</a>':'';
  const screenshot=['screenshot','both'].includes(item.format)?'<a href="/api/engagement-evidence?id='+item.id+'&amp;portal=team" data-view-screenshot>Screenshot</a>':'';
  const name=item.username?'<small>'+escape(item.username)+'</small>':'';
  const title=kind==='Post task'||item.title!=='Monthly platform submission'?'<small>'+escape(item.title)+'</small>':'';
  const decision=item.status==='Submitted'?'<span class="badge status-badge status-submitted submitted">Pending review</span>':badge(item.status);
  return '<tr><td data-label="Submitted">'+escape(timestamp)+'</td><td data-label="Work"><strong>'+kind+'</strong>'+title+'</td>'+
   '<td data-label="Platform">'+escape(item.portal)+name+'</td><td data-label="Proof"><div class="history-proof">'+proof+screenshot+'</div></td>'+
   '<td data-label="Status">'+decision+'</td><td data-label="Feedback">'+(escape(item.feedback)||'&mdash;')+'</td>'+
   '<td class="history-actions">'+(kind==='Post task'?deleteProofForm(item):'')+'</td></tr>';
 }).join('');
 const pages=matches.length>size?'<div class="review-pages"><span>'+(offset+1)+'&ndash;'+Math.min(offset+size,matches.length)+' of '+matches.length+'</span>'+
  '<button class="secondary" data-submission-page="-1" '+(!submissionPage?'disabled':'')+'>Previous</button>'+
  '<button class="secondary" data-submission-page="1" '+(offset+size>=matches.length?'disabled':'')+'>Next</button></div>':'';
 return panelBody(summary+'<div class="table-scroll"><table class="workspace-table history-table" aria-label="Your submissions"><thead><tr>'+
  '<th scope="col">Submitted</th><th scope="col">Work</th><th scope="col">Platform</th><th scope="col">Proof</th><th scope="col">Status</th><th scope="col">Feedback</th><th scope="col" class="history-actions">Actions</th></tr></thead>'+
  '<tbody>'+rows+'</tbody></table></div>'+pages);
}
function projectSubmissions(){
 const picker=select('Project','project',options(state.campaigns,p=>p.id,p=>p.title)).replace('name="project"','id="workspace-project" name="project"');
 const project=state.campaigns.find(item=>String(item.id)===projectId);
 if(!project)return '<section class="submission-desk">'+panel('Select project',picker+empty(state.campaigns.length?'Choose a project to start.':'You have no assigned projects.'))+'</section>';
 if(project.taskBased){
  const tasks=(state.engagementTasks||[]).filter(task=>task.campaign===project.id&&!task.urgent_deadline);
  const active=tasks.filter(task=>taskVisible(task,project));
  const taskList=active.length?'<label class="assignment-search">Search by task name<input id="post-task-search" type="search" placeholder="Enter a task name"></label><p hidden id="no-task-match">No matching tasks.</p><div class="engagement-task-grid">'+engagementTaskCards(active,project)+'</div>':empty('No active tasks for this project. Find past work in Submission history.');
  const dates=project.start_date&&project.end_date?'<p>'+proofIcon('calendar')+proofDate(project.start_date)+' &ndash; '+proofDate(project.end_date)+' &middot; '+inclusiveDays(project.start_date,project.end_date)+' days</p>':projectDates(project);
  return '<section class="submission-desk proof-desk"><div class="proof-project">'+picker.replace('<label>Project','<label>Select project')+dates+'</div>'+taskList+'<footer class="tasks-footer">MADDs Socials &middot; Your work, your progress.</footer></section>';
 }
 const tasks=new Map(state.tasks.filter(task=>task.campaign===project.id && !task.urgent_deadline).map(task=>[task.id,task]));
 const portals=project.platform_plan?Object.keys(project.remaining).filter(p=>project.remaining[p]>0):[...new Set([...tasks.values()].filter(task=>['Assigned','Changes requested'].includes(task.status)).map(task=>task.portal))].sort();
 const projectCapacity=project.platform_plan?Math.min(20,Object.values(project.remaining).reduce((a,b)=>a+b,0)):Math.min(20,[...tasks.values()].filter(task=>['Assigned','Changes requested'].includes(task.status)).length);
 const capacity=Math.min(projectCapacity,project.personal?.availableToday??Infinity);
 const entry=capacity||state.drafts[project.id]?.length?linkEditor(project,portals,capacity):empty(project.personal?.availableToday===0?'No further links are scheduled for you today on this project.':'No platforms currently have an open assignment for you in this project.');
 const assigned=[...tasks.values()].filter(task=>task.assigned_on&&taskVisible(task,project)&&['Assigned','Changes requested','Rejected'].includes(task.status));
 const assignedList=assigned.length?panel('Assigned link tasks',assigned.map(task=>'<details class="notification-link-task" data-link-task="'+task.id+'"><summary>'+escape(task.title)+' &middot; '+escape(task.portal)+'</summary><p>Due '+escape(displayDate(task.due))+' · '+escape(task.status)+'</p></details>').join('')):'';
 const submissions=state.submissions.filter(item=>tasks.has(item.task));
 const latestByTask=new Map();
 for(const item of submissions)latestByTask.set(item.task,Math.max(latestByTask.get(item.task)??0,item.id));
 const offset=historyPage*10;
 const rows=submissions.slice(offset,offset+10).map(item=>{
  const revision=(item.status==='Changes requested'&&(taskWindowOpen(tasks.get(item.task),project)||correctionOpen(item)))||(item.status==='Rejected'&&!project.stopped&&taskWindowOpen(tasks.get(item.task),project));
  const editable=(revision||item.status==='Submitted')&&latestByTask.get(item.task)===item.id&&tasks.get(item.task).status===item.status;
  const edit=editable?'<details><summary>'+(revision?'Edit and resubmit':'Edit link')+'</summary>'+form('editLink','<input type="hidden" name="submission" value="'+item.id+'">'+input('Published link','link','type="url" maxlength="1800" value="'+escape(item.link)+'"'),revision?'Resubmit for review':'Save link')+'</details>':'';
  const deadline=correctionOpen(item)?'<small>Correct by '+escape(proofDate(Number(item.correction_until),true))+' IST</small>':'';
  return '<tr><td>'+escape(tasks.get(item.task).portal)+'</td><td><a target="_blank" rel="noopener noreferrer" href="'+escape(item.link)+'">Open link</a></td><td>'+badge(item.status)+deadline+'</td><td>'+ (item.feedback?escape(item.feedback):'&mdash;')+'</td><td>'+edit+'</td></tr>';
 }).join('');
 const pages=submissions.length>10?'<div class="entry-actions"><button class="secondary" data-page="-1" '+(!historyPage?'disabled':'')+'>Previous</button><button class="secondary" data-page="1" '+(offset+10>=submissions.length?'disabled':'')+'>Next</button></div>':'';
 return assignedList+panel('Submit a link',picker+projectDates(project)+monthlyProgress(project)+submissionLimits(project)+entry)+panel('Your links',rows?'<div class="table-scroll"><table class="workspace-table"><thead><tr><th>Portal</th><th>Link</th><th>Status</th><th>Reviewer feedback</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+pages:empty('No links submitted for this project.'));
}
const salaryMoney=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value);
let salaryMonth='',salaryFilter='',salaryQuery='';
function payrollTotals(rows){
 const totals={earned:0,claimed:0,unclaimed:0,paid:0,pending:0,outstanding:0};
 for(const row of rows){
  const amount=Number(row.paise);
  totals.earned+=amount;
  if(row.claim_id)totals.claimed+=amount;
  else totals.unclaimed+=amount;
  if(row.status==='Paid')totals.paid+=amount;
  else if(row.claim_id)totals.pending+=amount;
 }
 totals.outstanding=totals.earned-totals.paid;
 return totals;
}
function payrollPeriod(rows){
 const current=state.today.slice(0,7);
 const months=[...new Set([current,state.closedThrough,...rows.map(r=>r.month),...state.claims.flatMap(c=>c.months)])].sort().reverse();
 const outstanding=rows.find(r=>r.month<=state.closedThrough&&r.status!=='Paid'&&
  (r.claim_id||(!state.claims.some(c=>c.months.includes(r.month)&&(!r.member||c.member===r.member))&&Number(r.paise??r.amount)>0)));
 const month=months.includes(salaryMonth)?salaryMonth:outstanding?.month||current;
 const picker=`<label>Salary month<select data-salary-month>${months.map(m=>`<option value="${escape(m)}" ${m===month?'selected':''}>${new Date(m+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})}</option>`).join('')}</select></label>`;
 return {month,picker,closed:month<=state.closedThrough};
}
async function drawSalaryQr(canvas,qr){
 const bytes=Uint8Array.from(atob(qr.split(',')[1]),c=>c.charCodeAt(0));
 const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
 try{
  canvas.width=bitmap.width;
  canvas.height=bitmap.height;
  canvas.getContext('2d').drawImage(bitmap,0,0);
 }finally{bitmap.close();}
}
async function confirmSalaryClaim(data){
 const dialog=document.createElement('dialog');
 dialog.className='member-dialog payout-dialog';
 dialog.setAttribute('aria-labelledby','confirm-claim-title');
 dialog.innerHTML='<h2 id="confirm-claim-title">Confirm salary claim</h2>'+
  '<p>'+displayDate(data.month)+' &middot; '+escape(data.preference)+'</p>'+
  '<strong class="salary-amount">'+salaryMoney(Number(data.expectedPaise)/100)+'</strong>'+
  (data.qr?'<canvas role="img" aria-label="Your UPI payment QR"></canvas><p>Check that this QR belongs to your receiving account.</p>':'<p>You selected cash payment.</p>')+
  '<div class="dialog-actions"><button type="button" class="secondary" autofocus>Cancel</button><button type="button" data-confirm-claim>Confirm Claim</button></div>';
 if(data.qr)await drawSalaryQr(dialog.querySelector('canvas'),data.qr);
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.querySelector('[data-confirm-claim]').onclick=()=>dialog.close('confirm');
 document.body.append(dialog);
 return new Promise(resolve=>{
  dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='confirm');};
  dialog.showModal();
 });
}
function claimFields(month,paise){
 return '<input type="hidden" name="expectedPaise" value="'+paise+'"><input type="hidden" name="month" value="'+escape(month)+'">'+
  '<fieldset class="payout-choice"><legend>Payment preference</legend>'+
  ['UPI','Cash'].map(method=>'<label><input type="radio" name="preference" required value="'+method+'">'+method+'</label>').join('')+
  '</fieldset><div class="qr-zone" hidden><label>Upload your UPI QR screenshot<input type="file" data-qr-file accept="image/png,image/jpeg,image/webp" disabled></label><small>Use your receive-money QR. Crop out balances and unrelated details. PNG, JPG or WebP up to 10 MB.</small><canvas hidden role="img" aria-label="Your payment QR preview"></canvas></div>';
}
function reportFields(){
 return '<label>Receipt image (optional)<input type="file" accept="image/png,image/jpeg,image/webp" data-receipt></label><small>Crop out unrelated bank details.</small><label>Email message (optional)<textarea data-note maxlength="500" rows="2" placeholder="Add a personal note"></textarea></label>';
}
function reportButton(mode,label){
 return '<button type="button" class="'+(['send','resend','test'].includes(mode)?'statement-primary':'secondary')+'" data-statement-mode="'+mode+'">'+label+'</button>';
}
function approvalOption(){
 if(!state.salaryExcel)return '';
 return '<label class="approval-option"><input type="checkbox" data-attach-excel checked> Attach approval Excel sheet</label>';
}
function statementDialog(r,c,kind,content){
 const test=kind==='test',extra=kind==='extra';
 const title=test?'Test statement':extra?'Receipt &amp; message':'Salary statement';
 const amount=salaryMoney(test?r.paise/100:c.amount);
 const periods=(test?[r.month]:c.months).map(displayDate).join(', ');
 const attributes=test?'data-preview="'+r.member+'" data-period="'+r.month+'"':extra?'data-pay-extra':'data-claim="'+escape(c.id)+'"';
 const detail=test?'Only you will receive this test. No payment will be recorded.':extra?'These details will be included when you record the payment.':'Payment details are included automatically.';
 return '<button type="button" class="secondary statement-open" aria-haspopup="dialog" data-statement-open '+(extra?'hidden':'')+'>'+title+'</button>'+
  '<dialog class="member-dialog salary-report" aria-label="'+title+'" '+attributes+'>'+
  '<div class="statement-heading"><strong>'+title+'</strong><button type="button" class="secondary" aria-label="Close" data-statement-close>&times;</button></div>'+
  '<div class="statement-summary"><div><strong>'+escape(r.name)+'</strong><small>'+escape(periods)+'</small></div><strong>'+amount+'</strong></div>'+
  '<p class="statement-recipient">'+(test?'Test inbox': 'Member email')+' &middot; <strong>'+escape(test?state.user.email:r.email)+'</strong><small>'+detail+'</small></p>'+
  content+'<div role="status" class="statement-feedback"></div></dialog>';
}
function reportTools(r,c){
 if(!state.salaryReports)return '';
 const delivery=c?.report?.delivery;
 const repeat=['accepted','sending','unconfirmed'].includes(delivery);
 const live=c?.status==='Paid'?statementDialog(r,c,'live',
  (delivery?'':reportFields()+'<small>Saving or sending locks the receipt and message.</small>')+
  approvalOption()+'<div class="statement-actions">'+(delivery?'':reportButton('save','Save without email'))+
  reportButton(repeat?'resend':'send',repeat?'Resend email':delivery==='failed'?'Retry email':'Email member')+'</div>')+
  '<small>'+(delivery==='accepted'?'Email accepted':delivery||'Not emailed')+'</small>':'';
 const test=state.user.owner?statementDialog(r,c,'test',
  '<div class="statement-previews">'+reportButton('preview','Preview PDF')+(state.salaryExcel?reportButton('previewExcel','Preview Excel'):'')+'</div>'+
  reportFields()+approvalOption()+'<div class="statement-actions">'+reportButton('test','Send test to me')+'</div>'):'';
 return live+test;
}
function reportSelection(root){
 return {note:root.querySelector('[data-note]')?.value.trim(),file:root.querySelector('[data-receipt]')?.files[0]};
}
async function reportInput({note,file},kind="receipt"){
 if(!file)return {note};
 if(file.size>10*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose a PNG, JPG or WebP under 10 MB.');
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1800/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*scale));
  canvas.height=Math.max(1,Math.round(image.height*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const receipt=canvas.toDataURL('image/jpeg',.92);
  if(receipt.length>2000000)throw Error('Crop the '+kind+' and try again.');
  return {note,receipt};
 }finally{image.close();}
}
async function handleReport(button){
 if(pending)return;
 const mode=button.dataset.statementMode;
 const root=button.closest('.salary-report');
 const feedback=root.querySelector('.statement-feedback');
 const notify=text=>{if(feedback&&root.open)feedback.textContent=text;else message(text);};
 const id=root.dataset.claim;
 const claim=state.claims.find(c=>c.id===id);
 if(['send','resend'].includes(mode)&&!confirm((mode==='resend'?'Check Resend logs first to avoid duplicate emails. Send again to ':'Email statement to ')+claim.name+' for '+salaryMoney(claim.amount)+'?'))return;
 if(mode==='save'&&!confirm('Save this statement permanently to '+claim.name+'\'s salary history?'))return;
 pending=true;
 button.disabled=true;
 try{
  if(feedback)feedback.textContent='Working...';
  const input=['download','previewExcel'].includes(mode)?{}:await reportInput(reportSelection(root));
  input.attachExcel=root.querySelector('[data-attach-excel]')?.checked;
  const result=await sendRequest('salary-report',{mode,id,member:root.dataset.preview,month:root.dataset.period,attempt:claim?.report?.attempt,...input});
  if(result.pdf||result.xlsx){
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.pdf||result.xlsx),c=>c.charCodeAt(0))],{type:result.xlsx?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf'}));
   link.download=result.xlsx?'Madds-Approvals-DRAFT.xlsx':mode==='preview'?'Madds-DRAFT.pdf':'Madds-Salary.pdf';
   link.click();
   if(feedback)feedback.textContent='Download started.';
   setTimeout(()=>URL.revokeObjectURL(link.href),60000);
   return;
  }
  if(mode!=='test'){root.close();await load();}
  notify(({saved:'Statement saved.',accepted:mode==='test'?'Test email accepted for your inbox.':'Email accepted by Resend.',failed:'Email failed. Check Resend configuration and retry.',unconfirmed:'Delivery uncertain. Check Resend before resending.'})[result.delivery]);
 }catch(error){notify(error.message);}
 finally{pending=false;button.disabled=false;}
}
function paymentDetail(c){
 if(!c)return '';
 const scan=c.preference==='UPI'&&c.status==='In progress'&&state.user.role==='admin';
 return (scan?'<button type="button" data-salary-qr="'+escape(c.id)+'">View UPI QR</button>':c.preference?'<strong class="pay-method">'+escape(c.preference)+'</strong>':'')+`<details><summary>Details</summary>Claimed ${displayDate(c.date)}${c.paidOn?`<br>Paid ${displayDate(c.paidOn)}<br>${escape(c.method)} &middot; ${escape(c.reference)}`:c.status==='Paid'?'<br>Historical payment, reference unavailable.':''}</details>${state.salaryReports&&c.status==='Paid'?'<span class="salary-report" data-claim="'+escape(c.id)+'">'+reportButton('download','Download PDF')+'</span>':''}`;
}
function salaryClaimControl(){
 const enabled=!state.claimsPaused;
 const label=enabled?'On':'Off';
 const toggle=state.user.owner? `<form data-action="setSalaryClaims">
  <input type="hidden" name="mode" value="${enabled?'off':'on'}">
  <button type="submit" role="switch" aria-checked="${enabled}" aria-label="Salary claims for all months" class="claims-switch">${label}</button>
 </form>`:badge(label);
 return `<div class="claims-control"><div><strong>Salary claims</strong><small>${enabled?'All months · Claims open on the 2nd at midnight IST.':'Paused for all months. Existing claims can still be paid.'}</small></div>${toggle}</div>`;
}
function adminSalary(){
 const {month,picker,closed}=payrollPeriod(state.payroll);
 const rows=state.payroll.filter(r=>r.month===month);
 const totals=payrollTotals(rows);
 const labels={earned:'Earnings',claimed:'Claimed',unclaimed:'Unclaimed',paid:'Paid',pending:'Pending payment',outstanding:'Outstanding'};
 const cards=Object.entries(labels).map(([key,label])=>`<div><small>${label}</small><strong>${salaryMoney(totals[key]/100)}</strong></div>`).join('');
 const claims=new Map(state.claims.map(c=>[c.id,c]));
 const filters=`<div class="pay-tools">${picker}<label>Status<select id="pay-status"><option value="">All statuses</option>${['Unclaimed','Claimed','Paid'].map(x=>`<option ${salaryFilter===x?'selected':''}>${x}</option>`).join('')}</select></label><label>Search<input type="search" id="pay-search" placeholder="Member or email" value="${escape(salaryQuery)}"></label></div>`;
 const body=rows.map((r,i)=>{
  const claim=claims.get(r.claim_id);
  const status=r.status==='Paid'?'Paid':r.claim_id?'Claimed':'Unclaimed';
  const id=escape(r.claim_id);
  const hidden=`<input type="hidden" name="member" value="${r.member}"><input type="hidden" name="month" value="${month}">`;
  let action=paymentDetail(claim);
  if(!claim&&closed&&!state.claimsPaused){
   if(r.archived_at)action=`<details><summary>Claim for member</summary>${form('archivedClaim',hidden+claimFields(month,r.paise),'Record claim')}</details>`;
   else if(r.active)action=form('salaryReminder',hidden,'Remind');
   else action='Access revoked';
  }
  const selectable=status==='Claimed'&&claim;
  const pay=selectable?`<label><input type="checkbox" data-pay-id="${id}" data-preference="${escape(claim.preference||'')}" data-paise="${Math.round(claim.amount*100)}" aria-label="Record payment for ${escape(r.name)}"> Paid externally</label>
   <input hidden disabled maxlength="80" placeholder="UTR / receipt no." aria-label="Reference for ${escape(r.name)}" data-pay-reference>
   ${claim.months.length>1?`<strong>Entire claim ${salaryMoney(claim.amount)} (${claim.months.map(displayDate).join(', ')})</strong>`:''}`:'';
  return `<tr data-person="${escape(r.name+' '+(r.email||''))}" data-pay-status="${status}"><td>${i+1}</td><th scope="row">${escape(r.name)}${r.archived_at?' (archived)':''}<small>${escape(r.email||'')}</small></th><td>${r.approved}</td><td>${salaryMoney(r.paise/100)}</td><td>${badge(status)}</td><td>${pay}${state.salaryReports&&selectable?statementDialog(r,claim,'extra',reportFields()+'<div class="statement-actions"><button type="button" data-statement-close>Done</button></div>'):''}${action}${reportTools(r,claim)}</td></tr>`;
 }).join('');
 const settle=totals.pending?form('markSalaryPaid',`<div class="pay-tools"><label>Payment date<input type="date" name="date" required max="${state.today}" value="${state.today}"></label>${state.claims.some(c=>!c.preference&&c.status==='In progress')?select('Legacy payment method','method',options(['Bank transfer','UPI','Cash','Other'],x=>x,x=>x)).replace(' required',''):''}</div><small>Only select completed transfers. Each needs a unique reference. No money is sent.</small>${state.salaryReports?'<label><input type="checkbox" name="emailStatements"> Email each selected member their statement after recording payment</label>'+approvalOption()+'<small>Keep this tab open until processing finishes. Attached receipts are saved even when email is off.</small>':''}`,'Mark selected paid'):'';
 return panel('Monthly payroll',salaryClaimControl()+filters+'<div class="pay-cards">'+cards+'</div><small>Totals cover the whole month. Target payout dates are the 5th through 7th.</small>')+
 panel('Members',`<div class="pay-tools"><button class="secondary" data-salary-sheet="${month}" ${totals.pending?'':'disabled'}>Pending payments (.xlsx)</button><button class="secondary" data-salary-sheet="">All claims (.xlsx)</button></div>
 <div class="table-scroll"><table class="workspace-table pay-table"><thead><tr><th>#</th><th>Member</th><th>Approved</th><th>Earned</th><th>Status</th><th>Action</th></tr></thead><tbody>${body}</tbody></table></div><p id="pay-empty" hidden>No matching earnings.</p>${settle}`);
}
function filterPayroll(){
 let n=0;
 for(const row of app.querySelectorAll('[data-pay-status]')){
  row.hidden=!!((salaryFilter&&row.dataset.payStatus!==salaryFilter)||!row.dataset.person.toLowerCase().includes(salaryQuery.trim().toLowerCase()));
  if(!row.hidden)row.cells[0].textContent=++n;
  else{
   const box=row.querySelector('[data-pay-id]');
   if(box?.checked){box.checked=false;togglePayment(box);}
  }
 }
 app.querySelector('#pay-empty').hidden=!!n;
}
app.addEventListener('click',async event=>{
 const button=event.target.closest('[data-salary-qr]');
 if(!button)return;
 const claim=state.claims.find(c=>c.id===button.dataset.salaryQr);
 if(!claim)return;
 button.disabled=true;
 try{
  const {qr}=await request('salary-qr?id='+encodeURIComponent(claim.id));
  if(!button.isConnected)return;
  const dialog=document.createElement('dialog');
  dialog.className='member-dialog payout-dialog';
  dialog.setAttribute('aria-label','UPI payment');
  dialog.innerHTML='<h2>'+escape(claim.name)+'</h2><small>'+claim.months.map(displayDate).join(', ')+'</small><strong class="salary-amount">'+salaryMoney(claim.amount)+'</strong><canvas role="img" aria-label="UPI payment QR"></canvas><p>Scan in your UPI app. Verify the recipient and amount before paying. After payment, select Paid externally and enter the UTR.</p><button type="button">Close</button>';
  await drawSalaryQr(dialog.querySelector('canvas'),qr);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
 }catch(error){message(error.message);}
 finally{button.disabled=false;}
});
function togglePayment(box){
 const ref=box.closest('td').querySelector('[data-pay-reference]');
 ref.hidden=ref.disabled=!box.checked;
 const extra=box.closest('td').querySelector('[data-pay-extra]');
 if(extra)extra.previousElementSibling.hidden=!box.checked;
 if(box.checked)ref.focus();
}
function salary(){
 const {month,picker,closed}=payrollPeriod(state.salary);
 const record=state.salary.find(r=>r.month===month);
 const amount=record?.amount||0;
 const prior=state.claims.find(c=>c.months.includes(month));
 const status=prior?.status||(!closed?'Open for approvals':amount?(state.claimsPaused?'Claims paused':'Ready to claim'):'No earnings');
 const claim=!state.claimsPaused&&closed&&!prior&&amount>0?form('claimSalary',claimFields(month,Math.round(amount*100)),'Claim '+salaryMoney(amount)):'';
 const projects=state.salaryProjects.filter(r=>r.month===month);
 const breakdown=projects.map(r=>`<tr><th>${escape(r.title)}</th><td>${r.approved}</td><td>${salaryMoney(r.paise/100)}</td></tr>`).join('');
 const balance=Math.round(amount*100)-projects.reduce((sum,r)=>sum+Number(r.paise),0);
 const history=state.claims.map(c=>`<tr><th>${c.months.map(displayDate).join(', ')}</th><td>${salaryMoney(c.amount)}</td><td>${badge(c.status)}${paymentDetail(c)}</td></tr>`).join('');
 const rows=state.salary.map(r=>`<tr><th>${displayDate(r.month)}</th><td>${r.approved}</td><td>${salaryMoney(r.amount)}</td></tr>`).join('');
 const table=(titles,content)=>'<div class="table-scroll"><table class="workspace-table"><thead><tr>'+titles.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+content+'</tbody></table></div>';
 return panel('Monthly earnings',picker+`<div class="salary-hero"><div><small>${record?.approved||0} approvals</small><strong class="salary-amount">${salaryMoney(amount)}</strong></div>${badge(status)}</div><p>${state.claimsPaused?'New claims are temporarily paused. Your earnings and existing claims are unchanged.':'Claims open on the 2nd at midnight IST.'} Target payments on the 5th to 7th. Later approvals roll into the current month.</p>`+claim+
 (breakdown?table(['Project','Approved','Earned'],breakdown):'')+(balance?'<small>Difference from available project records '+salaryMoney(balance/100)+'</small>':''))+
 panel('Total earnings '+salaryMoney(state.salary.reduce((sum,r)=>sum+r.amount,0)),rows?table(['Month','Approved','Earned'],rows):empty('No earnings yet.'))+
 panel('Payment history',history?table(['Month','Amount','Status'],history):empty('No claims yet.'));
}
const navigationPaths={
 'Sub-admins':'M12 2L21 6V12Q21 18 12 22Q3 18 3 12V6Z M8 12L11 15L16 9',
 'Submission history':'M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v5l4 2',
 Finance:'M4 20V10M10 20V4M16 20v-7M22 20H2',
 Profile:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M15.5 9.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M5.5 19.5a7 7 0 0 1 13 0',
 Email:'M3 5h18v14H3z M3 6l9 7 9-7',
 Salary:'M3 7h18v13H3z M3 7V5l14-2v4 M16 12h5v4h-5z',
 Overview:'M3 10l9-7 9 7 M5 9v12h5v-7h4v7h5V9',
 'My Projects':'M3 10l9-7 9 7 M5 9v12h5v-7h4v7h5V9',
 Projects:'M3 6h7l2 3h9v11H3z',
 'Member progress':'M4 20V4 M4 20H21 M8 16v-5 M13 16V6 M18 16V9',
 Tasks:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M8 12h8 M8 16h6',
 Notifications:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
 'Urgent tasks':'M13 2L4 14h7l-1 8 10-13h-7z',
 'Review queue':'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 12l3 3 5-6',
 Team:'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M5 20v-2a7 7 0 0 1 14 0v2z',
 Submissions:'M10 13l4-4 M8 10l-3 3a4 4 0 0 0 6 6l3-3 M10 8l3-3a4 4 0 0 1 6 6l-3 3'
};
function navigationIcon(item){
 if(item==='Social Accounts')return socialLogo('Instagram').replace('class="social-logo"','width="18" height="18"');
 const path=navigationPaths[item]||navigationPaths.Projects;
 return '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
}
const menuButton=document.querySelector('#workspace-menu');
const narrowWorkspace=matchMedia('(max-width: 760px)');
let menuOpen=!narrowWorkspace.matches;
const railBubble=document.createElement('span');
railBubble.className='rail-bubble';
railBubble.setAttribute('aria-hidden','true');
document.body.append(railBubble);
let bubbleTarget=null;
function hideRailBubble(){
 bubbleTarget?.classList.remove('rail-pop');
 bubbleTarget=null;
 railBubble.classList.remove('is-visible');
}
function showRailBubble(event){
 const button=event.target.closest('#workspace-sidebar.is-collapsed button[data-tab]');
 if(!button||button===bubbleTarget||narrowWorkspace.matches||event.pointerType==='touch')return;
 if(event.type==='focusin'&&!button.matches(':focus-visible'))return;
 hideRailBubble();
 bubbleTarget=button;
 const rect=button.getBoundingClientRect();
 railBubble.textContent=button.getAttribute('aria-label');
 railBubble.style.left=(button.closest('aside').getBoundingClientRect().right+10)+'px';
 railBubble.style.top=Math.max(26,Math.min(innerHeight-26,rect.top+rect.height/2))+'px';
 button.classList.add('rail-pop');
 railBubble.classList.add('is-visible');
}
for(const type of ['pointerover','focusin'])app.addEventListener(type,showRailBubble);
for(const type of ['pointerout','focusout'])app.addEventListener(type,event=>{
 if(bubbleTarget?.contains(event.target)&&!bubbleTarget.contains(event.relatedTarget))hideRailBubble();
});
window.addEventListener('scroll',hideRailBubble,true);
window.addEventListener('resize',hideRailBubble);
window.addEventListener('blur',hideRailBubble);
document.addEventListener('keydown',event=>{if(event.key==='Escape')hideRailBubble();});
function setWorkspaceMenu(open){
 hideRailBubble();
 menuOpen=open;
 menuButton.setAttribute('aria-expanded',String(open));
 menuButton.setAttribute('aria-label',open?'Collapse workspace navigation':'Expand workspace navigation');
 const sidebar=document.querySelector('#workspace-sidebar');
 if(sidebar){
  sidebar.classList.toggle('is-collapsed',!open);
  sidebar.inert=narrowWorkspace.matches&&!open;
  sidebar.setAttribute('aria-label',open?'Workspace navigation':'Collapsed workspace navigation');
  sidebar.parentElement.classList.toggle('sidebar-collapsed',!open);
 }
 document.body.classList.toggle('mobile-menu-open',open&&narrowWorkspace.matches);
}
menuButton.addEventListener('click',()=>setWorkspaceMenu(!menuOpen));
document.addEventListener('click',event=>{if(event.target.id==='workspace-backdrop')setWorkspaceMenu(false);});
narrowWorkspace.addEventListener('change',()=>setWorkspaceMenu(!narrowWorkspace.matches));
document.addEventListener('keydown',event=>{
 if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='b'&&document.querySelector('#workspace-sidebar')&&!event.target.closest('input,textarea,select,[contenteditable="true"]')){
  event.preventDefault();setWorkspaceMenu(!menuOpen);return;
 }
 if(event.key==='Escape'&&menuOpen&&narrowWorkspace.matches&&document.querySelector('#workspace-sidebar')&&!document.querySelector('dialog[open]')){
  setWorkspaceMenu(false);
  menuButton.focus();
 }
});
function adminTabLabel(name){return name==='Social Accounts'?'Instagram Accounts':name==='Submissions'?'Submissions Review':name}
async function mountSubAdmins(root){
 try{
  const {admins,tabs,activity}=await request('admin-directory');
  if(!root.isConnected)return;
  const editor=entry=>`<form data-action="subAdmin" class="access-editor">
   <h2>${entry?'Edit access':'Add sub-admin'}</h2>
   <input type="hidden" name="mode" value="${entry?'edit':'add'}">
   <label>Google email<input type="email" name="email" required maxlength="254" autocomplete="off" placeholder="name@example.com" ${entry?'readonly':''} value="${escape(entry?.email||'')}"></label>
   <div class="access-row"><strong>Tab access</strong><label><input type="checkbox" data-all-tabs>Select all</label></div>
   <div class="access-grid">${tabs.map(name=>`<label><input type="checkbox" name="tabs" value="${escape(name)}" ${entry?.tabs.includes(name)?'checked':''}>${navigationIcon(name)}${escape(adminTabLabel(name))}</label>`).join('')}</div>
   <small>Selected tabs allow management across all projects. Salary includes payment QR screenshots and historical bank details. Finance includes pay rates. Only the owner can manage sub-admins.</small>
   <div class="access-row"><button type="submit">${entry?'Save changes':'Add sub-admin'}</button>${entry?'<button type="button" class="secondary" data-cancel-access>Cancel</button>':''}</div>
  </form>`;
  root.innerHTML=`<section class="panel" data-access-editor></section>
   <section class="panel"><h2>Active sub-admins (${admins.length})</h2>
   ${admins.map((a,i)=>`<div class="access-row access-entry"><div><strong>${escape(a.email)}</strong><details><summary>${a.tabs.length} of ${tabs.length} tabs</summary><small>${escape(a.tabs.map(adminTabLabel).join(' · '))}</small></details></div>
   <form data-action="subAdmin"><input type="hidden" name="email" value="${escape(a.email)}"><input type="hidden" name="mode" value="revoke"><button type="button" class="secondary" data-edit-access="${i}">Edit</button> <button type="submit" class="secondary access-danger">Revoke</button></form></div>`).join('')||empty('No sub-admins yet.')}</section>
   <details class="panel"><summary>Recent admin activity</summary>${activity.map(a=>`<div class="access-entry"><strong>${escape(a.actor)}</strong> · ${escape(a.action.replace(/([A-Z])/g,' $1').toLowerCase())} ${escape(a.target)}<br><small>${escape(new Date(a.created).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))} IST</small></div>`).join('')||empty('No recent changes.')}</details>`;
  const slot=root.querySelector('[data-access-editor]');
  function edit(entry){
   slot.innerHTML=editor(entry);
   const all=slot.querySelector('[data-all-tabs]');
   const boxes=[...slot.querySelectorAll('[name=tabs]')];
   function update(){
    all.checked=boxes.every(b=>b.checked);
    all.indeterminate=!all.checked&&boxes.some(b=>b.checked);
   }
   slot.onchange=e=>{
    if(e.target===all)for(const box of boxes)box.checked=all.checked;
    update();
   };
   update();
   if(entry)boxes[0].focus();
  }
  root.onclick=e=>{
   const button=e.target.closest('button');
   if(button?.hasAttribute('data-edit-access'))edit(admins[Number(button.dataset.editAccess)]);
   if(button?.hasAttribute('data-cancel-access'))edit();
  };
  edit();
 }catch(error){if(root.isConnected)root.textContent=error.message;}
}
function render() {
 const admin=state.user.role==='admin';
 const views=admin ? {'Overview':overview,'Projects':campaigns,'Tasks':taskWorkspace,'Submissions':assignments,'Member progress':activeMemberProgress,'Urgent tasks':()=>panel('Project requests',[...state.tasks.filter(t=>t.urgent_deadline),...(state.engagementTasks||[]).filter(t=>t.urgent_deadline)].map(t=>'<article class="task"><strong>'+escape(t.campaignTitle)+' &middot; '+escape(t.name)+'</strong><p>'+escape(t.title)+'</p><span>'+escape(taskExpiry(t))+' &middot; '+escape(t.portal)+'</span> '+badge(t.status)+'</article>').join('')||empty('No urgent requests.')),'Team':team,'Social Accounts':socialAccounts,'Notifications':()=>'<div id="notifications-page"></div>','Email':()=>'<div id="team-mail"></div>','Salary':adminSalary,'Finance':()=>'<div id="project-finance"></div>'} : {'My Projects':myProjects,'My monthly progress':teamMonthlyProgress,'Submissions':projectSubmissions,'Submission history':submissionHistory,'Urgent tasks':urgentTasks,'Notifications':()=>'<div id="notifications-page"></div>','Salary':salary,'Profile':()=>'<div id="profile-page"></div>'};
 if(admin&&state.user.owner)views['Sub-admins']=()=>'<div class="admin-access">Loading access…</div>';
 const items=Object.keys(views).filter(name=>!state.user.tabs||state.user.tabs.includes(name));
 if(!items.includes(tab))tab=items[0];
 const role=admin?'Admin':'Team';
 account.innerHTML='<span>'+escape(state.user.name)+'</span><a class="portal-link" href="/?portals">Portals</a><button data-logout class="secondary">Sign out</button>';
 if(!admin){account.insertAdjacentHTML('afterbegin','<button type="button" data-tab="Notifications" class="secondary notification-bell" aria-label="Notifications">'+navigationIcon('Notifications')+'<span data-notification-count '+(state.notificationUnread?'':'hidden')+'>'+escape(state.notificationUnread>99?'99+':state.notificationUnread||0)+'</span></button>');}
 const nav=items.map(item=>{
  const label=admin?adminTabLabel(item):item==='My Projects'?'Home':item;
  return '<button data-tab="'+item+'" aria-label="'+label+'" '+(item===tab?'aria-current="page"':'')+'>'+navigationIcon(item)+'<span class="nav-label">'+label+'</span></button>';
 }).join('');
 const taskPage=!admin&&tab==='Submissions'&&state.campaigns.some(item=>String(item.id)===projectId&&item.taskBased);
 const heading=admin?`<div><h1>${adminTabLabel(tab)}</h1><p>${adminDescriptions[tab]}</p></div>${adminArt(tab)}`:taskPage?'<h1>My Tasks</h1><p>Manage your assigned work and submissions.</p>':'<h1>'+(!admin&&tab==='My Projects'?'Home':tab)+'</h1>';
 app.innerHTML='<div class="team-workspace"><button type="button" id="workspace-backdrop" aria-label="Close navigation" tabindex="-1"></button><aside id="workspace-sidebar" class="workspace-rail"><div class="rail-title">'+role+' workspace</div><nav aria-label="'+role+' workspace">'+nav+'<a class="mobile-portal-link" href="/?portals">Portals</a></nav></aside><div class="workspace-main"><div class="workspace-heading">'+heading+'</div><div class="workspace-panels">'+views[tab]()+'</div></div></div>';
 if(admin){
  app.querySelector('.team-workspace').dataset.adminPage=tab;
  if(tab==='Sub-admins')void mountSubAdmins(app.querySelector('.admin-access'));
  if(state.user.tabs){
   for(const link of app.querySelectorAll('[data-tab]'))if(!items.includes(link.dataset.tab))link.remove();
   if(!items.includes('Submissions'))app.querySelectorAll('[data-task-review]').forEach(el=>el.remove());
   if(!items.includes('Finance'))app.querySelectorAll('.delete-project,[data-member-report]').forEach(el=>el.remove());
  }
  if(tab==='Projects')sortCatalog(app.querySelector('.project-catalog'));
  const blank=app.querySelector('.workspace-panels > .panel > .empty');
  if(tab==='Urgent tasks'&&blank)blank.parentElement.innerHTML=adminArt('Submissions')+'<h2>No urgent tasks right now</h2><button data-reload>Refresh</button>';
 }
 setWorkspaceMenu(menuOpen);
 if(admin&&tab==='Salary')filterPayroll();
 scheduleExpiry();
 if(tab==='Notifications'){
  const root=app.querySelector('#notifications-page');
  const helpers={send:sendRequest,escape,onOpen:openNotification,onUnread:setNotificationUnread};
  if(admin)void mountAdminNotifications(root,state,helpers);else void mountMemberNotifications(root,helpers);
 }
 if(!admin&&tab==='Profile')openProfile(app.querySelector('#profile-page'));
 if(admin&&tab==='Finance'){
  const root=app.querySelector('#project-finance');
  root.textContent='Loading finance...';
  withLoading(()=>import('./finance.js')).then(({mountFinance})=>{
   if(root.isConnected)return mountFinance(root,state,{request,escape,dateField,displayDate,salaryMoney,login,flash});
  }).catch(()=>{root.textContent='Could not load Finance. Refresh the page and try again.';});
 }
 if(admin&&tab==='Email'){
  const root=app.querySelector('#team-mail');
  root.textContent='Loading email…';
  withLoading(()=>import('./team-mail.js')).then(({mountMail})=>{
   if(root.isConnected)return mountMail(root,state,request,escape,flash);
  }).catch(()=>{root.textContent='Email could not load. Refresh the page or check the server version.';});
 }
 const picker=document.querySelector('#workspace-project');
 if(picker)picker.value=projectId;
 rememberView();
 const statusFilter=document.querySelector('#status-filter');
 if(statusFilter) statusFilter.value=filter;
}
let refreshing=false;
function applyReview(action,review){
 const post=action==='reviewEngagement';
 const rows=post?state.engagementSubmissions:state.submissions;
 const tasks=post?state.engagementTasks:state.tasks;
 const item=rows.find(row=>row.id===review.id);
 if(item&&post&&item.task_key?.startsWith("vote-"))item.voting_paise=review.voting_paise;
 if(item)Object.assign(item,{status:review.status,feedback:review.feedback,correction_until:review.correction_until});
 const task=tasks.find(row=>row.id===review.task);
 if(task)task.status=review.taskStatus;
 if(post)for(const row of rows)if(row.task===review.task)row.task_status=review.taskStatus;
 // Invalidate stale in-flight reads. Normal revision polling reconciles totals.
 state={...state};
 const scroll=[...app.querySelectorAll('.table-scroll')].map(el=>el.scrollLeft);
 // A submission may appear in both the assignments table and the pending queue.
 const key=form=>[form.dataset.action,form.elements.submission.value].join('/');
 const drafts=new Map();
 for(const form of app.querySelectorAll('form[data-edited]:is([data-action="review"],[data-action="reviewEngagement"])')){
  if(form.dataset.action!==action||Number(form.elements.submission.value)!==review.id)drafts.set(key(form),form);
 }
 render();
 if(drafts.size)for(const form of app.querySelectorAll('form[data-action="review"],form[data-action="reviewEngagement"]')){
  const draft=drafts.get(key(form));
  if(draft)form.replaceWith(draft);
 }
 app.querySelectorAll('.table-scroll').forEach((el,i)=>{el.scrollLeft=scroll[i]||0;});
}
function applySavedProof({proof,accountUsage,commentAccounts}){
 if(!proof||state?.user.role!=='team'||proof.member!==state.user.id)return false;
 const task=state.engagementTasks.find(t=>t.id===proof.task&&t.task_key===proof.task_key);
 if(!task)return false;
 task.status=proof.task_status;
 const account=state.commentAccounts.find(a=>a.platform===proof.portal&&a.username===proof.username);
 if(commentAccounts)state.commentAccounts=commentAccounts;
 else if(account)account.usage[proof.task_key]=accountUsage;
 const rows=state.engagementSubmissions;
 const index=rows.findIndex(row=>row.id===proof.id);
 if(index<0){
  rows.unshift(proof);
  const project=state.campaigns.find(p=>p.id===task.campaign);
  if(project?.portalLimits[proof.portal]!=null){
   const used=++project.usedToday[proof.portal];
   project.remaining[proof.portal]=Math.max(0,project.portalLimits[proof.portal]-used);
  }
 }else rows[index]=proof;
 for(const row of rows)if(row.task===task.id)row.task_status=task.status;
 // Invalidate any older refresh in flight. Keep the revision so polling reconciles other updates.
 state={...state};
 render();
 return true;
}
function editingWorkspace(){
 return pending||!!app.querySelector("dialog[open],[data-pay-id]:checked")||app.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea')||
  [...app.querySelectorAll('form[data-edited]')].some(form=>form.getClientRects().length>0)||[...app.querySelectorAll('details[open]:not(.proof-card):not(.task-category):not(.task-picker-group)')].some(details=>details.getClientRects().length>0);
}
async function refreshWorkspace(){
 if(!state||refreshing||document.hidden)return;
 // Keep active editors signed in without replacing their unsaved form.
 if(!state.user.tabs&&editingWorkspace()&&Date.now()-lastInteraction>=60000)return;
 const previous=state;
 refreshing=true;
 try{
  const update=await request('revision');
  if(previous.user.tabs&&JSON.stringify(update.tabs)!==JSON.stringify(previous.user.tabs)&&state===previous){
   await load();
   return;
  }
  if(update.version===previous.version && update.today===previous.today){
   // Task windows can close without a database update.
   const table=app.querySelector('#progress-table');
   if(table&&state===previous&&tab==='Member progress'){
    const html=progressTable();
    if(table.innerHTML!==html&&!table.contains(document.activeElement))table.innerHTML=html;
   }
   return;
  }
  if(previous!==state||editingWorkspace())return;
  const latest=await sendRequest('state');
  if(previous!==state||document.hidden||editingWorkspace())return;
  const expanded=new Set([...app.querySelectorAll('.proof-card[open]')].map(card=>card.dataset.postTask));
  state=latest;
  setWorkspaceTime(state);
  if(projectId&&!state.campaigns.some(p=>String(p.id)===projectId))projectId='';
  render();
  for(const card of app.querySelectorAll('.proof-card'))card.open=expanded.has(card.dataset.postTask);
 }catch(error){if(error.status===401 && state===previous)await login();}
 finally{refreshing=false;}
}
app.addEventListener('input',event=>{
 if(event.target.form&&!event.target.matches('[data-group-search]'))event.target.form.dataset.edited='true';
 if(event.target.name==='screenshotFile'){
  event.target.closest('.proof-upload').querySelector('strong').textContent=event.target.files[0]?.name||'Upload screenshot';
 }
 if(event.target.id==='progress-search'){
  progressFilters.search=event.target.value;
  listPages.progress=0;
  app.querySelector('#progress-table').innerHTML=progressTable();
 }
 if(event.target.id==='assignment-search'){
  listPages.posts=listPages.links=0;
  assignmentSearch=event.target.value;
  app.querySelector('#assignment-results').innerHTML=assignmentResults();
 }
 if(event.target.hasAttribute('data-task-picker-search')){
  const picker=event.target.closest('.task-picker');
  const term=event.target.value.trim().toLowerCase();
  for(const group of picker.querySelectorAll('.task-picker-group')){
   for(const option of group.querySelectorAll('[data-task-search]'))option.hidden=!option.dataset.taskSearch.includes(term);
   group.hidden=Boolean(term)&&!group.querySelector('[data-task-search]:not([hidden])');
   if(term&&!group.hidden)group.open=true;
  }
  picker.querySelector('[data-task-picker-empty]').hidden=!term||Boolean(picker.querySelector('[data-task-search]:not([hidden])'));
 }
 if(event.target.id==='post-task-search'){
  const term=event.target.value.trim().toLowerCase();
  let visible=0;
  for(const card of app.querySelectorAll('[data-post-task]')){
   card.hidden=!card.querySelector('h3').textContent.toLowerCase().includes(term);
   if(!card.hidden)visible++;
  }
  app.querySelector('#no-task-match').hidden=visible>0;
 }
 if(event.target.id==='social-search'){
  socialSearch=event.target.value;
  document.querySelector('#instagram-results').innerHTML=instagramRows();
 }
 if(event.target.id==='team-search'||event.target.id==='directory-group'){
  if(event.target.id==='team-search')teamSearch=event.target.value;
  else directoryGroup=event.target.value;
  teamPage=0;
  document.querySelector('#team-results').innerHTML=directoryRows();
 }
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)rememberView();refreshWorkspace();if(!document.hidden&&state?.user.role==='team')void syncNotificationDevice(sendRequest).catch(()=>{});});
window.addEventListener('focus',refreshWorkspace);
setInterval(refreshWorkspace,10000);
// Retry only the initial read. Never replay a submission, payment, or login.
function openWorkspace(){return withLoading(readWorkspace,"Opening workspace…");}
// Navigation hints only. Each candidate must pass the normal authenticated state read.
const lastPortalKey='madds-pr-last-portal';
function portalOrder(){
 if(selectedRole)return [selectedRole];
 let last;
 try{last=localStorage.getItem(lastPortalKey);}catch{}
 return last==='admin'?['admin','team']:['team','admin'];
}
function viewKey(user){return 'madds-pr-view:'+user.role+':'+user.id;}
function rememberView(){
 try{
  if(!document.hidden)localStorage.setItem(lastPortalKey,state.user.role);
  localStorage.setItem(viewKey(state.user),JSON.stringify({tab,projectId}));
 }catch{}
}
function restoreView(){
 tab=selectedRole==='team'?'My Projects':'Overview';
 projectId='';
 let saved;
 try{saved=JSON.parse(localStorage.getItem(viewKey(state.user)));}catch{}
 if(typeof saved?.tab!=='string')return false;
 tab=selectedRole==='admin'&&saved.tab==='Assignments'?'Submissions':saved.tab;
 if(selectedRole==='admin'&&state.campaigns.some(p=>String(p.id)===saved.projectId))projectId=saved.projectId; // render() validates against the current role's navigation.
 if(selectedRole==='team'&&saved.projectId){
  if(state.campaigns.some(p=>String(p.id)===saved.projectId))projectId=saved.projectId;
  else if(tab==='Submissions')tab='My Projects';
 }
 return true;
}
function forgetPortal(){
 try{
  if(state?.user) localStorage.removeItem(viewKey(state.user));
  if(localStorage.getItem(lastPortalKey)===selectedRole)localStorage.removeItem(lastPortalKey);
 }catch{}
}
async function verifiedWorkspace(signal){
 for(const role of portalOrder()){
  try{
   const snapshot=await sendRequest('state',undefined,signal,role);
   if(snapshot.user?.role!==role)throw Object.assign(new Error('Workspace access changed.'),{status:401});
   if(!selectedRole){
    window.history.replaceState(null,'','/'+role);
    selectedRole=role;
   }
   return snapshot;
  }catch(error){
   if(selectedRole||error.status!==401)throw error;
  }
 }
 return null;
}
async function readWorkspace(){
 const signal=AbortSignal.timeout(90_000);
 const waiting=setTimeout(()=>{
  app.innerHTML='<section class="login panel" role="status"><h1>Madds Socials</h1><p>Opening your workspace…</p><p class="muted">After a break, this can take about a minute. Your workspace will open automatically.</p></section>';
 },400);
 try{
  let delay=1500;
  while(!signal.aborted){
   try{return await verifiedWorkspace(signal);}
   catch(error){
    if(signal.aborted||navigator.onLine===false)break;
    if(!(error instanceof TypeError)&&![502,503,504].includes(error.status))throw error;
   }
   await new Promise(resolve=>setTimeout(resolve,delay));
   delay=Math.min(delay*2,6000);
  }
  throw new Error('Could not reach Madds Socials. Check your connection and try again.');
 }finally{clearTimeout(waiting);}
}
async function load() {
 if(!selectedRole&&new URLSearchParams(location.search).has('portals')){landing();return;}
 try {
  const entering=!state;
  state=entering?await openWorkspace():await request('state');
  if(!state){landing();return;}
  const restored=entering&&restoreView();
  setWorkspaceTime(state);
  if(state.user.role==='team'){
   for(const project of state.campaigns){
    try{const local=localStorage.getItem(draftKey(project.id));if(local!==null)queueDraft(String(project.id),JSON.parse(local));}catch{}
   }
   const resume=state.campaigns.find(p=>state.drafts[p.id]?.length);
   if(entering&&!restored&&resume){projectId=String(resume.id);tab='Submissions';}
  }
  if(projectId&&!state.campaigns.some(project=>String(project.id)===projectId))projectId='';
  if(state.user.role!==selectedRole){await login('Choose a Google account with access to this portal.');return;}
  render();
  if(state.user.role==='team'){
   void syncNotificationDevice(sendRequest).catch(()=>{});
   if(pendingNotification){const id=pendingNotification;pendingNotification=null;window.history.replaceState(null,'','/team');void openNotification(id,true).catch(error=>message(error.message));}
  }
 } catch(error){
  if(error.status===401)await login();
  else if(!state)app.innerHTML='<section class="login panel"><h1>Madds Socials</h1><p role="alert">'+escape(error.message)+'</p><a href="/'+(selectedRole||'')+'">Try again</a> <a href="/?portals">Choose a portal</a></section>';
  else message(error.message);
 }
}
document.addEventListener('click',async event=>{
 const target=event.target.closest('button');
 if (!target) return;
 if(target.hasAttribute('data-statement-open')){
  const dialog=target.nextElementSibling;
  dialog.querySelector('[role=status]').textContent='';
  dialog.showModal();
  return;
 }
 if(target.hasAttribute('data-statement-close'))return target.closest('dialog').close();
 if(target.hasAttribute('data-statement-mode'))return handleReport(target);
 if(target.hasAttribute('data-instructions'))return openInstructions(target.dataset.instructions);
 if(target.hasAttribute('data-assignment-task')||target.hasAttribute('data-assignment-category')){
  listPages.posts=listPages.links=0;
  assignmentMember='';
  if(target.hasAttribute('data-assignment-task')){
   assignmentTitle=target.dataset.assignmentTask;
   assignmentCategory='';
   if(target.dataset.taskStatus==='review')assignmentStatus='Needs review';
   else if(assignmentStatus==='Needs review')assignmentStatus='All statuses';
  }else{
   assignmentCategory=target.dataset.assignmentCategory;
   assignmentTitle='';
   if(assignmentCategory==='review')assignmentStatus='Needs review';
   else if(assignmentStatus==='Needs review')assignmentStatus='All statuses';
  }
  render();
  app.querySelector('.task-picker > summary')?.focus();
  return;
 }
 if(target.hasAttribute('data-task-review')){
  assignmentProject=target.dataset.taskProject;
  assignmentTitle=target.dataset.taskReview;
  assignmentSearch=assignmentGroup=assignmentMember=assignmentCategory='';
  assignmentStatus=target.dataset.taskStatus==='review'?'Needs review':'All statuses';
  listPages.posts=listPages.links=0;
  tab='Submissions';
  render();
  app.querySelector('.task-picker > summary')?.focus();
  return;
 }
 if(target.dataset.duplicateTask){duplicatePostTask(Number(target.dataset.duplicateTask),target);return;}
 if(target.dataset.editTask){openTaskEditor(Number(target.dataset.editTask),target.hasAttribute('data-extend'));return;}
 if(target.dataset.deleteTask){confirmTaskDeletion(Number(target.dataset.deleteTask));return;}
 if(target.dataset.memberProfile){openProfile(app,Number(target.dataset.memberProfile));return;}
 if(target.dataset.teamPage){teamPage+=Number(target.dataset.teamPage);document.querySelector('#team-results').innerHTML=directoryRows();return;}
 if(target.dataset.directoryView){
  directoryView=target.dataset.directoryView;
  teamPage=0;
  for(const button of app.querySelectorAll('[data-directory-view]'))button.setAttribute('aria-pressed',String(button.dataset.directoryView===directoryView));
  document.querySelector('#team-results').innerHTML=directoryRows();
  return;
 }
 if(target.dataset.report||target.hasAttribute('data-salary-sheet')||target.hasAttribute('data-member-report')){
  target.disabled=true;target.setAttribute('aria-busy','true');
  const finish=beginLoading('Preparing report…');
  try{
   const project=state.campaigns.find(p=>String(p.id)===target.dataset.report);
   const memberReport=target.hasAttribute('data-member-report');
   const endpoint=memberReport?'/api/member-report?member='+encodeURIComponent(assignmentMember)+(assignmentProject?'&project='+encodeURIComponent(assignmentProject):''):target.hasAttribute('data-salary-sheet')?'/api/salary-sheet'+(target.dataset.salarySheet?'?pending=1&month='+encodeURIComponent(target.dataset.salarySheet):''):'/api/project-report?project='+project.id;
   const response=await fetch(endpoint,{headers:{'X-PR-Portal':'admin'}});
   if(!response.ok)throw new Error('Report download failed. Refresh and try again.');
   const url=URL.createObjectURL(await response.blob());
   const link=document.createElement('a');
   link.href=url;
   const fileDate=displayDate(state.today).replaceAll('/','-');
   link.download=memberReport?'member-'+assignmentMember+'-breakdown-'+fileDate+'.xlsx':target.hasAttribute('data-salary-sheet')?(target.dataset.salarySheet?'pending-'+target.dataset.salarySheet+'-':'salary-claims-')+fileDate+'.xlsx':project.title.replace(/[^a-z0-9_-]+/gi,'-')+'-progress-'+fileDate+'.xlsx';
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch(error){message(error.message);}
  finally{finish();target.disabled=false;target.removeAttribute('aria-busy');}
  return;
 }

 if(target.dataset.list&&Object.hasOwn(listPages,target.dataset.list)){
  const key=target.dataset.list,position=target.dataset.listPosition||'top';
  listPages[key]=Number(target.dataset.index);
  render();
  const control=app.querySelector('[data-list="'+key+'"][data-list-position="top"]:not(:disabled)');
  control?.focus({preventScroll:true});
  if(position==='bottom')control?.closest('.review-pages')?.scrollIntoView({block:'start'});
  return;
 }
 if(target.matches('[data-add],[data-remove]')){if(!pending){const form=target.form;updateLinkRows(target);captureDraft(form);}return;}
 if(target.dataset.project){projectId=target.dataset.project;historyPage=0;tab='Submissions';message('');render();document.querySelector('#workspace-project')?.focus();return;}
 if(target.dataset.page){historyPage+=Number(target.dataset.page);render();return;}
 if(target.dataset.submissionPage){submissionPage+=Number(target.dataset.submissionPage);render();return;}
 if(target.hasAttribute('data-reload')){void load();return;}
 if(target.dataset.tab){tab=target.dataset.tab;filter='All statuses';message('');render();if(narrowWorkspace.matches){setWorkspaceMenu(false);menuButton.focus();}else document.querySelector('[aria-current="page"]').focus();
  window.scrollTo(0,0);
  if(target.dataset.openCampaign){
   const record=app.querySelector('[data-project-id="'+Number(target.dataset.openCampaign)+'"]');
   if(record){record.open=true;record.querySelector('summary').focus();record.scrollIntoView();}
  }
 }
 if(target.hasAttribute('data-logout')){
  try {await flushDraft();await request('logout',{device:notificationDevice()});forgetPortal();state=undefined;location.replace('/?portals');}
  catch(error){message(error.message);}
 }
});
document.addEventListener('change',async event=>{
 if(event.target.name==='preference'){
  const zone=event.target.form.querySelector('.qr-zone');
  const upload=zone.querySelector('input');
  zone.hidden=upload.disabled=event.target.value!=='UPI';
  upload.required=!zone.hidden;
  if(zone.hidden){upload.value='';const canvas=zone.querySelector('canvas');canvas.width=0;canvas.hidden=true;}
  return;
 }
 if(event.target.matches('[data-qr-file]')){
  const input=event.target, file=input.files[0], preview=input.closest('.qr-zone').querySelector('canvas');
  preview.hidden=true;
  if(!file)return;
  try{
   const {receipt}=await reportInput({file},'UPI screenshot');
   const canvas=document.createElement('canvas');
   await drawSalaryQr(canvas,receipt);
   if(input.files[0]===file){preview.width=canvas.width;preview.height=canvas.height;preview.getContext('2d').drawImage(canvas,0,0);preview.hidden=false;}
  }catch(error){if(input.files[0]===file){input.value='';message(error.message);}}
  return;
 }
 if(event.target.name==='expiryMode')changeExpiryMode(event.target);
 if(event.target.name==='taskType'){syncVoting(event.target.form);return}
 if(event.target.name==='portal')syncProofSelector(event.target.form?.elements);
 if(event.target.matches('[data-original-account]')&&event.target.form.elements.screenshotFile){
  const screenshot=event.target.form.elements.screenshotFile;
  screenshot.required=screenshot.hasAttribute('data-new-proof')||event.target.value!==event.target.dataset.originalAccount;
 }
 if(event.target.dataset.progressFilter){
  const key=event.target.dataset.progressFilter;
  progressFilters[key]=event.target.value;
  if(key==='group'||key==='project')progressFilters.member='';
  listPages.progress=0;
  render();
  app.querySelector('[data-progress-filter="'+key+'"]')?.focus();
  return;
 }
 if(event.target.dataset.assignmentFilter){
  listPages.posts=listPages.links=0;
  if(event.target.dataset.assignmentFilter==='project'){
   assignmentProject=event.target.value;
   assignmentSearch=assignmentGroup=assignmentTitle=assignmentCategory='';
   assignmentMember='';
  }else if(['group','title'].includes(event.target.dataset.assignmentFilter)){
   if(event.target.dataset.assignmentFilter==='group'){assignmentGroup=event.target.value;assignmentCategory='';}
   else assignmentTitle=event.target.value;
   assignmentMember='';
  }else if(event.target.dataset.assignmentFilter==='member')assignmentMember=event.target.value;
  else if(event.target.dataset.assignmentFilter==='sort'){assignmentSort=event.target.value;}
  else assignmentStatus=event.target.value;
  render();
  app.querySelector('[data-assignment-filter="'+event.target.dataset.assignmentFilter+'"]')?.focus();
  return;
 }
 if(event.target.matches('[data-pay-id]')){togglePayment(event.target);return;}
 if(event.target.id==='pay-status'){salaryFilter=event.target.value;filterPayroll();return;}
 if(event.target.matches('[data-task-sort]')){
  const select=event.target;
  const section=select.closest('[data-task-category]');
  const project=state.campaigns.find(p=>String(p.id)===select.dataset.sortProject);
  if(!project)return;
  taskSectionSort.set(select.dataset.taskSort,select.value);
  const template=document.createElement('template');
  template.innerHTML=projectPostTasks(project);
  const updated=template.content.querySelector('[data-task-category="'+section.dataset.taskCategory+'"]');
  updated.open=true;
  section.replaceWith(updated);
  updated.querySelector('[data-task-sort]')?.focus({preventScroll:true});
  return;
 }
 if(event.target.matches('[data-salary-month]')){salaryMonth=event.target.validity.valid?event.target.value:'';render();return;}
 if(event.target.hasAttribute('data-member-filter')){
  const project=state.campaigns.find(p=>String(p.id)===event.target.dataset.memberFilter);
  event.target.closest('.project-team').querySelector('[data-member-results]').innerHTML=memberProgress(project,event.target.value);
 }
 if(event.target.matches('input[name="taskBased"]')){const form=event.target.form;const platformSection=form?.querySelector('[data-project-platforms]');if(platformSection)platformSection.hidden=event.target.checked;const target=form?.querySelector('[data-target-field] input[name="target"]');const wrapper=form?.querySelector('[data-target-field]');if(target){target.disabled=event.target.checked;target.required=!event.target.checked;if(wrapper)wrapper.hidden=event.target.checked;}}
 if(event.target.name==='platforms'){
  const limit=event.target.closest('.portal-setting')?.querySelector('[data-limit]');
  if(!limit)return;
  limit.disabled=!event.target.checked;
  limit.parentElement.hidden=limit.disabled;
 }
 if(event.target.matches('form[data-action="review"] select[name="status"],form[data-action="reviewEngagement"] select[name="status"]')){
  const feedback=event.target.form.elements.feedback;
  const approve=event.target.form.querySelector('[data-approve]');
  if(approve)approve.hidden=Boolean(event.target.value);
  const needed=['Changes requested','Rejected'].includes(event.target.value);
  const amount=event.target.form.elements.approvalAmount;
  if(amount){
   amount.disabled=needed;
   amount.closest('label').hidden=needed;
   amount.required=event.target.value==='Approved';
  }
  feedback.hidden=feedback.disabled=!needed;
  feedback.required=needed;
  if(needed)feedback.focus();else feedback.value='';
 }
 const id=event.target.id;
 if(id==='history-project'||id==='history-status'){
  if(id==='history-project'){historyProject=event.target.value;historyStatus='';}
  else historyStatus=event.target.value;
  submissionPage=0;
  render();
  document.getElementById(id)?.focus();
  return;
 }
 if(id==='workspace-project'&&tab==='Tasks'){
  if(app.querySelector('.task-workspace form[data-edited]')&&!confirm('Discard the unsaved task draft and switch projects?')){
   event.target.value=projectId;
   return;
  }
 }
 if(id==='workspace-project'){projectId=event.target.value;historyPage=0;message('');render();document.querySelector('#workspace-project')?.focus();}
 if(event.target.id==='status-filter'){filter=event.target.value;render();document.querySelector('#status-filter').focus();}
});
function showScreenshot(link){
 const dialog=document.createElement('dialog');
 dialog.className='screenshot-viewer';
 dialog.setAttribute('aria-labelledby','screenshot-viewer-title');
 dialog.innerHTML='<div class="screenshot-toolbar"><h2 id="screenshot-viewer-title">Screenshot proof</h2><button type="button" class="secondary" data-screenshot-size hidden>Actual size</button><button type="button" class="secondary screenshot-close" data-screenshot-close aria-label="Close screenshot viewer" autofocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div><div class="screenshot-frame"><p role="status">Loading screenshot…</p><button type="button" class="secondary" data-screenshot-retry hidden>Retry</button><img hidden alt="Submitted screenshot proof" referrerpolicy="no-referrer"></div>';
 const image=dialog.querySelector('img'),frame=dialog.querySelector('.screenshot-frame');
 const status=dialog.querySelector('[role=status]'),retry=dialog.querySelector('[data-screenshot-retry]'),size=dialog.querySelector('[data-screenshot-size]');
 function load(){
  image.hidden=true;size.hidden=true;retry.hidden=true;status.hidden=false;
  status.textContent='Loading screenshot…';
  frame.classList.remove('actual-size');size.textContent='Actual size';size.setAttribute('aria-pressed','false');
  image.removeAttribute('src');
  image.src=link.href;
 }
 image.onload=()=>{image.hidden=false;status.hidden=true;size.hidden=false;};
 image.onerror=()=>{image.hidden=true;size.hidden=true;status.textContent='Screenshot could not load. Please try again.';status.hidden=false;retry.hidden=false;};
 retry.onclick=load;
 size.onclick=()=>{
  const actual=frame.classList.toggle('actual-size');
  size.textContent=actual?'Fit to screen':'Actual size';
  size.setAttribute('aria-pressed',String(actual));
  frame.scrollTo(0,0);
 };
 dialog.querySelector('[data-screenshot-close]').onclick=()=>dialog.close();
 dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const bounds=dialog.getBoundingClientRect();
  if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dialog.close();
 });
 dialog.addEventListener('close',()=>{dialog.remove();if(link.isConnected)link.focus();},{once:true});
 app.append(dialog);
 dialog.showModal();load();
}
app.addEventListener('click',event=>{
 const screenshot=event.target.closest('[data-view-screenshot]');
 if(screenshot){event.preventDefault();showScreenshot(screenshot);return;}
 const taskLink=event.target.closest('.proof-card[data-post-task] a');
 if(taskLink)void recordTaskOpen('post',taskLink.closest('[data-post-task]').dataset.postTask);
 const approve=event.target.closest('[data-approve]');
 if(approve){
  if(pending)return;
  const form=approve.form;
  if(form.elements.approvalAmount){
   form.elements.approvalAmount.required=true;
   if(!form.elements.approvalAmount.reportValidity())return;
  }
  form.elements.status.value='Approved';
  form.requestSubmit();
  return;
 }
 const editProof=event.target.closest('[data-edit-proof]');
 if(editProof){
  const editor=document.getElementById(editProof.getAttribute('aria-controls'));
  editor.hidden=!editor.hidden;
  editProof.setAttribute('aria-expanded',String(!editor.hidden));
  editProof.textContent=editor.hidden?'Edit':'Close';
  return;
 }
 const trigger=event.target.closest('[data-delete-dialog]');
 if(trigger){
  const dialog=trigger.nextElementSibling;
  dialog.querySelector('form').reset();
  dialog.querySelector('.confirm-delete').disabled=true;
  dialog.querySelector('.delete-error').textContent='';
  dialog.showModal();
 }
 if(event.target.closest('[data-cancel-delete]'))event.target.closest('dialog').close();
});
app.addEventListener('input',event=>{
 if(event.target.id==='pay-search'){salaryQuery=event.target.value;filterPayroll();return;}
 const form=event.target.closest('form[data-action="deleteProject"]');
 if(!form)return;
 const project=state.campaigns.find(item=>String(item.id)===form.elements.campaign.value);
 form.querySelector('.confirm-delete').disabled=form.elements.confirmation.value!==project?.title;
});
app.addEventListener('submit',async event=>{
 event.preventDefault();
 if(pending)return;
 const form=event.target;
 const action=form.dataset.action;
 const fields=new FormData(form);
 if(action==='changeTaskState'){
  const to=event.submitter?.value;
  if(!to)return;
  const task=state.engagementTasks.find(t=>t.task_key===fields.get('taskKey')&&t.campaign===Number(fields.get('campaign')));
  if(!task)return;
  if(to==='Stopped'&&!window.confirm('Stop "'+task.title+'" for all assigned members? This permanently closes submissions and edits. Existing proofs and earnings are kept.'))return;
  fields.set('to',to);
 }
 if(action==='deleteEngagement'&&!window.confirm('Delete submission #'+fields.get('submission')+' from your history? This cannot be undone.'))return;
 const data=Object.fromEntries(fields);
 if(action==='subAdmin'){
  data.tabs=fields.getAll('tabs');
  if(data.mode==='revoke'){
   if(!confirm('Revoke admin access for '+data.email+' and sign them out?'))return;
  }else if(!data.tabs.length)return message('Choose at least one tab.');
 }
 if(form.elements.taskType?.value!=='voting'&&form.elements.submissionLimit&&form.elements.portal?.value==='Instagram'&&!form.elements.submissionLimit.hasAttribute('data-legacy')){
  data.usernamesPerMember=data.submissionLimit;
  delete data.submissionLimit;
 }
 if(action==='setSalaryClaims'&&!confirm(data.mode==='off'?'Pause new salary claims and reminders for all months? Existing claims can still be paid.':'Resume salary claims for all eligible months? Claims still open on the 2nd at midnight IST.'))return;
 if(['setSalaryClaims','claimSalary','archivedClaim','salaryReminder','markSalaryPaid'].includes(action))salaryMonth=app.querySelector('[data-salary-month]').value;
 const attachExcel=form.querySelector('[data-attach-excel]')?.checked;
 const reports=[];
 let reportSummary='';
 if(action==='markSalaryPaid'){
  const selected=[...app.querySelectorAll('[data-pay-id]:checked')];
  if(!selected.length)return message('Select paid claims first.');
  data.payments=[];
  for(const box of selected){
   const ref=box.closest('td').querySelector('[data-pay-reference]');
   if(!ref.value.trim()){ref.focus();return message('Enter a reference for each payment.');}
   const extra=box.closest('td').querySelector('[data-pay-extra]');
   const selection=extra?reportSelection(extra):{};
   if(data.emailStatements||selection.file||selection.note)reports.push({id:box.dataset.payId,selection});
   data.payments.push({id:box.dataset.payId,paise:Number(box.dataset.paise),reference:ref.value.trim(),date:data.date,method:box.dataset.preference||data.method});
  }
  const total=data.payments.reduce((sum,item)=>sum+item.paise,0);
  if(!confirm('Record '+selected.length+' completed payments totaling '+salaryMoney(total/100)+' via '+[...new Set(data.payments.map(p=>p.method))].join(' / ')+' on '+displayDate(data.date)+'? '+(data.emailStatements?'Email statements to all selected members. ':'')+'Confirm only after successful transfer.'))return;
 }
 if(action==='archivedClaim'&&!confirm('Record a claim for this archived member using the selected payment preference?'))return;
 if(action==='teamGroup'||action==='urgentTask')data.members=Array.from(form.querySelectorAll('[name=members]:checked'),el=>el.value);
 if(action==='editProject'||action==='campaigns'){
  const enabledPlatforms=Array.from(form.querySelectorAll('[data-plan-platform]:checked'),el=>el.closest('.portal-setting').querySelector('[data-plan-limit]').dataset.planLimit);
  data.members=Array.from(form.querySelectorAll('[name=members]:checked:not([data-existing])'),el=>el.value);
  data.removeMembers=Array.from(form.querySelectorAll('[data-existing]:not(:checked)'),el=>el.value);
  data.memberPlatforms={};
  for(const row of form.querySelectorAll('[data-fixed-member]')){
   data.memberPlatforms[row.dataset.fixedMember]=Array.from(row.querySelectorAll('[data-member-platform]:checked:enabled'),el=>el.dataset.memberPlatform);
  }
  for(const box of form.querySelectorAll('[name=members]:checked')){
   const chosen=Array.from(box.closest('tr').querySelectorAll('[data-member-platform]:checked'),el=>el.dataset.memberPlatform).filter(p=>enabledPlatforms.includes(p));
   data.memberPlatforms[box.value]=chosen.length||box.hasAttribute('data-existing')?chosen:enabledPlatforms;
  }
 }
 if(action==='editProject'||action==='campaigns'){data.portalLimits=Object.fromEntries(Array.from(form.querySelectorAll('[data-plan-limit]:enabled'),el=>[el.dataset.planLimit,el.value]));data.taskBased=Boolean(form.elements.taskBased?.checked);if(data.taskBased)data.portalLimits={};}
 if(action==='restoreMember'){
  const detail=data.email?'Access to existing teams and projects will resume after sign-in.':'Link an email before granting access.';
  if(!confirm('Restore '+data.confirmation+(data.email?' ('+data.email+')':'')+'?\n\n'+detail+' All previous records will remain.'))return;
 }
 if(action==='archiveMember'){
  const identity=data.confirmation+(data.email?' ('+data.email+')':'');
  if(!confirm('Archive '+identity+'?\n\nTheir access will be disabled. Submitted work, screenshots, earnings and payment history will be preserved.'))return;
 }
 if(action==='deleteTeamGroup'&&!confirm('Delete this team? Members and existing assignments will stay in place.'))return;
 if(action==='memberAccess')data.active=data.active==='true';
 if(action==='submitBatch')data.rows=Array.from(form.querySelector('tbody').rows,row=>({link:row.querySelector('input').value,portal:row.querySelector('select').value}));
 if(action==='engagementTask'||action==='editEngagementTask'){
  // Locked fields and checked assignees with proofs are disabled in the editor.
  data.members=Array.from(form.querySelectorAll('[name=members]:checked'),box=>box.value);
  if(form.elements.taskType)data.taskType=form.elements.taskType.value;
  data.portal=form.elements.portal.value;
  data.submissionMode=form.elements.submissionMode.value;
  if(data.urgentDeadline)data.endDate=data.urgentDeadline.slice(0,10);
 }
 if(action==='tasks'){
  data.platforms=fields.getAll('platforms');
  data.portalLimits=Object.fromEntries(Array.from(form.querySelectorAll('[data-limit]:enabled'),input=>[input.dataset.limit,input.value]));
 }
 const distribution=planComments(form);
 if(distribution?.error)return message(distribution.error);
 if(distribution)data.commentPlan=distribution.plan;
 if(action==='reviewEngagement'&&data.status==='Approved'&&form.elements.approvalAmount){
  if(!/^(?:[1-9]|1[0-5])$/.test(data.approvalAmount||'')){
   form.elements.approvalAmount.focus();
   return message('Enter ₹1 to ₹15 for this voting proof.');
  }
  if(!confirm('Approve voting proof #'+data.submission+' and credit ₹'+data.approvalAmount+'?'))return;
 }
 const isReview=action==='reviewEngagement'||action==='review';
 if(action==='review')data.previousLink=state.submissions.find(row=>row.id===Number(data.submission))?.link;
 const isProof=action==='submitEngagement'||action==='editEngagement';
 const isSubmission=isProof||['submit','submitBatch','submitProject','editLink'].includes(action);
 pending=true;
 const button=event.submitter||form.querySelector('button[type="submit"]');
 const buttonLabel=button.textContent;
 button.disabled=true;
 message('');
 try {
  let payload=data;
  if(['claimSalary','archivedClaim'].includes(action)&&data.preference==='UPI'){
   const file=form.querySelector('[data-qr-file]').files[0];
   if(!file)throw Error('Upload your UPI QR screenshot.');
   data.qr=(await reportInput({file},'UPI screenshot')).receipt;
  }
  if(action==='claimSalary'&&(!await confirmSalaryClaim(data)||!form.isConnected))return;
  if(isProof){
   const file=form.elements.screenshotFile?.files[0];
   if(file){
    if(file.size>15*1024*1024)throw new Error('Screenshot must be 15 MB or smaller.');
    button.textContent='Verifying screenshot…';
    form.inert=true;
    if(/image\/hei[cf]/i.test(file.type)||/\.hei[cf]$/i.test(file.name)){
     fields.set('screenshotFile',await screenshotPng(file),'proof.png');
    }
    payload=fields;
   }
   delete data.screenshotFile;
  }
  if(action==='submitBatch'){await flushDraft();form.inert=true;}
  const result=isProof&&payload instanceof FormData?await submitScreenshot(action,payload,button):await request(action,payload);
  if(reports.length){
   let completed=0;
   const incomplete=[];
   for(const [i,item] of reports.entries()){
    if(i&&data.emailStatements)await new Promise(resolve=>setTimeout(resolve,550));
    button.textContent='Processing statement '+(i+1)+' of '+reports.length;
    try{
     const reply=await sendRequest('salary-report',{mode:data.emailStatements?'send':'save',id:item.id,attachExcel,...await reportInput(item.selection)});
     if(['accepted','saved'].includes(reply.delivery)){completed++;continue;}
    }catch(error){
     incomplete.push((state.claims.find(c=>c.id===item.id)?.name||item.id)+' ('+error.message+')');
     continue;
    }
    incomplete.push(state.claims.find(c=>c.id===item.id)?.name||item.id);
   }
   reportSummary=' '+completed+' of '+reports.length+(data.emailStatements?' emails accepted.':' statements saved.')+(completed<reports.length?' Check statements for '+incomplete.join(', ')+'.':'');
  }
  if(['deleteProject','editEngagementTask','deleteEngagementTask'].includes(action))form.closest('dialog').close();
  if(action==='submitBatch'){try{localStorage.removeItem(draftKey(data.project));}catch{}}

  if(isReview&&result.review){
   applyReview(action,result.review);
  }else if(!isProof||!applySavedProof(result))await load();
  if(result.taskKey&&['Projects','Tasks'].includes(tab)){
   const project=app.querySelector('[data-project-id="'+Number(data.campaign)+'"]');
   const task=state?.engagementTasks.find(t=>t.campaign===Number(data.campaign)&&t.task_key===result.taskKey);
   if(project){
    if(project.matches('details'))project.open=true;
    const focusTarget=task?'[data-edit-task="'+task.id+'"], [data-delete-task="'+task.id+'"]':'[data-edit-task]';
    (project.querySelector(focusTarget)||project.querySelector('summary'))?.focus();
   }
  }
  if(action==='restoreMember'){message(data.email?'Member restored. They can sign in again.':'Member restored. Link an email to enable access.');return;}
  if(action==='setSalaryClaims'){message(data.mode==='off'?'Salary claims paused.':'Salary claims enabled.');return;}
  if(action==='claimSalary'){message('Salary claim submitted for payment.');return;}
  if(action==='salaryReminder'){message('Salary reminder sent.');return;}
  if(action==='markSalaryPaid'){message('Payment records saved.'+reportSummary);return;}
  if(action==='archiveMember'){message('Member archived. Work and payment records are preserved.');return;}
  if(action==='memberAccess'){message(data.active?'Team access restored.':'Team access revoked.');return;}
  if(action==='changeTaskState'){message(data.to==='Active'?'Task resumed.':data.to==='Paused'?'Task paused. The deadline is unchanged.':'Task stopped.');return;}
  if(action==='deleteEngagementTask'){message('Task deleted.');return;}
  if(isSubmission){
   showSubmissionResult({proof:result.proof,count:data.rows?.length});
   return;
  }
  message(action==='deleteEngagement'?'Submission deleted.':action==='teamGroup'?'Team group saved.':action==='deleteTeamGroup'?'Team group deleted.':action==='engagementTask'?'Task assigned.':action==='editEngagementTask'?'Task updated.':action==='reviewEngagement'?'Task review saved.':action==='review'?'Review saved.':action==='members'?'Google access saved.':'Saved.');
 } catch(error){
  if(error.status===401)await load();
  form.inert=false;
  if(isSubmission){
   const reason=error instanceof TypeError?'Could not confirm your submission. Check Submission history before trying again.':error.message;
   showSubmissionResult({error:reason||'Check your submission and try again.'});
   return;
  }
  const alert=form.querySelector('.delete-error,.task-edit-error');
  if(alert&&form.isConnected)flash(alert,error.message);
  else message(error.message);
 }
 finally{
  pending=false;
  if(button.textContent!==buttonLabel)button.textContent=buttonLabel;
  button.disabled=false;
  form.inert=false;
 }
});
load();

sendRequest('firebase-config').then(({temporaryPreview})=>{
 if(!temporaryPreview)return;
 const banner=document.createElement('p');
 banner.className='preview-banner';
 banner.textContent='Free preview. Campaigns, accounts, and submissions may reset when the server restarts.';
 app.before(banner);
}).catch(()=>{});
