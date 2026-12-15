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

for (const width of [1440, 390]) {
  test(`top-right QR and plus icons + dedicated appointment pages layout at ${width}px`, async ({ browser }) => {
    const pat = await loginAs(browser, 'patient_b');
    const doc = await loginAs(browser, 'doctor_a');
    try {
      await pat.page.setViewportSize({ width, height: 900 });
      const patErrors = [];
      pat.page.on('pageerror', e => patErrors.push(e.message));
      await pat.page.goto('/find-doctors');
      const plusBtn = pat.page.locator('#scanDoctorQrBtn');
      await expect(plusBtn).toBeVisible();
      const plusBox = await plusBtn.boundingBox();
      expect(plusBox.x).toBeGreaterThan(width * 0.55);
      expect(plusBox.y).toBeLessThan(150);
      expect(await pat.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(patErrors).toEqual([]);

      await doc.page.setViewportSize({ width, height: 900 });
      const docErrors = [];
      doc.page.on('pageerror', e => docErrors.push(e.message));
      await doc.page.goto('/doctor-dashboard');

      await doc.page.getByRole('button', { name: /Requests Pending/ }).click();
      await expect(doc.page).toHaveURL(/doctor-requests$/);
      await expect(doc.page.locator('h1')).toHaveText('Appointment requests');
      await expect(doc.page.locator('#dashboardModal')).toHaveCount(0);
      const qrBtn = doc.page.locator('#doctorQrBtn');
      await expect(qrBtn).toBeVisible();
      const qrBox = await qrBtn.boundingBox();
      expect(qrBox.x).toBeGreaterThan(width * 0.55);
      expect(qrBox.y).toBeLessThan(150);
      expect(await doc.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await doc.page.goto('/doctor-dashboard');
      await doc.page.getByRole('button', { name: /View Bookings/ }).click();
      await expect(doc.page).toHaveURL(/doctor-bookings$/);
      await expect(doc.page.locator('h1')).toHaveText('Confirmed appointments');
      await expect(doc.page.locator('#dashboardModal')).toHaveCount(0);
      expect(await doc.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(docErrors).toEqual([]);
    } finally {
      await pat.context.close();
      await doc.context.close();
    }
  });
}

test('live camera QR scan -> quick appointment registration -> doctor accepts on Appointment requests page', async ({ browser }) => {
  test.setTimeout(90000);
  const patB = await loginAs(browser, 'patient_b');
  const docA = await loginAs(browser, 'doctor_a');
  const pendingDoc = await loginAs(browser, 'doctor_pending');

  try {
    // 1. Security checks on QR endpoints
    expect((await patB.page.request.get('/api/doctors.php?action=get_my_qr')).status()).toBe(403);
    expect((await pendingDoc.page.request.get('/api/doctors.php?action=get_my_qr')).status()).toBe(403);
    expect((await patB.page.request.get('/api/doctors.php?action=resolve_qr&token=Zm9yZ2Vk.Zm9yZ2Vk')).status()).toBe(422);

    const csrfB = (await (await patB.page.request.get('/api/csrf.php')).json()).csrf_token;
    const walkinWithoutQr = await patB.page.request.post('/api/appointments.php', {
      headers: { 'X-CSRF-Token': csrfB },
      form: { action: 'book', doctorId: 'doctor_a', booking_mode: 'walkin' }
    });
    expect(walkinWithoutQr.status()).toBe(422);

    // Unverified doctor redirected from /doctor-requests QR button & cannot list requests
    await pendingDoc.page.goto('/doctor-requests');
    await expect(pendingDoc.page.locator('#appointmentsPageContainer')).toContainText('Complete your professional verification');
    await expect(pendingDoc.page.locator('#doctorQrBtn')).not.toBeVisible();

    // 2. Doctor opens Requests page and opens their unique QR code modal
    await docA.page.goto('/doctor-requests');
    await docA.page.locator('#doctorQrBtn').click();
    await expect(docA.page.locator('#doctorQrModal')).toBeVisible();
    await expect(docA.page.locator('#qrDoctorName')).toHaveText('Dr. Aisha Farah');

    const qrDataUrl = await docA.page.evaluate(() => {
      const c = document.getElementById('doctorQrCanvas');
      return c ? c.toDataURL('image/png') : '';
    });
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,/);

    // Verify per-doctor uniqueness & server issuance
    const myQrJson = await (await docA.page.request.get('/api/doctors.php?action=get_my_qr')).json();
    expect(myQrJson.status).toBe('success');
    expect(myQrJson.qr_token).toContain('.');

    // 3. Inject virtual camera stream feeding Doctor's actual QR PNG image into patient_b's browser
    await patB.page.addInitScript((pngUrl) => {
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

      const fakeDevices = {
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'mock-cam-1', label: 'Mock Camera' }],
        getUserMedia: async () => {
          const stream = canvas.captureStream(5);
          // Re-draw periodically so captureStream keeps emitting frames
          setInterval(() => {
            if (img.complete && img.naturalWidth > 0) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, 400, 400);
              ctx.drawImage(img, 40, 40, 320, 320);
            }
          }, 120);
          return stream;
        }
      };
      Object.defineProperty(navigator, 'mediaDevices', { value: fakeDevices, configurable: true });
    }, qrDataUrl);

    await patB.page.goto('/find-doctors');
    await patB.page.locator('#scanDoctorQrBtn').click();

    // Camera opens, jsQR decodes Doctor A's QR, scanner closes, quick booking page opens!
    await expect(patB.page).toHaveURL(/book-appointment\?qr=/, { timeout: 15000 });
    await expect(patB.page.locator('#bookingPageContainer')).toContainText('Dr. Aisha Farah');
    await expect(patB.page.locator('#bookingPageContainer')).toContainText('QR Quick Appointment');

    // Switch to Walk-in Now & register appointment quickly
    await patB.page.locator('#qrModeWalkinBtn').click();
    await patB.page.locator('#confirmQrRegisterBtn').click();
    await expect(patB.page.locator('#toast-msg')).toHaveText('Appointment Registered Successfully!');
    await expect(patB.page.locator('#bookingPostSuccessActions')).toBeVisible();

    // 4. Doctor refreshes / sees newly QR-registered appointment on Appointment requests page & accepts it
    await docA.page.locator('#doctorQrModal .close-modal').click();
    await docA.page.locator('#refreshAppointmentsBtn').click();
    const walkinRow = docA.page.locator('#appointmentsPageList .appt-card', { hasText: 'Daniel Lim' }).first();
    await expect(walkinRow).toBeVisible();
    await expect(walkinRow).toContainText('QR Walk-in');
    await walkinRow.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(docA.page.locator('#toast-msg')).toHaveText('Appointment accepted.');

    // Verify accepted appointment appears on Confirmed appointments page
    await docA.page.goto('/doctor-bookings');
    await expect(docA.page.locator('#appointmentsPageList')).toContainText('Daniel Lim');
    await expect(docA.page.locator('#appointmentsPageList')).toContainText('QR Walk-in');

    // 5. Also verify image upload QR fallback & ?qr= deep link work seamlessly
    const pngBase64 = qrDataUrl.replace(/^data:image\/png;base64,/, '');
    await patB.page.goto('/find-doctors');
    await patB.page.locator('#scanDoctorQrBtn').click();
    await patB.page.locator('#qrImageFileInput').setInputFiles({
      name: 'doctor-qr.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64')
    });
    await expect(patB.page).toHaveURL(/book-appointment\?qr=/, { timeout: 10000 });
    await expect(patB.page.locator('#bookingPageContainer')).toContainText('Dr. Aisha Farah');

    await patB.page.goto('/find-doctors?qr=' + encodeURIComponent(myQrJson.qr_token));
    await expect(patB.page).toHaveURL(/book-appointment\?qr=/, { timeout: 10000 });
    await expect(patB.page.locator('#bookingPageContainer')).toContainText('Dr. Aisha Farah');
  } finally {
    try {
      const csrf = (await (await patB.page.request.get('/api/csrf.php')).json()).csrf_token;
      const apts = await (await patB.page.request.get('/api/appointments.php?patient_id=patient_b')).json();
      for (const a of (Array.isArray(apts) ? apts : [])) {
        await patB.page.request.post('/api/appointments.php', {
          headers: { 'X-CSRF-Token': csrf },
          form: { action: 'delete', id: a.id }
        });
      }
    } catch {}
    await patB.context.close();
    await docA.context.close();
    await pendingDoc.context.close();
  }
});
