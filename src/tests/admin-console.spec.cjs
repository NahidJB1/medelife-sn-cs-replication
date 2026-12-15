const { test, expect } = require('./fixtures.cjs');

async function loginAs(browser, emailPrefix) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'login', email: `${emailPrefix}@example.test`, password: 'Test-only-pass-2026!' },
  });
  expect(res.status()).toBe(200);
  return { context, page, errors };
}

test('admin authorization guards block guests and non-admin roles', async ({ browser }) => {
  const guestCtx = await browser.newContext({ serviceWorkers: 'block' });
  const pat = await loginAs(browser, 'patient_a');
  const doc = await loginAs(browser, 'doctor_a');
  try {
    const guestDash = await guestCtx.request.get('/admin/admin_dashboard.php', { maxRedirects: 0 });
    expect(guestDash.status()).toBe(302);
    expect((await guestCtx.request.get('/api/admin_manage.php?action=appointments')).status()).toBe(401);

    expect((await pat.page.request.get('/admin/admin_dashboard.php', { maxRedirects: 0 })).status()).toBe(403);
    expect((await pat.page.request.get('/api/admin_manage.php?action=audit_logs&type=admin')).status()).toBe(403);
    expect((await doc.page.request.get('/api/admin_manage.php?action=family_angel')).status()).toBe(403);

    const patCsrf = (await (await pat.page.request.get('/api/csrf.php')).json()).csrf_token;
    const patMut = await pat.page.request.post('/api/admin_manage.php', {
      headers: { 'X-CSRF-Token': patCsrf },
      form: { action: 'revoke_rx_share', id: '1', reason: 'Unauthorized attempt' },
    });
    expect(patMut.status()).toBe(403);
  } finally {
    await guestCtx.close();
    await pat.context.close();
    await doc.context.close();
  }
});

for (const width of [1440, 390]) {
  test(`admin console renders cleanly without emoji or overflow at ${width}px`, async ({ browser }) => {
    const admin = await loginAs(browser, 'admin_a');
    try {
      await admin.page.setViewportSize({ width, height: 900 });
      await admin.page.goto('/admin/admin_dashboard.php');
      await expect(admin.page.locator('.top-bar h1')).toHaveText('Overview Analytics');
      await expect(admin.page.locator('#documentChartBars')).not.toContainText('Loading breakdown...');
      await expect(admin.page.locator('#appointmentChartBars')).not.toContainText('Loading funnel...');

      if (width <= 768) {
        const menuBtn = admin.page.locator('.mobile-menu-btn');
        await expect(menuBtn).toBeVisible();
        await menuBtn.click();
        await expect(admin.page.locator('#adminSidebar')).toHaveClass(/active/);
        await admin.page.locator('.mobile-drawer-close').click();
        await expect(admin.page.locator('#adminSidebar')).not.toHaveClass(/active/);
      }

      const overflowOk = await admin.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      expect(overflowOk).toBe(true);

      const hasEmoji = await admin.page.evaluate(() => {
        const text = document.body.innerText || '';
        return /\p{Extended_Pictographic}/u.test(text);
      });
      expect(hasEmoji).toBe(false);
      expect(admin.errors).toEqual([]);
    } finally {
      await admin.context.close();
    }
  });
}

test('admin console manages appointments/QR, family/angel/emergencies, pharmacies/Rx shares, moderation, and audit logs', async ({ browser }) => {
  test.setTimeout(90000);
  const admin = await loginAs(browser, 'admin_a');
  const patA = await loginAs(browser, 'patient_a');
  const patB = await loginAs(browser, 'patient_b');
  const docA = await loginAs(browser, 'doctor_a');

  try {
    // Seed live QR Walk-in appointment, Family request, Emergency request, Rx share, and Clinical log
    const patBCsrf = (await (await patB.page.request.get('/api/csrf.php')).json()).csrf_token;
    const qrMeta = await (await patB.page.request.get('/api/doctors.php?action=resolve_qr&token=' + encodeURIComponent((await (await docA.page.request.get('/api/doctors.php?action=get_my_qr')).json()).qr_token))).json();
    const qrBookRes = await patB.page.request.post('/api/appointments.php', {
      headers: { 'X-CSRF-Token': patBCsrf },
      form: { action: 'book', doctorId: 'doctor_a', qr_token: qrMeta.qr_token, booking_mode: 'walkin', share: '0' },
    });
    expect([200, 409]).toContain(qrBookRes.status());

    const famRes = await patB.page.request.post('/api/family.php', {
      headers: { 'X-CSRF-Token': patBCsrf },
      form: { action: 'send_request', member_uid: 'patient_a', perm_appointment: '1', perm_history: '1' },
    });
    expect([200, 409]).toContain(famRes.status());

    const patACsrf = (await (await patA.page.request.get('/api/csrf.php')).json()).csrf_token;
    const rxRes = await patA.page.request.post('/api/pharmacy.php', {
      headers: { 'X-CSRF-Token': patACsrf },
      form: { action: 'create_rx_share', mode: 'direct', pharmacy_uid: 'pharmacy_a', ttl_hours: '24' },
    });
    expect([200, 409]).toContain(rxRes.status());

    // Create accepted Angel link so an emergency access request can be triggered
    await patA.page.request.post('/api/angel.php', {
      headers: { 'X-CSRF-Token': patACsrf },
      form: { action: 'send_request', requester_uid: 'patient_a', target_uid: 'patient_b', relationship: 'Sibling', phone: '+60110000111' },
    });
    const patBLists = await (await patB.page.request.get('/api/angel.php?action=get_lists&uid=patient_b')).json();
    const pendingAngel = (patBLists.pending || []).find(p => p.requester_uid === 'patient_a');
    if (pendingAngel) {
      await patB.page.request.post('/api/angel.php', {
        headers: { 'X-CSRF-Token': patBCsrf },
        form: { action: 'accept', connection_id: String(pendingAngel.id) },
      });
    }

    const docCsrf = (await (await docA.page.request.get('/api/csrf.php')).json()).csrf_token;
    const emergRes = await docA.page.request.post('/api/angel.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: { action: 'request_emergency', patient_uid: 'patient_a', doctor_uid: 'doctor_a', doctor_name: 'Dr. Aisha Farah' },
    });
    expect(emergRes.status()).toBe(200);

    // Visit Admin Console and exercise every section
    await admin.page.goto('/admin/admin_dashboard.php');
    await expect(admin.page.locator('#kpi-appointments')).toBeVisible();

    // 1. Appointments & QR
    await admin.page.locator('li[data-target="section-appointments"]').click();
    await admin.page.locator('#filter-appt-channel').selectOption('qr');
    await expect(admin.page.locator('#appointments-table-body')).toContainText('QR Walk-in');
    const pendingQrRow = admin.page.locator('#appointments-table-body tr', { hasText: 'PENDING' }).first();
    await pendingQrRow.getByRole('button', { name: 'Decline' }).click();
    await expect(admin.page.locator('#admin-confirm-modal')).toHaveClass(/active/);
    await admin.page.locator('#confirm-modal-reason').fill('Duplicate walk-in cleanup');
    await admin.page.locator('#confirm-modal-submit').click();
    await expect(admin.page.locator('#appointments-table-body')).toContainText('DECLINED');

    // 2. Family & Angel + Emergency resolution
    await admin.page.locator('li[data-target="section-family-angel"]').click();
    await expect(admin.page.locator('#family-angel-table-wrap')).toContainText('Appts');
    await expect(admin.page.locator('#family-angel-table-wrap')).toContainText('History');
    await admin.page.getByRole('button', { name: 'Revoke' }).first().click();
    await admin.page.locator('#confirm-modal-reason').fill('Admin test cleanup');
    await admin.page.locator('#confirm-modal-submit').click();

    await admin.page.locator('[data-fa-tab="angel"]').click();
    await expect(admin.page.locator('#family-angel-table-wrap')).toContainText('ACCEPTED');

    await admin.page.locator('[data-fa-tab="emergencies"]').click();
    await expect(admin.page.locator('#family-angel-table-wrap')).toContainText('PENDING');
    await admin.page.locator('#family-angel-table-wrap tr', { hasText: 'PENDING' }).first().getByRole('button', { name: 'Decline' }).click();
    await admin.page.locator('#confirm-modal-reason').fill('False emergency trigger test');
    await admin.page.locator('#confirm-modal-submit').click();
    await expect(admin.page.locator('#family-angel-table-wrap')).toContainText('DECLINED');

    // Clean up test Angel link cleanly via Admin UI
    await admin.page.locator('[data-fa-tab="angel"]').click();
    await admin.page.locator('#family-angel-table-wrap tr', { hasText: 'ACCEPTED' }).first().getByRole('button', { name: 'Revoke' }).click();
    await admin.page.locator('#confirm-modal-reason').fill('Cleanup test angel link');
    await admin.page.locator('#confirm-modal-submit').click();

    // 3. Pharmacies Inspect & Rx Shares revoke
    await admin.page.locator('li[data-target="section-pharmacies"]').click();
    await admin.page.locator('#all-pharmacies-table-body tr').first().getByRole('button', { name: 'Inspect' }).click();
    await expect(admin.page.locator('#inspect-modal')).toHaveClass(/active/);
    await expect(admin.page.locator('#inspect-modal-body')).toContainText('License / Reg #');
    await admin.page.locator('#inspect-modal .modal-close-btn').click();

    await admin.page.locator('li[data-target="section-rx-shares"]').click();
    await admin.page.locator('#filter-rx-status').selectOption('active');
    await expect(admin.page.locator('#rx-shares-table-body')).toContainText('ACTIVE');
    await admin.page.locator('#rx-shares-table-body tr').first().getByRole('button', { name: 'Revoke' }).click();
    await admin.page.locator('#confirm-modal-reason').fill('Patient requested share revocation');
    await admin.page.locator('#confirm-modal-submit').click();
    await expect(admin.page.locator('#rx-shares-table-body')).toContainText('No prescription shares match this filter.');

    // 4. Community Moderation (Pending Reports, Resolved History & All Posts)
    await admin.page.locator('li[data-target="section-moderation"]').click();
    await expect(admin.page.locator('#moderation-content-list')).toBeVisible();
    await admin.page.locator('[data-mod-tab="resolved"]').click();
    await admin.page.locator('[data-mod-tab="posts"]').click();
    await expect(admin.page.locator('#moderation-content-list')).not.toContainText('Unable to load');

    // 5. All Users Inspect, Discipline & Reset inside 3-dot menu then Restore
    await admin.page.locator('li[data-target="section-users"]').click();
    await admin.page.locator('#search-all-users').fill('patient_b@example.test');
    const userRow = admin.page.locator('#all-users-table-body tr', { hasText: 'patient_b@example.test' });
    await expect(userRow.getByRole('button', { name: 'User actions' })).toBeVisible();
    await userRow.getByRole('button', { name: 'User actions' }).click();
    await expect(userRow.getByRole('menuitem', { name: /Inspect/ })).toBeVisible();
    await expect(userRow.getByRole('menuitem', { name: /Reset/ })).toBeVisible();
    await userRow.getByRole('menuitem', { name: /Discipline/ }).click();
    await admin.page.locator('#action-type-select').selectOption('restrict');
    await admin.page.locator('.restrict-cb[value="appointment"]').check();
    await admin.page.locator('#action-reason').fill('Testing appointment restriction UI');
    await admin.page.locator('#modal-confirm-btn').click();
    await expect(userRow).toContainText('RESTRICTED');
    await userRow.getByRole('button', { name: 'User actions' }).click();
    await userRow.getByRole('menuitem', { name: /Restore/ }).click();
    await admin.page.locator('#modal-confirm-btn').click();
    await expect(userRow).toContainText('ACTIVE');

    // 6. System Audit Logs (Admin Audit Trail + Clinical Access Logs)
    await admin.page.locator('li[data-target="section-logs"]').click();
    await expect(admin.page.locator('#logs-table-wrap')).toContainText('appointment_declined');
    await expect(admin.page.locator('#logs-table-wrap')).toContainText('rx_share_revoke');
    await admin.page.locator('[data-log-tab="clinical"]').click();
    await expect(admin.page.locator('#logs-table-wrap')).toBeVisible();

    expect(admin.errors).toEqual([]);
  } finally {
    await admin.context.close();
    await patA.context.close();
    await patB.context.close();
    await docA.context.close();
  }
});
