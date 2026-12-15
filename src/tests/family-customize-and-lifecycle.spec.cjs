const { test, expect } = require('./fixtures.cjs');
const { execFileSync } = require('child_process');

const REPO_WSL_DIR = '/mnt/c/Users/User/Desktop/Projects/MEDeLIFE';

function runTestDbPhp(phpCode) {
  return execFileSync('wsl', [
    'bash',
    '-lc',
    `cd ${REPO_WSL_DIR} && php`
  ], {
    input: `<?php require 'tests/environment.php'; require 'api/db_connect.php'; ${phpCode}`,
    encoding: 'utf8'
  }).trim();
}

async function loginWithEmail(browser, email, password = 'Test-only-pass-2026!') {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const loginRes = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'login', email, password }
  });
  return { context, page, loginRes };
}

async function registerVerifiedUser(browser, { role = 'patient', name, email, phone = '0123456789' }) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: {
      action: 'register',
      role,
      name,
      email,
      password: 'Test-only-pass-2026!',
      phone
    }
  });
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.status).toBe('success');
  const uid = data.user.uid;
  runTestDbPhp(
    `require_once 'api/crypto.php'; $mac = policy_verified_mac(${JSON.stringify(uid)}, ${JSON.stringify(role)}, 1); db_query("UPDATE users SET is_verified=1, verified_mac=?, community_enabled=1, community_policy_accepted_at=NOW() WHERE uid=?", [$mac, ${JSON.stringify(uid)}]);`
  );
  return { context, page, uid, email, name };
}

async function getCsrf(page) {
  const res = await page.request.get('/api/csrf.php');
  const data = await res.json();
  return data.csrf_token;
}

async function openFamilyTab(page) {
  await page.goto('/patient-dashboard');
  await page.waitForFunction(() => !!window.dashboardReady);
  await page.evaluate(() => window.dashboardReady);
  await page.locator('.sidebar .nav-item', { hasText: 'Family' }).click();
  await expect(page.locator('#familyTab')).toBeVisible();
}

test('Family permissions: customize before accept, edit after accept, and request/approve more access', async ({ browser }) => {
  const suffix = Date.now();
  const caregiver = await registerVerifiedUser(browser, {
    name: `Caregiver Cust ${suffix}`,
    email: `caregiver_cust_${suffix}@example.test`
  });
  const member = await registerVerifiedUser(browser, {
    name: `Member Cust ${suffix}`,
    email: `member_cust_${suffix}@example.test`
  });

  try {
    // 1. Caregiver sends family request asking for History + Appointment
    const cgCsrf = await getCsrf(caregiver.page);
    const reqRes = await caregiver.page.request.post('/api/family.php', {
      headers: { 'X-CSRF-Token': cgCsrf },
      form: {
        action: 'send_request',
        member_uid: member.uid,
        relationship: 'Sibling',
        perm_history: '1',
        perm_appointment: '1',
        perm_upload_report: '0',
        perm_angel_protocol: '0',
        perm_view_log: '0'
      }
    });
    expect(reqRes.status()).toBe(200);
    expect((await reqRes.json()).status).toBe('success');

    // 2. Member opens Family tab -> Pending Requests, customizes checkboxes BEFORE approving (uncheck Appointment, check Upload Report)
    await openFamilyTab(member.page);
    await member.page.locator('.family-sub-item[data-family-tab="pending"]').click();
    const incomingCard = member.page.locator('#familyPendingList .angel-item', { hasText: caregiver.name });
    await expect(incomingCard).toBeVisible();

    const apptCb = incomingCard.locator('.family-incoming-perm-cb[data-perm-key="perm_appointment"]');
    const uploadCb = incomingCard.locator('.family-incoming-perm-cb[data-perm-key="perm_upload_report"]');
    await expect(apptCb).toBeChecked();
    await expect(uploadCb).not.toBeChecked();

    await apptCb.uncheck();
    await uploadCb.check();
    await incomingCard.getByRole('button', { name: 'Approve', exact: true }).click();

    // Switch to Managing My Account -> Watcher card appears with History + Upload Report, NOT Appointments
    await member.page.locator('.family-sub-item[data-family-tab="watchers"]').click();
    const watcherCard = member.page.locator('#familyWatchersList .angel-item', { hasText: caregiver.name });
    await expect(watcherCard).toBeVisible();
    await expect(watcherCard).toContainText('History');
    await expect(watcherCard).toContainText('Upload Report');
    await expect(watcherCard).not.toContainText('Appointment');

    // Verify backend enforcement for caregiver
    const apptBlocked = await caregiver.page.request.get(`/api/appointments.php?patient_id=${encodeURIComponent(member.uid)}`);
    expect(apptBlocked.status()).toBe(403);
    const histAllowed = await caregiver.page.request.get(`/api/reports.php?patient_id=${encodeURIComponent(member.uid)}`);
    expect(histAllowed.status()).toBe(200);

    // 3. Member edits permissions AFTER accepting (removes Upload Report, grants Appointments)
    await watcherCard.locator('.family-edit-access-btn').click();
    await expect(member.page.locator('#dashboardModal')).toHaveClass(/active/);
    await member.page.locator('label[for="edit_watch_perm_upload_report"]').click();
    await member.page.locator('label[for="edit_watch_perm_appointment"]').click();
    await member.page.locator('#btnSaveWatcherPerms').click();
    await expect(member.page.locator('#dashboardModal')).not.toHaveClass(/active/);

    await expect(watcherCard).toContainText('Appointment');
    await expect(watcherCard).not.toContainText('Upload Report');

    const apptNowAllowed = await caregiver.page.request.get(`/api/appointments.php?patient_id=${encodeURIComponent(member.uid)}`);
    expect(apptNowAllowed.status()).toBe(200);
    const uploadBlocked = await caregiver.page.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': cgCsrf },
      form: { action: 'upload', patientId: member.uid, docCategory: 'Report' }
    });
    expect(uploadBlocked.status()).toBe(403);

    // 4. Caregiver requests MORE access (View Log + Angel Protocol)
    await openFamilyTab(caregiver.page);
    const managingCard = caregiver.page.locator('#familyManagingList .angel-item', { hasText: member.name });
    await expect(managingCard).toBeVisible();
    await managingCard.locator('.family-more-access-btn').click();
    await expect(caregiver.page.locator('#dashboardModal')).toHaveClass(/active/);

    await caregiver.page.locator('label[for="req_more_perm_view_log"]').click();
    await caregiver.page.locator('label[for="req_more_perm_angel_protocol"]').click();
    await caregiver.page.locator('#btnSubmitMoreAccess').click();
    await expect(caregiver.page.locator('#dashboardModal')).not.toHaveClass(/active/);
    await expect(managingCard).toContainText('Access Requested');

    // 5. Member customizes upgrade request in Pending Requests (allows View Log, unchecks Angel Protocol)
    await member.page.reload();
    await openFamilyTab(member.page);
    await member.page.locator('.family-sub-item[data-family-tab="pending"]').click();
    const upgradeCard = member.page.locator('#familyPendingList .angel-item', { hasText: caregiver.name });
    await expect(upgradeCard).toBeVisible();
    await expect(upgradeCard).toContainText('Requested additional access');

    const angelUpgradeCb = upgradeCard.locator('.family-upgrade-perm-cb[data-perm-key="perm_angel_protocol"]');
    await expect(angelUpgradeCb).toBeChecked();
    await angelUpgradeCb.uncheck();
    await upgradeCard.getByRole('button', { name: 'Approve Update', exact: true }).click();

    await member.page.locator('.family-sub-item[data-family-tab="watchers"]').click();
    await expect(watcherCard).toContainText('View Log');
    await expect(watcherCard).not.toContainText('Angel Protocol');

    const logAllowed = await caregiver.page.request.get(`/api/clinical_logs.php?patient_uid=${encodeURIComponent(member.uid)}`);
    expect(logAllowed.status()).toBe(200);
    const angelBlocked = await caregiver.page.request.get(`/api/angel.php?action=get_lists&family_member_uid=${encodeURIComponent(member.uid)}`);
    expect(angelBlocked.status()).toBe(403);
  } finally {
    await caregiver.context.close();
    await member.context.close();
    runTestDbPhp(`db_query("DELETE FROM family_connections WHERE guardian_uid IN (?,?) OR member_uid IN (?,?)", [${JSON.stringify(caregiver.uid)}, ${JSON.stringify(member.uid)}, ${JSON.stringify(caregiver.uid)}, ${JSON.stringify(member.uid)}]); db_query("DELETE FROM users WHERE uid IN (?,?)", [${JSON.stringify(caregiver.uid)}, ${JSON.stringify(member.uid)}]);`);
  }
});

test('Account Danger Zone: Sleep (3/7/15/30d) hides everywhere & wakes automatically', async ({ browser }) => {
  const suffix = Date.now();
  const doc = await registerVerifiedUser(browser, {
    role: 'doctor',
    name: `Dr Sleepy ${suffix}`,
    email: `dr_sleepy_${suffix}@example.test`
  });
  const observer = await registerVerifiedUser(browser, {
    role: 'patient',
    name: `Observer Pat ${suffix}`,
    email: `observer_sleep_${suffix}@example.test`
  });

  try {
    // Confirm doctor is visible in directory and community search before sleep
    let dirRes = await observer.page.request.get('/api/users.php?action=get_doctors');
    expect((await dirRes.json()).some(d => d.uid === doc.uid)).toBe(true);
    let commSearch = await observer.page.request.get(`/api/community.php?action=search&q=${encodeURIComponent(doc.name)}`);
    expect((await commSearch.json()).users.some(u => u.uid === doc.uid)).toBe(true);

    // Go to profile.html -> Account tab -> Danger Zone -> Sleep 7 days
    await doc.page.goto('/profile.html');
    await doc.page.locator('.p-nav-item', { hasText: 'Account' }).click();
    if (!(await doc.page.locator('#accDangerZoneContent').evaluate(el => el.classList.contains('expanded')))) {
      await doc.page.locator('.collapsible-header', { hasText: 'Danger Zone' }).click();
    }
    const sleepSelect = doc.page.locator('#sleepDaysSelect');
    await expect(sleepSelect).toBeVisible();
    await sleepSelect.selectOption('7');
    await doc.page.locator('#btnOpenSleepModal').click();
    await expect(doc.page.locator('#dangerZoneModal')).toBeVisible();
    await doc.page.locator('#confirmSleepAccountBtn').click();

    await doc.page.waitForURL(/login/, { timeout: 10000 });

    // Logging in while sleeping is blocked (403)
    const blockedLogin = await loginWithEmail(browser, doc.email);
    expect(blockedLogin.loginRes.status()).toBe(403);
    await blockedLogin.context.close();

    // Completely invisible in directory and community search
    dirRes = await observer.page.request.get('/api/users.php?action=get_doctors');
    expect((await dirRes.json()).some(d => d.uid === doc.uid)).toBe(false);
    commSearch = await observer.page.request.get(`/api/community.php?action=search&q=${encodeURIComponent(doc.name)}`);
    expect((await commSearch.json()).users.some(u => u.uid === doc.uid)).toBe(false);

    // Simulate sleep duration expiring -> account wakes up automatically
    runTestDbPhp(
      `db_query("UPDATE users SET sleep_until = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE uid=?", [${JSON.stringify(doc.uid)}]);`
    );

    const wokenLogin = await loginWithEmail(browser, doc.email);
    expect(wokenLogin.loginRes.status()).toBe(200);
    await wokenLogin.context.close();

    dirRes = await observer.page.request.get('/api/users.php?action=get_doctors');
    expect((await dirRes.json()).some(d => d.uid === doc.uid)).toBe(true);
  } finally {
    await doc.context.close();
    await observer.context.close();
    runTestDbPhp(`db_query("DELETE FROM users WHERE uid IN (?,?)", [${JSON.stringify(doc.uid)}, ${JSON.stringify(observer.uid)}]);`);
  }
});

test('Account Danger Zone: Delete 14-day deactivation, reactivation on login, and 6-year clinical retention', async ({ browser }) => {
  const suffix = Date.now();
  const pat = await registerVerifiedUser(browser, {
    role: 'patient',
    name: `Delete Lifecycle ${suffix}`,
    email: `delete_life_${suffix}@example.test`
  });
  const observer = await registerVerifiedUser(browser, {
    role: 'patient',
    name: `Observer Del ${suffix}`,
    email: `observer_del_${suffix}@example.test`
  });

  try {
    // Seed 1 clinical report + 1 community post for pat
    const patCsrf = await getCsrf(pat.page);
    const postRes = await pat.page.request.post('/api/community.php', {
      headers: { 'X-CSRF-Token': patCsrf },
      form: {
        action: 'create_post',
        type: 'question',
        title: `Lifecycle Check Question ${suffix}`,
        content: 'Testing 14-day deletion and 6-year medical document retention.',
        tags: '#GeneralHealth'
      }
    });
    expect(postRes.status()).toBe(200);

    runTestDbPhp(
      `db_query("INSERT INTO reports (patient_id, report_type, doc_category, file_path, uploaded_by, content) VALUES (?, 'lab', 'Annual Blood Panel', 'blood.pdf', 'patient', 'Annual check')", [${JSON.stringify(pat.uid)}]);`
    );

    // Open profile.html -> Account tab -> Danger Zone -> Delete Account
    await pat.page.goto('/profile.html');
    await pat.page.locator('.p-nav-item', { hasText: 'Account' }).click();
    if (!(await pat.page.locator('#accDangerZoneContent').evaluate(el => el.classList.contains('expanded')))) {
      await pat.page.locator('.collapsible-header', { hasText: 'Danger Zone' }).click();
    }
    const delOpenBtn = pat.page.locator('#btnOpenDeleteAccountModal');
    await expect(delOpenBtn).toBeVisible();
    await delOpenBtn.click();
    await expect(pat.page.locator('#dangerZoneModal')).toBeVisible();

    // Validation check: wrong confirmation word fails client-side without leaving page
    await pat.page.locator('#deleteAccPassword').fill('Test-only-pass-2026!');
    await pat.page.locator('#deleteAccConfirmText').fill('REMOVE');
    await pat.page.locator('#confirmDeleteAccountBtn').click();
    await expect(pat.page.locator('#dangerModalError')).toBeVisible();

    // Correct confirmation ('Delete') triggers 14-day deactivation
    await pat.page.locator('#deleteAccConfirmText').fill('Delete');
    await pat.page.locator('#confirmDeleteAccountBtn').click();
    await pat.page.waitForURL(/login/, { timeout: 10000 });

    // User is hidden while in 14-day deactivation (family search + community search)
    const searchDuring14d = await observer.page.request.get(`/api/family.php?action=search_email&email=${encodeURIComponent(pat.email)}`);
    expect(searchDuring14d.status()).toBe(404);
    const commSearch14d = await observer.page.request.get(`/api/community.php?action=search&q=${encodeURIComponent(pat.name)}`);
    expect((await commSearch14d.json()).users.some(u => u.uid === pat.uid)).toBe(false);

    // Logging in before 14 days elapse cancels deletion & reactivates the account
    const reactivateSession = await loginWithEmail(browser, pat.email);
    expect(reactivateSession.loginRes.status()).toBe(200);
    const reactivateJson = await reactivateSession.loginRes.json();
    expect(reactivateJson.reactivated_from_deletion).toBe(true);

    // User is visible again after reactivation
    const searchReactivated = await observer.page.request.get(`/api/family.php?action=search_email&email=${encodeURIComponent(pat.email)}`);
    expect(searchReactivated.status()).toBe(200);
    expect((await searchReactivated.json()).member.uid).toBe(pat.uid);

    // Delete again, then simulate 14 days passing -> permanent deletion with 6-year clinical data retention
    const csrf2 = await getCsrf(reactivateSession.page);
    const del2 = await reactivateSession.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': csrf2 },
      form: { action: 'delete_account', password: 'Test-only-pass-2026!', confirm_text: 'Delete' }
    });
    expect(del2.status()).toBe(200);
    const del2Json = await del2.json();
    expect(del2Json.status).toBe('success');
    expect(del2Json.deletion_scheduled_for).toBeTruthy();
    expect(del2Json.data_retention_until).toBeTruthy();
    await reactivateSession.context.close();

    // Fast-forward deletion_scheduled_for past NOW()
    runTestDbPhp(
      `db_query("UPDATE users SET deletion_scheduled_for = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE uid=?", [${JSON.stringify(pat.uid)}]);`
    );

    // Trigger finalization via login attempt (returns 401 now that grace period expired)
    const afterExpiry = await loginWithEmail(browser, pat.email);
    expect(afterExpiry.loginRes.status()).toBe(401);
    await afterExpiry.context.close();

    // Verify account is finalized/anonymized, community posts removed, AND medical report preserved for ~6 years
    const summaryJson = runTestDbPhp(`
      $u = row("SELECT deleted_at, email, data_retention_until, TIMESTAMPDIFF(YEAR, NOW(), data_retention_until) AS yrs FROM users WHERE uid=?", [${JSON.stringify(pat.uid)}]);
      $posts = row("SELECT COUNT(*) AS c FROM posts WHERE author_id=?", [${JSON.stringify(pat.uid)}]);
      $reps = row("SELECT COUNT(*) AS c FROM reports WHERE patient_id=?", [${JSON.stringify(pat.uid)}]);
      echo json_encode(['user' => $u, 'posts' => (int)$posts['c'], 'reports' => (int)$reps['c']]);
    `);
    const summary = JSON.parse(summaryJson);
    expect(summary.user.deleted_at).toBeTruthy();
    expect(summary.user.email).toContain('deleted.');
    expect(Number(summary.user.yrs)).toBeGreaterThanOrEqual(5);
    expect(summary.posts).toBe(0);
    expect(summary.reports).toBeGreaterThanOrEqual(1);
  } finally {
    await pat.context.close();
    await observer.context.close();
    runTestDbPhp(`db_query("DELETE FROM reports WHERE patient_id IN (?,?)", [${JSON.stringify(pat.uid)}, ${JSON.stringify(observer.uid)}]); db_query("DELETE FROM users WHERE uid IN (?,?)", [${JSON.stringify(pat.uid)}, ${JSON.stringify(observer.uid)}]);`);
  }
});

test('Community Settings -> Account -> Sleep Mode hides only Community & preserves main Health Dashboard', async ({ browser }) => {
  const suffix = Date.now();
  const pat = await registerVerifiedUser(browser, {
    role: 'patient',
    name: `Comm Sleepy ${suffix}`,
    email: `comm_sleepy_${suffix}@example.test`
  });
  const observer = await registerVerifiedUser(browser, {
    role: 'patient',
    name: `Comm Observer ${suffix}`,
    email: `comm_obs_${suffix}@example.test`
  });

  try {
    // Post a question first
    const csrf = await getCsrf(pat.page);
    const postTitle = `Sleeping Community Post ${suffix}`;
    const qRes = await pat.page.request.post('/api/community.php', {
      headers: { 'X-CSRF-Token': csrf },
      form: {
        action: 'create_post',
        type: 'question',
        title: postTitle,
        content: 'Visible before community sleep, hidden during sleep, visible again after wake up.',
        tags: '#GeneralHealth'
      }
    });
    expect(qRes.status()).toBe(200);

    // Observer sees post in feed & user in community search
    let feedBefore = await observer.page.request.get('/api/community.php?action=get_feed&sort=recent&limit=20');
    expect((await feedBefore.json()).posts.some(p => p.title === postTitle)).toBe(true);

    // Navigate to Community Settings & privacy -> Account -> Sleep Community (3 days)
    await pat.page.goto('/settings');
    const sleepBtn = pat.page.getByRole('button', { name: 'Sleep Community' });
    await expect(sleepBtn).toBeVisible({ timeout: 10000 });
    await sleepBtn.click();

    await expect(pat.page.locator('#community-sleep-days')).toBeVisible();
    await pat.page.locator('#community-sleep-days').selectOption('3');
    await pat.page.getByRole('dialog').getByRole('button', { name: 'Sleep Community' }).click();

    // Redirects to patient-dashboard cleanly; main dashboard still works!
    await pat.page.waitForURL(/patient-dashboard/, { timeout: 10000 });
    await pat.page.waitForFunction(() => !!window.dashboardReady);
    await pat.page.evaluate(() => window.dashboardReady);

    // Visiting /community shows sleeping state
    await pat.page.goto('/community');
    await expect(pat.page.getByText('Your Community profile is sleeping')).toBeVisible({ timeout: 10000 });

    // Observer cannot find user or their posts in Community while sleeping, BUT can find user in Family search (main account stays awake)
    const feedDuring = await observer.page.request.get('/api/community.php?action=get_feed&sort=recent&limit=20');
    expect((await feedDuring.json()).posts.some(p => p.title === postTitle)).toBe(false);
    const commSearchDuring = await observer.page.request.get(`/api/community.php?action=search&q=${encodeURIComponent(pat.name)}`);
    expect((await commSearchDuring.json()).users.some(u => u.uid === pat.uid)).toBe(false);
    const mainSearchDuring = await observer.page.request.get(`/api/family.php?action=search_email&email=${encodeURIComponent(pat.email)}`);
    expect(mainSearchDuring.status()).toBe(200);
    expect((await mainSearchDuring.json()).member.uid).toBe(pat.uid);

    // Expire community_sleep_until -> Community automatically wakes up
    runTestDbPhp(
      `db_query("UPDATE users SET community_sleep_until = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE uid=?", [${JSON.stringify(pat.uid)}]);`
    );

    const feedAfter = await observer.page.request.get('/api/community.php?action=get_feed&sort=recent&limit=20');
    expect((await feedAfter.json()).posts.some(p => p.title === postTitle)).toBe(true);
    await pat.page.goto('/community');
    await expect(pat.page.getByText('Your Community profile is sleeping')).toHaveCount(0);
  } finally {
    await pat.context.close();
    await observer.context.close();
    runTestDbPhp(`db_query("DELETE FROM reports WHERE patient_id IN (?,?)", [${JSON.stringify(pat.uid)}, ${JSON.stringify(observer.uid)}]); db_query("DELETE FROM users WHERE uid IN (?,?)", [${JSON.stringify(pat.uid)}, ${JSON.stringify(observer.uid)}]);`);
  }
});
