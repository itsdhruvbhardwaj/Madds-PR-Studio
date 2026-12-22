const icon = path=>`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const addIcon = icon('M5 12h14M12 5v14');
const closeIcon = icon('M6 6l12 12M6 18 18 6');
const removeIcon = icon('M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7');

export async function showProfile(root, memberId, request, escape, socialLogo, flash) {
 let dialog;
 if (memberId) {
  dialog = document.createElement('dialog');
  dialog.className = 'member-dialog';
  dialog.setAttribute('aria-labelledby','member-dialog-title');
  dialog.innerHTML = `<div class="profile-heading">
   <h2 id="member-dialog-title">Member profile</h2>
   <button type="button" class="secondary profile-icon" aria-label="Close profile" autofocus>${closeIcon}</button>
  </div><div class="member-details" aria-live="polite">Loading profile…</div>`;
  dialog.querySelector('button').onclick = ()=>dialog.close();
  dialog.onclose = ()=>dialog.remove();
  root.append(dialog);
  dialog.showModal();
  root = dialog.querySelector('.member-details');
 }
 let profile;
 try {
  profile = await request(memberId?'profile?member='+memberId:'profile');
 } catch (error) {
  if (error.status===401) { dialog?.close(); throw error; }
  root.textContent = error.message;
  return;
 }
 if (!root.isConnected) return;
 const initials = profile.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
 const email = profile.email ? `<a href="mailto:${escape(profile.email)}">${escape(profile.email)}</a>` : 'Email pending';
 const identity = `<div class="profile-identity">
  <span class="profile-initials" aria-hidden="true">${escape(initials)}</span>
  <div><strong>${escape(profile.name)}</strong><div>${email}</div></div>
 </div>`;

 if (memberId) {
  const mobile = profile.mobile ? `<a href="tel:${escape(profile.mobile.replace(/[^+\d]/g,''))}">${escape(profile.mobile)}</a>` : 'Not provided';
  const accounts = profile.accounts.map(account=>`<li>
   <div class="profile-network">${socialLogo(account.platform)}${escape(account.platform)}</div>
   <div><strong>${escape(account.username)}</strong>${account.url?
    `<a href="${escape(account.url)}" target="_blank" rel="noopener noreferrer">${escape(account.url)}<span aria-hidden="true">&#8599;</span></a>`:''}</div>
  </li>`).join('');
  root.innerHTML = `${identity}
   <dl><dt>Mobile number</dt><dd>${mobile}</dd><dt>Access</dt><dd>${profile.archived_at?'Archived':profile.active?'Active':'Revoked'}</dd></dl>
   ${profile.taskStats?`<section class="profile-activity">
    <h3>Last 30 days</h3>
    <dl><div><dt>Submissions assigned</dt><dd>${profile.taskStats.assigned}</dd></div>
     <div><dt>Submissions completed</dt><dd>${profile.taskStats.completed}</dd></div></dl>
    <small>Each submitted or approved proof counts toward completion.</small>
   </section>`:''}
   <h3>Social accounts</h3>${accounts?`<ul>${accounts}</ul>`:'<p>No social accounts added.</p>'}`;
  return;
 }

 root.innerHTML = `<form class="profile-form">
  <section class="panel">
   <h2>Contact</h2>
   <div class="profile-contact">${identity}
    <label>Mobile number (optional)
     <input name="mobile" type="tel" autocomplete="tel" maxlength="32" placeholder="+91 98765 43210">
    </label>
   </div>
   <p class="profile-hint">Only you and workspace admins can see your mobile number and social accounts.</p>
  </section>
  <section class="panel">
   <h2>Social accounts</h2>
   <p class="profile-hint">Choose a platform to add a username. You can add more than one account.</p>
   <div class="profile-platforms">${profile.platforms.map(platform=>`<button type="button" class="secondary profile-add" data-platform="${escape(platform)}">${socialLogo(platform)}${platform==='X / Twitter'?'Twitter (X)':escape(platform)}${addIcon}</button>`).join('')}</div>
   <div class="profile-accounts"></div>
  </section>
  <div class="profile-footer">
   <p role="status"></p>
   <button type="button" class="secondary profile-discard" hidden>Discard changes</button>
   <button type="submit" disabled>Save profile</button>
  </div>
 </form>`;
 const form = root.querySelector('form');
 const list = form.querySelector('.profile-accounts');
 const add = form.querySelector('.profile-platforms');
 const discard = form.querySelector('.profile-discard');
 const submit = form.querySelector('[type="submit"]');
 const status = form.querySelector('[role="status"]');
 function row(account) {
  return `<div class="profile-account" data-network="${escape(account.platform)}">
   <div class="profile-network">${socialLogo(account.platform)}${escape(account.platform)}</div>
   <label>Username<input name="username" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="100" placeholder="@username" value="${escape(account.username||'')}">
    <span class="duplicate-account" aria-live="polite"></span>
   </label>
   <details class="profile-url" ${account.url?'open':''}><summary>Profile link (optional)</summary>
    <input name="url" aria-label="Profile link" type="url" autocomplete="off" maxlength="2048" placeholder="https://" value="${escape(account.url||'')}">
   </details>
   <button type="button" class="secondary profile-icon" title="Remove account" data-remove-account>${removeIcon}</button>
  </div>`;
 }
 function numberAccounts() {
  Array.from(list.children).forEach((item,index)=>{
   item.setAttribute('role','group');
   item.setAttribute('aria-label','Social account '+(index+1));
   const errorId='duplicate-account-'+index;
   item.querySelector('.duplicate-account').id=errorId;
   item.querySelector('[name="username"]').setAttribute('aria-describedby',errorId);
   item.querySelector('button').setAttribute('aria-label','Remove account '+(index+1));
  });
 }
 function hasDuplicates() {
  // Match the server's accountKey. New accounts are inserted above saved ones.
  const groups=new Map();
  for(const item of list.children){
   const input=item.querySelector('[name="username"]');
   const name=input.value.normalize('NFKC').replace(/[​-‏﻿]/g,'').trim().replace(/^@+/,'').trim().toLowerCase();
   const key=item.dataset.network+'/'+name;
   if(!groups.has(key))groups.set(key,[]);
   if(name)groups.get(key).push(input);
  }
  const duplicates=new Set();
  for(const fields of groups.values()){
   const original=fields.find(field=>field.value===field.defaultValue)||fields.at(-1);
   for(const field of fields)if(field!==original)duplicates.add(field);
  }
  for(const item of list.children){
   const input=item.querySelector('[name="username"]');
   const error=item.querySelector('.duplicate-account');
   const message=duplicates.has(input)?'This username is already added for '+item.dataset.network+'. Remove this row or enter a different username.':'';
   if(error.textContent!==message)error.textContent=message;
   input.setCustomValidity(message);
   if(message)input.setAttribute('aria-invalid','true');
   else input.removeAttribute('aria-invalid');
  }
  return duplicates.size>0;
 }
 function markEdited() {
  form.dataset.edited='true';
  submit.disabled=hasDuplicates();
  discard.hidden=false;
  status.textContent='';
 }
 function reset() {
  form.elements.mobile.value = profile.mobile;
  list.innerHTML = profile.accounts.map(row).join('');
  numberAccounts();
  hasDuplicates();
  delete form.dataset.edited;
  submit.disabled=true;
  discard.hidden=true;
  status.textContent='';
 }
 reset();
 form.addEventListener('input',markEdited);
 discard.onclick=()=>{ reset(); form.elements.mobile.focus(); };
 add.onclick=event=>{
  const button=event.target.closest('[data-platform]');
  if(!button)return;
  list.insertAdjacentHTML('afterbegin',row({platform:button.dataset.platform}));
  numberAccounts();
  markEdited();
  list.firstElementChild.querySelector('input').focus();
 };
 list.onclick=event=>{
  const remove = event.target.closest('[data-remove-account]');
  if (!remove) return;
  const item = remove.closest('.profile-account');
  const next = item.nextElementSibling || item.previousElementSibling;
  item.remove();
  numberAccounts();
  markEdited();
  (next?.querySelector('input') || add.querySelector('button')).focus();
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  event.stopPropagation();
  if (submit.disabled||hasDuplicates()) return;
  const accounts = Array.from(list.children,item=>({
   platform:item.dataset.network,
   username:item.querySelector('[name="username"]').value,
   url:item.querySelector('[name="url"]').value
  }));
  submit.disabled=true;
  form.inert=true;
  flash(status,'');
  status.textContent='Saving…';
  status.classList.remove('profile-error');
  try {
   const saved = await request('saveProfile',{mobile:form.elements.mobile.value,accounts});
   Object.assign(profile,saved);
   reset();
   flash(status,'Profile saved.');
  } catch (error) {
   flash(status,error.message);
   status.classList.add('profile-error');
   submit.disabled=false;
  } finally {
   form.inert=false;
  }
 };
}
