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

async function postForm(context, endpoint, form, multipart = false) {
  const headers = await csrfHeader(context);
  return context.post('/api/' + endpoint, {
    headers,
    [multipart ? 'multipart' : 'form']: form
  });
}

async function registerPatientApi(name, email) {
  const context = await request.newContext({ baseURL: 'http://127.0.0.1:8085' });
  const res = await postForm(context, 'auth.php', {
    action: 'register',
    role: 'patient',
    name,
    email,
    password: 'Test-only-pass-2026!'
  });
  expect(res.status(), await res.text()).toBe(200);
  const uid = (await res.json()).user.uid;
  return { context, uid, email, name };
}

async function browserWithSession(browser, apiContext) {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:8085', serviceWorkers: 'block' });
  await context.addCookies((await apiContext.storageState()).cookies);
  await context.route(/^https:\/\/(?:fonts\.|cdnjs\.)/, r => r.abort());
  return context;
}

test('verified patients can manage up to 6 family members while unverified stay capped at 3', async ({ browser }) => {
  const ts = Date.now();
  const verifiedPat = await registerPatientApi('Verified Guardian ' + ts, `ver_guard_${ts}@example.test`);
  const unverifiedPat = await registerPatientApi('Unverified Guardian ' + ts, `unver_guard_${ts}@example.test`);
  const strangerApi = await loginApi('patient_b');
  const adminApi = await loginApi('admin_a');

  // Verify verifiedPat through admin verification approval flow
  const docBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  expect((await postForm(verifiedPat.context, 'submit_verification.php', {
    uid: verifiedPat.uid,
    role: 'patient',
    doc_id: { name: 'id.png', mimeType: 'image/png', buffer: docBuf }
  }, true)).status()).toBe(200);
  expect((await postForm(adminApi, 'verify_user_action.php', {
    action: 'approve',
    uid: verifiedPat.uid
  })).status()).toBe(200);

  // Create 7 family candidate patients
  const members = [];
  for (let i = 1; i <= 7; i++) {
    members.push(await registerPatientApi(`FamMember ${i} ${ts}`, `fam_${i}_${ts}@example.test`));
  }

  // Unverified patient is still capped at 3
  const unverOverview = await (await unverifiedPat.context.get('/api/family.php?action=get_overview')).json();
  expect(unverOverview.counts.max_slots).toBe(3);

  // Verified patient gets 6 slots in API and UI
  const verOverview = await (await verifiedPat.context.get('/api/family.php?action=get_overview')).json();
  expect(verOverview.counts.max_slots).toBe(6);

  const browserCtx = await browserWithSession(browser, verifiedPat.context);
  const page = await browserCtx.newPage();
  await page.goto('/patient-dashboard?tab=family');
  await expect(page.locator('#familySlotPill')).toContainText('Managing 0 / 6');

  // Connect 6 members cleanly (slots 1..6 succeed)
  for (let i = 0; i < 6; i++) {
    const reqRes = await postForm(verifiedPat.context, 'family.php', {
      action: 'send_request',
      member_uid: members[i].uid,
      perm_history: '1'
    });
    expect(reqRes.status(), await reqRes.text()).toBe(200);
    const id = (await reqRes.json()).id;
    expect((await postForm(members[i].context, 'family.php', {
      action: 'accept',
      connection_id: id
    })).status()).toBe(200);
  }

  await page.reload();
  await expect(page.locator('#familySlotPill')).toContainText('Managing 6 / 6');
  await expect(page.locator('#familyLimitNotice')).toBeVisible();
  await expect(page.locator('#familyLimitNoticeText')).toContainText('maximum of 6');

  // 7th request fails in both UI & API
  const seventhRes = await postForm(verifiedPat.context, 'family.php', {
    action: 'send_request',
    member_uid: members[6].uid,
    perm_history: '1'
  });
  expect(seventhRes.status()).toBe(422);
  expect(await seventhRes.text()).toContain('maximum of 6');

  await page.locator('#familySearchEmail').fill(members[6].email);
  await page.locator('#btnSearchFamilyEmail').click();
  await expect(page.locator('#familySearchResult')).toContainText('Maximum limit of 6 family member accounts reached');

  await browserCtx.close();
  await verifiedPat.context.dispose();
  await unverifiedPat.context.dispose();
  await strangerApi.dispose();
  await adminApi.dispose();
  for (const m of members) await m.context.dispose();
});

test('searching a family member renders their profile picture while keeping unrelated strangers blocked', async ({ browser }) => {
  const ts = Date.now();
  const searcher = await registerPatientApi('Fam Searcher ' + ts, `fam_searcher_${ts}@example.test`);
  const candidate = await registerPatientApi('Fam Candidate ' + ts, `fam_cand_${ts}@example.test`);
  const stranger = await loginApi('patient_b');

  // Candidate uploads a health profile avatar PNG
  const pngBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  const upRes = await postForm(candidate.context, 'users.php', {
    action: 'update_profile',
    uid: candidate.uid,
    profile_pic: { name: 'avatar.png', mimeType: 'image/png', buffer: pngBuf }
  }, true);
  expect(upRes.status(), await upRes.text()).toBe(200);
  const uploadedPath = (await upRes.json()).profile_pic;
  expect(uploadedPath).toMatch(/^uploads\/avatars\//);

  // Unrelated stranger who never searched still cannot fetch candidate's avatar
  expect((await stranger.get('/api/file.php?path=' + encodeURIComponent(uploadedPath))).status()).toBe(404);

  // Searcher searches candidate in UI and sees the real profile photo load cleanly (naturalWidth > 0)
  const ctx = await browserWithSession(browser, searcher.context);
  const page = await ctx.newPage();
  await page.goto('/patient-dashboard?tab=family');
  await page.locator('#familySearchEmail').fill(candidate.email);
  await page.locator('#btnSearchFamilyEmail').click();

  const candidateImg = page.locator('#familySearchResult img.angel-item-pic');
  await expect(candidateImg).toBeVisible();
  await expect(candidateImg).toHaveAttribute('src', new RegExp('api/file\\.php\\?path=' + encodeURIComponent(uploadedPath).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect.poll(() => candidateImg.evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  await ctx.close();
  await searcher.context.dispose();
  await candidate.context.dispose();
  await stranger.dispose();
});
