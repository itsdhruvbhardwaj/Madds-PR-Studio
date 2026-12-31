const deviceKey='madds-socials-push-device';
let deviceId;
export function notificationDevice(){
 if(deviceId)return deviceId;
 try{deviceId=localStorage.getItem(deviceKey);if(!deviceId){deviceId=crypto.randomUUID();localStorage.setItem(deviceKey,deviceId)}}catch{deviceId=crypto.randomUUID()}
 return deviceId;
}
const supported=()=>('Notification' in window)&&('serviceWorker' in navigator)&&('PushManager' in window);
const date=value=>value?new Date(Number(value)).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'—';
const optInKey='madds-socials-push-enabled';
const blocked='Notifications are blocked. Allow this site in browser settings and enable notifications for the browser or app in phone settings. Then retry.';
let syncPromise;
function remember(enabled){
 try{if(enabled)localStorage.setItem(optInKey,'yes');else localStorage.removeItem(optInKey);}catch{}
}
function previouslyEnabled(){
 try{return localStorage.getItem(optInKey)==='yes';}catch{return false;}
}
function bounded(work){
 const controller=new AbortController();
 let stage='Starting notifications',timer;
 const timeout=new Promise((_,reject)=>{
  timer=setTimeout(()=>{
   reject(new Error(stage+' timed out after 15 seconds. Check your connection and retry.'));
   controller.abort();
  },15000);
 });
 async function step(label,fn){
  stage=label;
  controller.signal.throwIfAborted();
  try{
   const result=await fn(controller.signal);
   controller.signal.throwIfAborted();
   return result;
  }catch(error){
   if(error.name==='NotAllowedError')throw Error(blocked);
   throw Error(label+' failed. '+(error.message||'Please retry.'));
  }
 }
 return Promise.race([work(step),timeout]).finally(()=>clearTimeout(timer));
}

export function syncNotificationDevice(send,action='sync',key){
 if(syncPromise)return action==='sync'?syncPromise:Promise.reject(Error('Device check in progress. Retry shortly.'));
 syncPromise=bounded(async step=>{
  let permission=supported()?Notification.permission:'unsupported';
  if(action==='enable'&&permission==='default'){
   permission=await step('Browser permission',()=>Notification.requestPermission());
   if(permission==='default')throw Error('Permission prompt dismissed. Retry and choose Allow.');
  }
  if(action==='sync'&&permission==='denied')remember(false);
  if(action!=='sync'&&permission!=='granted')throw Error(permission==='denied'?blocked:'Allow notifications first.');
  let sub,notice='';
  if(permission==='granted'){
   const sw=navigator.serviceWorker;
   let registration=await step('Finding notification service',()=>sw.getRegistration());
   if(!registration||(!registration.active&&!registration.installing&&!registration.waiting))registration=await step('Starting notification service',()=>sw.register('/service-worker.js'));
   if(!registration.active)registration=await step('Activating notification service',()=>sw.ready);
   const manager=registration.pushManager;
   const read=()=>step('Reading device subscription',()=>manager.getSubscription());
   sub=await read();
   if(action==='disable'){
    if(sub)await step('Disabling notifications',()=>sub.unsubscribe());
    sub=await read();
    if(sub)throw Error('The browser still reports an active subscription. Retry disabling.');
    remember(false);
   }else{
    if(action==='test'&&sub){
     await step('Checking registration',signal=>send('notifications',{action:'register',device:notificationDevice(),permission,subscription:sub.toJSON()},signal));
     const result=await step('Sending test',signal=>send('notifications',{action:'testDevice',device:notificationDevice(),endpoint:sub.endpoint},signal));
     if(result.accepted)return {enabled:true,notice:'Test accepted by the push service. Check your notification tray. If missing, check phone notification settings and Do Not Disturb.'};
     if(!result.expired)throw Error('Test was not confirmed. Retry.');
     const latest=await read();
     if(latest?.endpoint===sub.endpoint){
      await step('Removing expired subscription',()=>latest.unsubscribe());
      sub=await read();
      if(sub?.endpoint===latest.endpoint)throw Error('Device subscription expired. Restart the browser and retry.');
     }else sub=latest;
    }
    if(!sub&&(action==='enable'||action==='test'||previouslyEnabled())){
     if(!key)key=(await step('Loading notification settings',signal=>send('notifications',undefined,signal))).publicKey;
     sub=await step('Creating device subscription',()=>manager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(key)}));
     if(!sub)throw Error('The browser did not create a subscription. Retry.');
     if(action==='test')notice='Device registration repaired. Wait 10 seconds and send another test.';
    }
   }
  }
  await step('Saving device registration',signal=>send('notifications',{action:'register',device:notificationDevice(),permission,subscription:sub?.toJSON()},signal));
  if(sub)remember(true);
  return {enabled:Boolean(sub),notice};
 }).finally(()=>syncPromise=null);
 return syncPromise;
}
function decodeKey(key){return Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));}
function deviceLabel(member){return Number(member.enabled)>0?'Enabled · '+member.enabled+' device'+(Number(member.enabled)===1?'':'s'):member.checked?'Not enabled':'Not checked';}
const destinationLabels={home:'Home',submissions:'Submissions',task:'Specific task',inbox:'Notification inbox'};
const isApprovalNotice=item=>item.kind==='review'&&item.title?.trim().toLowerCase()==='submission approved';
function notificationAction(item){
 if(item.post_task||item.link_task||item.destination==='task')return 'Open task';
 if(item.destination==='salary')return 'Open salary';
 if(item.destination==='home')return 'Open home';
 if(item.destination==='submissions')return 'Open submissions';
 return item.read_at?'View':'Read';
}

export async function mountMemberNotifications(root,{send,escape,onOpen,onUnread}){
 let approvalObserver;
 const refresh=async()=>{
  approvalObserver?.disconnect();
  const data=await bounded(step=>step('Loading inbox',signal=>send('notifications',undefined,signal)));
  if(!root.isConnected)return;
  onUnread(data.unread);
  root.innerHTML=`<section class="panel notification-panel"><div class="notification-toolbar"><div><h2>Device notifications</h2><p class="muted" data-device-label>Checking this device...</p></div><div class="push-actions"><button type="button" data-push-toggle hidden></button><button type="button" class="secondary" data-push-test hidden>Send test notification</button><button type="button" class="secondary" data-push-retry hidden>Retry</button></div></div><p role="status" data-notification-status></p></section><section class="panel notification-panel"><div class="notification-toolbar"><h2 data-inbox-title>Inbox (${data.unread} unread)</h2><button type="button" class="secondary" data-notification-refresh>Refresh</button></div>${data.items.length?data.items.map(item=>`<article class="notification-entry ${item.read_at?'':'is-unread'}" ${isApprovalNotice(item)&&!item.read_at?`data-approval-read="${escape(item.id)}"`:''}><div><strong>${escape(item.title)}</strong><p>${escape(item.message)}</p><small>${date(item.created)}${item.read_at?'':'<span data-unread-label> · Unread</span>'}</small></div>${isApprovalNotice(item)?'':`<button type="button" class="secondary" data-notification-id="${escape(item.id)}">${notificationAction(item)}</button>`}</article>`).join(''):'<p class="muted">No notifications yet.</p>'}</section>`;
  let readQueue=Promise.resolve();
  const markViewed=entry=>{
   if(entry.dataset.approvalPending||!root.isConnected)return;
   entry.dataset.approvalPending='true';
   readQueue=readQueue.then(async()=>{
    if(!root.isConnected)return;
    try{
     const result=await send('notifications',{action:'read',id:entry.dataset.approvalRead});
     onUnread(result.unread);
     const heading=root.querySelector('[data-inbox-title]');
     if(heading)heading.textContent='Inbox ('+result.unread+' unread)';
     entry.classList.remove('is-unread');entry.querySelector('[data-unread-label]')?.remove();
     delete entry.dataset.approvalRead;
    }catch{delete entry.dataset.approvalPending;}
   });
  };
  const approvals=root.querySelectorAll('[data-approval-read]');
  if('IntersectionObserver' in window){
   approvalObserver=new IntersectionObserver(entries=>{
    if(!root.isConnected){approvalObserver.disconnect();return;}
    for(const entry of entries)if(entry.isIntersecting){approvalObserver.unobserve(entry.target);markViewed(entry.target);}
   });
   for(const entry of approvals)approvalObserver.observe(entry);
  }else for(const entry of approvals)markViewed(entry);
  const toggle=root.querySelector('[data-push-toggle]');
  if(toggle){
   const label=root.querySelector('[data-device-label]');
   const status=root.querySelector('[data-notification-status]');
   const test=root.querySelector('[data-push-test]');
   const retry=root.querySelector('[data-push-retry]');
   let enabled=false;
   async function update(action){
    if(!supported()){label.textContent='Web push unavailable. Use Chrome on Android or install the web app from Safari on iPhone.';return;}
    toggle.disabled=test.disabled=retry.disabled=true;
    status.textContent=action==='sync'?'':action==='test'?'Sending test...':'Updating notifications...';
    try{
     const result=await syncNotificationDevice(send,action,data.publicKey);
     enabled=result.enabled;
     label.textContent=enabled?'Enabled on this device':'Enable to receive new tasks and announcements.';
     status.textContent=result.notice;
     retry.hidden=true;
     toggle.hidden=false;
     toggle.textContent=enabled?'Disable notifications':'Enable notifications';
     test.hidden=!enabled||!data.deviceTest;
     if(Notification.permission==='denied')throw Error(blocked);
    }catch(error){
     status.textContent=error.message;
     label.textContent='Device setup needs attention';
     toggle.hidden=test.hidden=true;
     retry.hidden=false;
     retry.onclick=()=>update(action==='disable'&&Notification.permission!=='granted'?'sync':action);
    }finally{toggle.disabled=test.disabled=retry.disabled=false;}
   }
   toggle.onclick=()=>update(enabled?'disable':'enable');
   test.onclick=()=>update('test');
   void update('sync');
  }
  root.querySelector('[data-notification-refresh]').onclick=()=>refresh().catch(error=>{root.querySelector('[data-notification-status]').textContent=error.message;});
  for(const button of root.querySelectorAll('[data-notification-id]'))button.onclick=async()=>{
   button.disabled=true;
   try{if(await onOpen(button.dataset.notificationId))return;await refresh();}
   catch(error){root.querySelector('[data-notification-status]').textContent=error.message;button.disabled=false;}
  };
 };
 root.textContent='Loading notifications…';
 async function loadInbox(){
  try{await refresh();}catch(error){
   if(!root.isConnected)return;
   root.innerHTML='<p role="status">'+escape(error.message)+'</p><button type="button" data-retry-inbox>Retry</button>';
   root.querySelector('[data-retry-inbox]').onclick=loadInbox;
  }
 }
 await loadInbox();
}

function taskOptions(state,project){
 const tasks=new Map();
 const today=state.today||new Date(Date.now()+19800000).toISOString().slice(0,10);
 const now=Date.now();
 const roster=new Set(state.campaigns.find(row=>String(row.id)===project)?.roster||[]);
 const available=task=>String(task.campaign)===project&&roster.has(task.member)&&task.due>=today&&(!task.expires_at||Date.parse(task.expires_at)>now)&&(!task.urgent_deadline||Date.parse(task.urgent_deadline+':00+05:30')>now);
 function group(key,task,type,label){
  if(!tasks.has(key))tasks.set(key,{value:type+':'+task.id,label,members:new Set()});
  tasks.get(key).members.add(task.member);
 }
 for(const task of state.engagementTasks||[]){
  if(!available(task)||task.deleted||task.task_state!=='Active')continue;
  group('post:'+task.task_key,task,'post',task.title+' · '+task.due);
 }
 for(const task of state.tasks||[]){
  if(!available(task)||!task.assigned_on)continue;
  group(JSON.stringify(['link',task.title,task.portal,task.due]),task,'link',task.title+' · '+task.portal+' · '+task.due);
 }
 return [...tasks.values()];
}
export async function mountAdminNotifications(root,state,{send,escape}){
 const projects=state.campaigns.filter(project=>!project.stopped);
 const projectOptions=projects.map(project=>`<option value="${project.id}">${escape(project.title)}</option>`).join('');
 root.innerHTML=`<section class="panel notification-panel"><h2>Send general notification</h2><form data-announcement><label>Title<input name="title" required maxlength="100" placeholder="Announcement title"></label><label>Message<textarea name="message" required maxlength="500" rows="3" placeholder="Notification message"></textarea></label><div class="notification-filters"><label>Recipients<select name="audience"><option value="all">All active members</option><option value="group">One team</option><option value="members">Selected members</option></select></label><label>Open on tap<select name="destination"><option value="home">Home (My Projects)</option><option value="submissions">Submissions</option><option value="task">Specific task</option><option value="inbox">Notification inbox</option></select></label></div><label data-recipient-group hidden>Team<select name="group"><option value="">Choose team</option>${state.teamGroups.map(group=>`<option value="${group.id}">${escape(group.name)}</option>`).join('')}</select></label><div data-recipient-members hidden class="notification-members">${state.members.filter(member=>member.active).map(member=>`<label><input type="checkbox" name="members" value="${member.id}">${escape(member.name)}</label>`).join('')}</div><div class="notification-filters" data-destination-fields hidden><label>Project<select name="project"><option value="">Select project</option>${projectOptions}</select></label><label data-destination-task hidden>Task<select name="task"><option value="">Select task</option></select></label></div><p class="muted notification-recipient-count" data-recipient-count role="status"></p><div class="notification-toolbar"><button type="submit">Send notification</button><span role="status" data-send-status></span></div></form></section><section class="panel notification-panel"><div class="notification-toolbar"><h2>Notification access</h2><button type="button" class="secondary" data-status-refresh>Refresh</button></div><label>Search members<input type="search" data-member-search placeholder="Search by name"></label><div data-devices></div></section><section class="panel notification-panel"><h2>Recent announcements</h2><div data-announcements></div></section>`;
 const form=root.querySelector('[data-announcement]'),status=root.querySelector('[data-send-status]');
 const {audience,destination,project,task,group}=form.elements;
 const active=state.members.filter(member=>member.active).map(member=>member.id);
 let batch=crypto.randomUUID(),data,choices=[];
 function targets(){
  const ids=audience.value==='all'?active:audience.value==='group'?(state.teamGroups.find(row=>String(row.id)===group.value)?.members||[]).filter(id=>active.includes(id)):Array.from(form.querySelectorAll('[name=members]:checked'),box=>Number(box.value));
  if(destination.value==='task'){
   const selected=choices.find(row=>row.value===task.value);
   return {requested:ids.length,eligible:selected?ids.filter(id=>selected.members.has(id)).length:0};
  }
  if(destination.value==='submissions'&&project.value){
   const assigned=projects.find(row=>String(row.id)===project.value)?.roster||[];
   return {requested:ids.length,eligible:ids.filter(id=>assigned.includes(id)).length};
  }
  return {requested:ids.length,eligible:ids.length};
 }
 function updateCount(){
  const {requested,eligible}=targets();
  root.querySelector('[data-recipient-count]').textContent=eligible+' recipient'+(eligible===1?'':'s')+(requested>eligible?' · '+(requested-eligible)+' without access to this destination will be skipped.':'');
 }
 function fillTasks(){
  choices=taskOptions(state,project.value);
  task.innerHTML='<option value="">Select task</option>'+choices.map(row=>`<option value="${row.value}">${escape(row.label)}</option>`).join('');
 }
 function updateFields(){
  root.querySelector('[data-recipient-group]').hidden=audience.value!=='group';
  root.querySelector('[data-recipient-members]').hidden=audience.value!=='members';
  const needProject=['task','submissions'].includes(destination.value);
  root.querySelector('[data-destination-fields]').hidden=!needProject;
  root.querySelector('[data-destination-task]').hidden=destination.value!=='task';
  project.required=destination.value==='task';
  project.disabled=!needProject;
  project.options[0].textContent=destination.value==='submissions'?'Let member choose project':'Select project';
  task.required=destination.value==='task';task.disabled=destination.value!=='task';
  updateCount();
 }
 form.oninput=()=>{batch=crypto.randomUUID();updateCount()};
 form.onchange=event=>{
  batch=crypto.randomUUID();
  if(event.target===project||event.target===destination)fillTasks();
  updateFields();
 };
 updateFields();
 const devices=root.querySelector('[data-devices]'),announcements=root.querySelector('[data-announcements]');
 function drawDevices(){
  const term=root.querySelector('[data-member-search]').value.trim().toLowerCase();
  const members=(data?.members||[]).filter(member=>member.name.toLowerCase().includes(term));
  devices.innerHTML=`<p>${members.filter(m=>m.active&&Number(m.enabled)>0).length} enabled · ${members.filter(m=>m.active).length} active members</p><div class="table-scroll"><table class="workspace-table"><thead><tr><th>Member</th><th>Notifications</th><th>Last checked (IST)</th></tr></thead><tbody>${members.map(member=>`<tr><th>${escape(member.name)}</th><td>${escape(member.active?deviceLabel(member):'Access revoked')}</td><td>${date(member.checked)}</td></tr>`).join('')}</tbody></table></div>`;
 }
 async function refresh(){
  const result=await send('notifications');
  if(!root.isConnected)return;
  data=result;drawDevices();
  announcements.innerHTML=data.announcements.length?data.announcements.map(item=>`<article class="notification-entry"><div><strong>${escape(item.title)}</strong><p>${escape(item.message)}</p><small>${date(item.created)} · ${item.opened}/${item.recipients} read · ${escape(destinationLabels[item.destination]||destinationLabels.inbox)}</small></div></article>`).join(''):'<p class="muted">No general notifications sent.</p>';
 }
 const retry=()=>refresh().catch(error=>{status.textContent=error.message;});
 root.querySelector('[data-status-refresh]').onclick=retry;
 root.querySelector('[data-member-search]').oninput=drawDevices;
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();
  const fields=new FormData(form),target=fields.get('destination');
  const {eligible}=targets();
  if(!eligible){status.textContent='Select recipients who have access to this destination.';return;}
  const [taskType,taskId]=String(fields.get('task')||'').split(':');
  if(!confirm('Send this general notification to '+eligible+' member'+(eligible===1?'':'s')+'?'))return;
  const button=form.querySelector('button[type=submit]');button.disabled=true;form.inert=true;
  status.textContent='Sending…';
  try{
   const result=await send('notifications',{action:'general',batch,title:fields.get('title'),message:fields.get('message'),audience:fields.get('audience'),group:fields.get('group'),members:fields.getAll('members'),destination:target,project:fields.get('project'),taskType,task:taskId});
   status.textContent='Notification queued for '+(result.recipients??eligible)+' members.'+(result.skipped?' '+result.skipped+' skipped.':'');
   form.reset();form.removeAttribute('data-edited');batch=crypto.randomUUID();fillTasks();updateFields();await refresh();
  }catch(error){status.textContent=error.message;}
  finally{form.inert=false;button.disabled=false;}
 };
 await retry();
}
