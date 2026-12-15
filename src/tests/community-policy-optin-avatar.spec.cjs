const { test, expect, request } = require('./fixtures.cjs');
test.use({ serviceWorkers: 'block' });

async function csrfHeader(context) {
  const res = await context.get('/api/csrf.php');
  const data = await res.json();
  return { 'X-CSRF-Token': data.csrf_token };
}

async function loginApi(name) {
  const context = await request.newContext({ baseURL: 'http://127.0.0.1:8085' });
  const headers = await csrfHeader(context);
  const res = await context.post('/api/auth.php', {
    headers,
    form: { action: 'login', email: name + '@example.test', password: 'Test-only-pass-2026!' }
  });
  expect(res.status(), await res.text()).toBe(200);
  return context;
}

async function postApi(context, endpoint, form) {
  const headers = await csrfHeader(context);
  return context.post('/api/' + endpoint, { headers, form });
}

async function browserWithSession(browser, apiContext) {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:8085', serviceWorkers: 'block' });
  await context.addCookies((await apiContext.storageState()).cookies);
  await context.route(/^https:\/\/(?:fonts\.|cdnjs\.)/, r => r.abort());
  return context;
}

test('privacy-policy covers MMC confidentiality without community references and community-policy loads cleanly', async ({ page }) => {
  await page.route(/^https:\/\/(?:fonts\.|cdnjs\.)/, r => r.abort());
  await page.goto('/privacy-policy');
  const mainText = await page.locator('main').innerText();
  expect(mainText).toMatch(/Confidentiality/i);
  expect(mainText).toMatch(/Personal Data Protection Act/i);
  expect(mainText.toLowerCase()).not.toContain('community');

  await page.goto('/community-policy');
  await expect(page.locator('h1')).toContainText(/Community/i);
  const policyText = await page.locator('main').innerText();
  expect(policyText).toMatch(/opt[- ]in/i);
  expect(policyText).toMatch(/delete your Community profile/i);
});

test('new user uses dashboard, is invisible until opt-in, decouples & crops both avatars, and deletes community profile', async ({ browser }) => {
  const ts = Date.now();
  const password = 'Test-only-pass-2026!';
  const userName = 'OptIn Verifier ' + ts;
  const email = 'optin-' + ts + '@example.test';

  const userApi = await request.newContext({ baseURL: 'http://127.0.0.1:8085' });
  const regRes = await postApi(userApi, 'auth.php', {
    action: 'register',
    role: 'patient',
    name: userName,
    email,
    password
  });
  expect(regRes.status(), await regRes.text()).toBe(200);
  const regJson = await regRes.json();
  const uid = regJson.user.uid;
  expect(Number(regJson.user.community_enabled)).toBe(0);

  const memberApi = await loginApi('patient_b');
  const context = await browserWithSession(browser, userApi);
  const page = await context.newPage();

  // 1. Dashboard works smoothly without Community enabled
  await page.goto('/patient-dashboard');
  await expect(page.locator('body')).toContainText(userName);

  // 2. User is completely hidden & blocked from Community APIs before opt-in
  expect((await userApi.get('/api/community.php?action=get_feed&sort=recent')).status()).toBe(403);
  expect((await userApi.get('/api/messages.php?action=get_conversations')).status()).toBe(403);
  expect((await userApi.get('/api/insights_api.php?action=get_insights')).status()).toBe(403);

  const searchBefore = await (await memberApi.get('/api/community.php?action=search&q=' + encodeURIComponent(userName))).json();
  expect(searchBefore.users).toEqual([]);
  expect((await memberApi.get('/api/community.php?action=get_profile&targetUid=' + encodeURIComponent(uid))).status()).toBe(404);

  // 3. Health profile photo crop & save modal
  await page.goto('/profile');
  const samplePng = await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 120 } });
  await page.locator('#healthPhotoTrigger').click();
  await expect(page.locator('.ml-photo-dialog')).toBeVisible();
  await expect(page.locator('.ml-photo-option')).toHaveCount(2);
  await page.locator('.ml-photo-file-input').setInputFiles({ name: 'health.png', mimeType: 'image/png', buffer: samplePng });
  await expect(page.locator('.ml-cropper-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(page.locator('.ml-photo-dialog')).toHaveCount(0);
  await expect(page.locator('#mainProfileImg')).toHaveAttribute('src', /uploads\/avatars\//);
  const healthImgSrc = await page.locator('#mainProfileImg').getAttribute('src');

  // Verify health avatar did NOT sync to community_pic
  const sessionBeforeOptIn = await (await userApi.get('/api/check_session.php')).json();
  expect(sessionBeforeOptIn.user.profile_pic).toMatch(/^uploads\/avatars\//);
  expect(sessionBeforeOptIn.user.community_pic).toBeNull();

  // 4. Community Opt-In gate blocks access until policy box is checked
  await page.goto('/community');
  await expect(page.locator('.optin-card')).toBeVisible();
  await page.locator('#enable-community-btn').click();
  await expect(page.locator('.optin-card .notice.error')).toContainText(/acknowledgement/i);

  await page.locator('#accept-community-policy').check();
  await page.locator('#enable-community-btn').click();
  await expect(page.locator('.hero')).toBeVisible();

  // Now visible in Community search
  const searchAfter = await (await memberApi.get('/api/community.php?action=search&q=' + encodeURIComponent(userName))).json();
  expect(searchAfter.users.some(u => u.uid === uid)).toBe(true);

  // 5. Community profile avatar picker includes "Use health profile image" AND independent crop & save
  await page.goto('/community-profile');
  await page.locator('button[aria-label="Update community profile picture"]').click();
  await expect(page.locator('.ml-photo-option')).toHaveCount(3);
  await page.locator('button[data-action="use-health-photo"]').click();
  await expect(page.locator('.ml-photo-dialog')).toHaveCount(0);
  await expect(page.locator('.profile-avatar-edit img')).toBeVisible();

  const copiedSession = await (await userApi.get('/api/check_session.php')).json();
  expect(copiedSession.user.community_pic).toMatch(/^uploads\/avatars\//);
  expect(copiedSession.user.community_pic).not.toBe(copiedSession.user.profile_pic);

  // Now crop and upload a DIFFERENT Community avatar and verify Health Profile avatar stays unchanged
  await page.locator('button[aria-label="Update community profile picture"]').click();
  await page.locator('.ml-photo-file-input').setInputFiles({ name: 'community.png', mimeType: 'image/png', buffer: samplePng });
  await expect(page.locator('.ml-cropper-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(page.locator('.ml-photo-dialog')).toHaveCount(0);

  const afterCropSession = await (await userApi.get('/api/check_session.php')).json();
  expect(afterCropSession.user.community_pic).not.toBe(copiedSession.user.community_pic);
  expect(afterCropSession.user.profile_pic).toBe(sessionBeforeOptIn.user.profile_pic);

  // Create a disposable post before testing Community deletion
  const postRes = await okPost(userApi, 'community.php', {
    action: 'create_post',
    type: 'question',
    title: 'Opt-in deletion test ' + ts,
    content: 'This post should be deleted when community profile is deleted.',
    tags: '#GeneralHealth'
  });
  const createdPostId = postRes.post_id;

  // 6. Settings -> Delete Community Profile validation & execution
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Delete Community Profile', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Community Profile', exact: true }).click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg).toBeVisible();

  await dlg.getByLabel('Account password', { exact: true }).fill(password);
  await dlg.getByLabel('Type DELETE to confirm', { exact: true }).fill('NOPE');
  await dlg.getByRole('button', { name: 'Delete Community Profile', exact: true }).click();
  await expect(dlg.locator('.notice.error')).toContainText(/DELETE/);

  await dlg.getByLabel('Account password', { exact: true }).fill('Wrong-Password-123!');
  await dlg.getByLabel('Type DELETE to confirm', { exact: true }).fill('DELETE');
  await dlg.getByRole('button', { name: 'Delete Community Profile', exact: true }).click();
  await expect(dlg.locator('.notice.error')).toContainText(/Incorrect password/i);

  await dlg.getByLabel('Account password', { exact: true }).fill(password);
  await dlg.getByRole('button', { name: 'Delete Community Profile', exact: true }).click();
  await page.waitForURL(/patient-dashboard/);

  // 7. Health Dashboard & Health Profile still intact while Community data is completely wiped
  await page.goto('/profile');
  await expect(page.locator('#mainProfileImg')).toHaveAttribute('src', new RegExp(healthImgSrc.split('?')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  expect((await userApi.get('/api/community.php?action=get_feed&sort=recent')).status()).toBe(403);
  const searchFinal = await (await memberApi.get('/api/community.php?action=search&q=' + encodeURIComponent(userName))).json();
  expect(searchFinal.users).toEqual([]);
  expect((await memberApi.get('/api/community.php?action=get_single_post&postId=' + createdPostId)).status()).toBe(404);

  await context.close();
  await userApi.dispose();
  await memberApi.dispose();
});

async function okPost(context, endpoint, form) {
  const res = await postApi(context, endpoint, form);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}
