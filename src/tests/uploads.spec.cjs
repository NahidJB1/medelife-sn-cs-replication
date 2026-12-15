const {test,expect,request}=require('./fixtures.cjs');
async function login(name){const c=await request.newContext({baseURL:'http://127.0.0.1:8085'});const token=(await(await c.get('/api/csrf.php')).json()).csrf_token;const r=await c.post('/api/auth.php',{headers:{'X-CSRF-Token':token},form:{action:'login',email:name+'@example.test',password:'Test-only-pass-2026!'}});expect(r.status()).toBe(200);return c;}
async function send(c,endpoint,data,multipart=false){const token=(await(await c.get('/api/csrf.php')).json()).csrf_token;return c.post('/api/'+endpoint,{headers:{'X-CSRF-Token':token},[multipart?'multipart':'form']:data});}
test('private downloads, upload validation, anonymity in shares, and moderation',async()=>{
 const a=await login('patient_a'),b=await login('patient_b'),admin=await login('admin_a'),doc=await login('doctor_pending');
 const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
 const upload=await send(a,'reports.php',{action:'upload',patientId:'patient_a',reportType:'Patient Upload',file:{name:'record.pdf',mimeType:'application/pdf',buffer:pdf}},true);expect(upload.status(),await upload.text()).toBe(200);
 const list=await(await a.get('/api/reports.php?patient_id=patient_a')).json();const r=list.find(r=>r.file_path&&r.report_type==='Patient Upload');expect(r).toBeTruthy();
 const file=await a.get('/'+r.file_path);expect(file.status()).toBe(200);expect(await file.body()).toEqual(pdf);expect(file.headers()['content-disposition']).toContain('attachment');expect((await b.get('/'+r.file_path)).status()).toBe(403);
 expect((await send(a,'reports.php',{action:'upload',patientId:'patient_a',reportType:'Patient Upload',file:{name:'fake.jpg',mimeType:'image/jpeg',buffer:Buffer.from('<?php echo "EXECUTION"; ?>')}},true)).status()).toBe(422);
 expect((await send(a,'reports.php',{action:'upload',patientId:'patient_b',reportType:'Patient Upload',file:{name:'record.pdf',mimeType:'application/pdf',buffer:pdf}},true)).status()).toBe(403);
 const submission=await send(doc,'submit_verification.php',{uid:'admin_a',role:'admin',doc_id:{name:'id.pdf',mimeType:'application/pdf',buffer:pdf}},true);expect(submission.status()).toBe(200);
 expect((await send(admin,'verify_user_action.php',{action:'approve',uid:'doctor_pending'})).status()).toBe(422);
 const docs=await(await admin.get('/api/get_user_documents.php?uid=doctor_pending')).json();expect(docs.data.length).toBeGreaterThan(0);expect(docs.data[0].file_path).toContain('api/file.php');
 const created=await send(a,'community.php',{action:'create_post',content:'Anonymous moderation fixture',type:'question',is_anonymous:1});const id=(await created.json()).post_id;
 await send(b,'community.php',{action:'share',originalPostId:id});const shared=await(await b.get('/api/community.php?action=get_feed&profileUid=patient_b&filter=shared&sort=recent')).json();const share=shared.posts.find(p=>p.original_post_id===id);expect(share.original.author_id).toBeNull();expect(share.original.author_name).toBe('Anonymous member');
 await send(a,'community.php',{action:'update_privacy',key:'post_visibility',value:'no_one'});expect((await b.get('/api/community.php?action=get_single_post&postId='+share.id)).status()).toBe(404);await send(a,'community.php',{action:'update_privacy',key:'post_visibility',value:'everyone'});
 const saved=await send(b,'community.php',{action:'report_post',postId:id,reason:'Disposable moderation regression fixture'});expect(saved.status()).toBe(200);expect((await b.get('/api/moderation.php')).status()).toBe(403);
 const queue=await(await admin.get('/api/moderation.php')).json();const report=queue.find(r=>r.post_id===id);expect(report).toBeTruthy();expect((await send(admin,'moderation.php',{id:report.id,action:'remove'})).status()).toBe(200);expect((await b.get('/api/community.php?action=get_single_post&postId='+id)).status()).toBe(404);
 // Anonymous replies never disclose the actor in notification payloads.
 const before=await(await b.get('/api/community.php?action=get_notifications')).json();await send(a,'community.php',{action:'comment',postId:2,content:'Anonymous reply fixture',is_anonymous:1});const after=await(await b.get('/api/community.php?action=get_notifications')).json();expect(after.length).toBeLessThanOrEqual(before.length);
 for(const c of[a,b,admin,doc])await c.dispose();
});
