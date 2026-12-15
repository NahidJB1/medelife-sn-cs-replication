const {test, expect} = require('./fixtures.cjs');

async function loginAs(browser, emailPrefix) {
  const context = await browser.newContext({serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur'});
  const page = await context.newPage();
  await page.route(/^https:\/\//, route => route.abort());
  const csrfRes = await page.request.get('/api/csrf.php');
  const {csrf_token} = await csrfRes.json();
  const loginRes = await page.request.post('/api/auth.php', {
    headers: {'X-CSRF-Token': csrf_token},
    form: {action: 'login', email: `${emailPrefix}@example.test`, password: 'Test-only-pass-2026!'}
  });
  expect(loginRes.status()).toBe(200);
  return {context, page};
}

test('live E2E: Quick Actions, Angel Protocol, and full Patient-Doctor appointment/upload/prescription/emergency workflow', async ({browser}) => {
  test.setTimeout(90000);

  const patA = await loginAs(browser, 'patient_a'); // Sofia Rahman
  const patB = await loginAs(browser, 'patient_b'); // Daniel Lim
  const docA = await loginAs(browser, 'doctor_a');  // Dr. Aisha Farah

  try {
    // 1. ANGEL PROTOCOL: patient_a searches for patient_b ("Daniel"), sends request, patient_b accepts
    await patA.page.goto('/patient-dashboard');
    await expect(patA.page.locator('#sideName')).toHaveText('Sofia Rahman');
    await patA.page.locator('.p-nav-item', {hasText: 'Angel Protocol'}).click();

    await patA.page.locator('#angelSearchEmail').fill('Daniel');
    await patA.page.locator('#angelTab').getByRole('button', {name: /Search/}).click();
    await expect(patA.page.locator('#angelSearchResult')).toContainText('Daniel Lim');

    await patA.page.locator('#newAngelRel').selectOption('Sibling');
    await patA.page.locator('#newAngelPhone').fill('+60123456789');
    await patA.page.locator('#angelSearchResult').getByRole('button', {name: 'Send Angel Request'}).click();
    await expect(patA.page.locator('#toast-msg')).toHaveText('Angel Request Sent!');

    // patient_b checks dashboard Notifications, sees New Angel Request, goes to Angel Protocol and accepts
    await patB.page.goto('/patient-dashboard');
    await expect(patB.page.locator('#sideName')).toHaveText('Daniel Lim');
    await patB.page.locator('.dashboard-tabs').getByRole('button', {name: 'Notifications'}).click();
    await expect(patB.page.locator('#notificationsStream')).toContainText('New Angel Request');
    await expect(patB.page.locator('#notificationsStream')).toContainText('Sofia Rahman');

    await patB.page.locator('.p-nav-item', {hasText: 'Angel Protocol'}).click();
    await patB.page.locator('.a-nav-item', {hasText: 'Pending Requests'}).click();
    await expect(patB.page.locator('#pendingAngelsList')).toContainText('Sofia Rahman');
    await patB.page.locator('#pendingAngelsList').getByRole('button', {name: 'Accept'}).click();
    await expect(patB.page.locator('#toast-msg')).toContainText('Accepted successfully');

    // patient_a verifies Daniel Lim is now in My Active Angels with phone number displayed
    await patA.page.locator('.a-nav-item', {hasText: 'My Active Angels'}).click();
    await expect(patA.page.locator('#activeAngelsList')).toContainText('Daniel Lim');
    await expect(patA.page.locator('#activeAngelsList')).toContainText('Sibling - +60123456789');

    // 2. DOCTOR SCHEDULE SETUP: doctor_a configures schedule so patient_b can book on any day
    const docCsrf = (await (await docA.page.request.get('/api/csrf.php')).json()).csrf_token;
    const schedRes = await docA.page.request.post('/api/users.php', {
      headers: {'X-CSRF-Token': docCsrf},
      form: {
        action: 'update_profile',
        name: 'Aisha Farah',
        specialist: 'Cardiology',
        degrees: 'MBBS | MD',
        address: 'Heart Care Institute | Jalan Ampang | Kuala Lumpur',
        phone: '+60312345678',
        time: 'Mon: 09:00 AM - 05:00 PM | Tue: 09:00 AM - 05:00 PM | Wed: 09:00 AM - 05:00 PM | Thu: 09:00 AM - 05:00 PM | Fri: 09:00 AM - 05:00 PM | Sat: 09:00 AM - 05:00 PM | Sun: 09:00 AM - 05:00 PM'
      }
    });
    expect(schedRes.status()).toBe(200);

    // 3. PATIENT QUICK ACTIONS & BOOKING: patient_b books an appointment with Dr. Aisha Farah (Keep Private initially)
    await patB.page.goto('/find-doctors');
    await expect(patB.page.locator('#doctorsGrid')).toContainText('Dr. Aisha Farah');
    await patB.page.locator('.doctor-card', {hasText: 'Dr. Aisha Farah'}).getByRole('button', {name: 'Book Appointment'}).click();
    await expect(patB.page).toHaveURL(/book-appointment\?uid=doctor_a/);
    await expect(patB.page.locator('#bookingDateSelect')).toBeEnabled();
    const firstAvailableDate = await patB.page.locator('#bookingDateSelect option').nth(2).getAttribute('value');
    await patB.page.locator('#bookingDateSelect').selectOption(firstAvailableDate);
    await patB.page.locator('#bookingTimeSelect').selectOption('10:00');
    await patB.page.locator('input[name="docShare"][value="false"]').check();
    await patB.page.getByRole('button', {name: 'Confirm Booking'}).click();
    await expect(patB.page.locator('#toast-msg')).toContainText('Request Sent Successfully!');

    // patient_b checks Quick Actions -> View Schedule on patient-dashboard
    await patB.page.goto('/patient-dashboard');
    await patB.page.getByRole('button', {name: /View Schedule/}).click();
    await expect(patB.page).toHaveURL(/my-schedule$/);
    await expect(patB.page.locator('#schedList')).toContainText('Dr. Aisha Farah');
    await expect(patB.page.locator('#schedList')).toContainText('Pending');
    await expect(patB.page.locator('#schedList').getByRole('button', {name: /Cancel Request/})).toBeVisible();
    await patB.page.getByRole('link', {name: /Back/}).click();
    await expect(patB.page).toHaveURL(/patient-dashboard$/);

    // 4. DOCTOR QUICK ACTIONS: doctor_a accepts pending request on Requests page, and requests record access on Bookings page
    await docA.page.goto('/doctor-dashboard');
    await expect(docA.page.locator('#sideName')).toHaveText('Aisha Farah');
    await docA.page.getByRole('button', {name: /Requests Pending/}).click();
    await expect(docA.page).toHaveURL(/doctor-requests$/);
    await expect(docA.page.locator('#doctorQrBtn')).toBeVisible();
    const patBRow = docA.page.locator('#appointmentsPageList .appt-card', {hasText: 'Daniel Lim'});
    await expect(patBRow).toBeVisible();
    await patBRow.getByRole('button', {name: 'Accept', exact: true}).click();
    await expect(docA.page.locator('#appointmentsPageList')).toContainText('No appointments');
    await docA.page.getByRole('link', {name: /Back/}).click();
    await expect(docA.page).toHaveURL(/doctor-dashboard$/);

    await docA.page.getByRole('button', {name: /View Bookings/}).click();
    await expect(docA.page).toHaveURL(/doctor-bookings$/);
    const confirmedRow = docA.page.locator('#appointmentsPageList .appt-card', {hasText: 'Daniel Lim'});
    await expect(confirmedRow).toContainText('Patient records are private');
    await confirmedRow.getByRole('button', {name: 'Request record access'}).click();
    await expect(docA.page.locator('#appointmentsPageList')).toContainText('waiting for patient consent');

    // 5. PATIENT CONSENTS & UPLOADS REPORT: patient_b allows access in View Schedule & uploads a PDF report
    await patB.page.getByRole('button', {name: /View Schedule/}).click();
    await expect(patB.page).toHaveURL(/my-schedule$/);
    await expect(patB.page.locator('#schedList')).toContainText('requests file access');
    await patB.page.locator('#schedList').getByRole('button', {name: 'Allow', exact: true}).click();
    await expect(patB.page.locator('#toast-msg')).toHaveText('Allowed');
    await patB.page.getByRole('link', {name: /Back/}).click();
    await expect(patB.page).toHaveURL(/patient-dashboard$/);

    await patB.page.getByRole('button', {name: /Upload Report/}).click();
    await patB.page.locator('#reportType').selectOption('Blood Test');
    await patB.page.locator('#reportFile').setInputFiles({
      name: 'daniel-blood-test.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF')
    });
    await patB.page.getByRole('button', {name: 'Secure Upload'}).click();
    await expect(patB.page.locator('#toast-msg')).toHaveText('Document Uploaded!');

    // 6. DOCTOR VIEWS PATIENT RECORDS & WRITES PRESCRIPTION:
    await docA.page.reload();
    const unlockedRow = docA.page.locator('#appointmentsPageList .appt-card', {hasText: 'Daniel Lim'});
    await unlockedRow.getByRole('link', {name: 'Open patient'}).click();
    await expect(docA.page).toHaveURL(/doctor-patient-view\?pid=patient_b/);
    await expect(docA.page.locator('#headerPatientName')).toHaveText('Daniel Lim');

    // Check Patient Uploads tab
    await docA.page.locator('.m-tab-item', {hasText: 'Patient Uploads'}).click();
    await expect(docA.page.locator('#patientUploadsList')).toContainText('Blood Test');

    // Write a new prescription
    await docA.page.locator('.m-tab-item', {hasText: 'Prescriptions'}).click();
    await docA.page.getByRole('button', {name: /Write New Prescription/}).click();
    await docA.page.locator('#rxBody').fill('1. Tab Paracetamol 500mg - TDS x 3 days\n2. Plenty of oral fluids');
    await docA.page.getByRole('button', {name: 'Save Prescription'}).click();
    await expect(docA.page.locator('#toast-msg')).toHaveText('Prescription Saved');

    // Open the written prescription in the viewer modal and verify doctor details & content render
    await expect(docA.page.locator('#prescHistoryList')).toContainText('Prescription');
    await docA.page.locator('#prescHistoryList').getByRole('button', {name: 'View'}).first().click();
    await expect(docA.page.locator('#documentViewerModal')).toBeVisible();
    await expect(docA.page.locator('#docViewerContent')).toContainText('Tab Paracetamol 500mg');
    await expect(docA.page.locator('#docViewerContent')).toContainText('Heart Care Institute');
    await docA.page.locator('#documentViewerModal .close-modal').click();

    // 7. PATIENT VIEWS DOCTOR PRESCRIPTION & MANAGES UPLOADS IN PATIENT-REPORTS:
    await patB.page.goto('/patient-reports');
    await expect(patB.page.locator('#list-prescriptions')).toContainText('Prescription');
    await patB.page.locator('#list-prescriptions').getByRole('button', {name: /View/}).first().click();
    await expect(patB.page.locator('#documentViewerModal')).toBeVisible();
    await expect(patB.page.locator('#docViewerContent')).toContainText('Tab Paracetamol 500mg');
    await patB.page.locator('#documentViewerModal .close-modal').click();

    await patB.page.locator('.report-tab', {hasText: 'My Uploads'}).click();
    await expect(patB.page.locator('#list-my-uploads')).toContainText('Blood Test');

    // 8. EMERGENCY ANGEL PROTOCOL WORKFLOW:
    // Restrict patient_a's appointment share_docs to 0 so patient_a's profile is locked to doctor_a
    const patACsrf = (await (await patA.page.request.get('/api/csrf.php')).json()).csrf_token;
    await patA.page.request.post('/api/angel.php', {
      headers: {'X-CSRF-Token': patACsrf},
      form: {action: 'block_doctor', patient_uid: 'patient_a', doctor_uid: 'nobody_uid'}
    });
    // Set share_docs=0 on patient_a's appointment with doctor_a by triggering request_access + deny
    await docA.page.request.post('/api/appointments.php', {
      headers: {'X-CSRF-Token': docCsrf},
      form: {action: 'request_access', id: 1}
    });
    await patA.page.request.post('/api/appointments.php', {
      headers: {'X-CSRF-Token': patACsrf},
      form: {action: 'access_response', id: 1, allow: 'false'}
    });

    // doctor_a opens patient_a's profile -> sees Profile Locked -> clicks Request Emergency Access
    await docA.page.goto('/doctor-patient-view?pid=patient_a');
    await expect(docA.page.locator('#mainProfileContainer')).toContainText('Profile Locked');
    await docA.page.getByRole('button', {name: /Request Emergency Access/}).click();
    await expect(docA.page.locator('#emergencyAccessContainer')).toContainText('Alert sent to Angels.');

    // patient_b (Sofia's active Angel) goes to patient-dashboard and approves the Emergency Access Request modal
    await patB.page.goto('/patient-dashboard');
    const emModal = patB.page.locator('.emergency-modal-overlay.active');
    await expect(emModal).toBeVisible({timeout: 10000});
    await expect(emModal).toContainText('EMERGENCY ACCESS REQUEST');
    await expect(emModal).toContainText('Sofia Rahman');
    await emModal.getByRole('button', {name: /Approve/}).click();
    await expect(patB.page.locator('#toast-msg')).toHaveText('Request APPROVED');

    // doctor_a reloads patient_a's profile -> now UNLOCKED by Angel approval!
    await docA.page.reload();
    await expect(docA.page.locator('#mainProfileContainer')).toContainText('Write New Prescription');

    // 9. DETAIL INFORMATION & LOG VERIFICATION (patient_b & patient_a):
    // patient_b updates Detail Information via View -> Edit -> Save flow
    await patB.page.goto('/profile');
    await expect(patB.page.locator('#viewMode')).toBeVisible();
    await patB.page.locator('#btnEditProfile').click();
    await expect(patB.page.locator('#editMode')).toBeVisible();
    await patB.page.locator('#inp_bloodGroup').selectOption('O+');
    await patB.page.locator('#inp_height').fill('175 cm');
    await patB.page.locator('#inp_weight').fill('70');
    await patB.page.locator('#editFormFooter').getByRole('button', {name: /Save Changes/}).click();
    await expect(patB.page.locator('#toast-msg')).toHaveText('Saved Successfully');
    await expect(patB.page.locator('#viewMode')).toBeVisible();
    await expect(patB.page.locator('#viewMode')).toContainText('175 cm');
    await expect(patB.page.locator('#viewMode')).toContainText('70 kg');

    // patient_b opens Log tab and verifies all activities are recorded in the audit log
    await patB.page.goto('/patient-dashboard');
    await patB.page.locator('.p-nav-item', {hasText: 'Log'}).click();
    await expect(patB.page.locator('#viewedLogList')).toContainText('Written prescription issued');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Patient clinical profile viewed');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Health document uploaded');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Medical record sharing granted');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Consultation appointment accepted');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Consultation appointment requested');
    await expect(patB.page.locator('#viewedLogList')).toContainText('Profile details updated');

    // patient_a opens Log tab and verifies emergency access & Angel events are recorded
    await patA.page.goto('/patient-dashboard');
    await patA.page.locator('.p-nav-item', {hasText: 'Log'}).click();
    await expect(patA.page.locator('#viewedLogList')).toContainText('Emergency access approved by Angel');
    await expect(patA.page.locator('#viewedLogList')).toContainText('Emergency record access requested');
    await expect(patA.page.locator('#viewedLogList')).toContainText('Angel caregiver connection accepted');
    await expect(patA.page.locator('#viewedLogList')).toContainText('Angel caregiver invitation sent');
  } finally {
    // Clean up test rows created for patient_b so other specs see pristine fixtures
    try {
      const patBCsrf = (await (await patB.page.request.get('/api/csrf.php')).json()).csrf_token;
      const apts = await (await patB.page.request.get('/api/appointments.php?patient_id=patient_b')).json();
      for (const a of (Array.isArray(apts) ? apts : [])) {
        await patB.page.request.post('/api/appointments.php', {
          headers: {'X-CSRF-Token': patBCsrf},
          form: {action: 'delete', id: a.id}
        });
      }
      const patACsrf = (await (await patA.page.request.get('/api/csrf.php')).json()).csrf_token;
      const lists = await (await patA.page.request.get('/api/angel.php?action=get_lists')).json();
      for (const conn of [...(lists.active || []), ...(lists.pending || [])]) {
        await patA.page.request.post('/api/angel.php', {
          headers: {'X-CSRF-Token': patACsrf},
          form: {action: 'remove', connection_id: conn.id}
        });
      }
    } catch {}
    await patA.context.close();
    await patB.context.close();
    await docA.context.close();
  }
});
