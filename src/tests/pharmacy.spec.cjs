const { test, expect } = require('./fixtures.cjs');

async function newSession(browser, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    timezoneId: 'Asia/Kuala_Lumpur',
    viewport
  });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  return { context, page, errors };
}

async function guestSession(browser, viewport = { width: 1440, height: 900 }) {
  const s = await newSession(browser, viewport);
  const csrfRes = await s.page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await s.page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'guest_login' }
  });
  expect(res.status(), await res.text()).toBe(200);
  return s;
}

async function loginAs(browser, emailPrefix, viewport = { width: 1440, height: 900 }) {
  const s = await newSession(browser, viewport);
  const csrfRes = await s.page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const loginRes = await s.page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: {
      action: 'login',
      email: emailPrefix.includes('@') ? emailPrefix : `${emailPrefix}@example.test`,
      password: 'Test-only-pass-2026!'
    }
  });
  expect(loginRes.status(), await loginRes.text()).toBe(200);
  return s;
}

async function registerPharmacy(browser, name, email) {
  const s = await newSession(browser);
  const csrfRes = await s.page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await s.page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: {
      action: 'register',
      role: 'pharmacy',
      name,
      email,
      password: 'Test-only-pass-2026!',
      phone: '+60311112222',
      regNum: 'PHARM-TEST-991'
    }
  });
  expect(res.status(), await res.text()).toBe(200);
  const data = await res.json();
  expect(data.status).toBe('success');
  return { ...s, uid: data.user.uid, email };
}

async function revokeAllPatientShares(patientPage) {
  const listRes = await patientPage.request.get('/api/pharmacy.php?action=list_rx_shares');
  if (listRes.status() !== 200) return;
  const listData = await listRes.json();
  const shares = Array.isArray(listData.shares) ? listData.shares : [];
  if (!shares.some(s => s.effective_status === 'active')) return;
  const csrf = (await (await patientPage.request.get('/api/csrf.php')).json()).csrf_token;
  for (const s of shares) {
    if (s.effective_status === 'active') {
      await patientPage.request.post('/api/pharmacy.php', {
        headers: { 'X-CSRF-Token': csrf },
        form: { action: 'revoke_rx_share', share_id: String(s.id) }
      });
    }
  }
}

test('pharmacy dashboard mini-profile opens responsive Pharmacy Establishment Profile, saves all details, and renders Red Plus badge', async ({ browser }) => {
  const pharm = await loginAs(browser, 'pharmacy_a');
  try {
    await pharm.page.goto('/pharmacy-dashboard');
    await expect(pharm.page.locator('#sideName')).toContainText('Test Pharmacy');
    await expect(pharm.page.locator('#sideName .badge-pharmacy svg.pharmacy-plus-svg')).toBeVisible();
    await expect(pharm.page.locator('#welcomeTitle .badge-pharmacy svg.pharmacy-plus-svg')).toBeVisible();
    await expect(pharm.page.locator('#pharmacyVerifyBanner')).toBeHidden();
    await expect(pharm.page.locator('#pharmacyOverviewCard')).toHaveCount(0);
    await expect(pharm.page.locator('#actionGrid')).not.toContainText('Pharmacy Profile');
    await expect(pharm.page.locator('#actionGrid')).not.toContainText('Pharmacy Directory');
    await pharm.page.locator('.brand').click();
    await expect(pharm.page).toHaveURL(/\/pharmacy-dashboard/);

    // Clicking sidebar mini-profile opens Pharmacy Profile page
    await pharm.page.locator('.user-mini-profile').click();
    await expect(pharm.page).toHaveURL(/\/profile$/);
    await expect(pharm.page.locator('#headerName .badge-pharmacy svg.pharmacy-plus-svg')).toBeVisible();
    await expect(pharm.page.locator('#viewMode')).toBeVisible();

    // Verify edit flow, reject unsafe website first via API check, then save full establishment details
    const csrf = (await (await pharm.page.request.get('/api/csrf.php')).json()).csrf_token;
    const badWebsite = await pharm.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': csrf },
      form: { action: 'update_profile', uid: 'pharmacy_a', website: 'javascript:alert(1)' }
    });
    expect(badWebsite.status()).toBe(422);

    await pharm.page.locator('#btnEditProfile').click();
    await expect(pharm.page.locator('#editMode')).toBeVisible();

    await pharm.page.locator('#inp_establishedYear').fill('2008');
    await pharm.page.locator('#inp_phone').fill('+60 3 2222 8888');
    await pharm.page.locator('#inp_website').fill('https://careplus-rx.example.com');
    await pharm.page.locator('#inp_about').fill('Licensed community compounding and 24-hour dispensary.');
    await pharm.page.locator('#inp_location').fill('Bangsar South, Kuala Lumpur');
    await pharm.page.locator('#inp_address').fill('No 8, Jalan Kerinchi, 59200 Kuala Lumpur');

    await pharm.page.getByRole('button', { name: /24\/7 Everyday/ }).click();
    await pharm.page.locator('#serviceSelect').selectOption('24/7 Emergency Counter');
    await pharm.page.locator('#serviceInputArea .btn-add-tag').click();
    await pharm.page.locator('#serviceSelect').selectOption('Home Delivery');
    await pharm.page.locator('#serviceInputArea .btn-add-tag').click();

    await pharm.page.locator('#inp_social_facebook').fill('https://facebook.com/careplusrx');
    await pharm.page.locator('#inp_social_instagram').fill('https://instagram.com/careplusrx');
    await pharm.page.locator('#inp_social_x').fill('https://x.com/careplusrx');
    await pharm.page.locator('#inp_social_linkedin').fill('https://linkedin.com/company/careplusrx');
    await pharm.page.locator('#inp_social_whatsapp').fill('+60 12-555 7788');

    const savePromise = pharm.page.waitForResponse(r => r.url().includes('users.php') && r.request().method() === 'POST');
    await pharm.page.getByRole('button', { name: 'Save Changes' }).click();
    const saveRes = await savePromise;
    expect(saveRes.status()).toBe(200);
    await expect(pharm.page.locator('#viewMode')).toBeVisible();

    // Reload to confirm persistence in MariaDB
    await pharm.page.reload();
    await expect(pharm.page.locator('#viewMode')).toContainText('2008');
    await expect(pharm.page.locator('#viewMode')).toContainText('Bangsar South, Kuala Lumpur');
    await expect(pharm.page.locator('#viewMode')).toContainText('24/7');
    await expect(pharm.page.locator('#viewMode')).toContainText('24/7 Emergency Counter');
    await expect(pharm.page.locator('#viewMode')).toContainText('Home Delivery');
    await expect(pharm.page.locator('#viewMode a[href*="wa.me/60125557788"]')).toHaveCount(1);

    // Dashboard stays streamlined without Establishment Profile card
    await pharm.page.goto('/pharmacy-dashboard');
    await expect(pharm.page.locator('#pharmacyOverviewCard')).toHaveCount(0);

    // Mobile responsive layout & drawer test at 390px
    await pharm.page.setViewportSize({ width: 390, height: 900 });
    await pharm.page.locator('.mobile-menu-btn').click();
    await expect(pharm.page.locator('#sidebar')).toHaveClass(/active/);
    expect(await pharm.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await pharm.page.goto('/profile');
    await expect(pharm.page.locator('#viewMode')).toBeVisible();
    expect(await pharm.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    expect(pharm.errors).toEqual([]);
  } finally {
    await pharm.context.close();
  }
});

test('patient-authorized Rx lookup enforces consent, code expiry/revocation, and direct authorization', async ({ browser }) => {
  const doctor = await loginAs(browser, 'doctor_a');
  const patient = await loginAs(browser, 'patient_a');
  const pharm = await loginAs(browser, 'pharmacy_a');

  try {
    await revokeAllPatientShares(patient.page);

    // Ensure patient_a has a real uploaded avatar so we verify Pharmacy receives HTTP 200 on shared patient avatar
    const patCsrfAvatar = (await (await patient.page.request.get('/api/csrf.php')).json()).csrf_token;
    const pngBase64 = await patient.page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 16; c.height = 16;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(0, 0, 16, 16);
      return c.toDataURL('image/png').split(',')[1];
    });
    const tinyPng = Buffer.from(pngBase64, 'base64');
    const avRes = await patient.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': patCsrfAvatar },
      multipart: {
        action: 'update_profile',
        uid: 'patient_a',
        profile_pic: { name: 'patient-av.png', mimeType: 'image/png', buffer: tinyPng }
      }
    });
    expect(avRes.status(), await avRes.text()).toBe(200);

    // Seed a fresh Prescription from verified doctor_a for patient_a
    const docCsrf = (await (await doctor.page.request.get('/api/csrf.php')).json()).csrf_token;
    const rxText = 'Amoxicillin 500mg TDS x 5 days [RX-E2E-TEST]';
    const rxRes = await doctor.page.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: {
        action: 'manual',
        patientId: 'patient_a',
        content: rxText
      }
    });
    expect(rxRes.status(), await rxRes.text()).toBe(200);

    // Without consent: pharmacy cannot inspect prescriptions, cannot search patient, and cannot access general history
    const unconsentedRx = await pharm.page.request.get('/api/reports.php?action=get_prescriptions&patient_id=patient_a');
    expect(unconsentedRx.status()).toBe(403);
    const unconsentedAll = await pharm.page.request.get('/api/reports.php?patient_id=patient_a');
    expect(unconsentedAll.status()).toBe(403);
    const unconsentedSearch = await (await pharm.page.request.get('/api/users.php?action=search&q=patient_a')).json();
    expect(unconsentedSearch).toEqual([]);

    // 1. Patient generates an Rx Access Code via patient-reports UI
    await patient.page.goto('/patient-reports?tab=pharmacy');
    await expect(patient.page.locator('#pharmacyShareDocs')).toBeVisible();
    await patient.page.getByRole('button', { name: 'Generate Rx Code' }).click();
    await expect(patient.page.locator('#generatedRxCodeBanner')).toBeVisible();
    const rxCode = (await patient.page.locator('#generatedRxCodeBanner strong').innerText()).trim();
    expect(rxCode).toMatch(/^RX[A-Z0-9]{12}$/);

    // Pharmacy looks up patient_a with the Rx Access Code (only RX Code box is rendered)
    await pharm.page.goto('/pharmacy-dashboard');
    await pharm.page.getByText('Search Patient', { exact: true }).click();
    await expect(pharm.page.locator('#sInput')).toHaveCount(0);
    await pharm.page.locator('#rxCodeInput').fill(rxCode);
    await pharm.page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(pharm.page.locator('#searchResults')).toContainText('Sofia Rahman');
    await expect(pharm.page.locator('#searchResults')).toContainText('Authorized Patient');
    await pharm.page.locator('#searchResults').getByRole('button', { name: 'View Rx' }).first().click();
    await expect(pharm.page.locator('#documentViewerModal')).toBeVisible();
    await expect(pharm.page.locator('#docViewerContent')).toContainText(rxText);
    await pharm.page.locator('#documentViewerModal .close-modal').click();

    // Patient revokes code -> pharmacy loses access immediately
    await patient.page.locator('#list-pharmacy-shares').getByRole('button', { name: /Revoke/ }).first().click();
    await expect(patient.page.locator('#toast-msg')).toHaveText('Pharmacy access revoked.');
    const revokedRx = await pharm.page.request.get(`/api/reports.php?action=get_prescriptions&patient_id=patient_a&access_code=${encodeURIComponent(rxCode)}`);
    expect(revokedRx.status()).toBe(403);

    await pharm.page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(pharm.page.locator('#searchResults')).toContainText('No patient-authorized prescription share matched');

    // 2. Direct pharmacy authorization via patient-reports UI grants prescription access cleanly
    await patient.page.locator('#sharePharmacySelect').selectOption('pharmacy_a');
    await patient.page.getByRole('button', { name: 'Authorize Pharmacy' }).click();
    await expect(patient.page.locator('#toast-msg')).toHaveText('Pharmacy authorized to view selected prescriptions.');

    const directRxRes = await pharm.page.request.get('/api/reports.php?action=get_prescriptions&patient_id=patient_a');
    expect(directRxRes.status()).toBe(200);
    const directRxRows = await directRxRes.json();
    expect(directRxRows.some(r => String(r.content || '').includes(rxText))).toBe(true);

    expect(doctor.errors).toEqual([]);
    expect(patient.errors).toEqual([]);
    expect(pharm.errors).toEqual([]);
  } finally {
    await revokeAllPatientShares(patient.page);
    await doctor.context.close();
    await patient.context.close();
    await pharm.context.close();
  }
});

test('public Pharmacy Directory filters, shows Red Plus profile details, and lets patients authorize directly', async ({ browser }) => {
  const guest = await guestSession(browser, { width: 390, height: 900 });
  const patient = await loginAs(browser, 'patient_a');
  const pendingPharm = await registerPharmacy(browser, 'Hidden Unverified Rx', `unverified_rx_${Date.now()}@example.test`);

  try {
    // Unverified pharmacy is excluded from public directory and public profile lookup
    const unverifiedProfile = await guest.page.request.get(`/api/pharmacy.php?action=get_public_profile&uid=${encodeURIComponent(pendingPharm.uid)}`);
    expect(unverifiedProfile.status()).toBe(404);
    const dirRes = await (await guest.page.request.get('/api/pharmacy.php?action=get_directory&search=Hidden+Unverified')).json();
    expect(dirRes.pharmacies).toEqual([]);

    // Guest browses /find-pharmacies at 390px without overflow and deep-links directly to pharmacy_a
    await guest.page.goto('/find-pharmacies?uid=pharmacy_a');
    await expect(guest.page.locator('#pharmacyDetailModal')).toBeVisible();
    await expect(guest.page.locator('#pharmacyModalContent')).toContainText('Test Pharmacy');
    await expect(guest.page.locator('#pharmacyModalContent .badge-pharmacy svg.pharmacy-plus-svg')).toBeVisible();
    await expect(guest.page.locator('#pharmacyModalContent')).toContainText('Bangsar South, Kuala Lumpur');
    await expect(guest.page.locator('#pharmacyModalContent')).toContainText('24/7 Emergency Counter');
    expect(await guest.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Patient opens Quick Actions -> Pharmacy dedicated page with Nearby Clinics + Find a Pharmacy Directory built in
    await patient.page.goto('/patient-dashboard');
    await patient.page.locator('#btnQuickPharmacy').click();
    await expect(patient.page).toHaveURL(/\/patient-pharmacy$/);
    await expect(patient.page.locator('#pharmHubPanelNearby')).toBeVisible();

    await patient.page.locator('.pharm-chip[data-filter="24_7"]').click();
    await patient.page.locator('#pharmacySearch').fill('Bangsar South');
    await expect(patient.page.locator('#pharmaciesGrid .pharm-card')).toHaveCount(1);
    await expect(patient.page.locator('#pharmaciesGrid .pharm-card .badge-pharmacy svg.pharmacy-plus-svg')).toBeVisible();

    await patient.page.getByRole('button', { name: 'View Pharmacy Profile' }).first().click();
    await expect(patient.page.locator('#pharmacyDetailModal')).toBeVisible();
    await patient.page.getByRole('button', { name: /Authorize for My Rx/ }).click();
    await expect(patient.page.locator('#toast-msg')).toContainText('can now view your doctor prescriptions.');

    expect(guest.errors).toEqual([]);
    expect(patient.errors).toEqual([]);
  } finally {
    await revokeAllPatientShares(patient.page);
    const admin = await loginAs(browser, 'admin_a');
    const csrf = (await (await admin.page.request.get('/api/csrf.php')).json()).csrf_token;
    await admin.page.request.post('/api/admin_actions.php', {
      headers: { 'X-CSRF-Token': csrf },
      form: { action: 'suspend', uid: pendingPharm.uid, reason: 'Cleanup disposable test pharmacy', duration_days: 1 }
    });
    await admin.context.close();
    await guest.context.close();
    await patient.context.close();
    await pendingPharm.context.close();
  }
});

test('pharmacy has patient-equivalent Community access with Red Plus badge, and Admin Verification Center supports Pharmacy accounts', async ({ browser }) => {
  const uniqueTag = Date.now();
  const pendName = `Sunrise Care Rx ${uniqueTag}`;
  const pharm = await loginAs(browser, 'pharmacy_a');
  const patient = await loginAs(browser, 'patient_a');
  const pendingPharm = await registerPharmacy(browser, pendName, `sunrise_rx_${uniqueTag}@example.test`);
  const admin = await loginAs(browser, 'admin_a');
  let createdPostId = null;

  try {
    // Pharmacies cannot publish doctor-only medical articles
    const csrf = (await (await pharm.page.request.get('/api/csrf.php')).json()).csrf_token;
    const articleRes = await pharm.page.request.post('/api/community.php', {
      headers: { 'X-CSRF-Token': csrf },
      form: { action: 'create_post', type: 'article', title: 'Forbidden', content: 'Should fail' }
    });
    expect(articleRes.status()).toBe(403);

    // Pharmacy publishes a Community question via UI and receives Red Plus verified badge
    await pharm.page.goto('/community');
    await pharm.page.getByRole('button', { name: 'Create post' }).click();
    await expect(pharm.page).toHaveURL(/\/create-post$/);
    const postTitle = `Pharmacy Supply Update ${Date.now()}`;
    await pharm.page.getByLabel('A short title').fill(postTitle);
    await pharm.page.getByPlaceholder(/Give a little context/).fill('Sharing tips on keeping inhaler spacers clean.');
    await pharm.page.getByLabel('Topics').fill('#GeneralHealth');
    const createResPromise = pharm.page.waitForResponse(r => r.url().includes('community.php') && r.request().method() === 'POST');
    await pharm.page.getByRole('button', { name: 'Publish post' }).click();
    const createRes = await createResPromise;
    expect(createRes.status()).toBe(200);
    createdPostId = (await createRes.json()).post_id;

    const card = pharm.page.locator(`#post-${createdPostId}`);
    await expect(card).toBeVisible();
    await expect(card.locator('.verified--pharmacy svg.icon--pharmacy-plus')).toBeVisible();

    // Visit Settings & Insights pages just like patient accounts
    await pharm.page.goto('/settings');
    await expect(pharm.page.getByText('Dark appearance')).toBeVisible();
    await pharm.page.goto('/insights');
    await expect(pharm.page.locator('.eyebrow')).toHaveText('YOUR INSIGHTS');

    // Patient viewing verified pharmacy community profile sees Red Plus badge and "Pharmacy info" directory link
    await patient.page.goto('/community-profile?uid=pharmacy_a');
    await expect(patient.page.locator('.verified--pharmacy svg.icon--pharmacy-plus').first()).toBeVisible();
    await expect(patient.page.getByRole('link', { name: 'Pharmacy info' })).toHaveAttribute('href', 'find-pharmacies?uid=pharmacy_a');

    // Pending pharmacy submits verification license -> Admin Verification Center & Pharmacy Directory manage it
    const pendCsrf = (await (await pendingPharm.page.request.get('/api/csrf.php')).json()).csrf_token;
    const submitRes = await pendingPharm.page.request.post('/api/submit_verification.php', {
      headers: { 'X-CSRF-Token': pendCsrf },
      multipart: {
        doc_id: { name: 'id.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') },
        doc_license: { name: 'license.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }
      }
    });
    expect(submitRes.status(), await submitRes.text()).toBe(200);

    // Unverified pharmacy sees verification prompt and is blocked from Rx lookup
    await pendingPharm.page.goto('/pharmacy-dashboard');
    await expect(pendingPharm.page.locator('#pharmacyVerifyBanner')).toBeVisible();
    expect((await pendingPharm.page.request.get('/api/reports.php?action=get_prescriptions&patient_id=patient_a')).status()).toBe(403);

    // Admin reviews pending pharmacy in Verification Center and checks #section-pharmacies Directory
    await admin.page.goto('/admin/admin_dashboard.php');
    await admin.page.locator('li[data-target="section-verifications"]').click();
    const queueRow = admin.page.locator('#section-verifications tbody tr', { hasText: pendName });
    await expect(queueRow).toContainText('Pharmacy');
    await queueRow.getByRole('button', { name: /Review/ }).click();
    await expect(admin.page.locator('#doc-modal-title')).toContainText(pendName);
    await admin.page.getByRole('button', { name: /Approve & Verify/ }).click();

    await admin.page.locator('li[data-target="section-pharmacies"]').click();
    await admin.page.locator('#search-all-pharmacies').fill(pendName);
    const dirRow = admin.page.locator('#all-pharmacies-table-body tr', { hasText: pendName });
    await expect(dirRow).toContainText('Verified');

    expect(pharm.errors).toEqual([]);
    expect(patient.errors).toEqual([]);
    expect(pendingPharm.errors).toEqual([]);
    expect(admin.errors).toEqual([]);
  } finally {
    if (createdPostId) {
      const csrf = (await (await pharm.page.request.get('/api/csrf.php')).json()).csrf_token;
      await pharm.page.request.post('/api/community.php', {
        headers: { 'X-CSRF-Token': csrf },
        form: { action: 'delete_post', postId: String(createdPostId) }
      });
    }
    const admCsrf = (await (await admin.page.request.get('/api/csrf.php')).json()).csrf_token;
    await admin.page.request.post('/api/admin_actions.php', {
      headers: { 'X-CSRF-Token': admCsrf },
      form: { action: 'suspend', uid: pendingPharm.uid, reason: 'Cleanup verification test pharmacy', duration_days: 1 }
    });
    await pharm.context.close();
    await patient.context.close();
    await pendingPharm.context.close();
    await admin.context.close();
  }
});

test('patient Pharmacy hub shows Nearby pharmacies & clinics (text + GPS distance) responsively at 390px', async ({ browser }) => {
  const { execFileSync } = require('child_process');
  const patient = await loginAs(browser, 'patient_a');
  const pharm = await loginAs(browser, 'pharmacy_a');
  const doctor = await loginAs(browser, 'doctor_a');
  const admin = await loginAs(browser, 'admin_a');
  const guest = await guestSession(browser, { width: 390, height: 900 });
  let createdClinicUid = '';
  const clinicName = `KL Nearby Clinic ${Date.now()}`;

  try {
    // Save realistic Bangsar South / KL coordinates on pharmacy_a and create a real verified Clinic nearby
    const pharmCsrf = (await (await pharm.page.request.get('/api/csrf.php')).json()).csrf_token;
    const pSave = await pharm.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': pharmCsrf },
      form: {
        action: 'update_profile',
        uid: 'pharmacy_a',
        location: 'Bangsar South, Kuala Lumpur',
        address: 'No 8, Jalan Kerinchi, 59200 Kuala Lumpur',
        latitude: '3.1125000',
        longitude: '101.6650000'
      }
    });
    expect(pSave.status(), await pSave.text()).toBe(200);

    const docCsrf = (await (await doctor.page.request.get('/api/csrf.php')).json()).csrf_token;
    const createRes = await doctor.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: {
        action: 'create_clinic',
        name: clinicName,
        license_no: `CLN-${Date.now()}`,
        email: 'nearby-clinic@example.test',
        phone: '+60 3 2288 7700',
        location: 'KL Sentral, Kuala Lumpur',
        address: 'No 12, Jalan Stesen Sentral, 50470 Kuala Lumpur',
        operating_hours: 'Mon-Sun 08:00-22:00',
        no_website: '1',
        latitude: '3.1400000',
        longitude: '101.6900000'
      }
    });
    expect(createRes.status(), await createRes.text()).toBe(200);
    const createJson = await createRes.json();
    createdClinicUid = createJson.clinic_uid;

    const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const docUpload = await doctor.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      multipart: {
        action: 'submit_verification',
        clinic_uid: createdClinicUid,
        doc_clinic_license: { name: 'license.png', mimeType: 'image/png', buffer: tinyPng },
        doc_clinic_premises: { name: 'premises.png', mimeType: 'image/png', buffer: tinyPng }
      }
    });
    expect(docUpload.status(), await docUpload.text()).toBe(200);

    const adminCsrf = (await (await admin.page.request.get('/api/csrf.php')).json()).csrf_token;
    const approveRes = await admin.page.request.post('/api/verify_user_action.php', {
      headers: { 'X-CSRF-Token': adminCsrf },
      form: { uid: createdClinicUid, role: 'clinic', action: 'approve', reason: '' }
    });
    expect(approveRes.status(), await approveRes.text()).toBe(200);

    // Reject invalid coordinates on update_profile
    const badCoord = await pharm.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': pharmCsrf },
      form: { action: 'update_profile', uid: 'pharmacy_a', latitude: '190.5' }
    });
    expect(badCoord.status()).toBe(422);

    // Patient opens Pharmacy hub on desktop + mobile (390px) and filters All / Pharmacies / Clinics + GPS
    await patient.page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (success) => {
            success({ coords: { latitude: 3.1130, longitude: 101.6660 } });
          }
        }
      });
    });

    await patient.page.setViewportSize({ width: 390, height: 900 });
    await patient.page.goto('/patient-dashboard');
    await patient.page.locator('#btnQuickPharmacy').click();
    await expect(patient.page).toHaveURL(/\/patient-pharmacy$/);
    await expect(patient.page.locator('#nearbyProvidersResults')).toContainText('Test Pharmacy');

    // Area text search filters accurately
    await patient.page.locator('#nearbyLocationInput').fill('Bangsar South');
    await patient.page.locator('#btnSearchNearby').click();
    await expect(patient.page.locator('#nearbyProvidersResults')).toContainText('Test Pharmacy');

    // Switch type tabs: Clinics vs Pharmacies vs All (Doctors must NOT show up as Clinics)
    await patient.page.locator('#nearbyLocationInput').fill('');
    await patient.page.locator('.nearby-type-pill[data-nearby-type="clinic"]').click();
    await expect(patient.page.locator('#nearbyProvidersResults')).toContainText(clinicName);
    await expect(patient.page.locator('#nearbyProvidersResults')).toContainText('Clinic');
    await expect(patient.page.locator('#nearbyProvidersResults')).not.toContainText('Clinic / Doctor');
    await expect(patient.page.locator('#nearbyProvidersResults')).not.toContainText('Aisha Farah');
    await expect(patient.page.locator('#nearbyProvidersResults .nearby-provider-card[data-entity-type="pharmacy"]')).toHaveCount(0);

    await patient.page.locator('.nearby-type-pill[data-nearby-type="all"]').click();
    await expect(patient.page.locator('#nearbyProvidersResults .nearby-provider-card[data-entity-type="pharmacy"]')).not.toHaveCount(0);
    await expect(patient.page.locator('#nearbyProvidersResults .nearby-provider-card[data-entity-type="clinic"]')).not.toHaveCount(0);

    // Use GPS -> shows distance in km (pharmacy_a is ~0.12 km away vs verified Clinic ~4 km)
    await patient.page.locator('#btnUseBrowserGps').click();
    await expect(patient.page.locator('#nearbyReferenceBanner')).toContainText('Sorted by distance');
    await expect(patient.page.locator('#nearbyProvidersResults')).toContainText('km away');
    await expect(patient.page.locator('#nearbyProvidersResults .nearby-provider-card .badge-pharmacy svg.pharmacy-plus-svg').first()).toBeVisible();

    // Responsive check at 390px on page: zero horizontal overflow
    expect(await patient.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Guest clicking Bar Code sees login prompt rather than minting a barcode
    await guest.page.goto('/patient-dashboard');
    await guest.page.locator('#btnQuickPharmacy').click();
    await expect(guest.page).toHaveURL(/\/patient-pharmacy$/);
    await expect(guest.page.locator('#pharmHubPanelNearby')).toBeVisible();
    await guest.page.locator('#pharmHubTabBtnBarcode').click();
    await expect(guest.page.locator('#rxBarcodeGuestGate')).toBeVisible();

    expect(patient.errors).toEqual([]);
    expect(pharm.errors).toEqual([]);
    expect(doctor.errors).toEqual([]);
    expect(admin.errors).toEqual([]);
    expect(guest.errors).toEqual([]);
  } finally {
    await revokeAllPatientShares(patient.page);
    await patient.context.close();
    await pharm.context.close();
    await doctor.context.close();
    await admin.context.close();
    await guest.context.close();
    if (createdClinicUid) {
      const escaped = createdClinicUid.replace(/[^a-zA-Z0-9_-]/g, '');
      execFileSync('wsl', [
        'mysql', 'medelife_test', '-e',
        `DELETE FROM clinic_appointments WHERE clinic_uid='${escaped}'; DELETE FROM clinic_members WHERE clinic_uid='${escaped}'; DELETE FROM verification_documents WHERE role='clinic' AND uid='${escaped}'; DELETE FROM clinics WHERE uid='${escaped}';`
      ]);
    }
  }
});

test('patient Rx Bar Code strictly exposes From Doctor Prescriptions only, and Pharmacy Scan decodes via live camera & PNG upload', async ({ browser }) => {
  const uniqueTag = Date.now();
  const doctor = await loginAs(browser, 'doctor_a');
  const patient = await loginAs(browser, 'patient_a');
  const pharm = await loginAs(browser, 'pharmacy_a');
  const pendingPharm = await registerPharmacy(browser, `Unverified Scan ${uniqueTag}`, `unverified_scan_${uniqueTag}@example.test`);

  try {
    await revokeAllPatientShares(patient.page);

    // Ensure patient_a has a real uploaded avatar so we verify Pharmacy receives HTTP 200 on shared patient avatar
    const patCsrfAvatar = (await (await patient.page.request.get('/api/csrf.php')).json()).csrf_token;
    const pngBase64 = await patient.page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 16; c.height = 16;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(0, 0, 16, 16);
      return c.toDataURL('image/png').split(',')[1];
    });
    const tinyPng = Buffer.from(pngBase64, 'base64');
    const avRes = await patient.page.request.post('/api/users.php', {
      headers: { 'X-CSRF-Token': patCsrfAvatar },
      multipart: {
        action: 'update_profile',
        uid: 'patient_a',
        profile_pic: { name: 'patient-av.png', mimeType: 'image/png', buffer: tinyPng }
      }
    });
    expect(avRes.status(), await avRes.text()).toBe(200);

    // Seed 3 distinct clinical items + 1 doctors_only prescription for patient_a:
    // 1. From Doctor -> Prescription (SHOULD be visible to pharmacy)
    const docCsrf = (await (await doctor.page.request.get('/api/csrf.php')).json()).csrf_token;
    const rxText = `Metformin 500mg BD [${uniqueTag}]`;
    const rxRes = await doctor.page.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: { action: 'manual', patientId: 'patient_a', content: rxText }
    });
    expect(rxRes.status(), await rxRes.text()).toBe(200);

    // 2. From Doctor -> Medical Report / Lab Result (MUST BE HIDDEN from pharmacy)
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    const labTitle = `Lab Hemoglobin Panel ${uniqueTag}`;
    const labRes = await doctor.page.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      multipart: {
        action: 'upload',
        patientId: 'patient_a',
        reportType: 'Report',
        docCategory: labTitle,
        uploadedBy: 'doctor',
        file: { name: 'lab.pdf', mimeType: 'application/pdf', buffer: validPdf }
      }
    });
    expect(labRes.status(), await labRes.text()).toBe(200);

    // 3. Patient Self-Upload (MUST BE HIDDEN from pharmacy)
    const selfCat = `Self Upload Note ${uniqueTag}`;
    const patCsrf = (await (await patient.page.request.get('/api/csrf.php')).json()).csrf_token;
    const selfUploadRes = await patient.page.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': patCsrf },
      multipart: {
        action: 'upload',
        patientId: 'patient_a',
        reportType: 'Patient Upload',
        docCategory: selfCat,
        uploadedBy: 'patient',
        file: { name: 'patient-note.pdf', mimeType: 'application/pdf', buffer: validPdf }
      }
    });
    expect(selfUploadRes.status(), await selfUploadRes.text()).toBe(200);

    // Find the stored private file_path of the Lab Report and Self Upload to test direct file.php rejection too
    const patReportsRes = await patient.page.request.get('/api/reports.php?patient_id=patient_a&viewer=patient');
    const patReportsText = await patReportsRes.text();
    expect(patReportsRes.status(), patReportsText).toBe(200);
    const patReports = JSON.parse(patReportsText);
    const labDoc = patReports.find(d => d.doc_category === labTitle && d.uploaded_by === 'doctor');
    const selfDoc = patReports.find(d => d.doc_category === selfCat && d.uploaded_by === 'patient');
    expect(labDoc).toBeTruthy();
    expect(selfDoc).toBeTruthy();

    // Patient opens Quick Actions -> Pharmacy page -> Bar Code
    await patient.page.goto('/patient-dashboard');
    await patient.page.locator('#btnQuickPharmacy').click();
    await expect(patient.page).toHaveURL(/\/patient-pharmacy$/);
    await patient.page.locator('#pharmHubTabBtnBarcode').click();
    await expect(patient.page.locator('#patientRxBarcodeCanvas')).toBeVisible();
    await expect(patient.page.locator('#patientRxCodeText')).toHaveText(/^RX[A-Z0-9]{12}$/);

    const barcodeValue = (await patient.page.locator('#patientRxCodeText').innerText()).trim();
    // Extract exact PNG image exported by Code-128 barcode canvas for upload scan test
    const barcodeDataUrl = await patient.page.evaluate(() => document.getElementById('patientRxBarcodeCanvas').toDataURL('image/png'));
    const barcodePngBuffer = Buffer.from(barcodeDataUrl.split(',')[1], 'base64');

    // Unverified pharmacy cannot use Scan or resolve_barcode API
    await pendingPharm.page.goto('/pharmacy-dashboard');
    await pendingPharm.page.locator('#btnQuickScanBarcode').click();
    await expect(pendingPharm.page.locator('#toast-msg')).toContainText('Verify your pharmacy account');
    const unverifiedApi = await pendingPharm.page.request.post('/api/pharmacy.php', {
      headers: { 'X-CSRF-Token': (await (await pendingPharm.page.request.get('/api/csrf.php')).json()).csrf_token },
      form: { action: 'resolve_barcode', code: barcodeValue }
    });
    expect(unverifiedApi.status()).toBe(403);

    // 1. Verified pharmacy uses Quick Actions -> Scan with virtual camera stream rendering the Code-128 barcode
    await pharm.page.addInitScript((codeToRender) => {
      if (!navigator.mediaDevices) navigator.mediaDevices = {};
      navigator.mediaDevices.getUserMedia = async () => {
        const camCanvas = document.createElement('canvas');
        if (window.MEDeLIFECode128) {
          window.MEDeLIFECode128.renderToCanvas(camCanvas, codeToRender, {
            moduleWidth: 3,
            barHeight: 110,
            quietModules: 14,
            showText: false
          });
        }
        const ctx = camCanvas.getContext('2d');
        const ticker = setInterval(() => {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, 2, 2);
        }, 120);
        const stream = camCanvas.captureStream(5);
        stream.getTracks().forEach(t => {
          const origStop = t.stop.bind(t);
          t.stop = () => { clearInterval(ticker); origStop(); };
        });
        return stream;
      };
    }, barcodeValue);

    await pharm.page.setViewportSize({ width: 390, height: 900 });
    await pharm.page.goto('/pharmacy-dashboard');
    await pharm.page.locator('#btnQuickScanBarcode').click();
    await expect(pharm.page.locator('#dashboardModal')).toBeVisible({ timeout: 10000 });
    await expect(pharm.page.locator('#modalContent')).toContainText('Sofia Rahman');
    await expect(pharm.page.locator('#modalContent')).toContainText('From Doctor — Prescriptions only');
    await expect(pharm.page.locator('#modalContent')).not.toContainText(labTitle);
    await expect(async () => {
      const avatarLoaded = await pharm.page.locator('.rx-patient-banner img').evaluate(img => Boolean(img.complete && img.naturalWidth > 0 && img.src.includes('access_code=')));
      expect(avatarLoaded).toBe(true);
    }).toPass({ timeout: 5000 });

    await pharm.page.locator('#modalContent').getByRole('button', { name: /View Rx/ }).first().click();
    await expect(pharm.page.locator('#documentViewerModal')).toBeVisible();
    await expect(pharm.page.locator('#docViewerContent')).toContainText(rxText);
    await pharm.page.locator('#documentViewerModal .close-modal').click();
    await pharm.page.locator('#dashboardModal .close-modal').click();
    expect(await pharm.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // 2. Upload Barcode Image fallback decodes the downloaded Code-128 PNG and enforces strict scope
    await pharm.page.setViewportSize({ width: 1440, height: 900 });
    // Break camera so Scan stays open for PNG upload testing
    await pharm.page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new Error('Simulated camera denied'); };
    });
    await pharm.page.locator('#btnQuickScanBarcode').click();
    await expect(pharm.page.locator('#rxScannerModal')).toBeVisible();
    await pharm.page.locator('#rxBarcodeImageInput').setInputFiles({
      name: 'rx-barcode.png',
      mimeType: 'image/png',
      buffer: barcodePngBuffer
    });
    await expect(pharm.page.locator('#dashboardModal')).toBeVisible({ timeout: 10000 });
    await expect(pharm.page.locator('#modalContent')).toContainText('From Doctor — Prescriptions only');
    await expect(pharm.page.locator('#modalContent')).not.toContainText(labTitle);

    // API boundary checks: resolve_barcode never returns Medical Reports, Lab Results, or Patient Uploads,
    // and direct file.php access to labDoc/selfDoc with the barcode returns 403
    const pCsrf = (await (await pharm.page.request.get('/api/csrf.php')).json()).csrf_token;
    const scanApiRes = await pharm.page.request.post('/api/pharmacy.php', {
      headers: { 'X-CSRF-Token': pCsrf },
      form: { action: 'resolve_barcode', code: barcodeValue }
    });
    expect(scanApiRes.status()).toBe(200);
    const scanPayload = await scanApiRes.json();
    expect(scanPayload.prescriptions.length).toBeGreaterThan(0);
    expect(scanPayload.prescriptions.every(p => p.uploaded_by === 'doctor' && p.report_type === 'Prescription')).toBe(true);
    expect(scanPayload.prescriptions.some(p => p.id === labDoc.id || p.id === selfDoc.id)).toBe(false);

    const labFileAttempt = await pharm.page.request.get(`/${labDoc.file_path}&access_code=${encodeURIComponent(barcodeValue)}`);
    expect(labFileAttempt.status()).toBe(403);
    const selfFileAttempt = await pharm.page.request.get(`/${selfDoc.file_path}&access_code=${encodeURIComponent(barcodeValue)}`);
    expect(selfFileAttempt.status()).toBe(403);

    // 3. Rotating barcode ("New Bar Code") revokes the previous barcode immediately
    await patient.page.getByRole('button', { name: 'New Bar Code' }).click();
    await expect(patient.page.locator('#toast-msg')).toContainText('New Rx Bar Code generated');
    const rotatedCode = (await patient.page.locator('#patientRxCodeText').innerText()).trim();
    expect(rotatedCode).toMatch(/^RX[A-Z0-9]{12}$/);
    expect(rotatedCode).not.toBe(barcodeValue);

    const oldBarcodeAfterRotate = await pharm.page.request.post('/api/pharmacy.php', {
      headers: { 'X-CSRF-Token': pCsrf },
      form: { action: 'resolve_barcode', code: barcodeValue }
    });
    expect(oldBarcodeAfterRotate.status()).toBe(404);

    // 4. Revoking barcode invalidates even the rotated code
    await patient.page.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(patient.page.locator('#toast-msg')).toHaveText('Rx Bar Code revoked.');
    const revokedRes = await pharm.page.request.post('/api/pharmacy.php', {
      headers: { 'X-CSRF-Token': pCsrf },
      form: { action: 'resolve_barcode', code: rotatedCode }
    });
    expect(revokedRes.status()).toBe(404);

    expect(doctor.errors).toEqual([]);
    expect(patient.errors).toEqual([]);
    expect(pharm.errors).toEqual([]);
    expect(pendingPharm.errors).toEqual([]);
  } finally {
    await revokeAllPatientShares(patient.page);
    const admin = await loginAs(browser, 'admin_a');
    const admCsrf = (await (await admin.page.request.get('/api/csrf.php')).json()).csrf_token;
    await admin.page.request.post('/api/admin_actions.php', {
      headers: { 'X-CSRF-Token': admCsrf },
      form: { action: 'suspend', uid: pendingPharm.uid, reason: 'Cleanup unverified scan pharmacy', duration_days: 1 }
    });
    await admin.context.close();
    await doctor.context.close();
    await patient.context.close();
    await pharm.context.close();
    await pendingPharm.context.close();
  }
});
