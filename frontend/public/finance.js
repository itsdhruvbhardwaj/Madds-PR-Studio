let projectId='';

export async function mountFinance(root,state,{request,escape,dateField,displayDate,salaryMoney,login}){
 const money=paise=>escape(salaryMoney(paise/100));
 const projects=state.campaigns;
 if(!projects.length){
  root.innerHTML='<section class="panel"><h2>Project finances</h2><p>Create a project to record payments and track costs.</p></section>';
  return;
 }
 if(!projects.some(project=>String(project.id)===projectId))projectId=String(projects[0].id);
 root.innerHTML=`<section class="panel finance-controls">
  <div class="finance-toolbar">
   <label>Project<select id="finance-project">${projects.map(project=>`<option value="${project.id}">${escape(project.title)}</option>`).join('')}</select></label>
   <div class="finance-actions">
    <button type="button" class="secondary" data-entry="receipt">+ Client payment</button>
    <button type="button" class="secondary" data-entry="expense">+ Expense</button>
   </div>
  </div>
  <div class="finance-editor"></div>
  <p class="finance-notice" role="status"></p>
 </section>
 <div class="finance-body"></div>`;
 const picker=root.querySelector('#finance-project');
 const editor=root.querySelector('.finance-editor');
 const notice=root.querySelector('.finance-notice');
 const body=root.querySelector('.finance-body');
 picker.value=projectId;
 let busy=false;
 function lock(value){
  busy=value;
  picker.disabled=value||!!editor.firstElementChild;
  for(const button of root.querySelectorAll('[data-entry], [data-void]'))button.disabled=picker.disabled;
  editor.inert=value;
 }
 function closeEditor(){
  editor.replaceChildren();
  lock(false);
 }
 function render({entries,costs,received,expenses,earned,paid,owed,spent,cash,remaining}){
  const metric=(label,value,detail,accent='')=>`<div class="finance-metric ${accent}"><span>${label}</span>
   <strong>${money(value)}</strong><small>${detail}</small></div>`;
  const costRows=costs.map(row=>`<tr><th scope="row">${escape(row.name)}</th>
   <td>${row.links}</td><td>${row.proofs}</td><td>${money(row.earned)}</td><td>${money(row.paid)}</td><td>${money(row.earned-row.paid)}</td></tr>`).join('');
  const history=entries.map(entry=>{
   const receipt=entry.kind==='receipt';
   return `<li class="finance-item${entry.voided_on?' voided':''}">
    <div><strong>${receipt?'Client payment':'Expense'}</strong>${entry.note?`<span>${escape(entry.note)}</span>`:''}
     <small>${displayDate(entry.posted_on)} &middot; ${escape(entry.author)}</small>
     ${entry.voided_on?`<small>Voided on ${displayDate(entry.voided_on)} by ${escape(entry.voided_by)}</small>`:''}
    </div>
    <strong class="${receipt?'finance-credit':''}">${receipt?'+':'&minus;'}${money(entry.paise)}</strong>
    ${entry.voided_on?'<span>Voided</span>':`<button type="button" class="secondary" data-void="${escape(entry.entry_id)}">Void</button>`}
   </li>`;
  }).join('');
  body.innerHTML=`<section class="panel finance-metrics" aria-label="Project balances">
    ${metric('Received',received,'Client payments')}
    ${metric('Spent',spent,money(paid)+' team pay + '+money(expenses)+' expenses')}
    ${metric('Team pay due',owed,'Approved work still unpaid')}
    ${metric('After all costs',remaining,'Cash balance '+money(cash),remaining<0?'finance-negative':'finance-balance')}
   </section>
   <section class="panel finance-team">
    <div class="finance-heading"><h2>Team costs</h2><strong>${money(earned)}</strong></div>
    <p>Approved work counts at the rate earned. Marking a salary claim paid moves that amount from due to spent.</p>
    ${costRows?`<div class="table-scroll"><table class="workspace-table">
     <thead><tr><th>Member</th><th>Links</th><th>Task proofs</th><th>Earned</th><th>Paid</th><th>Due</th></tr></thead>
     <tbody>${costRows}</tbody></table></div>`:'<p>No approved work yet.</p>'}
   </section>
   <section class="panel finance-ledger"><h2>Payments and expenses</h2>
    ${history?`<ul>${history}</ul>`:'<p>No payments or expenses recorded for this project.</p>'}
   </section>`;
  for(const button of body.querySelectorAll('[data-void]')){
   button.onclick=()=>{
    if(busy||editor.firstElementChild)return;
    const entry=entries.find(item=>item.entry_id===button.dataset.void);
    const label=entry.kind==='receipt'?'client payment':'expense';
    if(window.confirm('Void this '+label+' of '+salaryMoney(entry.paise/100)+' dated '+displayDate(entry.posted_on)+'? It will stay in the history and stop counting towards the balance.')){
     save('voidTransaction',{entryId:entry.entry_id},'Entry voided.');
    }
   };
  }
 }
 async function load(){
  lock(true);
  body.textContent='Loading balances...';
  try{
   const data=await request('finance?project='+picker.value);
   if(root.isConnected)render(data);
  }catch(error){
   if(error.status===401)return login();
   body.textContent=error.message;
  }finally{lock(false);}
 }
 async function save(action,data,success){
  if(busy)return;
  lock(true);
  notice.textContent='';
  try{
   await request(action,{...data,campaign:picker.value});
   if(!root.isConnected)return;
   closeEditor();
   notice.textContent=success;
   await load();
  }catch(error){
   if(error.status===401)return login();
   notice.textContent=error.message;
   lock(false);
  }
 }
 function openEntry(kind){
  const receipt=kind==='receipt';
  notice.textContent='';
  editor.innerHTML=`<form data-edited="true">
   <h3>${receipt?'Record client payment':'Record project expense'}</h3>
   ${receipt?'':'<p>Enter costs outside team pay. Approved submissions are already counted.</p>'}
   <div class="finance-fields">
    <label>Amount (₹)<input name="amount" type="number" inputmode="decimal" min="0.01" max="9999999999.99" step="0.01" placeholder="0.00" required></label>
    ${dateField('Date',{name:'postedOn',value:state.today,max:state.today})}
    <label>${receipt?'Note (optional)':'Expense description'}<input type="text" name="note" maxlength="200" ${receipt?'':'required'}></label>
   </div>
   <div class="finance-actions">
    <button type="button" class="secondary">Cancel</button>
    <button type="submit">${receipt?'Save payment':'Save expense'}</button>
   </div>
  </form>`;
  const form=editor.querySelector('form');
  const entryId=crypto.randomUUID();
  form.querySelector('[type="button"]').onclick=()=>{closeEditor();notice.textContent='';};
  form.onsubmit=event=>{
   event.preventDefault();
   event.stopPropagation();
   save('recordTransaction',{...Object.fromEntries(new FormData(form)),kind,entryId},receipt?'Payment recorded.':'Expense recorded.');
  };
  lock(false);
  form.elements.amount.focus();
 }
 for(const button of root.querySelectorAll('[data-entry]'))button.onclick=()=>openEntry(button.dataset.entry);
 picker.onchange=()=>{projectId=picker.value;notice.textContent='';load();};
 await load();
}
