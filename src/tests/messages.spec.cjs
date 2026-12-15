const {test,expect}=require('./fixtures.cjs');
async function login(context,name){
 const token=(await(await context.request.get('/api/csrf.php')).json()).csrf_token;
 const response=await context.request.post('/api/auth.php',{headers:{'X-CSRF-Token':token},form:{action:'login',email:name+'@example.test',password:'Test-only-pass-2026!'}});
 expect(response.status()).toBe(200);
}
async function post(context,endpoint,form){const token=(await(await context.request.get('/api/csrf.php')).json()).csrf_token;const response=await context.request.post('/api/'+endpoint,{headers:{'X-CSRF-Token':token},form});expect(response.status(),await response.text()).toBe(200);return response.json();}
test('members send, edit, reply to, react to and delete messages',async({browser})=>{
 const a=await browser.newContext({baseURL:'http://127.0.0.1:8085'}),b=await browser.newContext({baseURL:'http://127.0.0.1:8085'});
 await login(a,'patient_a');await login(b,'patient_b');
 for(const c of[a,b])await post(c,'community.php',{action:'update_privacy',key:'message_permission',value:'everyone'});
 const {conversation_id:id}=await post(a,'messages.php',{action:'initiate',target_uid:'patient_b'});
 const state=await(await b.request.get('/api/messages.php?action=get_messages&convo_id='+id)).json();
 if(state.convo_status==='pending')await post(b,'messages.php',{action:'respond_request',convo_id:id,status:'accepted'});
 const page=await a.newPage(),other=await b.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));other.on('pageerror',e=>errors.push(e.message));
 await page.goto('/messages?chat='+id);await expect(page.getByRole('heading',{name:'Daniel Lim',exact:true})).toBeVisible();
 const text='A thoughtful browser message '+Date.now();await page.getByLabel('Your message',{exact:true}).fill(text);await page.getByRole('button',{name:'Send',exact:true}).click();
 let bubble=page.locator('.bubble.mine').filter({has:page.locator('span').filter({hasText:text})});await expect(bubble).toBeVisible();await bubble.getByRole('button',{name:'Edit',exact:true}).click();await page.getByLabel('Message',{exact:true}).fill(text+' edited');await page.getByRole('button',{name:'Save',exact:true}).click();await expect(bubble).toContainText(text+' edited');
 await other.goto('/messages?chat='+id);const received=other.locator('.bubble:not(.mine)').filter({has:other.locator('span').filter({hasText:text})});await expect(received).toBeVisible();await received.getByRole('button',{name:'Reply',exact:true}).click();await other.getByLabel('Your message',{exact:true}).fill('Thank you for sharing '+text);await other.getByRole('button',{name:'Send',exact:true}).click();await expect(other.locator('.bubble.mine').last()).toContainText('Replying to:');await received.getByRole('button',{name:'♡',exact:true}).click();await expect(received).toContainText('❤️');
 await page.screenshot({path:'test-results/messages-desktop.png',fullPage:true});await bubble.getByRole('button',{name:'Delete',exact:true}).click();await page.getByRole('button',{name:'Confirm',exact:true}).click();await expect(page.locator('.bubble.mine').last()).toContainText('Message deleted');
 await page.setViewportSize({width:390,height:844});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect.poll(()=>page.locator('.rail').evaluate(el=>el.getBoundingClientRect().right)).toBeLessThanOrEqual(0);await page.screenshot({path:'test-results/messages-mobile.png',fullPage:true});expect(errors).toEqual([]);
 await a.close();await b.close();
});
