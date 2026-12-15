const { test, expect, request } = require('./fixtures.cjs');
test.use({ serviceWorkers: 'block' });

function buildMinimalPdf() {
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>\nendobj\n',
    '4 0 obj\n<< /Length 21 >>\nstream\n0 0 200 200 re f\nendstream\nendobj\n',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += o;
  }
  const xrefOffset = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  out += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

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

async function browserWithSession(browser, apiContext) {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:8085', serviceWorkers: 'block' });
  await context.addCookies((await apiContext.storageState()).cookies);
  await context.route(/^https:\/\/(?:fonts\.|cdnjs\.)/, r => r.abort());
  return context;
}

test('patient emergency docs privacy PIN validation, doctor clinic unlock, and immediate revocation on change/clear', async ({ browser }) => {
  const ts = Date.now();
  const patApi = await request.newContext({ baseURL: 'http://127.0.0.1:8085' });
  const regRes = await postForm(patApi, 'auth.php', {
    action: 'register',
    role: 'patient',
    name: 'Pin Patient ' + ts,
    email: 'pin-pat-' + ts + '@example.test',
    password: 'Test-only-pass-2026!'
  });
  expect(regRes.status(), await regRes.text()).toBe(200);
  const patUid = (await regRes.json()).user.uid;

  // Upload a patient document that stays private when booking appointment
  const pdfBuf = buildMinimalPdf();
  const upRes = await postForm(patApi, 'reports.php', {
    action: 'upload',
    patientId: patUid,
    reportType: 'Patient Upload',
    docCategory: 'Confidential Lab Report ' + ts,
    file: { name: 'secret-lab.pdf', mimeType: 'application/pdf', buffer: pdfBuf }
  }, true);
  expect(upRes.status(), await upRes.text()).toBe(200);

  // Create an appointment with share=false (kept private) accepted by doctor_a
  const docApi = await loginApi('doctor_a');
  const futureDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) + ' at 10:30';
  expect((await postForm(patApi, 'appointments.php', {
    action: 'book',
    doctorId: 'doctor_a',
    time: futureDate,
    share: 'false'
  })).status()).toBe(200);

  const docApts = await (await docApi.get('/api/appointments.php?patient_id=' + encodeURIComponent(patUid))).json();
  expect(docApts.length).toBeGreaterThan(0);
  expect((await postForm(docApi, 'appointments.php', {
    action: 'update_status',
    id: docApts[0].id,
    status: 'accepted'
  })).status()).toBe(200);

  // Before PIN unlock: doctor_a gets 403 on reports API and sees Restricted View
  expect((await docApi.get('/api/reports.php?action=get&patient_id=' + encodeURIComponent(patUid))).status()).toBe(403);

  // Server validation: reject letters, too short (<4), >6 digits, mismatch
  expect((await postForm(patApi, 'users.php', { action: 'set_docs_pin', pin: 'abc123' })).status()).toBe(422);
  expect((await postForm(patApi, 'users.php', { action: 'set_docs_pin', pin: '123' })).status()).toBe(422);
  expect((await postForm(patApi, 'users.php', { action: 'set_docs_pin', pin: '7878981' })).status()).toBe(422);
  expect((await postForm(patApi, 'users.php', { action: 'set_docs_pin', pin: '787898', confirm_pin: '787899' })).status()).toBe(422);

  // Patient sets valid 6-digit numeric PIN via /patient-reports UI
  const patContext = await browserWithSession(browser, patApi);
  const patPage = await patContext.newPage();
  await patPage.goto('/patient-reports');
  await expect(patPage.locator('#docsPinBadge')).toBeHidden();
  await patPage.locator('#btnDocsPinModal').click();
  await expect(patPage.locator('#docsPinForm')).toBeVisible();
  await patPage.locator('#docsPinInput').fill('787898');
  await patPage.locator('#docsPinConfirmInput').fill('787898');
  await patPage.locator('#btnSaveDocsPin').click();
  await expect(patPage.locator('#docsPinBadge')).toBeVisible();

  // Verify self profile JSON exposes boolean has_docs_pin only, never docs_pin_hash
  const selfProfile = await (await patApi.get('/api/users.php?action=get&uid=' + encodeURIComponent(patUid))).json();
  expect(selfProfile.has_docs_pin).toBe(true);
  expect(selfProfile.docs_pin_hash).toBeUndefined();

  // Also verify /profile Account tab shows active Emergency Docs Privacy PIN status
  await patPage.goto('/profile');
  await patPage.getByText('Account', { exact: true }).click();
  await expect(patPage.locator('#accDocsPinWrap')).toBeVisible();
  await expect(patPage.locator('#profileDocsPinStatus')).toContainText(/active/i);

  // Visiting doctor opens doctor-patient-view -> sees lock screen + Emergency PIN input
  const docContext = await browserWithSession(browser, docApi);
  const docPage = await docContext.newPage();
  await docPage.goto('/doctor-patient-view?pid=' + encodeURIComponent(patUid));
  await expect(docPage.locator('.access-status-pill')).toContainText('Restricted View');
  await expect(docPage.locator('#pinUnlockContainer')).toBeVisible();

  // Wrong PIN shows error and keeps records locked
  await docPage.locator('#doctorPinUnlockInput').fill('111111');
  await docPage.locator('#doctorPinUnlockBtn').click();
  await expect(docPage.locator('#doctorPinError')).toContainText(/Incorrect PIN/i);
  expect((await docApi.get('/api/reports.php?action=get&patient_id=' + encodeURIComponent(patUid))).status()).toBe(403);

  // Correct PIN unlocks documents cleanly in clinic
  await docPage.locator('#doctorPinUnlockInput').fill('787898');
  await docPage.locator('#doctorPinUnlockBtn').click();
  await expect(docPage.locator('.access-status-pill')).toContainText('Unlocked via PIN');
  await docPage.getByText('Patient Uploads', { exact: false }).first().click();
  await expect(docPage.locator('#patientUploadsList')).toContainText('Confidential Lab Report ' + ts);

  // Changing or removing PIN revokes existing doctor PIN grant immediately
  await patPage.goto('/patient-reports');
  await expect(patPage.locator('#docsPinBadge')).toBeVisible();
  await patPage.locator('#btnDocsPinModal').click();
  await patPage.locator('#btnRemoveDocsPin').click();
  await expect(patPage.locator('#docsPinBadge')).toBeHidden();
  expect((await docApi.get('/api/reports.php?action=get&patient_id=' + encodeURIComponent(patUid))).status()).toBe(403);

  await docContext.close();
  await patContext.close();
  await patApi.dispose();
  await docApi.dispose();
});

test('patient views both image and PDF records in-system without any download button', async ({ browser }) => {
  const ts = Date.now();
  const patApi = await loginApi('patient_a');
  const patContext = await browserWithSession(browser, patApi);
  const page = await patContext.newPage();

  // Create clean image PNG and 1-page PDF buffers
  await page.goto('/patient-reports');
  const imgBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  const pdfBuf = buildMinimalPdf();

  expect((await postForm(patApi, 'reports.php', {
    action: 'upload',
    patientId: 'patient_a',
    reportType: 'Patient Upload',
    docCategory: 'NoDownload Image ' + ts,
    file: { name: 'xray.png', mimeType: 'image/png', buffer: imgBuf }
  }, true)).status()).toBe(200);

  expect((await postForm(patApi, 'reports.php', {
    action: 'upload',
    patientId: 'patient_a',
    reportType: 'Patient Upload',
    docCategory: 'NoDownload PDF ' + ts,
    file: { name: 'blood.pdf', mimeType: 'application/pdf', buffer: pdfBuf }
  }, true)).status()).toBe(200);

  await page.reload();
  await page.locator('button.report-tab[data-tab="patient"]').click();

  // 1. View Image inline with zoom controls and NO download link
  const imgCard = page.locator('#list-my-uploads .doc-card', { hasText: 'NoDownload Image ' + ts }).first();
  await imgCard.getByRole('button', { name: /View/i }).click();
  const modal = page.locator('#documentViewerModal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('#blockchain-text')).toContainText('In-system decrypted preview');
  await expect(modal.locator('#viewerInlineImage')).toBeVisible();
  await expect(modal.locator('#viewerZoomLabel')).toHaveText('100%');
  await modal.getByRole('button', { name: 'Zoom in' }).click();
  await expect(modal.locator('#viewerZoomLabel')).toHaveText('120%');
  await expect(modal.getByRole('link', { name: /Download/i })).toHaveCount(0);
  await page.locator('#documentViewerModal .close-modal').click();
  await expect(modal).not.toHaveClass(/active/);

  // 2. View PDF rendered on canvas pages via pdf.js with NO download link
  const pdfCard = page.locator('#list-my-uploads .doc-card', { hasText: 'NoDownload PDF ' + ts }).first();
  await pdfCard.getByRole('button', { name: /View/i }).click();
  await expect(modal).toBeVisible();
  await expect(modal.locator('#viewerPdfPages canvas')).toHaveCount(1);
  await expect(modal.locator('.viewer-page-count')).toHaveText('1 page');
  await expect(modal.getByRole('link', { name: /Download/i })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(modal).not.toHaveClass(/active/);

  await patContext.close();
  await patApi.dispose();
});
