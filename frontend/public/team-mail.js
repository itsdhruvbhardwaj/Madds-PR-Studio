const sentAt = new Intl.DateTimeFormat('en-GB', {
 timeZone:'Asia/Kolkata', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'
});
const countLabel = n => n+' '+(n===1?'recipient':'recipients');
const statuses = {accepted:'Accepted', failed:'Failed', sending:'Sending', unconfirmed:'Unconfirmed',waiting:'Not attempted'};

export async function mountMail(root, state, request, escape, flash) {
 const find = selector=>root.querySelector(selector);
 const members = state.members.filter(member=>member.active && member.email);
 let page = 0, initial;
 root.innerHTML = '<p role="status">Loading email…</p>';
 try {
  initial = await request('team-mail');
 } catch (error) {
  root.innerHTML = '<section class="panel"><p role="alert">'+escape(error.message)+'</p><button type="button" class="secondary">Retry</button></section>';
  find('button').onclick = ()=>mountMail(root,state,request,escape,flash);
  return;
 }
 if (!root.isConnected) return;
 const sender = initial.sender;
 const replyAddresses = [...new Set([sender.defaultReplyTo,sender.email,state.user.email].filter(Boolean))];
 const from = sender.name+' <'+sender.email+'>';
 root.innerHTML = `
  <form class="mail-compose panel">
   <div class="mail-editor">
    <h2>New message</h2>
    <div class="mail-sender">
     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></svg>
     <div><strong>${escape(sender.name)}</strong><small>${escape(sender.email)}</small></div>
    </div>
    <label>Subject<input name="subject" required maxlength="180" placeholder="Subject of your email"></label>
    <label>Message<textarea name="message" required rows="8" maxlength="10000" placeholder="Write your message here…"></textarea></label>
   </div>
   <div class="mail-people">
    <div class="mail-row"><h2>Recipients</h2><strong class="mail-count" aria-live="polite"></strong></div>
    <label>Send to<select name="scope">
     <option value="selected">Selected members</option><option value="project">Project members</option>
     <option value="group">Team group</option><option value="all">All active members</option>
    </select></label>
    <div class="mail-target" hidden></div>
    <input type="search" name="search" aria-label="Search members" placeholder="Search by name or email">
    <div class="mail-list" role="group" aria-label="Team members"></div>
    <label>Replies go to<select name="replyTo">
     ${replyAddresses.map(email=>`<option value="${escape(email)}">${email===state.user.email && email!==sender.defaultReplyTo?'My email &middot; ':''}${escape(email)}</option>`).join('')}
    </select></label>
   </div>
   <div class="mail-footer">
    <p>${sender.ready?'Each recipient gets a private copy.':'Sending is unavailable. Check the Resend settings on this server.'}</p>
    <button type="submit" disabled>Review email</button>
   </div>
  </form>
  <p class="mail-result" role="status"></p>
  <section class="panel mail-history">
   <div class="mail-row"><h2>Email history</h2><button type="button" class="secondary" data-refresh>Refresh</button></div>
   <div class="mail-records"></div>
  </section>
  <dialog class="mail-preview" aria-labelledby="mail-preview-title">
   <h2 id="mail-preview-title">Review email</h2>
   <div class="mail-content"></div>
   <div class="dialog-actions"><button type="button" class="secondary" data-back>Back to editing</button><button type="button" data-send></button></div>
  </dialog>`;
 const composer = find('form'), fields = composer.elements, list = find('.mail-list');
 const review = find('[type="submit"]'), dialog = find('dialog'), send = find('[data-send]');
 const result = find('.mail-result'), target = find('.mail-target');
 const chosen = new Set();
 let recipients = [], preview, pendingRequest, sending = false;

 function updateRecipients() {
  const scope = fields.scope.value;
  const id = Number(fields.target?.value);
  let ids;
  if (scope==='selected') ids=chosen;
  if (scope==='project') ids=new Set(state.campaigns.find(p=>p.id===id)?.roster);
  if (scope==='group') ids=new Set(state.teamGroups.find(g=>g.id===id)?.members);
  recipients = members.filter(m=>!ids || ids.has(m.id));
  find('.mail-count').textContent = recipients.length+' selected';
  review.disabled = !sender.ready || !recipients.length || sending;
 }

 function showMembers() {
  const manual = fields.scope.value==='selected';
  fields.search.hidden = !manual;
  updateRecipients();
  const term = fields.search.value.trim().toLowerCase();
  const visible = manual ? members.filter(m=>(m.name+' '+m.email).toLowerCase().includes(term)) : recipients;
  const tag = manual?'label':'div';
  list.innerHTML = visible.map(m=>`<${tag} class="mail-person">
   ${manual?`<input type="checkbox" name="person" value="${m.id}" ${chosen.has(m.id)?'checked':''}>`:''}
   <span>${escape(m.name)}<small>${escape(m.email)}</small></span>
  </${tag}>`).join('') || `<p>${fields.target && !fields.target.value?'Choose a '+fields.scope.value+' above.':term && manual?'No matching members.':'No active members with email addresses.'}</p>`;
 }
 fields.scope.onchange = ()=>{
  const scope = fields.scope.value;
  const entries = scope==='project' ? state.campaigns : scope==='group' ? state.teamGroups : null;
  target.hidden = !entries;
  target.innerHTML = entries ? `<label>${scope==='group'?'Team group':'Project'}<select name="target" required>
   <option value="">Choose a ${scope}</option>${entries.map(item=>`<option value="${item.id}">${escape(item.title||item.name)}</option>`).join('')}
  </select></label>` : '';
  showMembers();
 };
 target.onchange = showMembers;
 fields.search.oninput = showMembers;
 list.onchange = event=>{
  const box = event.target;
  if (box.checked) chosen.add(Number(box.value));
  else chosen.delete(Number(box.value));
  updateRecipients();
 };
 showMembers();

 function contents(senderLabel, reply, subject, message, people) {
  return `<p>From <strong>${escape(senderLabel)}</strong></p><p>Replies go to ${escape(reply)}</p>
   <details class="mail-addresses"><summary>${countLabel(people.length)}</summary>
   <ul>${people.map(m=>`<li>${escape(m.name)}${m.email?` &lt;${escape(m.email)}&gt;`:''}${m.status?` · <strong class="mail-${m.status}">${statuses[m.status]}</strong>`:''}</li>`).join('')}</ul></details>
   <h3>${escape(subject)}</h3><p class="mail-body">${escape(message)}</p>`;
 }

 function history(data) {
  const records = data.items.map(item=>`<details class="mail-entry">
   <summary><span>${escape(item.subject)}<small>${escape(item.audience)} · ${countLabel(item.recipients.length)}</small></span>
    <time>${sentAt.format(new Date(item.created))} IST</time>
    <strong class="mail-status mail-${item.status}">${item.accepted && item.status==='failed'?'Partially accepted':statuses[item.status]}</strong></summary>
   <div class="mail-content">
    <p>Requested by ${escape(item.author)} · ${item.accepted} of ${item.recipients.length} accepted by Resend</p>
    ${item.problem?`<p class="mail-problem">${escape(item.problem)}</p>`:''}
    ${contents(item.sender,item.reply_to,item.subject,item.message,item.recipients)}
   </div>
  </details>`).join('');
  find('.mail-records').innerHTML = records ? `${records}
   <small>Accepted means Resend accepted the message for sending. Check Resend for delivery updates.</small>
   ${page||data.more?`<div class="dialog-actions"><button type="button" class="secondary" data-page-step="-1" ${page?'':'disabled'}>Previous</button><button type="button" class="secondary" data-page-step="1" ${data.more?'':'disabled'}>Next</button></div>`:''}`
   : '<p>No emails sent from this workspace yet.</p>';
 }
 history(initial);
 async function refresh(nextPage) {
  const section = find('.mail-history');
  section.inert = true;
  try {
   const data = await request('team-mail?page='+nextPage);
   page = nextPage;
   history(data);
  } catch {
   find('.mail-records').innerHTML = '<p role="alert">Could not load email history. Refresh to try again.</p>';
  } finally { section.inert = false; }
 }
 find('.mail-history').onclick = event=>{
  const step = event.target.closest('[data-page-step]');
  if (step) refresh(page+Number(step.dataset.pageStep));
  if (event.target.closest('[data-refresh]')) refresh(page);
 };

 composer.onsubmit = event=>{
  event.preventDefault();
  event.stopPropagation();
  if (review.disabled) return;
  const subject=fields.subject.value.trim(), message=fields.message.value.trim();
  if (!subject || !message) {
   flash(result,'Enter a subject and message.');
   (!subject?fields.subject:fields.message).focus();
   return;
  }
  const snapshot = {scope:fields.scope.value, target:Number(fields.target?.value)||null, replyTo:fields.replyTo.value,
   subject, message, recipients:recipients.map(({id,email})=>({id,email}))};
  const signature = JSON.stringify(snapshot);
  if (pendingRequest?.signature!==signature) pendingRequest={signature,id:crypto.randomUUID()};
  preview = {...snapshot,requestId:pendingRequest.id};
  dialog.querySelector('.mail-content').innerHTML = contents(from,preview.replyTo,subject,message,recipients);
  send.textContent = 'Send to '+countLabel(recipients.length);
  dialog.showModal();
 };
 find('[data-back]').onclick = ()=>dialog.close();
 dialog.oncancel = event=>{ if (sending) event.preventDefault(); };
 send.onclick = async ()=>{
  if (sending || !dialog.open) return;
  sending = send.disabled = find('[data-back]').disabled = true;
  send.textContent = 'Sending…';
  flash(result,'');
  try {
   const response = await request('team-mail',preview);
   if (response.status==='accepted') {
    result.textContent = 'Resend accepted your email for '+countLabel(response.accepted)+'.';
    pendingRequest = null;
    composer.reset();
    delete composer.dataset.edited;
    chosen.clear();
    fields.scope.onchange();
   } else {
    if (response.status==='failed' && !response.accepted) pendingRequest=null;
    result.textContent = response.accepted+' of '+preview.recipients.length+' accepted. '+
     (response.problem || 'Check email history for the result before sending again.')+
     (response.accepted?' See the recipient list in history before retrying.':'');
   }
  } catch (error) {
   result.textContent = error.status && error.status<500 ? error.message : 'Could not confirm sending. Check email history before retrying.';
  } finally {
   sending = send.disabled = find('[data-back]').disabled = false;
   dialog.close();
   flash(result,result.textContent);
   updateRecipients();
   await refresh(0);
  }
 };
}
