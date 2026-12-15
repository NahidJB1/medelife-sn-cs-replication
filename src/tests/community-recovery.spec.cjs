const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});
const user={uid:'patient_a',name:'Sofia Rahman',role:'patient',community_enabled:1};
async function mock(page,handler){
 await page.route(/^https:\/\//,r=>r.abort());
 await page.route('**/api/*.php*',async route=>{
  const req=route.request(),url=new URL(req.url());let result=await handler(req,url);
  if(result===undefined){
   if(url.pathname.endsWith('check_session.php'))result={user};
   else if(url.pathname.endsWith('csrf.php'))result={csrf_token:'test-token'};
   else if(url.searchParams.get('action')==='get_privacy')result={privacy:{bio:'private'}};
   else if(url.pathname.endsWith('messages.php'))result={status:'success',data:{blocked:[],ignored:[]}};
   else if(req.method()==='POST')result={status:'success'};
   else result=[];
  }
  await route.fulfill({status:result.httpStatus||200,contentType:'application/json',body:JSON.stringify(result.body||result)});
 });
}
test('unavailable block lists retain privacy and account controls and offer retry',async({page})=>{
 let fail=true;await mock(page,(req,url)=>{
  if(url.searchParams.get('action')==='get_blocked_users')return fail?{httpStatus:503,body:{message:'Restrictions unavailable.'}}:url.pathname.endsWith('messages.php')?{data:{blocked:[],ignored:[]}}:[];
 });
 await page.goto('/settings');await expect(page.getByLabel('Your posts',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Delete Community Profile',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Retry blocked members'})).toBeVisible();
 fail=false;await page.getByRole('button',{name:'Retry blocked members'}).click();await page.getByRole('button',{name:'Retry message restrictions'}).click();await expect(page.getByText('No message blocks or ignored requests.',{exact:true})).toBeVisible();
});
test('failed privacy saves restore the normalized previous selection',async({page})=>{
 await mock(page,req=>req.method()==='POST'&&req.url().includes('community.php')?{httpStatus:503,body:{message:'Privacy was not saved.'}}:undefined);
 await page.goto('/settings');await expect(page.getByLabel('About you',{exact:true})).toHaveValue('no_one');await page.getByLabel('About you',{exact:true}).selectOption('everyone');await expect(page.getByLabel('About you',{exact:true})).toHaveValue('no_one');await expect(page.locator('#toast')).toHaveText('Privacy was not saved.');
});
test('a failed chat refresh locks sending and a retry restores unchanged accepted data',async({page})=>{
 await page.clock.install();let fail=false;
 await mock(page,(req,url)=>{
  const action=url.searchParams.get('action');
  if(action==='get_conversations')return{data:[{id:1,other_uid:'patient_b',other_name:'Daniel Lim',last_message:'Hello',unread_count:0}]};
  if(action==='get_messages')return fail?{httpStatus:503,body:{message:'Chat temporarily unavailable.'}}:{data:[{id:1,sender_id:'patient_b',message_text:'Hello',created_at:'2026-10-11 00:00:00',is_deleted:0}],convo_status:'accepted',is_recipient:false};
 });
 await page.goto('/messages?chat=1');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();fail=true;await page.clock.fastForward(6100);await expect(page.getByRole('button',{name:'Retry conversation'})).toBeVisible();await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 fail=false;await page.getByRole('button',{name:'Retry conversation'}).click();await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();await expect(page.locator('.bubble')).toContainText('Hello');
});
