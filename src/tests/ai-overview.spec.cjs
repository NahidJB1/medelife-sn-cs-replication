const { test, expect } = require('./fixtures.cjs');

async function login(page, user) {
  await page.goto('/login');
  await page.locator('#loginEmail').fill(`${user}@example.test`);
  await page.locator('#loginPassword').fill('Test-only-pass-2026!');
  await page.locator('#btnSignIn').click();
  await page.waitForURL(/dashboard/);
}

test('Record overview by AI delivers structured customized clinical summaries, caches doc extracts & overviews, and enforces access/privacy', async ({ browser }) => {
  const uniqueTag = Date.now();
  const docCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const patCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const docPage = await docCtx.newPage();
  const patPage = await patCtx.newPage();
  const errors = [];
  docPage.on('pageerror', e => errors.push(e.message));

  try {
    await login(docPage, 'doctor_a');
    await login(patPage, 'patient_a');

    // Seed clinical data for patient_a: 1 public manual Rx + 1 private doctors_only note
    const docCsrf = (await (await docPage.request.get('/api/csrf.php')).json()).csrf_token;
    const rxRes = await docPage.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: {
        action: 'manual',
        patientId: 'patient_a',
        content: `Diagnosis: Type 2 Diabetes [${uniqueTag}]\nHbA1c: 8.2% High\nBP: 142/88 Elevated\nTab. Metformin 500mg BD\nFollow-up: Repeat HbA1c in 3 months`
      }
    });
    expect(rxRes.status(), await rxRes.text()).toBe(200);

    const listForDoc = await (await docPage.request.get('/api/reports.php?patient_id=patient_a')).json();
    const seededRx = listForDoc.find(r => String(r.content || '').includes(String(uniqueTag)));
    expect(seededRx).toBeTruthy();

    // Also upload a doctor-only note that MUST NOT leak to patient AI overview
    const secretTag = `DOC_SECRET_${uniqueTag}`;
    const secretRes = await docPage.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: {
        action: 'manual',
        patientId: 'patient_a',
        content: `Diagnosis: Internal Psychiatry Note ${secretTag}`
      }
    });
    expect(secretRes.status()).toBe(200);
    const listAfterSecret = await (await docPage.request.get('/api/reports.php?patient_id=patient_a')).json();
    const secretReport = listAfterSecret.find(r => String(r.content || '').includes(secretTag));
    expect(secretReport).toBeTruthy();
    const privRes = await docPage.request.post('/api/reports.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      form: { action: 'update_privacy', report_id: String(secretReport.id), privacy_level: 'doctors_only' }
    });
    expect(privRes.status()).toBe(200);

    // 1. Open doctor-patient-view -> trigger customized Record overview by AI
    await docPage.goto('/doctor-patient-view?pid=patient_a');
    await expect(docPage.locator('#btnOpenAiOverview')).toBeVisible();
    await docPage.locator('#btnOpenAiOverview').click();
    await expect(docPage.locator('#aiModal')).toBeVisible();
    await expect(docPage.locator('#aiControlsPanel')).toBeVisible();

    // Generate Clinical Brief (Level-1 extract created + Level-2 saved)
    const firstGenPromise = docPage.waitForResponse(r => r.url().includes('ai_summary.php') && !r.request().postData()?.includes('"checkOnly":true'));
    await docPage.locator('#btnGenerateAiOverview').click();
    const firstGenRes = await firstGenPromise;
    expect(firstGenRes.status()).toBe(200);
    const firstJson = await firstGenRes.json();
    expect(firstJson.cached).toBe(false);
    expect(firstJson.overview.labs_and_vitals.some(lv => String(lv.name).toLowerCase().includes('hba1c') && String(lv.value).includes('8.2'))).toBe(true);
    expect(firstJson.overview.medications.some(m => m.includes('Metformin 500mg BD'))).toBe(true);
    expect(firstJson.overview.key_flags.length).toBeGreaterThan(0);

    await expect(docPage.locator('#aiSummaryContent')).toContainText('8.2%');
    await expect(docPage.locator('#aiSummaryContent')).toContainText('Metformin 500mg BD');
    await expect(docPage.locator('#aiSummaryContent')).toContainText('Key Clinical Flags');

    // 2. Re-open AI modal -> exact same scope hits Level-2 saved cache with 0 AI tokens used
    await docPage.locator('#aiModal .close-modal').click();
    const cacheOpenPromise = docPage.waitForResponse(r => r.url().includes('ai_summary.php'));
    await docPage.locator('#btnOpenAiOverview').click();
    const cacheOpenJson = await (await cacheOpenPromise).json();
    expect(cacheOpenJson.cached).toBe(true);
    expect(cacheOpenJson.stats.tokens_saved).toBe(true);
    await expect(docPage.locator('#aiSummaryContent')).toContainText('Saved Overview · 0 AI tokens used');

    // 3. Customize: select a single specific document in picker + Labs & Trends + custom focus question -> Level-1 extract reused
    await docPage.locator('#btnToggleAiDocPicker').click();
    await expect(docPage.locator('#aiDocPickerBox')).toBeVisible();
    await docPage.getByRole('button', { name: 'Match filters' }).click();
    // Uncheck all via API/UI toggle and pick specifically our seededRx checkbox
    const checkboxes = docPage.locator('#aiDocPickerList input[type="checkbox"]');
    const count = await checkboxes.count();
    for (let i = 0; i < count; i++) {
      await checkboxes.nth(i).uncheck();
    }
    const targetCheckbox = docPage.locator(`#aiDocPickerList label:has-text("Prescription") input[type="checkbox"]`).first();
    await targetCheckbox.check();
    await docPage.locator('#aiModePills button[data-mode="labs_trends"]').click();
    await docPage.locator('#aiCustomPromptInput').fill('Check HbA1c and BP');

    const customResPromise = docPage.waitForResponse(r => r.url().includes('ai_summary.php') && (r.request().postData() || '').includes('labs_trends'));
    await docPage.locator('#btnGenerateAiOverview').click();
    const customJson = await (await customResPromise).json();
    expect(customJson.stats.total_docs).toBe(1);
    expect(customJson.stats.reused_extracts).toBe(1);
    expect(customJson.overview.custom_answer).toContain('HbA1c');
    await expect(docPage.locator('#aiSummaryContent')).toContainText('Focused Answer');
    await expect(docPage.locator('#aiSavedJobsWrap .ai-saved-job-chip')).not.toHaveCount(0);

    // 4. Click saved Clinical Brief chip -> recalls saved response with 0 tokens
    const briefChip = docPage.locator('#aiSavedJobsWrap .ai-saved-job-chip', { hasText: 'Clinical Brief' }).first();
    const recallPromise = docPage.waitForResponse(r => r.url().includes('ai_summary.php'));
    await briefChip.click();
    const recallJson = await (await recallPromise).json();
    expect(recallJson.cached).toBe(true);
    await expect(docPage.locator('#aiSummaryContent')).toContainText('Saved Overview · 0 AI tokens used');

    // 5. Mobile 390px responsiveness check
    await docPage.setViewportSize({ width: 390, height: 900 });
    expect(await docPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // 6. Patient role privacy enforcement: doctors_only record NEVER included in patient AI summary
    const patCsrf = (await (await patPage.request.get('/api/csrf.php')).json()).csrf_token;
    const patAiRes = await patPage.request.post('/api/ai_summary.php', {
      headers: { 'X-CSRF-Token': patCsrf },
      data: { patientId: 'patient_a' }
    });
    expect(patAiRes.status()).toBe(200);
    const patAiText = JSON.stringify(await patAiRes.json());
    expect(patAiText).not.toContain(secretTag);

    // 7. Unauthorized doctor blocked from viewing patient_b's records
    const unauthAi = await docPage.request.post('/api/ai_summary.php', {
      headers: { 'X-CSRF-Token': docCsrf },
      data: { patientId: 'patient_b' }
    });
    expect(unauthAi.status()).toBe(403);

    expect(errors).toEqual([]);
  } finally {
    await docCtx.close();
    await patCtx.close();
  }
});
