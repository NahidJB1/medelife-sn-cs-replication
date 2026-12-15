const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block',timezoneId:'Asia/Kuala_Lumpur'});
test.beforeEach(async({page})=>{
 await page.route(/^https:\/\//,route=>route.abort());
});
const patient={uid:'patient_a',role:'patient',name:'Sofia Rahman'};
const doctor={uid:'doctor_a',role:'doctor',name:'Aisha Farah',is_verified:1};
const appointment={id:42,patient_id:'patient_a',doctor_id:'doctor_a',patient_name:'Sofia Rahman',doctor_name:'Aisha Farah',status:'accepted',preferred_time:'2027-01-12 at 10:00',scheduled_time:'2027-01-12 10:30',share_documents:false,access_request:'pending',request_date:'2026-10-10'};
// Browser contract tests use controlled responses, never a hosted account/database.
async function mock(page,user,handler=()=>undefined){
 await page.route('**/api/*.php*',async route=>{
  const req=route.request(),url=new URL(req.url());
  let result=await handler(req,url);
  if(result===undefined){
   if(url.pathname.endsWith('check_session.php'))result={user,status:'authenticated'};
   else if(url.pathname.endsWith('csrf.php'))result={csrf_token:'test-token'};
   else if(url.pathname.endsWith('appointments.php'))result=req.method()==='GET'?[appointment]:{status:'success'};
   else if(url.pathname.endsWith('reports.php'))result=req.method()==='GET'?[]:{status:'success'};
   else if(url.pathname.endsWith('angel.php'))result=url.searchParams.get('action')==='check_emergency'?{status:'success',requests:[]}:[];
   else result=[];
  }
  await route.fulfill({status:result.httpStatus||200,contentType:'application/json',body:JSON.stringify(result.body||result)});
 });
 await page.addInitScript(()=>{localStorage.setItem('userRole','doctor');localStorage.setItem('userUid','forged');});
}
for(const width of [1440,390])test(`patient Quick Actions and upload contract at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let upload;
 await mock(page,patient,req=>{if(req.url().includes('reports.php')&&req.method()==='POST')upload=req.postData();});
 await page.goto('/patient-dashboard');await expect(page.locator('#sideName')).toHaveText(patient.name);
 const action=page.getByRole('button',{name:/Upload Report/});await action.focus();await page.keyboard.press('Enter');
 await expect(page.locator('#dashboardModal')).toBeVisible();
 await page.locator('#reportType').selectOption('X-Ray');
 await page.locator('#reportFile').setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')});
 await page.getByRole('button',{name:'Secure Upload'}).click();await expect(page.locator('#toast-msg')).toHaveText('Document Uploaded!');
 expect(upload).toContain('Patient Upload');expect(upload).toContain('X-Ray');expect(upload).toContain('patient_a');expect(upload).not.toContain('forged');
 await page.keyboard.press('Escape');await page.getByRole('button',{name:/View Schedule/}).click();await expect(page).toHaveURL(/my-schedule$/);await expect(page.locator('#schedList')).toContainText('2027-01-12 10:30');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'Allow',exact:true}).click();await expect(page.locator('#toast-msg')).toHaveText('Allowed');await page.getByRole('link',{name:/Back/}).click();await expect(page).toHaveURL(/patient-dashboard$/);
 await page.getByRole('button',{name:/My Reports/}).click();await expect(page).toHaveURL(/patient-reports$/);await expect(page.locator('#list-my-uploads')).toContainText('No uploads');
 await page.goto('/patient-dashboard');await expect(page.locator('#sideName')).toHaveText(patient.name);await page.getByRole('button',{name:/Find Doctors/}).click();await expect(page).toHaveURL(/find-doctors$/);
 expect(errors).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.goto('/patient-dashboard');await expect(page.locator('#sideName')).toHaveText(patient.name);await page.screenshot({path:`test-results/patient-dashboard-${width}.png`,fullPage:true,animations:'disabled'});
});
test('patient schedule and consent failures remain visible without false success',async({page})=>{
 let failRead=true;await mock(page,patient,(req,url)=>{if(url.pathname.endsWith('appointments.php')&&(failRead||req.method()==='POST'))return{httpStatus:403,body:{message:'Access denied.'}};});
 await page.goto('/patient-dashboard');await expect(page.locator('#sideName')).toHaveText(patient.name);await page.getByRole('button',{name:/View Schedule/}).click();await expect(page).toHaveURL(/my-schedule$/);await expect(page.locator('#schedList')).toHaveText('Access denied.');
 failRead=false;await page.getByRole('button',{name:'Refresh'}).click();await page.getByRole('button',{name:'Allow',exact:true}).click();await expect(page.locator('#toast-msg')).toHaveText('Access denied.');await expect(page).toHaveURL(/my-schedule$/);
});
for(const width of [1440,390])test(`doctor Quick Actions at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});let accepted=false;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await mock(page,doctor,(req,url)=>{
  if(url.pathname.endsWith('appointments.php')&&req.method()==='GET')return url.searchParams.get('status')==='pending'?(accepted?[]:[{...appointment,status:'pending'}]):[appointment];
  if(req.method()==='POST'&&req.postData().includes('accepted'))accepted=true;
  if(url.pathname.endsWith('users.php'))return[{uid:'patient_a',name:'Sofia Rahman'}];
 });
 await page.goto('/doctor-dashboard');await expect(page.locator('#sideName')).toHaveText(doctor.name);
 await page.getByRole('button',{name:/Requests Pending/}).click();await expect(page).toHaveURL(/doctor-requests$/);
 await expect(page.locator('#doctorQrBtn')).toBeVisible();
 await page.getByRole('button',{name:'Accept',exact:true}).click();await expect(page.locator('#appointmentsPageList')).toContainText('No appointments');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('link',{name:/Back/}).click();await expect(page).toHaveURL(/doctor-dashboard$/);
 await page.getByRole('button',{name:/View Bookings/}).click();await expect(page).toHaveURL(/doctor-bookings$/);
 await expect(page.locator('input[type=datetime-local]')).toHaveValue('2027-01-12T10:30');await expect(page.locator('#appointmentsPageList')).toContainText('waiting for patient consent');await expect(page.getByRole('link',{name:'Open patient'})).toHaveCount(0);await page.getByRole('button',{name:'Set time'}).click();await expect(page.locator('#toast-msg')).toHaveText('Appointment time saved.');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('link',{name:/Back/}).click();await expect(page).toHaveURL(/doctor-dashboard$/);
 await page.getByRole('button',{name:/Find Patient/}).click();await page.getByRole('textbox',{name:'Patient email'}).fill('patient_a@example.test');await page.getByRole('button',{name:'Search',exact:true}).click();await expect(page.getByRole('link',{name:patient.name})).toHaveAttribute('href','doctor-patient-view?pid=patient_a');await page.keyboard.press('Escape');
 await page.locator('.dashboard-tabs').getByRole('button',{name:'Notifications'}).click();await expect(page.locator('#tabContentArea')).toContainText('Notifications');await page.locator('.dashboard-tabs').getByRole('button',{name:'Home',exact:true}).click();await expect(page.getByRole('button',{name:/View Bookings/})).toBeVisible();
 expect(errors).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`test-results/doctor-dashboard-${width}.png`,fullPage:true,animations:'disabled'});
});
test('unverified doctor cannot enter clinical workflows',async({page})=>{
 await mock(page,{...doctor,is_verified:0});await page.goto('/doctor-dashboard');await expect(page.getByRole('link',{name:'Submit verification documents'})).toBeVisible();
 await page.evaluate(()=>openAppointmentList());await expect(page.locator('#toast-msg')).toContainText('Complete verification');await expect(page.locator('#dashboardModal')).not.toBeVisible();
});
test('booking uses local calendar dates and handles rejected requests',async({page})=>{
 await page.clock.install({time:new Date('2026-10-11T00:30:00+08:00')});
 const schedule='Sun: 9:00 AM - 5:00 PM | Mon: 9:00 AM - 5:00 PM';
 await mock(page,patient,(req,url)=>{
  if(url.pathname.endsWith('doctors.php'))return{doctors:[{...doctor,time:schedule}]};
  if(url.pathname.endsWith('users.php'))return{...doctor,time:schedule};
  if(url.pathname.endsWith('appointments.php')&&req.method()==='POST')return{httpStatus:409,body:{message:'Appointment unavailable.'}};
 });
 await page.goto('/find-doctors');
 const searchBox=await page.locator('#doctorSearch').boundingBox();expect(searchBox.width).toBeLessThanOrEqual(420);
 await page.locator('#specialtyToggleBtn').click();await expect(page.locator('#specialtiesCollapse')).toHaveClass(/expanded/);
 await page.locator('#specialtyFilterInput').fill('Cardi');await expect(page.locator('#categoryChips .chip[data-category="Cardiology"]')).toBeVisible();
 await page.locator('#specialtyFilterInput').fill('');await page.keyboard.press('Escape');await expect(page.locator('#specialtiesCollapse')).not.toHaveClass(/expanded/);
 await page.getByRole('button',{name:/Book Appointment/}).first().click();await expect(page).toHaveURL(/book-appointment\?uid=doctor_a$/);
 const first=await page.locator('#bookingDateSelect option').nth(1).getAttribute('value');expect(first).toBe('2026-10-11');
 await page.locator('#bookingDateSelect').selectOption(first);await page.locator('#bookingTimeSelect').selectOption('09:00');await expect(page.locator('input[name=docShare][value=false]')).toBeChecked();
 await page.getByRole('button',{name:'Confirm Booking'}).click();await expect(page.locator('#toast-msg')).toHaveText('Appointment unavailable.');await expect(page).toHaveURL(/book-appointment\?uid=doctor_a$/);
});
for(const width of [1440,390])test(`find doctors, book appointment, and my schedule pages are responsive at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});const schedule='Sun: 9:00 AM - 5:00 PM | Mon: 9:00 AM - 5:00 PM | Tue: 9:00 AM - 5:00 PM | Wed: 9:00 AM - 5:00 PM | Thu: 9:00 AM - 5:00 PM | Fri: 9:00 AM - 5:00 PM | Sat: 9:00 AM - 5:00 PM';
 await mock(page,patient,(req,url)=>{
  if(url.pathname.endsWith('doctors.php'))return{doctors:[{...doctor,specialist:'Cardiology',clinic_name:'Heart Care Clinic',time:schedule}]};
  if(url.pathname.endsWith('users.php'))return{...doctor,specialist:'Cardiology',address:'Heart Care Clinic',time:schedule};
 });
 await page.goto('/find-doctors');await expect(page.locator('#doctorsGrid')).toContainText('Dr. Aisha Farah');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/find-doctors-${width}.png`,fullPage:true,animations:'disabled'});
 await page.getByRole('button',{name:/Book Appointment/}).first().click();await expect(page).toHaveURL(/book-appointment\?uid=doctor_a$/);await expect(page.locator('#bookingPageContainer')).toContainText('Dr. Aisha Farah');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/book-appointment-${width}.png`,fullPage:true,animations:'disabled'});
 await page.goto('/my-schedule');await expect(page.locator('#schedList')).toContainText('Dr. Aisha Farah');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/my-schedule-${width}.png`,fullPage:true,animations:'disabled'});
});
test('private bookings allow a consent request and consented bookings link to records',async({page})=>{
 let requested=false;
 await mock(page,doctor,(req,url)=>{
  if(url.pathname.endsWith('appointments.php')){
   if(req.method()==='POST'){requested=true;return{status:'success'};}
   return [{...appointment,access_request:requested?'pending':'none'}, {...appointment,id:43,share_documents:true}];
  }
 });
 await page.goto('/doctor-dashboard');await expect(page.locator('#sideName')).toHaveText(doctor.name);await page.getByRole('button',{name:/View Bookings/}).click();await expect(page).toHaveURL(/doctor-bookings$/);
 await expect(page.getByRole('link',{name:'Open patient'})).toHaveAttribute('href','doctor-patient-view?pid=patient_a');
 await page.getByRole('button',{name:'Request record access'}).click();await expect(page.locator('#appointmentsPageList')).toContainText('waiting for patient consent');expect(requested).toBe(true);
});
test('session service failure does not permit dashboard actions',async({page})=>{
 await mock(page,patient,(req,url)=>url.pathname.endsWith('check_session.php')?{httpStatus:503,body:{message:'Unavailable'}}:undefined);
 await page.goto('/patient-dashboard');await expect(page.getByRole('alert')).toContainText('could not be verified');await expect(page.getByRole('button',{name:/Upload Report/})).toHaveCount(0);
});
test('upload errors restore controls for a retry',async({page})=>{
 await mock(page,patient,(req,url)=>url.pathname.endsWith('reports.php')&&req.method()==='POST'?{httpStatus:422,body:{message:'Invalid document.'}}:undefined);
 await page.goto('/patient-dashboard');await expect(page.locator('#sideName')).toHaveText(patient.name);await page.getByRole('button',{name:/Upload Report/}).click();
 await page.locator('#reportFile').setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-test')});await page.getByRole('button',{name:'Secure Upload'}).click();await expect(page.locator('#toast-msg')).toContainText('Invalid document');await expect(page.getByRole('button',{name:'Secure Upload'})).toBeVisible();
});

for(const width of [1440,390])test(`patient medical records and doctor patient clinical view work at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const records=[
  {id:1,patient_id:'patient_a',doctor_id:'doctor_a',doctor_name:'Aisha Farah',report_type:'Prescription',doc_category:'Cardiology Rx',uploaded_by:'doctor',is_manual:1,content:'Tab. Atorvastatin 10mg OD',formatted_date:'Oct 14, 2026',doctor_details:JSON.stringify({specialist:'Cardiology'})},
  {id:2,patient_id:'patient_a',doctor_id:'doctor_a',doctor_name:'Aisha Farah',report_type:'Report',doc_category:'Lipid Profile',uploaded_by:'doctor',is_manual:0,file_path:'api/file.php?path=uploads/reports/lipid.pdf',privacy_level:'all',formatted_date:'Oct 13, 2026'},
  {id:3,patient_id:'patient_a',report_type:'Patient Upload',doc_category:'Blood Test',uploaded_by:'patient',is_manual:0,file_path:'api/file.php?path=uploads/reports/cbc.pdf',formatted_date:'Oct 12, 2026'}
 ];

 await mock(page,patient,(req,url)=>{
  if(url.pathname.endsWith('reports.php')&&req.method()==='GET')return records;
 });
 await page.goto('/patient-reports');
 await expect(page.locator('#kpiTotalCount')).toHaveText('3');
 await expect(page.locator('#kpiPrescCount')).toHaveText('1');
 await expect(page.locator('#kpiReportCount')).toHaveText('1');
 await expect(page.locator('#kpiUploadCount')).toHaveText('1');
 await page.locator('#doctorSubFilters .subfilter-pill',{hasText:'Prescriptions'}).click();
 await expect(page.locator('#docReportsSection')).toBeHidden();
 await page.locator('#doctorSubFilters .subfilter-pill',{hasText:'All'}).click();
 await page.locator('#recordsSearchInput').fill('Lipid');
 await expect(page.locator('#list-doc-reports')).toContainText('Lipid Profile');
 await expect(page.locator('#list-prescriptions')).toContainText('No prescriptions matching');
 await page.locator('#recordsSearchClear').click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/patient-reports-${width}.png`,fullPage:true,animations:'disabled'});

 await page.locator('.report-tab',{hasText:'My Uploads'}).click();
 await page.getByRole('button',{name:/Upload Document/}).click();
 await expect(page.locator('#dashboardModal')).toBeVisible();
 await expect(page.locator('#reportType')).toBeVisible();
 await page.keyboard.press('Escape');

 await mock(page,doctor,(req,url)=>{
  if(url.pathname.endsWith('users.php'))return url.searchParams.get('uid')==='patient_a'?{uid:'patient_a',name:'Sofia Rahman',gender:'Female',age:29,blood_group:'O+'}:{...doctor,specialist:'Cardiology'};
  if(url.pathname.endsWith('appointments.php'))return [{...appointment,share_documents:true}];
  if(url.pathname.endsWith('reports.php')){
   if(req.method()==='POST')return {status:'success'};
   const type=url.searchParams.get('type'),uploader=url.searchParams.get('uploader');
   return records.filter(r=>(!type||r.report_type===type)&&(!uploader||r.uploaded_by===uploader));
  }
 });
 await page.goto('/doctor-patient-view?pid=patient_a');
 await expect(page.locator('.clinical-summary-header')).toContainText('Records Shared');
 await expect(page.locator('#docViewPrescCount')).toHaveText('1');
 await expect(page.locator('#docViewReportCount')).toHaveText('1');
 await expect(page.locator('#docViewUploadCount')).toHaveText('1');
 await page.locator('.m-tab-item',{hasText:'Reports & Labs'}).click();
 await expect(page.locator('#privacy-badge-2')).toContainText('Visible to Patient');
 await page.locator('#reportHistoryList .btn-dots').click();
 await page.locator('#privacy-menu-2 .dropdown-item',{hasText:'Doctors Only'}).click();
 await expect(page.locator('#privacy-badge-2')).toContainText('Doctors Only');
 expect(errors).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/doctor-patient-view-${width}.png`,fullPage:true,animations:'disabled'});
});
