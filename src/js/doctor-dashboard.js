const dashboardHome=document.getElementById("tabContentArea").innerHTML;
// Doctor workflows use the live server session, including verification state.
let currentDoctor=null;
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
async function doctorApi(file,action,data,method='GET'){
 let url='api/'+file,options={cache:'no-store'};if(method==='GET')url+='?'+new URLSearchParams({action,...data});else{const body=new FormData();body.set('action',action);Object.entries(data||{}).forEach(([k,v])=>body.set(k,v));options={method:'POST',body};}
 const r=await fetch(url,options),result=await r.json();if(!r.ok||result.status==='error')throw new Error(result.message||'Request failed.');return result;
}
function control(label,fn){const b=node('button',label,'list-btn btn-book');b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){showToast(e.message);}finally{b.disabled=false;}};return b;}
function showToast(message){document.getElementById('toast-msg').textContent=message;const box=document.getElementById('toast-box');box.classList.add('show');setTimeout(()=>box.classList.remove('show'),4500);}
function closeModal(){document.getElementById('dashboardModal').classList.remove('active');}
function closeDocViewer(){document.getElementById('documentViewerModal').classList.remove('active');}
function toggleSidebar(){const sidebar=document.getElementById('sidebar');let overlay=document.getElementById('sidebarOverlay');if(!overlay){overlay=node('div');overlay.id='sidebarOverlay';overlay.className='sidebar-overlay';overlay.onclick=toggleSidebar;document.body.append(overlay);}sidebar.classList.toggle('active');overlay.classList.toggle('active',sidebar.classList.contains('active'));}
function ready(){if(!currentDoctor){showToast("Your session is still loading.");return false;}if(!Number(currentDoctor?.is_verified)){showToast('Complete verification in your profile to use clinical features.');return false;}return true;}
function showModal(title){const area=document.getElementById('modalContent');area.replaceChildren(node('h2',title));document.getElementById('dashboardModal').classList.add('active');return area;}
function openAppointmentList(status='pending'){
 if(!ready())return;
 window.location.href=status==='accepted'?'doctor-bookings':'doctor-requests';
}
async function loadDoctorNotifications(area){
 if(!ready()){area.append(node('p','Complete verification in your profile to view appointment notifications.'));return;}
 const wrap=node('div',undefined,'action-section');
 const headRow=node('div');headRow.style.display='flex';headRow.style.justifyContent='space-between';headRow.style.alignItems='center';headRow.style.gap='12px';headRow.style.flexWrap='wrap';headRow.style.marginBottom='16px';
 headRow.append(node('h2','Notifications'));
 const viewBtn=node('a','Open Appointment requests','list-btn btn-book');viewBtn.href='doctor-requests';viewBtn.style.textDecoration='none';
 headRow.append(viewBtn);wrap.append(headRow,node('p','Loading…'));area.replaceChildren(wrap);
 try{
  const pending=await doctorApi('appointments.php','',{status:'pending'});
  wrap.replaceChildren(headRow);
  if(!pending.length){wrap.append(node('p','No pending appointment requests right now.'));return;}
  pending.forEach(a=>{
   const card=node('div',undefined,'notification-card');
   const content=node('div',undefined,'notif-content');
   content.append(node('h4','Appointment Request: '+a.patient_name),node('p','Preferred time: '+(a.preferred_time||'Not specified')));
   card.append(content);wrap.append(card);
  });
 }catch(e){wrap.replaceChildren(headRow,node('p',e.message));}
}
function buildPatientResultCard(p){
 const card=node('div',undefined,'patient-result-card');
 const left=node('div',undefined,'patient-result-main');
 const img=document.createElement('img');
 img.className='patient-result-avatar';
 img.alt='';
 img.src=p.profile_pic||'avatar-placeholder.svg';
 img.onerror=()=>{img.onerror=null;img.src='avatar-placeholder.svg';};

 const info=node('div',undefined,'patient-result-info');
 const topRow=node('div',undefined,'patient-result-top');
 const link=node('a',p.name,'patient-result-name');
 link.href='doctor-patient-view?pid='+encodeURIComponent(p.uid);
 topRow.append(link);
 if (Number(p.is_verified) === 1 && typeof window.getVerifiedBadge === 'function') {
  const bWrap=document.createElement('span');
  bWrap.innerHTML=window.getVerifiedBadge('patient', 1);
  if (bWrap.firstElementChild) topRow.append(bWrap.firstElementChild);
 }
 if(p.uid)topRow.append(node('span','@'+p.uid,'patient-uid-pill'));

 const meta=node('div',undefined,'patient-result-meta');
 if(p.has_doc_access){
  meta.append(node('span','Records Shared','consent-chip is-granted'));
 }else if(p.has_accepted_appointment){
  meta.append(node('span','Consent Required','consent-chip is-pending'));
 }else if('has_accepted_appointment' in p){
  meta.append(node('span','Appointment Required','consent-chip is-locked'));
 }
 if(p.subtitle)meta.append(node('span',p.subtitle,'patient-result-sub'));

 info.append(topRow,meta);
 left.append(img,info);

 const openBtn=node('a','Open Records','list-btn btn-view patient-result-cta');
 openBtn.href='doctor-patient-view?pid='+encodeURIComponent(p.uid);
 card.append(left,openBtn);
 return card;
}
function openPatientSearch(){
 if(!ready())return;
 const area=showModal('Find a patient');

 const form=node('form',undefined,'modern-search-bar patient-search-form');
 const icon=node('i',undefined,'fas fa-search search-icon');
 icon.setAttribute('aria-hidden','true');
 const input=node('input');
 input.type='text';
 input.required=true;
 input.minLength=2;
 input.className='search-input-field';
 input.placeholder='Search by name, email, or user ID';
 input.setAttribute('aria-label','Patient email, username, or name');
 const submit=node('button','Search','search-btn-modern');
 submit.type='submit';
 form.append(icon,input,submit);

 const hints=node('div',undefined,'patient-search-hints');
 hints.append(node('span','Supports full name','search-hint-chip'),node('span','Exact email','search-hint-chip'),node('span','User ID (u_…)','search-hint-chip'));

 const results=node('div',undefined,'patient-search-results');
 results.setAttribute('aria-live','polite');

 form.onsubmit=async e=>{
  e.preventDefault();
  const qVal=input.value.trim();
  if(qVal.length<2){results.replaceChildren(node('p','Enter at least 2 characters to search.','patient-search-empty'));return;}
  submit.disabled=true;
  results.replaceChildren(node('p','Searching patients…','patient-search-empty'));
  try{
   const users=await doctorApi('users.php','search',{q:qVal,email:qVal});
   results.replaceChildren();
   if(!users.length){
    results.append(node('p','No matching active patient found for “'+qVal+'”. Check the spelling, email, or user ID.','patient-search-empty'));
    return;
   }
   results.append(node('div',`${users.length} matching ${users.length===1?'patient':'patients'}`,'patient-search-section-label'));
   users.forEach(u=>results.append(buildPatientResultCard(u)));
  }catch(e){
   results.replaceChildren(node('p',e.message,'patient-search-empty is-error'));
  }finally{submit.disabled=false;}
 };

 area.append(form,hints,results);
 setTimeout(()=>input.focus(),40);

 doctorApi('appointments.php','',{status:'accepted'}).then(appts=>{
  if(input.value.trim()||results.childElementCount)return;
  const seen=new Set(),recent=[];
  (Array.isArray(appts)?appts:[]).forEach(a=>{
   if(!a.patient_id||seen.has(a.patient_id))return;
   seen.add(a.patient_id);
   recent.push({uid:a.patient_id,name:a.patient_name||'Patient',has_accepted_appointment:true,has_doc_access:Boolean(a.share_documents),subtitle:a.scheduled_time?'Scheduled: '+a.scheduled_time:(a.preferred_time||'')});
  });
  if(recent.length){
   results.append(node('div','Confirmed patients','patient-search-section-label'));
   recent.slice(0,5).forEach(p=>results.append(buildPatientResultCard(p)));
  }else{
   results.append(node('p','Enter a patient name, email, or user ID above to open their clinical workspace.','patient-search-empty'));
  }
 }).catch(()=>{});
}
function switchMainTab(item,tab){
 document.querySelectorAll('.tab-item,.nav-item').forEach(n=>n.classList.remove('active'));item?.classList.add('active');
 if(typeof window.syncUrlState==='function')window.syncUrlState({tab:tab==='home'?null:tab});
 const area=document.getElementById('tabContentArea');if(tab==='home'){area.innerHTML=dashboardHome;enhanceDashboard();return;}area.replaceChildren();
 if(tab==='notifications'){loadDoctorNotifications(area);return;}
 const section=node('div',undefined,'action-section');section.append(node('h2','Your clinical workspace'));const actions=node('div',undefined,'quick-actions');actions.append(control('Appointment requests',()=>openAppointmentList('pending')),control('Confirmed patients',()=>openAppointmentList('accepted')),control('Find a patient',openPatientSearch));section.append(actions);area.append(section);
}
document.addEventListener('DOMContentLoaded',async()=>{
 try{currentDoctor=await dashboardSession('doctor');if(!currentDoctor)return;
 if (typeof window.renderNameWithBadge === 'function') {
  window.renderNameWithBadge(document.getElementById('sideName'), currentDoctor.name, 'doctor', currentDoctor.is_verified);
  window.renderNameWithBadge(document.getElementById('welcomeTitle'), currentDoctor.name, 'doctor', currentDoctor.is_verified, 'Welcome, Dr. ');
 } else {
  document.getElementById('sideName').textContent=currentDoctor.name;
  document.getElementById('welcomeTitle').textContent='Welcome, Dr. '+currentDoctor.name;
 }
 document.getElementById('currentDate').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});document.getElementById('sideRole').textContent=Number(currentDoctor.is_verified)?'Verified doctor':'Verification required';
 if(currentDoctor.profile_pic)document.getElementById('sideAvatar').src=currentDoctor.profile_pic;
 if(!Number(currentDoctor.is_verified)){renderDoctorVerificationNotice(document.getElementById('tabContentArea'),currentDoctor);}
 const savedTab=new URLSearchParams(window.location.search).get('tab');
 if(savedTab==='notifications'||savedTab==='clinical'){
  const nav=document.querySelector(`.tab-item[onclick*="'${savedTab}'"], .nav-item[onclick*="'${savedTab}'"]`);
  switchMainTab(nav,savedTab);
 }
 }catch(e){showToast(e.message);}
});
