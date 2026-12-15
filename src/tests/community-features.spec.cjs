const {test,expect,request}=require('./fixtures.cjs');
test.use({serviceWorkers:'block'});
async function session(name){
 const context=await request.newContext({baseURL:'http://127.0.0.1:8085'});
 const csrf=(await(await context.get('/api/csrf.php')).json()).csrf_token;
 const result=await context.post('/api/auth.php',{headers:{'X-CSRF-Token':csrf},form:{action:'login',email:name+'@example.test',password:'Test-only-pass-2026!'}});
 expect(result.status(),await result.text()).toBe(200);return context;
}
async function write(context,endpoint,form){
 const csrf=(await(await context.get('/api/csrf.php')).json()).csrf_token;
 return context.post('/api/'+endpoint,{headers:{'X-CSRF-Token':csrf},form});
}
async function ok(context,endpoint,form){const response=await write(context,endpoint,form);expect(response.status(),await response.text()).toBe(200);return response.json();}
async function browserSession(browser,api){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:8085',serviceWorkers:'block'});
 await context.addCookies((await api.storageState()).cookies);
 await context.route(/^https:\/\/(?:fonts\.|cdnjs\.)/,r=>r.abort());return context;
}
test('all sidebar destinations, custom preferences and active navigation',async({browser})=>{
 const api=await session('patient_a'),context=await browserSession(browser,api),page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/community');await expect(page.locator('article.post').first()).toBeVisible();
 await page.evaluate(() => { window.__spaAlive = true; });
 const railBox = await page.locator('.rail').boundingBox();
 const topbarBox = await page.locator('.topbar').boundingBox();
 for(const [label,path] of [['Messages','messages'],['My profile','community-profile'],['Your insights','insights'],['Saved posts','community?tab=saved'],['Personalisation','personalisation'],['Settings & privacy','settings'],['Community','community']]){
  await page.locator('.rail').getByRole('link',{name:label,exact:true}).click();await expect(page).toHaveURL(new RegExp(path.replace('?','\\?')));await expect(page.locator('#main')).not.toContainText('We couldn’t open this page');
  await expect(page.locator('.rail nav a.active')).toHaveCount(1);
  expect(await page.evaluate(() => window.__spaAlive)).toBe(true);
  const nextRail = await page.locator('.rail').boundingBox();
  const nextTopbar = await page.locator('.topbar').boundingBox();
  expect(Math.abs(nextRail.x - railBox.x)).toBeLessThan(1);
  expect(Math.abs(nextTopbar.x - topbarBox.x)).toBeLessThan(1);
  expect(Math.abs(nextTopbar.width - topbarBox.width)).toBeLessThan(1);
 }
 await page.goto('/community-profile?uid=patient_a&tab=saved');await expect(page.locator('.rail nav a.active')).toHaveCount(1);
 await page.goto('/personalisation');await page.getByLabel('Add another topic',{exact:true}).fill('constructor');await page.getByRole('button',{name:'Add topic',exact:true}).click();await page.getByLabel('Preference for constructor',{exact:true}).selectOption('follow');
 await page.getByRole('button',{name:'Save preferences',exact:true}).click();await expect(page.locator('#toast')).toContainText('Preferences saved');await page.reload();await expect(page.getByLabel('Preference for constructor',{exact:true})).toHaveValue('follow');
 await page.getByRole('button',{name:'Reset choices',exact:true}).click();await page.getByRole('button',{name:'Save preferences',exact:true}).click();await expect(page.locator('#toast')).toContainText('Preferences saved');
 await page.setViewportSize({width:390,height:844});await page.goto('/community');const toggle=page.getByRole('button',{name:'Toggle navigation'});await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','true');await page.keyboard.press('Escape');await expect(toggle).toHaveAttribute('aria-expanded','false');expect(errors).toEqual([]);
 await context.close();await api.dispose();
});
test('post menus, replies, pinning, sharing and reporting persist through real APIs',async({browser})=>{
 const a=await session('patient_a'),b=await session('patient_b');const title='Community review '+Date.now();
 const {post_id:id}=await ok(a,'community.php',{action:'create_post',type:'question',title,content:'A disposable conversation for full feature verification.',tags:'#Sleep'});
 const context=await browserSession(browser,a),page=await context.newPage();
 try{
  await page.goto('/single-post?id='+id);const card=page.locator('#post-'+id);await card.locator('summary').click();await card.getByRole('button',{name:'Pin to profile',exact:true}).click();await card.locator('summary').click();await expect(card.getByRole('button',{name:'Unpin from profile',exact:true})).toBeVisible();await card.getByRole('button',{name:'Unpin from profile',exact:true}).click();
  await card.locator('summary').click();await card.getByRole('button',{name:'Edit post',exact:true}).click();await page.getByLabel('A short title',{exact:true}).fill(title+' edited');await page.getByRole('button',{name:'Save changes',exact:true}).click();await expect(card).toContainText(title+' edited');
  await card.getByRole('button',{name:'0 replies',exact:true}).click();await card.getByLabel('Add to the conversation',{exact:true}).fill('Disposable reply');await card.getByRole('button',{name:'Post reply',exact:true}).click();await expect(card.locator('.comment-text')).toHaveText('Disposable reply');
  await card.locator('.comment-actions').getByRole('button',{name:'Edit',exact:true}).click();await page.getByLabel('Reply',{exact:true}).fill('Updated disposable reply');await page.getByRole('button',{name:'Save reply',exact:true}).click();await expect(card.locator('.comment-text')).toHaveText('Updated disposable reply');
  await card.locator('.comment-actions').getByRole('button',{name:'Delete',exact:true}).click();await page.getByRole('button',{name:'Confirm',exact:true}).click();await expect(card.getByRole('button',{name:'0 replies',exact:true})).toBeVisible();
  await card.getByRole('button',{name:'Like this post'}).click();await expect(card.getByRole('button',{name:'Like this post'})).toHaveAttribute('aria-pressed','true');await card.getByRole('button',{name:'Share',exact:true}).click();await page.getByLabel('Add your thoughts (optional)',{exact:true}).fill('Shared feature verification');await page.getByRole('button',{name:'Share to your profile',exact:true}).click();await expect(page.locator('#toast')).toContainText('Shared to your profile');
  await ok(b,'community.php',{action:'report_post',postId:id,reason:'Disposable verification report'});
  const shareFeed=await(await a.get('/api/community.php?action=get_feed&profileUid=patient_a&filter=shared&sort=recent')).json();const shared=shareFeed.posts.find(p=>Number(p.original_post_id)===id);expect(shared).toBeTruthy();await ok(a,'community.php',{action:'delete_post',postId:shared.id});
 }finally{await ok(a,'community.php',{action:'delete_post',postId:id});await context.close();await a.dispose();await b.dispose();}
});
test('pending requests, ignore removal, message blocks and ownership are server enforced',async({browser})=>{
 const a=await session('doctor_pending'),b=await session('patient_a'),outsider=await session('patient_b');
 const {user:sender}=await ok(a,'auth.php',{action:'register',role:'patient',name:'Disposable request sender',email:'request-'+Date.now()+'@example.test',password:'Test-only-pass-2026!'});
 expect((await write(a,'messages.php',{action:'initiate',target_uid:'patient_a'})).status()).toBe(403);
 await ok(a,'community.php',{action:'enable_community',accept_policy:'1'});
 await ok(b,'community.php',{action:'update_privacy',key:'message_permission',value:'everyone'});
 const {conversation_id:id}=await ok(a,'messages.php',{action:'initiate',target_uid:'patient_a'});
 expect((await write(b,'messages.php',{action:'send_message',convo_id:id,text:'Recipient bypass'})).status()).toBe(403);
 const context=await browserSession(browser,a),page=await context.newPage();await page.goto('/messages?chat='+id);
 for(const note of ['Request message 1','Request message 2','Request message 3']){
  await expect(page.getByLabel('Your message',{exact:true})).toBeEnabled();
  await page.getByLabel('Your message',{exact:true}).fill(note);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('.msg-body-text', {hasText: note})).toBeVisible();
 }
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 await expect(page.getByLabel('Your message',{exact:true})).toBeDisabled();
 expect((await write(a,'messages.php',{action:'send_message',convo_id:id,text:'Blocked fourth request'})).status()).toBe(403);
 expect((await outsider.get('/api/messages.php?action=get_messages&convo_id='+id)).status()).toBe(404);
 await ok(b,'messages.php',{action:'respond_request',convo_id:id,status:'ignored'});
 const ignored=await(await b.get('/api/messages.php?action=get_blocked_users')).json();const block=ignored.data.ignored.find(p=>p.uid===sender.uid);expect(block).toBeTruthy();
 expect((await a.get('/api/messages.php?action=get_messages&convo_id='+id)).status()).toBe(403);
 expect((await write(outsider,'messages.php',{action:'unblock_user',block_id:block.block_id})).status()).toBe(404);
 const recipientContext=await browserSession(browser,b),recipientPage=await recipientContext.newPage();await recipientPage.goto('/settings');await recipientPage.locator('.settings-row').filter({hasText:sender.name}).getByRole('button',{name:'Remove',exact:true}).click();await expect(recipientPage.locator('.settings-row').filter({hasText:sender.name})).toHaveCount(0);await recipientContext.close();
 await ok(b,'messages.php',{action:'respond_request',convo_id:id,status:'accepted'});await ok(b,'messages.php',{action:'send_message',convo_id:id,text:'Accepted response'});
 await ok(b,'messages.php',{action:'block_user',blocked_uid:sender.uid,type:'block'});
 const hidden=await(await a.get('/api/messages.php?action=get_conversations')).json();expect(hidden.data.some(c=>Number(c.id)===id)).toBe(false);
 expect((await a.get('/api/messages.php?action=get_messages&convo_id='+id)).status()).toBe(403);
 const blocks=await(await b.get('/api/messages.php?action=get_blocked_users')).json();await ok(b,'messages.php',{action:'unblock_user',block_id:blocks.data.blocked.find(p=>p.uid===sender.uid).block_id});
 await context.close();for(const api of[a,b,outsider])await api.dispose();
});
test('locked replies cannot be read, liked or used as hidden reply parents',async()=>{
 const locked=await session('patient_private'),other=await session('patient_b');
 await ok(locked,'community.php',{action:'update_privacy',key:'comment_visibility',value:'everyone'});
 const content='Locked reply fixture '+Date.now();await ok(locked,'community.php',{action:'comment',postId:1,content});
 const own=await(await locked.get('/api/community.php?action=get_comments&postId=1')).json();const comment=own.find(c=>c.content===content);expect(comment).toBeTruthy();
 try{
  const publicReplies=await(await other.get('/api/community.php?action=get_comments&postId=1')).json();expect(publicReplies.some(c=>c.id===comment.id)).toBe(false);
  expect((await write(other,'community.php',{action:'like_comment',commentId:comment.id})).status()).toBe(404);
  expect((await write(other,'community.php',{action:'comment',postId:1,parentId:comment.id,content:'Hidden-parent bypass'})).status()).toBe(422);
 }finally{await ok(locked,'community.php',{action:'delete_comment',commentId:comment.id});await ok(locked,'community.php',{action:'update_privacy',key:'comment_visibility',value:'no_one'});await locked.dispose();await other.dispose();}
});
test('preference limits fail explicitly instead of silently losing choices',async()=>{
 const a=await session('patient_a');const response=await write(a,'community.php',{action:'update_interests',interests:JSON.stringify(Array.from({length:31},(_,i)=>'topic'+i)),blocked_interests:'[]',learn_activity:false});expect(response.status()).toBe(422);await a.dispose();
});
test('profile changes validate before saving and retain current privacy',async()=>{
 const a=await session('patient_a');const original=(await(await a.get('/api/community.php?action=get_profile')).json()).profile;
 try{
  const bad=await write(a,'community.php',{action:'update_profile',name:'Should not save',bio:'Invalid profile',social_links:JSON.stringify({Website:'http://example.test'})});expect(bad.status()).toBe(422);
  expect((await(await a.get('/api/check_session.php')).json()).user.name).toBe(original.name);
  await ok(a,'community.php',{action:'update_privacy',key:'bio',value:'followers'});
  await ok(a,'community.php',{action:'update_profile',name:'Atomic profile fixture',bio:'Saved together',social_links:'{}'});
  const profile=(await(await a.get('/api/community.php?action=get_profile')).json()).profile;expect(profile.name).toBe('Atomic profile fixture');expect(profile.bio).toBe('Saved together');expect(profile.privacy_settings.bio).toBe('followers');
 }finally{
  await ok(a,'community.php',{action:'update_profile',name:original.name,bio:original.bio||'',education:original.education||'',location:original.location||'',profession:original.profession||'',languages:original.languages||'',social_links:original.social_links||'{}',privacy_settings:JSON.stringify(original.privacy_settings||{})});await a.dispose();
 }
});
test('photos, anonymous posts, reports and notifications work through the browser',async({browser})=>{
 const a=await session('patient_a'),b=await session('patient_b');const context=await browserSession(browser,a),page=await context.newPage();const title='Anonymous photo review '+Date.now();let id;
 const photo={name:'review.png',mimeType:'image/png',buffer:await page.screenshot({clip:{x:0,y:0,width:1,height:1}})};
 try{
  await page.goto('/community');await page.getByRole('button',{name:'Create post',exact:true}).click();await page.getByLabel('A short title',{exact:true}).fill(title);await page.getByLabel('Your question or experience',{exact:true}).fill('A disposable anonymous photo conversation.');await page.getByLabel('Post anonymously',{exact:true}).check();await page.getByLabel('Add photos (up to 4, 8 MB each)',{exact:true}).setInputFiles(photo);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/community.php')&&r.request().method()==='POST');await page.getByRole('button',{name:'Publish post',exact:true}).click();const result=await(await response).json();expect(result.status,JSON.stringify(result)).toBe('success');id=result.post_id;
  const card=page.locator('#post-'+id);await expect(card).toContainText('Anonymous member');await card.getByRole('button',{name:'Open photo 1'}).click();await expect(page.locator('dialog .full-photo')).toBeVisible();await expect.poll(()=>page.locator('dialog .full-photo').evaluate(img=>img.naturalWidth)).toBe(1);await page.getByRole('button',{name:'Close dialog'}).click();
  const {post}=await(await b.get('/api/community.php?action=get_single_post&postId='+id)).json();expect(post.author_id).toBeNull();const file='/api/file.php?path='+encodeURIComponent(post.images[0]);expect((await b.get(file)).status()).toBe(200);
  await ok(b,'community.php',{action:'comment',postId:id,content:'Notification feature verification'});
  await page.getByRole('button',{name:'Notifications',exact:true}).click();await expect(page.locator('dialog')).toContainText('Daniel Lim');await page.getByRole('button',{name:'Mark all as read',exact:true}).click();await expect(page.locator('#notifications-button .badge-dot')).toHaveCount(0);await page.locator('dialog').getByRole('button',{name:/Daniel Lim.*replied/}).first().click();await expect(page).toHaveURL(new RegExp('single-post\\?id='+id));await expect(page.locator('.comment-text')).toContainText('Notification feature verification');
  const other=await browserSession(browser,b),otherPage=await other.newPage();await otherPage.goto('/single-post?id='+id);await otherPage.locator('.post-menu summary').click();await otherPage.getByRole('button',{name:'Report post',exact:true}).click();await otherPage.getByLabel('Tell the moderation team what is wrong',{exact:true}).fill('Disposable photo-report verification');await otherPage.getByRole('button',{name:'Submit report',exact:true}).click();await expect(otherPage.locator('#toast')).toContainText('Report sent');await other.close();
  await ok(a,'community.php',{action:'update_privacy',key:'post_visibility',value:'no_one'});expect((await b.get(file)).status()).toBe(404);
 }finally{await ok(a,'community.php',{action:'update_privacy',key:'post_visibility',value:'everyone'});if(id)await ok(a,'community.php',{action:'delete_post',postId:id});await context.close();await a.dispose();await b.dispose();}
});
test('reading recommendations are opt-in and count one qualifying read per day',async({browser})=>{
 const a=await session('patient_a'),doctor=await session('doctor_a');const {post_id:id}=await ok(doctor,'community.php',{action:'create_post',type:'article',title:'Reading activity review '+Date.now(),content:'Disposable reading preference verification.',tags:'#Sleep'});
 const context=await browserSession(browser,a),page=await context.newPage();
 const views=async()=>Number((await(await doctor.get('/api/insights_api.php?action=get_insights')).json()).data.total_views);
 try{
  const baseline=await views();await ok(a,'community.php',{action:'log_dwell',postId:id,duration:5});expect(await views()).toBe(baseline);
  await page.goto('/personalisation');const learning=page.getByLabel('Use my reading activity to improve recommendations',{exact:true});await learning.check();await page.getByRole('button',{name:'Save preferences',exact:true}).click();await expect(page.locator('#toast')).toContainText('Preferences saved');await page.reload();await expect(learning).toBeChecked();
  await ok(a,'community.php',{action:'log_dwell',postId:id,duration:4});expect(await views()).toBe(baseline);await ok(a,'community.php',{action:'log_dwell',postId:id,duration:5});expect(await views()).toBe(baseline+1);await ok(a,'community.php',{action:'log_dwell',postId:id,duration:8});expect(await views()).toBe(baseline+1);
  await learning.uncheck();await page.getByRole('button',{name:'Save preferences',exact:true}).click();await expect(page.locator('#toast')).toContainText('Preferences saved');await ok(a,'community.php',{action:'log_dwell',postId:id,duration:5});expect(await views()).toBe(baseline+1);
 }finally{await ok(a,'community.php',{action:'update_interests',interests:'[]',blocked_interests:'[]',learn_activity:false});await ok(doctor,'community.php',{action:'delete_post',postId:id});await context.close();await a.dispose();await doctor.dispose();}
});
test('Quora/Reddit hybrid feed: unanswered doctor routing, top doctor answer preview and reply ranking',async({browser})=>{
 const patientA=await session('patient_a'),patientB=await session('patient_b'),doctor=await session('doctor_a');
 const title='Hybrid algorithm question '+Date.now();
 const {post_id:id}=await ok(patientA,'community.php',{action:'create_post',type:'question',title,content:'What are the most reliable ways to manage chronic sleep disruption without daytime drowsiness?',tags:'#Sleep'});
 const docContext=await browserSession(browser,doctor),docPage=await docContext.newPage();
 const patContext=await browserSession(browser,patientA),patPage=await patContext.newPage();
 try{
  // 1. Verified doctor sees unanswered question boost & routing reason in For You feed
  await docPage.goto('/community');
  const docCard=docPage.locator('#post-'+id);
  await expect(docCard).toBeVisible();
  await expect(docCard.locator('.feed-reason')).toHaveCount(0);
  await docCard.locator('summary[aria-label="Post options"]').click();
  await docCard.getByRole('button',{name:"Why you're seeing this post",exact:true}).click();
  await expect(docPage.locator('dialog[open]')).toContainText('Unanswered question');
  await docPage.locator('dialog[open] button[aria-label="Close dialog"]').click();
  // 2. Patient B posts an earlier regular comment, then Patient A posts another comment and Doctor likes it, then Doctor posts a Verified Doctor Answer
  await ok(patientB,'community.php',{action:'comment',postId:id,content:'Regular earlier comment',type:'comment'});
  await ok(patientA,'community.php',{action:'comment',postId:id,content:'Helpful liked community comment',type:'comment'});
  const commentsBefore=await(await doctor.get('/api/community.php?action=get_comments&postId='+id)).json();
  const likedComment=commentsBefore.find(c=>c.content==='Helpful liked community comment');
  await ok(doctor,'community.php',{action:'like_comment',commentId:likedComment.id});
  await ok(doctor,'community.php',{action:'comment',postId:id,content:'Clinical sleep hygiene and consistent wake times are first-line therapy.',type:'answer'});
  // 3. Feed automatically displays a preview of the top Verified Doctor's Answer on the question card
  await patPage.goto('/community');
  const patCard=patPage.locator('#post-'+id);
  await expect(patCard.locator('.doctor-answer-preview')).toBeVisible();
  await expect(patCard.locator('.doctor-answer-preview')).toContainText('Verified doctor · Answer');
  await expect(patCard.locator('.doctor-answer-body')).toContainText('Clinical sleep hygiene and consistent wake times');
  // 4. Replies are ranked: Verified Doctor Answer first, then most-liked comment, then earlier unliked comment
  await patCard.getByRole('button',{name:'3 replies',exact:true}).click();
  await expect(patCard.locator('.comment-text')).toHaveCount(3);
  const texts=await patCard.locator('.comment-text').allTextContents();
  expect(texts[0]).toContain('Clinical sleep hygiene');
  expect(texts[1]).toContain('Helpful liked community comment');
  expect(texts[2]).toContain('Regular earlier comment');
  // 5. Creator Dashboard Insights: interactive line/bar charts, range tabs, donut chart, and audience reach
  await docPage.goto('/insights');
  await expect(docPage.getByRole('heading',{name:'Performance over time',exact:true})).toBeVisible();
  await expect(docPage.locator('.insights-main-svg.is-animated')).toBeVisible();
  await expect(docPage.locator('.chart-line-path')).toBeVisible();
  await docPage.getByRole('button',{name:'Bar chart',exact:true}).click();
  await expect(docPage.locator('.chart-bar-rect').first()).toBeVisible();
  await docPage.getByRole('button',{name:'Last 28 days',exact:true}).click();
  await expect(docPage.locator('#insights-window-label')).toContainText('28 days');
  await expect(docPage.getByRole('heading',{name:'How people interact',exact:true})).toBeVisible();
  await expect(docPage.getByRole('heading',{name:'Audience and topic reach',exact:true})).toBeVisible();
  // 6. Logo click takes user back to dashboard & Load more button is replaced by endless scroll sentinel
  await expect(patPage.getByRole('button',{name:'Load more discussions'})).toHaveCount(0);
  await expect(patPage.locator('.feed-sentinel')).toHaveCount(1);
  await patPage.locator('.rail a.brand').click();
  await expect(patPage).toHaveURL(/patient-dashboard/);
 }finally{
  await ok(patientA,'community.php',{action:'delete_post',postId:id});
  await docContext.close();await patContext.close();await patientA.dispose();await patientB.dispose();await doctor.dispose();
 }
});
