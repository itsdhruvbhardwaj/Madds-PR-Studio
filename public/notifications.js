const deviceKey='madds-socials-push-device';
let deviceId;
export function notificationDevice(){
 if(deviceId)return deviceId;
 try{deviceId=localStorage.getItem(deviceKey);if(!deviceId){deviceId=crypto.randomUUID();localStorage.setItem(deviceKey,deviceId)}}catch{deviceId=crypto.randomUUID()}
 return deviceId;
}
const supported=()=>('Notification' in window)&&('serviceWorker' in navigator)&&('PushManager' in window);
const date=value=>value?new Date(Number(value)).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'—';
let syncPromise;
export function syncNotificationDevice(send){
 if(syncPromise)return syncPromise;
 syncPromise=(async()=>{
  const permission=supported()?Notification.permission:'unsupported';
  const registration=permission==='granted'?await navigator.serviceWorker.ready:null;
  const subscription=registration?await registration.pushManager.getSubscription():null;
  await send('notifications',{action:'register',device:notificationDevice(),permission,subscription:subscription?.toJSON()});
  return Boolean(subscription);
 })().finally(()=>syncPromise=null);
 return syncPromise;
}
function decodeKey(key){return Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));}
function deviceLabel(member){return Number(member.enabled)>0?'Enabled · '+member.enabled+' device'+(Number(member.enabled)===1?'':'s'):member.checked?'Not enabled':'Not checked';}

export async function mountMemberNotifications(root,{send,escape,onOpen,onUnread}){
 const refresh=async()=>{
  const data=await send('notifications');
  if(!root.isConnected)return;
  onUnread(data.unread);
  const enabled=await syncNotificationDevice(send).catch(()=>false);
  if(!root.isConnected)return;
  root.innerHTML=`<section class="panel notification-panel"><div class="notification-toolbar"><div><h2>Device notifications</h2><p class="muted">${enabled?'Enabled on this device':!supported()?'Web push is unavailable here. On iPhone, install the web app from Safari.':Notification.permission==='denied'?'Blocked by browser settings':'Enable to receive new tasks and announcements.'}</p></div>${supported()?`<button type="button" data-push-toggle ${Notification.permission==='denied'?'disabled':''}>${enabled?'Disable':'Enable'} notifications</button>`:''}</div><p role="status" data-notification-status></p></section><section class="panel notification-panel"><div class="notification-toolbar"><h2>Inbox (${data.unread} unread)</h2><button type="button" class="secondary" data-notification-refresh>Refresh</button></div>${data.items.length?data.items.map(item=>`<article class="notification-entry ${item.read_at?'':'is-unread'}"><div><strong>${escape(item.title)}</strong><p>${escape(item.message)}</p><small>${date(item.created)}${item.read_at?'':' · Unread'}</small></div><button type="button" class="secondary" data-notification-id="${escape(item.id)}">${item.post_task||item.link_task?'Open task':item.read_at?'View':'Read'}</button></article>`).join(''):'<p class="muted">No notifications yet.</p>'}</section>`;
  const toggle=root.querySelector('[data-push-toggle]');
  if(toggle)toggle.onclick=async()=>{
   toggle.disabled=true;
   const status=root.querySelector('[data-notification-status]');
   try{
    if(enabled){const registration=await navigator.serviceWorker.ready;await (await registration.pushManager.getSubscription())?.unsubscribe();}
    else{
     const permission=await Notification.requestPermission();
     if(permission==='granted'){
      const registration=await navigator.serviceWorker.ready;
      if(!await registration.pushManager.getSubscription())await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(data.publicKey)});
     }
    }
    await syncNotificationDevice(send);
    await refresh();
   }catch(error){status.textContent=error.message||'Could not update notification settings.';toggle.disabled=false;}
  };
  root.querySelector('[data-notification-refresh]').onclick=()=>refresh().catch(error=>{root.querySelector('[data-notification-status]').textContent=error.message;});
  for(const button of root.querySelectorAll('[data-notification-id]'))button.onclick=async()=>{
   button.disabled=true;
   try{if(await onOpen(button.dataset.notificationId))return;await refresh();}
   catch(error){root.querySelector('[data-notification-status]').textContent=error.message;button.disabled=false;}
  };
 };
 root.textContent='Loading notifications…';
 try{await refresh()}catch(error){if(root.isConnected)root.textContent=error.message;}
}

let selectedProject='',selectedTask='';
function taskOptions(state,project){
 const tasks=new Map();
 for(const task of state.engagementTasks||[]){
  if(String(task.campaign)!==project)continue;
  const key='post:'+task.task_key;
  if(!tasks.has(key))tasks.set(key,{value:'post:'+task.id,label:task.title+' · '+task.due});
 }
 for(const task of state.tasks||[]){
  if(String(task.campaign)!==project||!task.assigned_on)continue;
  const key=JSON.stringify(['link',task.title,task.portal,task.due]);
  if(!tasks.has(key))tasks.set(key,{value:'link:'+task.id,label:task.title+' · '+task.portal+' · '+task.due});
 }
 return [...tasks.values()];
}
export async function mountAdminNotifications(root,state,{send,escape}){
 root.innerHTML=`<section class="panel notification-panel"><div class="notification-toolbar"><h2>Send general notification</h2></div><form data-announcement><label>Title<input name="title" required maxlength="100" placeholder="Announcement title"></label><label>Message<textarea name="message" required maxlength="500" rows="3" placeholder="Notification message"></textarea></label><label>Recipients<select name="audience"><option value="all">All active members</option><option value="group">One team</option><option value="members">Selected members</option></select></label><label data-recipient-group hidden>Team<select name="group"><option value="">Choose team</option>${state.teamGroups.map(group=>`<option value="${group.id}">${escape(group.name)}</option>`).join('')}</select></label><div data-recipient-members hidden class="notification-members">${state.members.filter(member=>member.active).map(member=>`<label><input type="checkbox" name="members" value="${member.id}">${escape(member.name)}</label>`).join('')}</div><div class="notification-toolbar"><button type="submit">Send notification</button><span role="status" data-send-status></span></div></form></section><section class="panel notification-panel"><div class="notification-toolbar"><h2>Notification access</h2><button type="button" class="secondary" data-status-refresh>Refresh</button></div><label>Search members<input type="search" data-member-search placeholder="Search by name"></label><div data-devices></div></section><section class="panel notification-panel"><h2>Task opening status</h2><div class="notification-filters"><label>Project<select data-receipt-project><option value="">Select project</option>${state.campaigns.map(project=>`<option value="${project.id}">${escape(project.title)}</option>`).join('')}</select></label><label>Task<select data-receipt-task><option value="">Select task</option></select></label></div><div data-receipts></div></section><section class="panel notification-panel"><h2>Recent announcements</h2><div data-announcements></div></section>`;
 const form=root.querySelector('[data-announcement]'),status=root.querySelector('[data-send-status]');
 let batch=crypto.randomUUID(),data;
 form.oninput=()=>{batch=crypto.randomUUID()};
 form.elements.audience.onchange=()=>{
  const audience=form.elements.audience.value;
  root.querySelector('[data-recipient-group]').hidden=audience!=='group';
  root.querySelector('[data-recipient-members]').hidden=audience!=='members';
 };
 const project=root.querySelector('[data-receipt-project]'),task=root.querySelector('[data-receipt-task]');
 project.value=selectedProject;
 function fillTasks(){
  const entries=taskOptions(state,project.value);
  task.innerHTML='<option value="">Select task</option>'+entries.map(row=>`<option value="${row.value}">${escape(row.label)}</option>`).join('');
  task.value=entries.some(row=>row.value===selectedTask)?selectedTask:'';
 }
 fillTasks();
 const devices=root.querySelector('[data-devices]'),receipts=root.querySelector('[data-receipts]'),announcements=root.querySelector('[data-announcements]');
 function drawDevices(){
  const term=root.querySelector('[data-member-search]').value.trim().toLowerCase();
  const members=(data?.members||[]).filter(member=>member.name.toLowerCase().includes(term));
  devices.innerHTML=`<p>${members.filter(m=>m.active&&Number(m.enabled)>0).length} enabled · ${members.filter(m=>m.active).length} active members</p><div class="table-scroll"><table class="workspace-table"><thead><tr><th>Member</th><th>Notifications</th><th>Last checked (IST)</th></tr></thead><tbody>${members.map(member=>`<tr><th>${escape(member.name)}</th><td>${escape(member.active?deviceLabel(member):'Access revoked')}</td><td>${date(member.checked)}</td></tr>`).join('')}</tbody></table></div>`;
 }
 async function refresh(){
  const [type,id]=task.value.split(':');
  const snapshot=task.value;
  const result=await send('notifications'+(id?'?type='+encodeURIComponent(type)+'&task='+encodeURIComponent(id):''));
  if(!root.isConnected||snapshot!==task.value)return;
  data=result;drawDevices();
  const permissions=new Map(data.members.map(member=>[member.id,member]));
  const people=data.receipts;
  receipts.innerHTML=snapshot?`<p>${people.filter(row=>row.opened).length} of ${people.length} opened</p><div class="table-scroll"><table class="workspace-table"><thead><tr><th>Member</th><th>Notifications</th><th>Opened (IST)</th></tr></thead><tbody>${people.map(row=>`<tr><th>${escape(row.name)}</th><td>${escape(row.active?deviceLabel(permissions.get(row.member)||{}):'Access revoked')}</td><td>${row.opened?date(row.opened):'<span class="muted">Not recorded</span>'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Select a project and task to see opening status.</p>';
  if(people.some(row=>row.active&&!row.opened)){
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Remind unopened members';
   button.onclick=async()=>{
    if(!confirm('Send a reminder to active members whose task opening is not recorded?'))return;
    button.disabled=true;
    try{await send('notifications',{action:'remind',type,task:Number(id),batch:crypto.randomUUID()});status.textContent='Reminders queued for eligible members.';}
    catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
   };
   receipts.append(button);
  }
  announcements.innerHTML=data.announcements.length?data.announcements.map(item=>`<article class="notification-entry"><div><strong>${escape(item.title)}</strong><p>${escape(item.message)}</p><small>${date(item.created)} · ${item.opened}/${item.recipients} read</small></div></article>`).join(''):'<p class="muted">No general notifications sent.</p>';
 }
 const retry=()=>refresh().catch(error=>{status.textContent=error.message;});
 root.querySelector('[data-status-refresh]').onclick=retry;
 root.querySelector('[data-member-search]').oninput=drawDevices;
 project.onchange=()=>{selectedProject=project.value;selectedTask='';fillTasks();retry()};
 task.onchange=()=>{selectedTask=task.value;retry()};
 form.onsubmit=async event=>{
  event.preventDefault();event.stopPropagation();
  const fields=new FormData(form),audience=fields.get('audience');
  if(audience==='group'&&!fields.get('group')||audience==='members'&&!fields.getAll('members').length){status.textContent='Select recipients.';return;}
  const count=audience==='all'?state.members.filter(m=>m.active).length:audience==='group'?state.teamGroups.find(g=>String(g.id)===fields.get('group'))?.members.filter(id=>state.members.some(m=>m.id===id&&m.active)).length:fields.getAll('members').length;
  if(!count||!confirm('Send this general notification to '+count+' member'+(count===1?'':'s')+'?'))return;
  const button=form.querySelector('button[type=submit]');button.disabled=true;form.inert=true;
  status.textContent='Sending…';
  try{
   await send('notifications',{action:'general',batch,title:fields.get('title'),message:fields.get('message'),audience,group:fields.get('group'),members:fields.getAll('members')});
   status.textContent='Notification queued for '+count+' members.';form.reset();form.removeAttribute('data-edited');batch=crypto.randomUUID();form.elements.audience.onchange();await refresh();
  }catch(error){status.textContent=error.message;}
  finally{form.inert=false;button.disabled=false;}
 };
 await retry();
}
