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
   <dl><dt>Mobile number</dt><dd>${mobile}</dd><dt>Access</dt><dd>${profile.active?'Active':'Revoked'}</dd></dl>
   <h3>Social accounts</h3>${accounts?`<ul>${accounts}</ul>`:'<p>No social accounts added.</p>'}`;
  return;
 }

 root.innerHTML = `<form class="profile-form">
  <section class="panel">
   <h2>Contact</h2>
   <div class="profile-contact">${identity}
    <label>Mobile number
     <input name="mobile" type="tel" autocomplete="tel" maxlength="32" placeholder="+91 98765 43210">
    </label>
   </div>
   <p class="profile-hint">Only you and workspace admins can see your mobile number and social accounts.</p>
  </section>
  <section class="panel">
   <div class="profile-heading">
    <h2>Social accounts</h2>
    <button type="button" class="secondary profile-add">${addIcon} Add account</button>
   </div>
   <div class="profile-accounts"></div>
   <p class="profile-empty">Add a username and an optional profile link for each account you use.</p>
  </section>
  <div class="profile-footer">
   <p role="status"></p>
   <button type="button" class="secondary profile-discard" hidden>Discard changes</button>
   <button type="submit" disabled>Save profile</button>
  </div>
 </form>`;
 const form = root.querySelector('form');
 const list = form.querySelector('.profile-accounts');
 const add = form.querySelector('.profile-add');
 const discard = form.querySelector('.profile-discard');
 const submit = form.querySelector('[type="submit"]');
 const status = form.querySelector('[role="status"]');
 function row(account={}) {
  const options = profile.platforms.map(name=>`<option ${name===account.platform?'selected':''}>${escape(name)}</option>`).join('');
  return `<div class="profile-account">
   <label>Platform<select name="platform" required><option value="">Choose platform</option>${options}</select></label>
   <label>Username<input name="username" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="100" placeholder="@username" value="${escape(account.username)}"></label>
   <label class="profile-url">Profile URL (optional)<input name="url" type="url" autocomplete="off" maxlength="2048" placeholder="https://" value="${escape(account.url)}"></label>
   <button type="button" class="secondary profile-icon" title="Remove account" data-remove-account>${removeIcon}</button>
  </div>`;
 }
 function numberAccounts() {
  Array.from(list.children).forEach((item,index)=>{
   item.setAttribute('role','group');
   item.setAttribute('aria-label','Social account '+(index+1));
   item.querySelector('button').setAttribute('aria-label','Remove account '+(index+1));
  });
 }
 function markEdited() {
  form.dataset.edited='true';
  submit.disabled=false;
  discard.hidden=false;
  status.textContent='';
 }
 function reset() {
  form.elements.mobile.value = profile.mobile;
  list.innerHTML = profile.accounts.map(row).join('');
  numberAccounts();
  delete form.dataset.edited;
  submit.disabled=true;
  discard.hidden=true;
  status.textContent='';
 }
 reset();
 form.addEventListener('input',markEdited);
 discard.onclick=()=>{ reset(); form.elements.mobile.focus(); };
 add.onclick=()=>{
  list.insertAdjacentHTML('beforeend',row());
  numberAccounts();
  markEdited();
  list.lastElementChild.querySelector('select').focus();
 };
 list.onclick=event=>{
  const remove = event.target.closest('[data-remove-account]');
  if (!remove) return;
  const item = remove.closest('.profile-account');
  const next = item.nextElementSibling || item.previousElementSibling;
  item.remove();
  numberAccounts();
  markEdited();
  (next?.querySelector('select') || add).focus();
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  event.stopPropagation();
  if (submit.disabled) return;
  const accounts = Array.from(list.children,item=>({
   platform:item.querySelector('select').value,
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
