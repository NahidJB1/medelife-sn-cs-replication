const {test, expect} = require('@playwright/test');
test.use({serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur'});

test.beforeEach(async ({page}) => {
  await page.route(/^https:\/\//, route => route.abort());
});

const patient = {uid: 'patient_a', role: 'patient', name: 'Sofia Rahman', email: 'sofia@medelife.test', is_verified: 0, verification_status: 'rejected', rejection_reason: 'ID image was blurry.'};
const pharmacy = {uid: 'pharmacy_a', role: 'pharmacy', name: 'City Care Pharmacy', email: 'care@pharmacy.test', is_verified: 0, verification_status: 'unverified'};

test('profile displays real email, server rejection reason, multi-user angel search, active angel phone, and escaped logs', async ({page}) => {
  const sentRequests = [];
  await page.route('**/api/*.php*', async route => {
    const req = route.request(), url = new URL(req.url());
    let body = {};
    if (url.pathname.endsWith('auth_check.php')) {
      body = {user_uid: patient.uid, user_role: patient.role, user_name: patient.name, user_email: patient.email};
    } else if (url.pathname.endsWith('check_session.php')) {
      body = {user: patient};
    } else if (url.pathname.endsWith('csrf.php')) {
      body = {csrf_token: 'test-token'};
    } else if (url.pathname.endsWith('users.php')) {
      body = patient;
    } else if (url.pathname.endsWith('angel.php')) {
      const action = url.searchParams.get('action');
      if (action === 'get_lists') {
        body = {
          active: [{id: 11, name: 'Nadia Rahman', relationship: 'Sibling', phone_number: '+60123456789', pic: ''}],
          angel_to: [],
          pending: []
        };
      } else if (action === 'search') {
        const users = [
          {uid: 'pat_1', name: 'Ahmad Zaki', profile_pic: ''},
          {uid: 'pat_2', name: 'Ahmad Faiz', profile_pic: ''}
        ];
        body = {status: 'success', user: users[0], users};
      } else if (req.method() === 'POST') {
        sentRequests.push(req.postData());
        body = {status: 'success'};
      }
    } else if (url.pathname.endsWith('clinical_logs.php')) {
      body = [{id: 1, doctor_name: 'Lim', ip_address: '<b>Private</b>', formatted_time: 'Oct 10, 2026', accessed_documents: '<img src=x onerror=alert(1)>'}];
    } else if (url.pathname.endsWith('appointments.php')) {
      body = [{id: 5, doctor_name: 'Lim', preferred_time: '2026-12-01 09:00', status: 'pending'}];
    } else if (url.pathname.endsWith('reports.php')) {
      body = [{id: 9, report_type: 'Report', doc_category: '<b>Blood Test</b>', uploaded_by: 'patient', formatted_date: 'Oct 10, 2026'}];
    }
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  });

  await page.goto('/profile');
  await expect(page.locator('#accEmail')).toHaveValue('sofia@medelife.test');
  await expect(page.locator('#verificationContainer')).toContainText('Verification Rejected');
  await expect(page.locator('#verificationContainer')).toContainText('ID image was blurry.');

  // Verify Detail Information View Mode, Edit Mode, Cancel revert, and Save transition
  await expect(page.locator('#viewMode')).toBeVisible();
  await expect(page.locator('#viewMode')).toContainText('Sofia Rahman');
  await expect(page.locator('#editMode')).toBeHidden();

  await page.locator('#btnEditProfile').click();
  await expect(page.locator('#editMode')).toBeVisible();
  await expect(page.locator('#viewMode')).toBeHidden();
  await page.locator('#inp_height').fill('168 cm');
  await page.locator('#btnCancelProfile').click();
  await expect(page.locator('#viewMode')).toBeVisible();
  await expect(page.locator('#inp_height')).toHaveValue('');

  // Switch to Angel Protocol tab on patient dashboard
  await page.goto('/patient-dashboard');
  await page.locator('.p-nav-item', {hasText: 'Angel Protocol'}).click();
  await expect(page.locator('#activeAngelsList')).toContainText('+60123456789');

  // Search multiple matching patients
  await page.locator('#angelSearchEmail').fill('Ahmad');
  await page.locator('#angelTab').getByRole('button', {name: /Search/}).click();
  await expect(page.locator('#angelSearchResult')).toContainText('Ahmad Zaki');
  await expect(page.locator('#angelSearchResult')).toContainText('Ahmad Faiz');

  // Send request to the second search result
  await page.locator('#newAngelRel_1').selectOption('Friend');
  await page.locator('#newAngelPhone_1').fill('+60198765432');
  await page.locator('#angelSearchResult .angel-item').nth(1).getByRole('button', {name: 'Send Angel Request'}).click();
  await expect(page.locator('#toast-msg')).toHaveText('Angel Request Sent!');
  expect(sentRequests.some(d => d.includes('pat_2') && d.includes('Friend'))).toBe(true);

  // Switch to Log tab and verify HTML is escaped, stats are updated, and search/tabs work
  await page.locator('.p-nav-item', {hasText: 'Log'}).click();
  await expect(page.locator('#viewedLogList')).toContainText('<img src=x onerror=alert(1)>');
  expect(await page.locator('#viewedLogList img').count()).toBe(0);
  await expect(page.locator('#logStatTotal')).toHaveText('3');
  await page.locator('[data-log-tab="all"]').click();
  await expect(page.locator('#allLogList .log-entry-card')).toHaveCount(3);
  await page.locator('#logSearchInput').fill('Blood Test');
  await expect(page.locator('#allLogList .log-entry-card:visible')).toHaveCount(1);
});

test('pharmacy profile hides patient-only tabs and shows pharmacy license verification upload', async ({page}) => {
  await page.route('**/api/*.php*', async route => {
    const url = new URL(route.request().url());
    let body = {};
    if (url.pathname.endsWith('auth_check.php')) {
      body = {user_uid: pharmacy.uid, user_role: pharmacy.role, user_name: pharmacy.name, user_email: pharmacy.email};
    } else if (url.pathname.endsWith('csrf.php')) {
      body = {csrf_token: 'test-token'};
    } else if (url.pathname.endsWith('users.php')) {
      body = pharmacy;
    }
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  });

  await page.goto('/profile');
  await expect(page.locator('#sideName')).toHaveText(pharmacy.name);
  await expect(page.locator('.p-nav-item', {hasText: 'Angel Protocol'})).toHaveCount(0);
  await expect(page.locator('.p-nav-item', {hasText: 'Log'})).toHaveCount(0);

  await page.locator('.p-nav-item', {hasText: 'Account'}).click();
  await expect(page.locator('#doc_id')).toBeAttached();
  await expect(page.locator('#doc_license')).toBeAttached();
});

test('patient schedule cancel button, interactive notifications, and patient-reports upload/delete work', async ({page}) => {
  const actions = [];
  const pendingApt = {id: 77, patient_id: 'patient_a', doctor_id: 'doctor_a', patient_name: 'Sofia Rahman', doctor_name: 'Aisha Farah', status: 'pending', preferred_time: '2027-02-01 at 11:00', request_date: '2026-10-12'};

  await page.route('**/api/*.php*', async route => {
    const req = route.request(), url = new URL(req.url());
    let body = {};
    if (url.pathname.endsWith('check_session.php')) {
      body = {user: {uid: 'patient_a', role: 'patient', name: 'Sofia Rahman'}, status: 'authenticated'};
    } else if (url.pathname.endsWith('csrf.php')) {
      body = {csrf_token: 'test-token'};
    } else if (url.pathname.endsWith('appointments.php')) {
      if (req.method() === 'POST') {
        actions.push(req.postData());
        body = {status: 'success'};
      } else {
        body = [pendingApt];
      }
    } else if (url.pathname.endsWith('angel.php')) {
      body = url.searchParams.get('action') === 'check_emergency' ? {status: 'success', requests: []} : [];
    } else if (url.pathname.endsWith('reports.php')) {
      if (req.method() === 'POST') {
        actions.push(req.postData());
        body = {status: 'success'};
      } else {
        body = [{id: 55, patient_id: 'patient_a', report_type: 'Patient Upload', doc_category: 'Lab Result', uploaded_by: 'patient', formatted_date: 'Oct 12, 2026', file_path: 'api/file.php?path=uploads/reports/test.pdf', is_manual: 0}];
      }
    }
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  });

  await page.goto('/patient-dashboard');
  await expect(page.locator('#sideName')).toHaveText('Sofia Rahman');

  // Open View Schedule and cancel pending appointment
  await page.getByRole('button', {name: /View Schedule/}).click();
  await expect(page).toHaveURL(/my-schedule$/);
  await expect(page.locator('#schedList')).toContainText('2027-02-01 at 11:00');
  const cancelBtn = page.locator('#schedList').getByRole('button', {name: /Cancel Request/});
  await expect(cancelBtn).toBeVisible();
  await cancelBtn.click();
  await expect(page.locator('#toast-msg')).toHaveText('Cancelled');
  expect(actions.some(d => d.includes('cancel') && d.includes('77'))).toBe(true);
  await page.getByRole('link', {name: /Back/}).click();
  await expect(page).toHaveURL(/patient-dashboard$/);

  // Switch to Notifications tab, click appointment card to open schedule page, then return and dismiss notification
  await page.locator('.dashboard-tabs').getByRole('button', {name: 'Notifications'}).click();
  await expect(page.locator('#notificationsStream .notification-card')).toHaveCount(1);
  await page.locator('#notificationsStream .notification-card').first().click();
  await expect(page).toHaveURL(/my-schedule$/);
  await page.getByRole('link', {name: /Back/}).click();
  await expect(page).toHaveURL(/patient-dashboard$/);
  await page.locator('.dashboard-tabs').getByRole('button', {name: 'Notifications'}).click();

  await page.getByRole('button', {name: 'Dismiss notification'}).click();
  await expect(page.locator('#notificationsStream')).toContainText('No recent notifications found.');

  // Navigate to patient-reports, switch to My Uploads, verify Upload Document opens the Document Type popup, then test Delete
  await page.goto('/patient-reports');
  await page.locator('.report-tab', {hasText: 'My Uploads'}).click();
  await expect(page.locator('#list-my-uploads')).toContainText('Lab Result');

  const uploadDocBtn = page.getByRole('button', {name: /Upload Document/});
  await expect(uploadDocBtn).toBeVisible();
  await uploadDocBtn.click();
  await expect(page.locator('#dashboardModal')).toBeVisible();
  await expect(page.locator('#reportType')).toBeVisible();

  await page.locator('#reportType').selectOption('Other');
  await expect(page.locator('#otherTypeContainer')).toBeVisible();
  await page.locator('#reportType').selectOption('X-Ray');
  await expect(page.locator('#otherTypeContainer')).toBeHidden();
  await page.locator('#reportFile').setInputFiles({name: 'xray-chest.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 xray')});
  await page.getByRole('button', {name: 'Secure Upload'}).click();
  await expect(page.locator('#toast-msg')).toHaveText('Document Uploaded!');
  expect(actions.some(d => d && d.includes('Patient Upload') && d.includes('X-Ray'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#dashboardModal')).not.toBeVisible();

  page.once('dialog', d => d.accept());
  await page.locator('#list-my-uploads').getByRole('button', {name: /Delete/}).click();
  await expect(page.locator('#toast-msg')).toHaveText('Document deleted.');
  expect(actions.some(d => d && d.includes('delete_report') && d.includes('55'))).toBe(true);
});

test('saved posts unsave shows undo toast and restores post on undo', async ({page}) => {
  let saved = true;
  const savedPost = {
    id: 99, author_id: 'doctor_a', author_name: 'Dr. Aisha Farah', author_role: 'doctor', author_verified: 1,
    type: 'article', title: 'Managing Hydration', content: 'Drink water regularly.', tags: '#Hydration',
    likes_count: 3, comments_count: 1, liked_by_user: false, saved_by_user: true, is_owner: false,
    created_at: new Date().toISOString(), images: []
  };

  await page.route('**/api/*.php*', async route => {
    const req = route.request(), url = new URL(req.url()), action = url.searchParams.get('action');
    let body = {};
    if (url.pathname.endsWith('check_session.php')) {
      body = {user: {uid: 'patient_a', role: 'patient', name: 'Sofia Rahman', is_verified: 1, community_enabled: 1}};
    } else if (url.pathname.endsWith('csrf.php')) {
      body = {csrf_token: 'test-token'};
    } else if (action === 'get_topics' || action === 'get_notifications') {
      body = [];
    } else if (action === 'get_feed') {
      body = {posts: saved ? [savedPost] : [], next_cursor: null};
    } else if (req.method() === 'POST') {
      saved = !saved;
      body = {status: saved ? 'saved' : 'unsaved'};
    }
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
  });

  await page.goto('/community?tab=saved');
  await expect(page.locator('#post-99')).toBeVisible();

  // Click Saved to unsave
  await page.locator('#post-99').getByRole('button', {name: 'Saved'}).click();
  await expect(page.locator('#post-99')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Removed from saved posts.');

  // Click Undo in toast
  await page.locator('#toast').getByRole('button', {name: 'Undo'}).click();
  await expect(page.locator('#post-99')).toBeVisible();
});
