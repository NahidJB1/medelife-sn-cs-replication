const { test, expect } = require('./fixtures.cjs');

async function loginAs(browser, emailPrefix) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const loginRes = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'login', email: `${emailPrefix}@example.test`, password: 'Test-only-pass-2026!' }
  });
  expect(loginRes.status()).toBe(200);
  return { context, page };
}

async function registerPatient(browser, name, email) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: {
      action: 'register',
      role: 'patient',
      name,
      email,
      password: 'Test-only-pass-2026!',
      phone: '0123456789'
    }
  });
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.status).toBe('success');
  return { context, page, uid: data.user.uid, email };
}

async function cleanupFamilyConnectionsFor(session) {
  try {
    const csrf = (await (await session.page.request.get('/api/csrf.php')).json()).csrf_token;
    const overviewRes = await session.page.request.get('/api/family.php?action=get_overview');
    if (overviewRes.status() !== 200) return;
    const overview = await overviewRes.json();
    const allConns = [
      ...(overview.managing || []),
      ...(overview.watchers || []),
      ...(overview.pending_incoming || []),
      ...(overview.pending_outgoing || [])
    ];
    for (const c of allConns) {
      await session.page.request.post('/api/family.php', {
        headers: { 'X-CSRF-Token': csrf },
        form: { action: 'remove', connection_id: String(c.id) }
      });
    }
  } catch {}
}

for (const width of [1440, 390]) {
  test(`Family sidebar, QR generation & responsive layout at ${width}px`, async ({ browser }) => {
    const pat = await loginAs(browser, 'patient_a');
    const doc = await loginAs(browser, 'doctor_a');
    try {
      await pat.page.setViewportSize({ width, height: 900 });
      const errors = [];
      pat.page.on('pageerror', e => errors.push(e.message));
      await pat.page.goto('/patient-dashboard');
      await pat.page.waitForFunction(() => !!window.dashboardReady);
      await pat.page.evaluate(() => window.dashboardReady);

      // Single Angel Protocol + Family below Community
      const navTexts = await pat.page.locator('.sidebar .nav-item').allInnerTexts();
      expect(navTexts.filter(t => t.includes('Angel Protocol')).length).toBe(1);
      const commIdx = navTexts.findIndex(t => t.includes('Community'));
      const famIdx = navTexts.findIndex(t => t.includes('Family'));
      const angelIdx = navTexts.findIndex(t => t.includes('Angel Protocol'));
      expect(famIdx).toBeGreaterThan(commIdx);
      expect(angelIdx).toBeGreaterThan(famIdx);

      // Navigate into Family tab (on mobile open sidebar drawer first)
      const mobileMenuBtn = pat.page.locator('.mobile-menu-btn');
      if (await mobileMenuBtn.isVisible()) {
        await mobileMenuBtn.click();
      }
      const famNav = pat.page.locator('.sidebar .nav-item', { hasText: 'Family' });
      await famNav.click();
      await expect(pat.page.locator('#familyTab')).toBeVisible();
      await expect(pat.page.locator('#familySlotPill')).toContainText('Managing');
      expect(await pat.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      // Open My Family QR modal and verify canvas/image renders
      await pat.page.locator('#showMyFamilyQrBtn').click();
      await expect(pat.page.locator('#familyMyQrModal')).toHaveClass(/active/);
      await expect(pat.page.locator('#familyMyQrRenderBox canvas, #familyMyQrRenderBox img')).toBeVisible();
      expect(await pat.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await pat.page.locator('#familyMyQrModal .close-modal').click();

      expect(errors).toEqual([]);

      // Role guard: doctor cannot call family endpoints
      const docFamRes = await doc.page.request.get('/api/family.php?action=get_overview');
      expect(docFamRes.status()).toBe(403);
    } finally {
      await pat.context.close();
      await doc.context.close();
    }
  });
}

test('QR camera scan, upload fallback, deep link, toggle gating & partial-permission isolation', async ({ browser }) => {
  test.setTimeout(90000);
  const patA = await loginAs(browser, 'patient_a');
  const patB = await loginAs(browser, 'patient_b');
  try {
    // 1. patB gets their unique Family QR code from UI
    await patB.page.goto('/patient-dashboard?tab=family');
    await expect(patB.page.locator('#familyTab')).toBeVisible();
    await patB.page.locator('#showMyFamilyQrBtn').click();
    await expect(patB.page.locator('#familyMyQrModal')).toHaveClass(/active/);
    await expect(patB.page.locator('#familyMyQrRenderBox canvas')).toBeVisible();

    const qrPngDataUrl = await patB.page.evaluate(() => {
      const box = document.getElementById('familyMyQrRenderBox');
      const c = box ? box.querySelector('canvas') : null;
      return c ? c.toDataURL('image/png') : '';
    });
    expect(qrPngDataUrl).toMatch(/^data:image\/png;base64,/);

    const myQrJson = await (await patB.page.request.get('/api/family.php?action=get_my_qr')).json();
    expect(myQrJson.status).toBe('success');
    expect(myQrJson.qr_token).toContain('.');

    // Inject virtual camera stream feeding patB's QR PNG into patA's browser
    await patA.page.addInitScript((pngUrl) => {
      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 400, 400);
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 400, 400);
        ctx.drawImage(img, 40, 40, 320, 320);
      };
      img.src = pngUrl;
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'mock-cam', label: 'Mock Camera' }],
          getUserMedia: async () => {
            const stream = canvas.captureStream(5);
            setInterval(() => {
              if (img.complete && img.naturalWidth > 0) {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, 400, 400);
                ctx.drawImage(img, 40, 40, 320, 320);
              }
            }, 120);
            return stream;
          }
        }
      });
    }, qrPngDataUrl);

    // 2. patA scans patB's QR via live camera
    await patA.page.goto('/patient-dashboard?tab=family');
    await patA.page.locator('#btnScanFamilyQr').click();
    await expect(patA.page.locator('#familySearchResult')).toContainText('Daniel Lim', { timeout: 15000 });
    await expect(patA.page.locator('#familySearchResult')).toContainText('QR Scan');

    // Also confirm 0-toggle send is disabled in UI & rejected (422) by API
    await expect(patA.page.locator('#btnSendFamilyRequest')).toBeDisabled();
    const csrfA = (await (await patA.page.request.get('/api/csrf.php')).json()).csrf_token;
    const zeroToggleRes = await patA.page.request.post('/api/family.php', {
      headers: { 'X-CSRF-Token': csrfA },
      form: {
        action: 'send_request',
        member_uid: 'patient_b',
        perm_appointment: '0',
        perm_history: '0',
        perm_upload_report: '0',
        perm_view_log: '0',
        perm_angel_protocol: '0'
      }
    });
    expect(zeroToggleRes.status()).toBe(422);

    // 3. Toggle ON only View History + Upload Report; leave other 3 OFF
    await patA.page.locator('label[for="toggle_perm_history"]').click();
    await patA.page.locator('label[for="toggle_perm_upload_report"]').click();
    await expect(patA.page.locator('#btnSendFamilyRequest')).toBeEnabled();
    await patA.page.locator('#btnSendFamilyRequest').click();
    await expect(patA.page.locator('#toast-msg')).toHaveText('Family request sent!');

    // 4. patB sees request in Pending Requests and approves it
    await patB.page.goto('/patient-dashboard?tab=family');
    await patB.page.locator('.family-sub-item[data-family-tab="pending"]').click();
    const incomingRow = patB.page.locator('#familyPendingList .family-pending-row', { hasText: 'Sofia Rahman' });
    await expect(incomingRow).toBeVisible();
    await expect(incomingRow).toContainText('View History');
    await expect(incomingRow).toContainText('Upload Report');
    await incomingRow.getByRole('button', { name: 'Approve' }).click();
    await expect(patB.page.locator('#familyWatchersList')).toContainText('Sofia Rahman');

    // 5. patA opens workspace for patB -> sees ONLY History & Upload Report tabs
    await patA.page.goto('/patient-dashboard?tab=family');
    const managingRow = patA.page.locator('#familyManagingList .family-member-row', { hasText: 'Daniel Lim' });
    await expect(managingRow).toBeVisible();
    await managingRow.getByRole('button', { name: /Manage/ }).click();
    await expect(patA.page.locator('#familyWorkspaceView')).toBeVisible();
    await expect(patA.page.locator('.family-ws-tab')).toHaveCount(2);
    await expect(patA.page.locator('.family-ws-tab[data-fw-module="history"]')).toBeVisible();
    await expect(patA.page.locator('.family-ws-tab[data-fw-module="upload_report"]')).toBeVisible();
    await expect(patA.page.locator('.family-ws-tab[data-fw-module="appointment"]')).toHaveCount(0);
    await expect(patA.page.locator('.family-ws-tab[data-fw-module="view_log"]')).toHaveCount(0);
    await expect(patA.page.locator('.family-ws-tab[data-fw-module="angel"]')).toHaveCount(0);

    // Backend 403 enforcement on ungranted permissions
    expect((await patA.page.request.get('/api/appointments.php?patient_id=patient_b')).status()).toBe(403);
    expect((await patA.page.request.get('/api/clinical_logs.php?patient_uid=patient_b&bundle=1')).status()).toBe(403);
    expect((await patA.page.request.get('/api/angel.php?action=get_lists&family_member_uid=patient_b')).status()).toBe(403);
    expect((await patA.page.request.post('/api/appointments.php', {
      headers: { 'X-CSRF-Token': csrfA },
      form: { action: 'book', patientId: 'patient_b', doctorId: 'doctor_a', time: '2029-05-01 10:00', share: 'false' }
    })).status()).toBe(403);

    // Test Upload Report + View History + AI Summary
    await patA.page.locator('.family-ws-tab[data-fw-module="upload_report"]').click();
    await patA.page.locator('#fwUploadCategory').fill('Family CBC Lipid Panel');
    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6pAAAAAASUVORK5CYII=', 'base64');
    await patA.page.locator('#fwUploadFile').setInputFiles({ name: 'cbc.png', mimeType: 'image/png', buffer: tinyPng });
    await patA.page.locator('#btnFamilyUploadSubmit').click();
    await expect(patA.page.locator('#fwUploadFeedback')).toContainText('Uploaded successfully');

    await patA.page.locator('.family-ws-tab[data-fw-module="history"]').click();
    await expect(patA.page.locator('#familyWorkspaceBody')).toContainText('Family CBC Lipid Panel');
    await patA.page.getByRole('button', { name: /AI Smart Summary/ }).click();
    await expect(patA.page.locator('#dashboardModal')).toHaveClass(/active/);
    await expect(patA.page.locator('#modalContent')).toContainText('AI Summary — Daniel Lim');
    await patA.page.locator('#dashboardModal .close-modal').click();

    // 6. Verify QR Image upload fallback & ?family_qr= deep link
    const qrPngBase64 = qrPngDataUrl.replace(/^data:image\/png;base64,/, '');
    await patA.page.goto('/patient-dashboard?tab=family');
    await patA.page.locator('#btnScanFamilyQr').click();
    await patA.page.locator('#familyQrFileInput').setInputFiles({
      name: 'family-qr.png',
      mimeType: 'image/png',
      buffer: Buffer.from(qrPngBase64, 'base64')
    });
    await expect(patA.page.locator('#familySearchResult')).toContainText('already in your Family Members list', { timeout: 10000 });

    await patA.page.goto('/patient-dashboard?family_qr=' + encodeURIComponent(myQrJson.qr_token));
    await expect(patA.page.locator('#familyTab')).toBeVisible();
    await expect(patA.page.locator('#familySearchResult')).toContainText('Daniel Lim');
  } finally {
    await cleanupFamilyConnectionsFor(patA);
    await patA.context.close();
    await patB.context.close();
  }
});

test('Email search + all 5 granted permissions E2E + max-3 cap + symmetric removal', async ({ browser }) => {
  test.setTimeout(120000);
  const stamp = Date.now();
  const guardian = await registerPatient(browser, 'Guardian Maya', `guardian_${stamp}@example.test`);
  const m1 = await registerPatient(browser, 'Member One', `member1_${stamp}@example.test`);
  const m2 = await registerPatient(browser, 'Member Two', `member2_${stamp}@example.test`);
  const m3 = await registerPatient(browser, 'Member Three', `member3_${stamp}@example.test`);
  const m4 = await registerPatient(browser, 'Member Four', `member4_${stamp}@example.test`);

  try {
    // 1. Guardian searches m1 by exact email and enables ALL 5 toggles
    await guardian.page.goto('/patient-dashboard?tab=family');
    await guardian.page.locator('#familySearchEmail').fill(m1.email);
    await guardian.page.locator('#btnSearchFamilyEmail').click();
    await expect(guardian.page.locator('#familySearchResult')).toContainText('Member One');
    await expect(guardian.page.locator('#familySearchResult')).toContainText('Email Search');

    for (const key of ['perm_appointment', 'perm_history', 'perm_upload_report', 'perm_view_log', 'perm_angel_protocol']) {
      await guardian.page.locator(`label[for="toggle_${key}"]`).click();
    }
    await guardian.page.locator('#btnSendFamilyRequest').click();
    await expect(guardian.page.locator('#toast-msg')).toHaveText('Family request sent!');

    // m1 approves in UI
    await m1.page.goto('/patient-dashboard?tab=family');
    await m1.page.locator('.family-sub-item[data-family-tab="pending"]').click();
    await m1.page.locator('#familyPendingList .btn-accept').first().click();
    await expect(m1.page.locator('#familyWatchersList')).toContainText('Guardian Maya');

    // 2. Guardian opens workspace for m1 and sees all 5 tabs
    await guardian.page.goto('/patient-dashboard?tab=family');
    await guardian.page.locator('#familyManagingList .family-member-row', { hasText: 'Member One' }).getByRole('button', { name: /Manage/ }).click();
    await expect(guardian.page.locator('.family-ws-tab')).toHaveCount(5);

    // Module A: Appointments -> Find Doctors with ?for_patient=
    await guardian.page.getByRole('button', { name: /Book Appointment/ }).click();
    await expect(guardian.page).toHaveURL(new RegExp(`for_patient=${m1.uid}`));
    await expect(guardian.page.locator('#familyBookingBanner')).toContainText('Member One');

    // Open booking modal on Dr. Aisha Farah, verify "Booking For" selector has Member One selected
    await expect(guardian.page.locator('.doctor-card', { hasText: 'Aisha Farah' }).first()).toBeVisible();
    await guardian.page.locator('.doctor-card', { hasText: 'Aisha Farah' }).first().getByRole('button', { name: /Book/i }).click();
    await expect(guardian.page.locator('#bookingForSelect')).toHaveValue(m1.uid);
    // Pick first available date & time
    const firstDateVal = await guardian.page.locator('#bookingDateSelect option:not([value=""])').first().getAttribute('value');
    await guardian.page.locator('#bookingDateSelect').selectOption(firstDateVal);
    const firstTimeVal = await guardian.page.locator('#bookingTimeSelect option:not([value=""])').first().getAttribute('value');
    await guardian.page.locator('#bookingTimeSelect').selectOption(firstTimeVal);
    await guardian.page.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(guardian.page.locator('#toast-msg')).toHaveText('Request Sent Successfully!');

    // Verify appointment shows under Member One's workspace & cancel it
    await guardian.page.goto('/patient-dashboard?tab=family');
    await guardian.page.locator('#familyManagingList .family-member-row', { hasText: 'Member One' }).getByRole('button', { name: /Manage/ }).click();
    await expect(guardian.page.locator('#familyWorkspaceBody')).toContainText('Dr. Aisha Farah');
    await guardian.page.locator('#familyWorkspaceBody').getByRole('button', { name: 'Cancel Request' }).click();
    await expect(guardian.page.locator('#toast-msg')).toHaveText('Pending appointment cancelled.');

    // Module E: Angel Protocol -> search Sofia Rahman and send invite on behalf of Member One
    await guardian.page.locator('.family-ws-tab[data-fw-module="angel"]').click();
    await guardian.page.locator('#fwAngelSearchInput').fill('Sofia');
    await guardian.page.locator('#fwAngelSearchInput + button').click();
    await expect(guardian.page.locator('#fwAngelSearchResult')).toContainText('Sofia Rahman');
    await guardian.page.locator('#fwAngelRelInput').fill('Sister');
    await guardian.page.locator('#fwAngelPhoneInput').fill('0198887777');
    await guardian.page.getByRole('button', { name: 'Send Angel Invite' }).click();
    await expect(guardian.page.locator('#toast-msg')).toContainText('Angel invitation sent');
    await expect(guardian.page.locator('#familyWorkspaceBody')).toContainText('Request sent to Sofia Rahman');

    // Module D: View Log -> sees Family Caregiver actions cleanly
    await guardian.page.locator('.family-ws-tab[data-fw-module="view_log"]').click();
    await expect(guardian.page.locator('#familyWorkspaceBody')).toContainText('Family care permissions approved');
    await expect(guardian.page.locator('#familyWorkspaceBody')).toContainText('Consultation appointment requested');
    await expect(guardian.page.locator('#familyWorkspaceBody')).toContainText('Appointment cancelled or removed');

    // 3. Connect m2 & m3 to reach the 3-member cap
    const gCsrf = (await (await guardian.page.request.get('/api/csrf.php')).json()).csrf_token;
    for (const target of [m2, m3]) {
      const sendRes = await guardian.page.request.post('/api/family.php', {
        headers: { 'X-CSRF-Token': gCsrf },
        form: { action: 'send_request', member_uid: target.uid, perm_history: '1' }
      });
      expect(sendRes.status()).toBe(200);
      const sendJson = await sendRes.json();
      const tCsrf = (await (await target.page.request.get('/api/csrf.php')).json()).csrf_token;
      const accRes = await target.page.request.post('/api/family.php', {
        headers: { 'X-CSRF-Token': tCsrf },
        form: { action: 'accept', connection_id: String(sendJson.id) }
      });
      expect(accRes.status()).toBe(200);
    }

    // Verify 3 / 3 cap blocks m4 in BOTH UI & backend
    await guardian.page.goto('/patient-dashboard?tab=family');
    await expect(guardian.page.locator('#familySlotPill')).toContainText('Managing 3 / 3');
    await expect(guardian.page.locator('#familyLimitNotice')).toBeVisible();
    await guardian.page.locator('#familySearchEmail').fill(m4.email);
    await guardian.page.locator('#btnSearchFamilyEmail').click();
    await expect(guardian.page.locator('#familySearchResult')).toContainText('Maximum limit of 3 family member accounts reached');
    expect((await guardian.page.request.post('/api/family.php', {
      headers: { 'X-CSRF-Token': gCsrf },
      form: { action: 'send_request', member_uid: m4.uid, perm_history: '1' }
    })).status()).toBe(422);

    // 4. Symmetric removal side A: Watched member (m1) removes Guardian from Watch
    await m1.page.goto('/patient-dashboard?tab=family');
    await m1.page.locator('.family-sub-item[data-family-tab="watchers"]').click();
    await m1.page.locator('#familyWatchersList .family-watcher-row', { hasText: 'Guardian Maya' }).getByRole('button', { name: /Remove from Watch/ }).click();
    await expect(m1.page.locator('#familyWatchersList')).toContainText('No family member is currently managing your account.');

    // Guardian immediately gets 403 on m1's history and drops to 2 / 3 so m4 can be added
    expect((await guardian.page.request.get(`/api/reports.php?patient_id=${m1.uid}`)).status()).toBe(403);
    await guardian.page.goto('/patient-dashboard?tab=family');
    await expect(guardian.page.locator('#familySlotPill')).toContainText('Managing 2 / 3');
    await expect(guardian.page.locator('#familyManagingList')).not.toContainText('Member One');

    // 5. Symmetric removal side B: Guardian removes m2 directly from Family Members list
    await guardian.page.locator('#familyManagingList .family-member-row', { hasText: 'Member Two' }).getByRole('button', { name: 'Remove' }).click();
    await expect(guardian.page.locator('#familySlotPill')).toContainText('Managing 1 / 3');
    await expect(guardian.page.locator('#familyManagingList')).not.toContainText('Member Two');

    await m2.page.goto('/patient-dashboard?tab=family');
    await m2.page.locator('.family-sub-item[data-family-tab="watchers"]').click();
    await expect(m2.page.locator('#familyWatchersList')).toContainText('No family member is currently managing your account.');
  } finally {
    await cleanupFamilyConnectionsFor(guardian);
    await guardian.context.close();
    await m1.context.close();
    await m2.context.close();
    await m3.context.close();
    await m4.context.close();
  }
});
