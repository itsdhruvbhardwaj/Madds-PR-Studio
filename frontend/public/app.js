const app = document.querySelector('#app');
const account = document.querySelector('#account');
const notice = document.querySelector('#notice');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const options = (items, value, label) => items.map(item=>'<option value="'+escape(value(item))+'">'+escape(label(item))+'</option>').join('');
let state;
const selectedRole = location.pathname === '/admin' ? 'admin' : location.pathname === '/team' ? 'team' : null;
let tab = selectedRole === 'team' ? 'Daily Tasks' : 'Overview';
let filter = 'All statuses';
let pending = false;

async function request(path, data) {
 const response = await fetch('/api/'+path, data === undefined ? {} : {
  method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
 });
 const payload = await response.json();
 if (!response.ok) throw Object.assign(new Error(payload.error),{status:response.status});
 return payload;
}
function message(text) { notice.textContent=text; }
function input(label,name,extra='') {
 return '<label>'+label+'<input name="'+name+'" '+extra+' required></label>';
}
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
function badge(status){return '<span class="badge '+status.toLowerCase().replaceAll(' ','-')+'">'+escape(status)+'</span>'}
function landing() {
 const adminIcon='<path d="M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/>';
 const teamIcon='<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4v3h6V4M9 12h6m-6 4h6"/>';
 function portal(path,title,description,action,icon){
  return '<a class="panel portal-card" href="'+path+'"><span class="portal-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+icon+'</svg></span><h2>'+title+'</h2><p>'+description+'</p><span class="portal-action">'+action+'</span></a>';
 }
 app.innerHTML='<section class="portal-home"><div class="portal-intro"><h1>Choose your workspace</h1><p>Sign in to manage campaigns or work on your PR assignments.</p></div><div class="portal-grid">'+portal('/admin','Admin login','Manage campaigns, assign tasks, and review submissions.','Continue as admin',adminIcon)+portal('/team','Team login','View assignments, submit links, and read feedback.','Continue as team member',teamIcon)+'</div></section>';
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
 state=undefined;
 account.innerHTML='';
 const title=selectedRole==='admin'?'Admin login':'Team login';
 app.innerHTML='<section class="login panel"><a href="/">Choose a portal</a><h1>'+title+'</h1><p>'+(reason||'Use the Google account that has access to this portal.')+'</p><button id="google-sign-in" disabled>Continue with Google</button><p id="login-status" role="status">Checking sign-in setup…</p></section>';
 const button=document.querySelector('#google-sign-in');
 const status=document.querySelector('#login-status');
 try {
  const {firebase}=await request('firebase-config');
  if(!firebase){status.textContent='Google sign-in is awaiting Firebase configuration.';return;}
  const [{initializeApp,getApps},{getAuth,GoogleAuthProvider,signInWithPopup,signOut}]=await Promise.all([
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js'),
   import('https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js'),
  ]);
  const auth=getAuth(getApps()[0]??initializeApp(firebase));
  const provider=new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  status.textContent='';
  button.disabled=false;
  button.addEventListener('click',async ()=>{
   button.disabled=true;
   status.textContent='Waiting for Google sign-in…';
   try {
    const {user}=await signInWithPopup(auth,provider);
    status.textContent='Google account selected. Checking portal access…';
    try { await request('login',{role:selectedRole,idToken:await user.getIdToken()}); }
    finally { await signOut(auth).catch(()=>{}); }
    await load();
   } catch(error){
    status.textContent=googleError(error);
   } finally {button.disabled=false;}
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
 const submit=!admin&&['Assigned','Changes requested'].includes(task.status) ? form('submit','<input type="hidden" name="task" value="'+task.id+'">'+input('Live URL','link','type="url" maxlength="1800" placeholder="https://"')+textarea('Summary','summary',1500),'Submit link'):'';
 return '<article class="task"><div class="task-top"><span>'+escape(task.client)+' / '+escape(task.campaignTitle)+'</span>'+badge(task.status)+'</div><h3>'+escape(task.title)+'</h3><p>'+escape(task.portal)+' · Due '+escape(task.due)+(admin?' · '+escape(task.name):'')+'</p><details><summary>Campaign brief</summary><p>'+escape(task.brief)+'</p></details>'+history(task,admin)+submit+'</article>';
}
function track(admin,queue=false){
 const tasks=state.tasks.filter(task=>queue ? task.status==='Submitted' : filter==='All statuses'||task.status===filter);
 const dropdown=queue?'':'<label class="filter">Status<select id="status-filter">'+options(['All statuses','Assigned','Submitted','Changes requested','Approved','Rejected'],x=>x,x=>x)+'</select></label>';
 return panel(queue?'Awaiting review':admin?'Assignments':'My assignments',dropdown+(tasks.length?tasks.map(task=>taskCard(task,admin)).join(''):empty(queue?'No submissions awaiting review.':'No matching assignments.')));
}
function quota(project){
 return project.daily_limit===null ? 'No daily submission limit' : project.used+' / '+project.daily_limit+' submissions today · IST';
}
function taskForm(project){
 if(!state.members.length)return empty('Add a team member before assigning work.');
 const platforms=state.portals.map(portal=>'<label class="platform-option"><input type="checkbox" name="platforms" value="'+escape(portal)+'">'+escape(portal)+'</label>').join('');
 return form('tasks','<input type="hidden" name="campaign" value="'+project.id+'">'+
 select('Team member','member',options(state.members,m=>m.id,m=>m.name))+
 '<fieldset><legend>Platforms</legend><div class="platform-options">'+platforms+'</div></fieldset>'+
 input('Due date','due','type="date" value="'+escape(state.today)+'"')+textarea('Task instructions','title',1500),'Assign tasks');
}
function projectCard(project,tasks,admin){
 const limitField=input('Daily submission limit','limit','type="number" min="1" max="1000" value="'+escape(project.daily_limit??'')+'"');
 const actions=admin?'<div class="project-actions"><details><summary class="add-task">Add Task</summary>'+taskForm(project)+'</details>'+
 '<details><summary>Change daily limit</summary>'+form('limits','<input type="hidden" name="campaign" value="'+project.id+'">'+limitField,'Save limit')+'</details></div>':'';
 return '<section class="panel project-card"><div class="task-top"><span>'+escape(project.client)+'</span>'+(project.demo?'<span class="badge">Sample project</span>':'')+'</div><h2>'+escape(project.title)+'</h2><p>'+escape(project.brief)+'</p><p class="project-quota">'+quota(project)+'</p>'+actions+
 (tasks.length?tasks.map(task=>taskCard(task,admin)).join(''):empty(admin?'No tasks assigned.':'No tasks in this view.'))+'</section>';
}
function campaigns(){
 const records=state.campaigns.map(project=>projectCard(project,state.tasks.filter(task=>task.campaign===project.id),true)).join('');
 return '<div class="columns">'+panel('Create project',form('campaigns',input('Client','client','maxlength="160"')+input('Project name','title','maxlength="160"')+textarea('Brief','brief',3000)+input('Daily submission limit','limit','type="number" min="1" max="1000" value="3"')+'<p class="empty">Shared across all team members on the project. Resets at midnight India time.</p>','Create project'))+'<div class="project-list">'+records+'</div></div>';
}
function assignments(){return track(true);}
function myProjects(){
 return state.campaigns.length ? '<div class="project-list">'+state.campaigns.map(project=>projectCard(project,state.tasks.filter(task=>task.campaign===project.id),false)).join('')+'</div>' : panel('My Projects',empty('Projects appear here after an admin assigns you a task.'));
}
function team(){
 const members=state.members.map(member=>'<li>'+escape(member.name)+' · '+escape(member.email??'Google email pending')+'</li>').join('');
 const existing=state.members.filter(member=>!member.email);
 const email=input('Google email','email','type="email" maxlength="254"');
 const link=existing.length ? '<h2>Link existing team member</h2>'+form('members',select('Team member','member',options(existing,m=>m.id,m=>m.name))+email,'Link Google account') : '';
 return '<div class="columns">'+panel('Add team member',form('members',input('Name','name','maxlength="60"')+email,'Grant team access')+link)+panel('Team members',members?'<ul>'+members+'</ul>':empty('No team members yet.'))+'</div>';
}
function overview(admin){
 const today=state.today;
 const stats=[
  ['Open',state.tasks.filter(t=>['Assigned','Changes requested'].includes(t.status)).length],
  ['Due or overdue',state.tasks.filter(t=>t.due<=today&&['Assigned','Changes requested'].includes(t.status)).length],
  ['Awaiting review',state.tasks.filter(t=>t.status==='Submitted').length],
  ['Approved',state.tasks.filter(t=>t.status==='Approved').length]
 ];
 return '<div class="stats">'+stats.map(([label,count])=>'<div class="panel"><p>'+label+'</p><strong>'+count+'</strong></div>').join('')+'</div>'+track(admin);
}
function render() {
 const admin=state.user.role==='admin';
 const items=admin?['Overview','Projects','Assignments','Review queue','Team']:['Daily Tasks','My Projects','Assigned Tasks','Rejected Work'];
 if (!items.includes(tab)) tab=items[0];
 account.innerHTML='<span>'+escape(state.user.name)+' · '+(admin?'Admin':'Team')+'</span><a class="portal-link" href="/">Portals</a><button data-logout class="secondary">Sign out</button>';
 const content={'Daily Tasks':()=>teamTasks('daily'),'Assigned Tasks':()=>teamTasks('assigned'),'Rejected Work':()=>teamTasks('rejected'),'Overview':()=>overview(admin),'Projects':campaigns,'My Projects':myProjects,'Assignments':assignments,'Review queue':()=>track(true,true),'Team':team,'My assignments':()=>track(false)};
 app.innerHTML='<div class="heading"><h1>'+tab+'</h1></div><nav aria-label="Dashboard">'+items.map(item=>'<button data-tab="'+item+'" '+(tab===item?'aria-current="page"':'')+'>'+item+'</button>').join('')+'</nav>'+content[tab]();
 const statusFilter=document.querySelector('#status-filter');
 if(statusFilter) statusFilter.value=filter;
}
function teamTasks(view) {
 const today = state.today;
 const tasks = state.tasks.filter(task => {
  if (view === 'daily') return task.due <= today && ['Assigned','Changes requested'].includes(task.status);
  if (view === 'rejected') return ['Rejected','Changes requested'].includes(task.status);
  return true;
 });
 const description = {
  daily: 'Open assignments due today or overdue.',
  assigned: 'View every assignment and its submission status.',
  rejected: 'Review feedback on rejected work and submissions that need changes.'
 }[view];
 return panel(tab,'<p>'+description+'</p>'+(tasks.length?tasks.map(task=>taskCard(task,false)).join(''):empty('No tasks here yet.')));
}
async function load() {
 if(!selectedRole){landing();return;}
 try {
  state=await request('state');
  if(state.user.role!==selectedRole){await login('Choose a Google account with access to this portal.');return;}
  render();
 } catch(error){if(error.status===401)await login();else message(error.message);}
}
document.addEventListener('click',async event=>{
 const target=event.target.closest('button');
 if (!target) return;
 if(target.dataset.tab){tab=target.dataset.tab;filter='All statuses';message('');render();document.querySelector('[aria-current="page"]').focus();}
 if(target.hasAttribute('data-logout')){
  try {await request('logout',{});tab='Overview';filter='All statuses';message('');login();}
  catch(error){message(error.message);}
 }
});
document.addEventListener('change',async event=>{
 if(event.target.id==='status-filter'){filter=event.target.value;render();document.querySelector('#status-filter').focus();}
});
app.addEventListener('submit',async event=>{
 event.preventDefault();
 if(pending)return;
 const form=event.target;
 const action=form.dataset.action;
 const fields=new FormData(form);
 const data=Object.fromEntries(fields);
 if(action==='tasks')data.platforms=fields.getAll('platforms');
 pending=true;
 const button=form.querySelector('button[type="submit"]');
 button.disabled=true;
 message('');
 try {
  await request(action,data);
  await load();
  message(action==='submit'?'Link submitted for review.':action==='review'?'Review saved.':action==='members'?'Google access saved.':'Saved.');
 } catch(error){message(error.message);}
 finally{pending=false;button.disabled=false;}
});
load();

request('firebase-config').then(({temporaryPreview})=>{
 if(!temporaryPreview)return;
 const banner=document.createElement('p');
 banner.className='preview-banner';
 banner.textContent='Free preview. Campaigns, accounts, and submissions may reset when the server restarts.';
 app.before(banner);
}).catch(()=>{});
