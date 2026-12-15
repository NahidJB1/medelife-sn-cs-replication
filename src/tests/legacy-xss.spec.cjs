const {test,expect}=require('./fixtures.cjs');
async function login(context,name){const c=context.request;const token=(await(await c.get('/api/csrf.php')).json()).csrf_token;const r=await c.post('/api/auth.php',{headers:{'X-CSRF-Token':token},form:{action:'login',email:name+'@example.test',password:'Test-only-pass-2026!'}});expect(r.status()).toBe(200);}
async function update(context,name){const token=(await(await context.request.get('/api/csrf.php')).json()).csrf_token;return context.request.post('/api/users.php',{headers:{'X-CSRF-Token':token},form:{action:'update_profile',name}});}
test('stored HTML and quote injection remain inert in legacy admin and clinician views',async({browser})=>{
 const patient=await browser.newContext(),admin=await browser.newContext(),doctor=await browser.newContext();
 const payload='O\'Neil\"><img src=x onerror=window.xssExecuted=1>';
 await login(patient,'patient_a');expect((await update(patient,payload)).status()).toBe(200);
 try{
  await login(admin,'admin_a');const ap=await admin.newPage();await ap.goto('/admin/admin_dashboard.php');await ap.locator('[data-target="section-users"]').click();await expect(ap.locator('#all-users-table-body')).toContainText(payload);expect(await ap.evaluate(()=>window.xssExecuted)).toBeUndefined();expect(await ap.locator('#all-users-table-body img').count()).toBe(0);
  const row=ap.locator('#all-users-table-body tr').filter({hasText:payload});await row.getByRole('button',{name:'User actions'}).click();await row.getByRole('menuitem',{name:/Discipline/}).click();expect(await ap.evaluate(()=>window.xssExecuted)).toBeUndefined();
  await login(doctor,'doctor_a');const dp=await doctor.newPage();await dp.goto('/doctor-patient-view?pid=patient_a');await expect(dp.locator('#mainProfileContainer')).toContainText(payload);expect(await dp.evaluate(()=>window.xssExecuted)).toBeUndefined();expect(await dp.locator('#mainProfileContainer img[src="x"]').count()).toBe(0);
 }finally{await update(patient,'Sofia Rahman');await patient.close();await admin.close();await doctor.close();}
});
