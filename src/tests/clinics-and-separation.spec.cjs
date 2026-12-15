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

async function loginAsEmail(browser, email, password = 'Test-only-pass-2026!') {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'login', email, password }
  });
  expect(res.status()).toBe(200);
  return { context, page };
}

async function registerVerifiedDoctor(browser, name, email) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const { csrf_token } = await csrfRes.json();
  const res = await page.request.post('/api/auth.php', {
    headers: { 'X-CSRF-Token': csrf_token },
    form: { action: 'register', role: 'doctor', name, email, password: 'Test-only-pass-2026!', phone: '0123456789' }
  });
  expect(res.status()).toBe(200);
  const data = await res.json();
  const uid = data.user.uid;
  runTestDbPhp(`require_once 'api/crypto.php'; $mac = policy_verified_mac(${JSON.stringify(uid)}, 'doctor', 1); db_query("UPDATE users SET is_verified=1, verified_mac=?, verification_status='approved' WHERE uid=?", [$mac, ${JSON.stringify(uid)}]);`);
  return { context, page, uid, name, email };
}

test('Patient Dashboard Pharmacy & Clinic label, Find Doctors sort removal, and no doctors listed as Clinics', async ({ browser }) => {
  const pat = await loginAsEmail(browser, 'patient_a@example.test');
  try {
    await pat.page.goto('/patient-dashboard');
    await pat.page.waitForFunction(() => !!window.dashboardReady);
    await pat.page.evaluate(() => window.dashboardReady);
    await expect(pat.page.locator('#btnQuickPharmacy h4')).toHaveText('Pharmacy and Clinic');

    await pat.page.goto('/find-doctors');
    const sortOptions = await pat.page.locator('#doctorSort option').allInnerTexts();
    expect(sortOptions).not.toContain('Verified First');
    expect(sortOptions).toEqual(['Earliest Available', 'Name (A-Z)']);

    await pat.page.goto('/patient-pharmacy');
    await expect(pat.page.locator('h1')).toContainText('Pharmacy & Clinic');
    const nearbyClinicsRes = await pat.page.request.get('/api/pharmacy.php?action=get_nearby&type=clinic');
    expect(nearbyClinicsRes.status()).toBe(200);
    const nearbyClinicsJson = await nearbyClinicsRes.json();
    expect((nearbyClinicsJson.items || []).some(it => it.uid === 'doctor_a')).toBe(false);
    expect((nearbyClinicsJson.fallback_items || []).some(it => it.uid === 'doctor_a')).toBe(false);
  } finally {
    await pat.context.close();
  }
});

test('Full Clinic workflow: 100% profile + no-website, verification, invite, 1-clinic cap, admin role change, chamber vs clinic profile, and patient booking', async ({ browser }) => {
  const suffix = Date.now();
  const drCreator = await registerVerifiedDoctor(browser, `Clinic Founder ${suffix}`, `clinic_founder_${suffix}@example.test`);
  const drInvitee = await registerVerifiedDoctor(browser, `Clinic Member ${suffix}`, `clinic_member_${suffix}@example.test`);
  const drOther = await registerVerifiedDoctor(browser, `Clinic Rival ${suffix}`, `clinic_rival_${suffix}@example.test`);
  const adminSess = await loginAsEmail(browser, 'admin_a@example.test');
  const patSess = await loginAsEmail(browser, 'patient_a@example.test');

  const clinicName = `Harbor Care Clinic ${suffix}`;
  const clinicAddr = `No. 42 Jalan Ampang, 50450 Kuala Lumpur`;
  let createdClinicUid = '';
  let secondClinicUid = '';

  try {
    // 1. Doctor sidebar has Clinic -> navigate to doctor-clinic
    await drCreator.page.goto('/doctor-dashboard');
    await drCreator.page.locator('.sidebar .nav-item', { hasText: 'Clinic' }).click();
    await drCreator.page.waitForURL(/doctor-clinic/, { timeout: 10000 });

    // Submit disabled until 100% complete; checking "I don't have a website" hits 100%
    await expect(drCreator.page.locator('#btnCreateClinicSubmit')).toBeDisabled();
    await drCreator.page.locator('#clinicNameInput').fill(clinicName);
    await drCreator.page.locator('#clinicLicenseInput').fill(`LIC-${suffix}`);
    await drCreator.page.locator('#clinicEmailInput').fill(`contact_${suffix}@clinic.test`);
    await drCreator.page.locator('#clinicPhoneInput').fill('+60321459900');
    await drCreator.page.locator('#clinicLocationInput').fill('Kuala Lumpur');
    await drCreator.page.locator('.clinic-preset-chip', { hasText: '24/7 Open' }).click();
    await expect(drCreator.page.locator('#clinicHoursInput')).toHaveValue('Everyday: Open 24 Hours');
    await drCreator.page.locator('.clinic-hour-remove').first().click();
    await expect(drCreator.page.locator('#clinicHoursInput')).toHaveValue('');
    await drCreator.page.locator('.clinic-day-shortcut', { hasText: 'Weekdays' }).click();
    await drCreator.page.locator('#btnAddClinicHoursSlot').click();
    await drCreator.page.locator('#clinicDayCircles .clinic-day-pill[data-day="Sat"]').click();
    await drCreator.page.locator('#clinicCloseH').selectOption('01');
    await drCreator.page.locator('#btnAddClinicHoursSlot').click();
    await expect(drCreator.page.locator('#clinicHoursInput')).toHaveValue('Mon - Fri: 09:00 AM - 06:00 PM | Sat: 09:00 AM - 01:00 PM');
    await drCreator.page.locator('#clinicAddressInput').fill(clinicAddr);
    await expect(drCreator.page.locator('#btnCreateClinicSubmit')).toBeDisabled();
    await drCreator.page.locator('#clinicNoWebsiteCheck').check();
    await expect(drCreator.page.locator('#clinicProfileCompletionPct')).toHaveText('100%');
    await expect(drCreator.page.locator('#btnCreateClinicSubmit')).toBeEnabled();

    await drCreator.page.locator('#btnCreateClinicSubmit').click();
    await expect(drCreator.page.getByText('Your Role: Admin')).toBeVisible({ timeout: 10000 });
    await expect(drCreator.page.getByText('Register & Verify Clinic Account')).toBeVisible();

    const creatorStatusRes = await drCreator.page.request.get('/api/clinic.php?action=get_my_status');
    createdClinicUid = (await creatorStatusRes.json()).clinic.uid;

    // Unverified clinic is hidden from public Clinics directory
    const dirBeforeRes = await patSess.page.request.get(`/api/clinic.php?action=get_directory&search=${encodeURIComponent(clinicName)}`);
    expect((await dirBeforeRes.json()).clinics.length).toBe(0);

    // 2. Upload registration documents & Admin verifies clinic via Admin Dashboard Verification Center
    const dummyPng = await patSess.page.screenshot({ clip: { x: 0, y: 0, width: 10, height: 10 } });
    await drCreator.page.locator('#docClinicLicenseFile').setInputFiles({ name: 'license.png', mimeType: 'image/png', buffer: dummyPng });
    await drCreator.page.locator('#docClinicPremisesFile').setInputFiles({ name: 'premises.png', mimeType: 'image/png', buffer: dummyPng });
    await drCreator.page.locator('#btnSubmitClinicDocs').click();
    await expect(drCreator.page.getByText('Verification Pending Review')).toBeVisible({ timeout: 10000 });
    await expect(drCreator.page.locator('#clinicVerifyDocsForm')).toHaveCount(0);
    const dupVerifyCsrf = (await (await drCreator.page.request.get('/api/csrf.php')).json()).csrf_token;
    const dupVerifyRes = await drCreator.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': dupVerifyCsrf },
      multipart: {
        action: 'submit_verification',
        doc_clinic_license: { name: 'license.png', mimeType: 'image/png', buffer: dummyPng },
        doc_clinic_premises: { name: 'premises.png', mimeType: 'image/png', buffer: dummyPng }
      }
    });
    expect(dupVerifyRes.status()).toBe(409);
    const creatorDocChip = drCreator.page.locator('a.consent-chip', { hasText: 'Clinic Trade / Medical License (PENDING)' });
    await expect(creatorDocChip).toBeVisible();
    const creatorDocHref = await creatorDocChip.getAttribute('href');
    expect((await drCreator.page.request.get('/' + creatorDocHref)).status()).toBe(200);

    await adminSess.page.goto('/admin/admin_dashboard.php');
    await adminSess.page.locator('.nav-links li[data-target="section-verifications"]').click();
    await expect(adminSess.page.locator('#section-verifications')).toHaveClass(/active/);
    await adminSess.page.locator('#filter-verify-role').selectOption('clinic');
    const clinicVerifyRow = adminSess.page.locator('#master-verify-table tr', { hasText: clinicName });
    await expect(clinicVerifyRow).toBeVisible({ timeout: 10000 });
    await expect(clinicVerifyRow).toContainText('Clinic');
    await clinicVerifyRow.getByRole('button', { name: 'Review' }).click();
    await expect(adminSess.page.locator('#document-modal')).toHaveClass(/active/);
    await expect(adminSess.page.locator('#doc-user-credentials')).toContainText('No website');
    await expect(adminSess.page.locator('#document-grid .doc-preview-card')).toHaveCount(2);
    await adminSess.page.locator('#doc-approve-btn').click();
    await expect(adminSess.page.locator('#document-modal')).not.toHaveClass(/active/);

    await drCreator.page.reload();
    await expect(drCreator.page.getByText('Verified Clinic')).toBeVisible({ timeout: 10000 });

    // Admin edits Clinic Profile Details & saves
    await drCreator.page.locator('.clinic-seg-btn', { hasText: 'Clinic Profile' }).click();
    await drCreator.page.locator('#btnEditClinicProfile').click();
    await expect(drCreator.page.locator('#clinicEditProfileForm')).toBeVisible();
    await drCreator.page.locator('#clinicServicesInput').fill('General Practice, ECG, Vaccination');
    await drCreator.page.locator('#clinicAboutInput').fill('Comprehensive primary family healthcare.');
    await drCreator.page.locator('#btnSaveClinicProfile').click();
    await expect(drCreator.page.locator('#clinicProfileViewMode')).toContainText('General Practice, ECG, Vaccination', { timeout: 10000 });
    await expect(drCreator.page.locator('#clinicProfileViewMode')).toContainText('Comprehensive primary family healthcare.');

    // 3. Creator/Admin invites drInvitee by searching username/name
    await drCreator.page.locator('.clinic-seg-btn', { hasText: 'Doctors & Roles' }).click();
    await drCreator.page.locator('#clinicInviteSearchInput').fill(drInvitee.name);
    await drCreator.page.locator('#btnSearchClinicDoctors').click();
    const docRow = drCreator.page.locator('.clinic-member-card', { hasText: drInvitee.name });
    await expect(docRow).toBeVisible();
    await docRow.getByRole('button', { name: 'Invite' }).click();
    await expect(drCreator.page.getByText('Pending Outgoing Invitations')).toBeVisible({ timeout: 10000 });

    // drInvitee opens Clinic -> Join a Clinic -> Accepts invitation
    await drInvitee.page.goto('/doctor-clinic?view=join');
    const invCard = drInvitee.page.locator('.clinic-member-card', { hasText: clinicName });
    await expect(invCard).toBeVisible();
    await invCard.getByRole('button', { name: 'Accept Invitation' }).click();
    await expect(drInvitee.page.getByText('Your Role: Doctor')).toBeVisible({ timeout: 10000 });

    // 4. Enforce 1-clinic cap: drInvitee cannot create or join a second clinic
    const invCsrf = (await (await drInvitee.page.request.get('/api/csrf.php')).json()).csrf_token;
    const doubleCreateRes = await drInvitee.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': invCsrf },
      form: {
        action: 'create_clinic',
        name: 'Second Illegal Clinic',
        license_no: 'LIC-2',
        email: 'two@clinic.test',
        phone: '+60311112222',
        location: 'KL',
        address: 'Address 2',
        operating_hours: '9-5',
        no_website: '1'
      }
    });
    expect(doubleCreateRes.status()).toBe(409);

    // Even a second clinic created by drOther cannot invite drInvitee into an active second clinic
    const otherCsrf = (await (await drOther.page.request.get('/api/csrf.php')).json()).csrf_token;
    const secondCreate = await drOther.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': otherCsrf },
      form: {
        action: 'create_clinic',
        name: `Rival Clinic ${suffix}`,
        license_no: `RLIC-${suffix}`,
        email: `rival_${suffix}@clinic.test`,
        phone: '+60399998888',
        location: 'Penang',
        address: 'Jalan Burma',
        operating_hours: '9-5',
        no_website: '1'
      }
    });
    secondClinicUid = (await secondCreate.json()).clinic_uid;
    runTestDbPhp(`db_query("UPDATE clinics SET is_verified=1, verification_status='approved' WHERE uid=?", [${JSON.stringify(secondClinicUid)}]);`);
    const doubleInviteRes = await drOther.page.request.post('/api/clinic.php', {
      headers: { 'X-CSRF-Token': otherCsrf },
      form: { action: 'invite_doctor', doctor_uid: drInvitee.uid }
    });
    expect(doubleInviteRes.status()).toBe(409);

    // 5. Creator Admin promotes drInvitee from Doctor -> Admin
    await drCreator.page.reload();
    await drCreator.page.locator('.clinic-seg-btn', { hasText: 'Doctors & Roles' }).click();
    const memberCard = drCreator.page.locator('.clinic-member-card', { hasText: drInvitee.name });
    await memberCard.locator('select').selectOption('admin');
    await memberCard.getByRole('button', { name: 'Save' }).click();

    await drInvitee.page.reload();
    await expect(drInvitee.page.getByText('Your Role: Admin')).toBeVisible({ timeout: 10000 });

    // 6. Doctor profile separates Chamber (doctor-editable) vs Clinic Name & Address (read-only from Clinic)
    await drInvitee.page.goto('/profile.html');
    await drInvitee.page.locator('#btnEditProfile').click();
    await drInvitee.page.locator('#addr_inst').fill('Suite 9B Tower');
    await drInvitee.page.locator('#addr_road').fill('Jalan Tun Razak');
    await drInvitee.page.locator('#addr_area').fill('KL Sentral');
    await drInvitee.page.locator('#editFormFooter button[type="submit"]').click();
    await expect(drInvitee.page.locator('.field-label', { hasText: 'Chamber (Personal)' })).toBeVisible();
    await expect(drInvitee.page.getByText('Suite 9B Tower, Jalan Tun Razak, KL Sentral')).toBeVisible();
    const clinicField = drInvitee.page.locator('.field-item', { hasText: 'Clinic Name & Address' });
    await expect(clinicField).toBeVisible();
    await expect(clinicField).toContainText(clinicName);

    // 7. Patient views verified clinic profile (including clinic doctors) on /patient-pharmacy & books with preferred doctor/service
    await patSess.page.goto('/patient-pharmacy');
    const clinicCard = patSess.page.locator('#clinicsDirectoryGrid .pharm-card', { hasText: clinicName });
    await expect(clinicCard).toBeVisible({ timeout: 10000 });
    await clinicCard.getByRole('button', { name: 'View Profile' }).click();
    await expect(patSess.page.locator('#pharmacyDetailModal')).toHaveClass(/active/);
    await expect(patSess.page.locator('#pharmacyModalContent')).toContainText(`Dr. ${drCreator.name}`);
    await expect(patSess.page.locator('#pharmacyModalContent')).toContainText(`Dr. ${drInvitee.name}`);
    await patSess.page.locator('#pharmacyModalContent').getByRole('button', { name: /Book Clinic Appointment/i }).click();
    await expect(patSess.page.locator('#bookClinicDocSelect')).toBeVisible();
    await patSess.page.locator('#bookClinicDocSelect').selectOption(drInvitee.uid);
    await patSess.page.locator('#bookClinicServiceInput').fill('General Practice');
    await patSess.page.locator('#bookClinicNotesInput').fill('General checkup request');
    await patSess.page.locator('#btnSubmitBookClinic').click();
    await expect(patSess.page.locator('#pharmacyDetailModal')).not.toHaveClass(/active/);

    // Promoted Admin accepts & confirms schedule, then marks visit completed with visit notes
    await drInvitee.page.goto('/doctor-clinic');
    const bookingCard = drInvitee.page.locator('.clinic-booking-card', { hasText: 'Sofia Rahman' }).first();
    await expect(bookingCard).toBeVisible({ timeout: 10000 });
    await expect(bookingCard).toContainText('General Practice');
    await bookingCard.getByRole('button', { name: /Accept & Save Schedule/i }).click();
    await expect(bookingCard).toContainText('ACCEPTED');
    await bookingCard.locator('input[id^="clinicVisitNotes_"]').fill('Consultation complete, follow-up in 2 weeks.');
    await bookingCard.getByRole('button', { name: /Mark Completed/i }).click();
    await expect(bookingCard).toContainText('COMPLETED');

    // Patient verifies completed clinic visit & notes on /my-schedule
    await patSess.page.goto('/my-schedule');
    const schedCard = patSess.page.locator('.schedule-card', { hasText: clinicName });
    await expect(schedCard).toBeVisible({ timeout: 10000 });
    await expect(schedCard).toContainText('Completed');
    await expect(schedCard).toContainText('General Practice');
    await expect(schedCard).toContainText('Consultation complete, follow-up in 2 weeks.');
  } finally {
    await drCreator.context.close();
    await drInvitee.context.close();
    await drOther.context.close();
    await adminSess.context.close();
    await patSess.context.close();
    const cleanClinics = [createdClinicUid, secondClinicUid].filter(Boolean);
    if (cleanClinics.length) {
      const ph = cleanClinics.map(() => '?').join(',');
      runTestDbPhp(`
        db_query("DELETE FROM clinic_appointments WHERE clinic_uid IN ($ph)", ${JSON.stringify(cleanClinics)});
        db_query("DELETE FROM clinic_members WHERE clinic_uid IN ($ph)", ${JSON.stringify(cleanClinics)});
        db_query("DELETE FROM verification_documents WHERE role='clinic' AND uid IN ($ph)", ${JSON.stringify(cleanClinics)});
        db_query("DELETE FROM clinics WHERE uid IN ($ph)", ${JSON.stringify(cleanClinics)});
      `.replace(/\$ph/g, ph));
    }
    const cleanDocs = [drCreator.uid, drInvitee.uid, drOther.uid].filter(Boolean);
    runTestDbPhp(`db_query("DELETE FROM users WHERE uid IN (?,?,?)", ${JSON.stringify(cleanDocs)});`);
  }
});
