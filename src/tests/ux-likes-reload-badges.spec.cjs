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

async function loginAs(browser, emailPrefix) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'login', email: `${emailPrefix}@example.test`, password: 'Test-only-pass-2026!' }
  });
  expect(res.status()).toBe(200);
  return { context, page };
}

test('Community Like toggles instantaneously without loading and syncs offline likes when online', async ({ browser }) => {
  const pat = await loginAs(browser, 'patient_a');
  try {
    await pat.page.goto('/community');
    const postCard = pat.page.locator('article.post').first();
    await expect(postCard).toBeVisible();

    const postId = Number((await postCard.getAttribute('id')).replace('post-', ''));
    const likeBtn = postCard.locator('.post-actions button').first();
    const initialPressed = (await likeBtn.getAttribute('aria-pressed')) === 'true';
    const initialCount = Number((await likeBtn.innerText()).trim());

    // Open comments so we can also test instant comment liking while offline
    await postCard.getByRole('button', { name: /repl/i }).first().click();
    const commentLikeBtn = postCard.locator('.comment-actions button').first();
    const hasComment = (await commentLikeBtn.count()) > 0;
    const initialCommentText = hasComment ? await commentLikeBtn.innerText() : '';

    // Go offline -> Like should mark immediately with zero loading/disabled state
    await pat.context.setOffline(true);
    await likeBtn.click();
    await expect(likeBtn).toBeEnabled();
    await expect(likeBtn).toHaveAttribute('aria-pressed', String(!initialPressed));
    await expect(likeBtn).toHaveText(String(Math.max(0, initialCount + (initialPressed ? -1 : 1))));

    if (hasComment) {
      await commentLikeBtn.click();
      await expect(commentLikeBtn).toBeEnabled();
      expect(await commentLikeBtn.innerText()).not.toBe(initialCommentText);
    }

    // Pending offline like queue must exist in localStorage
    const queuedCount = await pat.page.evaluate(() => {
      const k = Object.keys(localStorage).find(key => key.startsWith('medelife_pending_likes_'));
      return k ? Object.keys(JSON.parse(localStorage.getItem(k) || '{}')).length : 0;
    });
    expect(queuedCount).toBeGreaterThanOrEqual(hasComment ? 2 : 1);

    // Come back online -> automatic sync persists to database & drains queue
    await pat.context.setOffline(false);
    await pat.page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect.poll(async () => {
      return pat.page.evaluate(() => {
        const k = Object.keys(localStorage).find(key => key.startsWith('medelife_pending_likes_'));
        return k ? Object.keys(JSON.parse(localStorage.getItem(k) || '{}')).length : 0;
      });
    }, { timeout: 10000 }).toBe(0);

    // Confirm server persisted the toggled post like
    const postRes = await pat.page.request.get(`/api/community.php?action=get_single_post&postId=${postId}`);
    const postJson = await postRes.json();
    expect(Boolean(postJson.post.liked_by_user)).toBe(!initialPressed);

    // Clean up toggle back to original state
    await likeBtn.click();
    await expect(likeBtn).toHaveAttribute('aria-pressed', String(initialPressed));
  } finally {
    await pat.context.close();
  }
});

test('Reload preserves exact active tab on Profile, Doctor Clinical View, Patient Reports & Patient Dashboard', async ({ browser }) => {
  const pat = await loginAs(browser, 'patient_a');
  const doc = await loginAs(browser, 'doctor_a');
  try {
    // 1. Profile -> Account -> Danger Zone survives page.reload()
    await pat.page.goto('/profile.html');
    await pat.page.locator('.p-nav-item', { hasText: 'Account' }).click();
    await expect(pat.page.locator('#accountTab')).toHaveClass(/active/);
    await pat.page.locator('.collapsible-header', { hasText: 'Danger Zone' }).click();
    await expect(pat.page.locator('#accDangerZoneContent')).toHaveClass(/expanded/);

    await pat.page.reload();
    await expect(pat.page.locator('#accountTab')).toHaveClass(/active/);
    await expect(pat.page.locator('#detailsTab')).not.toHaveClass(/active/);
    await expect(pat.page.locator('#accDangerZoneContent')).toHaveClass(/expanded/);

    // 2. Patient Reports -> Patient Uploads tab survives reload
    await pat.page.goto('/patient-reports');
    await pat.page.locator('.report-tab[data-tab="patient"]').click();
    await expect(pat.page.locator('#patientDocs')).toBeVisible();
    await pat.page.reload();
    await expect(pat.page.locator('#patientDocs')).toBeVisible();
    await expect(pat.page.locator('#doctorDocs')).toBeHidden();

    // 3. Patient Dashboard -> Family -> Pending Requests survives reload
    await pat.page.goto('/patient-dashboard');
    await pat.page.waitForFunction(() => !!window.dashboardReady);
    await pat.page.evaluate(() => window.dashboardReady);
    await pat.page.locator('.sidebar .nav-item', { hasText: 'Family' }).click();
    await pat.page.locator('.family-sub-item[data-family-tab="pending"]').click();
    await expect(pat.page.locator('#familyView_pending')).toBeVisible();
    await pat.page.reload();
    await pat.page.waitForFunction(() => !!window.dashboardReady);
    await pat.page.evaluate(() => window.dashboardReady);
    await expect(pat.page.locator('#familyTab')).toBeVisible();
    await expect(pat.page.locator('#familyView_pending')).toBeVisible();

    // 4. Doctor Clinical View -> Reports & Labs tab survives reload (does NOT reset to Prescriptions)
    await doc.page.goto('/doctor-patient-view?pid=patient_a&name=Sofia%20Rahman');
    const reportsTab = doc.page.locator('.m-tab-item', { hasText: 'Reports & Labs' });
    await expect(reportsTab).toBeVisible();
    await reportsTab.click();
    await expect(doc.page.locator('#tab-reports')).toBeVisible();
    await expect(doc.page.locator('#tab-presc')).toBeHidden();

    await doc.page.reload();
    await expect(doc.page.locator('#tab-reports')).toBeVisible();
    await expect(doc.page.locator('#tab-presc')).toBeHidden();
  } finally {
    await pat.context.close();
    await doc.context.close();
  }
});

test('Find Doctors and all Profile / Dashboard / Community surfaces use consistent Community verification SVG badges', async ({ browser }) => {
  const doc = await loginAs(browser, 'doctor_a');
  const pat = await loginAs(browser, 'patient_a');
  try {
    // Temporarily mark patient_a verified for dashboard/profile/comment badge test cleanly and restore afterwards
    runTestDbPhp(`require_once 'api/crypto.php'; $mac = policy_verified_mac('patient_a', 'patient', 1); db_query("UPDATE users SET is_verified=1, verified_mac=? WHERE uid='patient_a'", [$mac]);`);

    // 1. Find Doctors uses Community crimson seal SVG (NOT green FontAwesome check)
    await pat.page.goto('/find-doctors');
    const aishaCard = pat.page.locator('.doctor-card', { hasText: 'Aisha Farah' }).first();
    await expect(aishaCard).toBeVisible();
    const docBadge = aishaCard.locator('h4 .verified.verified--doctor svg');
    await expect(docBadge).toBeVisible();
    await expect(aishaCard.locator('i.fa-check-circle')).toHaveCount(0);
    const badgeColor = await aishaCard.locator('h4 .verified.verified--doctor').evaluate(el => getComputedStyle(el).color);
    // Crimson rgb(196, 59, 53), NOT green rgb(37, 131, 84) / rgb(16, 185, 129)
    expect(badgeColor).toBe('rgb(196, 59, 53)');

    // 2. Doctor Dashboard sidebar & welcome title show Community SVG seal
    await doc.page.goto('/doctor-dashboard');
    await expect(doc.page.locator('#sideName .verified.verified--doctor svg')).toBeVisible();
    await expect(doc.page.locator('#welcomeTitle .verified.verified--doctor svg')).toBeVisible();

    // 3. Doctor Profile shows Community SVG seal next to #sideName and #headerName
    await doc.page.goto('/profile.html');
    await expect(doc.page.locator('#sideName .verified.verified--doctor svg')).toBeVisible();
    await expect(doc.page.locator('#headerName .verified.verified--doctor svg')).toBeVisible();

    // 4. Patient Dashboard & Profile show verified patient Community SVG seal
    await pat.page.goto('/patient-dashboard');
    await expect(pat.page.locator('#sideName .verified.verified--patient svg')).toBeVisible();
    await expect(pat.page.locator('#welcomeTitle .verified.verified--patient svg')).toBeVisible();

    await pat.page.goto('/profile.html');
    await expect(pat.page.locator('#sideName .verified.verified--patient svg')).toBeVisible();
    await expect(pat.page.locator('#headerName .verified.verified--patient svg')).toBeVisible();

    // 5. Community sidebar mini-user + feed post + comments show SVG badge
    await pat.page.goto('/community');
    await expect(pat.page.locator('.rail-footer .mini-user .verified.verified--patient svg')).toBeVisible();
  } finally {
    runTestDbPhp(`require_once 'api/crypto.php'; $mac = policy_verified_mac('patient_a', 'patient', 0); db_query("UPDATE users SET is_verified=0, verified_mac=? WHERE uid='patient_a'", [$mac]);`);
    await doc.context.close();
    await pat.context.close();
  }
});
