const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
});

test('feed hides inline reason/type labels, exposes Why seeing this post in 3-dot menu, collapses long posts with 2-click toggle, softens tags, and uses logo colors for verified badges', async ({ page }) => {
  const longText = [
    'Understanding recovery after a mild viral fever requires steady hydration and gentle rest.',
    'Many members rush back into intense workouts too early and notice lingering fatigue for weeks.',
    'Tracking your resting heart rate and sleep quality each morning gives a reliable signal of readiness.',
    'If dizziness, chest discomfort, or shortness of breath appears, pause exertion right away and check in with a clinician.',
    'Gradual 10-minute walks in cool hours help rebuild stamina safely without exhausting your nervous system.'
  ].join('\n\n');

  const samplePosts = [
    {
      id: 101,
      type: 'article',
      author_id: 'doc_1',
      author_name: 'Dr. Saifan Khurshed',
      author_role: 'doctor',
      author_verified: 1,
      author_pic: null,
      title: 'Recovery pacing after viral illness',
      content: longText,
      tags: '#Recovery #HeartHealth',
      images: [],
      created_at: '2026-11-14T08:00:00Z',
      likes_count: 14,
      comments_count: 1,
      liked_by_user: false,
      saved_by_user: false,
      followed_by_user: true,
      is_anonymous: 0,
      is_pinned: 0,
      is_owner: false,
      feed_reason: 'From a member you follow',
      top_doctor_answer: null,
    },
    {
      id: 102,
      type: 'question',
      author_id: 'pat_2',
      author_name: 'Amina Noor',
      author_role: 'patient',
      author_verified: 1,
      author_pic: null,
      title: '',
      content: 'Short hydration reminder for everyone today.',
      tags: '#Hydration',
      images: [],
      created_at: '2026-11-14T07:00:00Z',
      likes_count: 3,
      comments_count: 1,
      liked_by_user: false,
      saved_by_user: false,
      followed_by_user: false,
      is_anonymous: 0,
      is_pinned: 0,
      is_owner: false,
      feed_reason: 'Because you follow #hydration',
      top_doctor_answer: {
        id: 501,
        author_id: 'doc_1',
        author_name: 'Dr. Saifan Khurshed',
        author_role: 'doctor',
        author_verified: 1,
        author_pic: null,
        content: 'Electrolytes plus plain water in small sips works well.',
        likes_count: 2,
        created_at: '2026-11-14T07:30:00Z',
      },
    }
  ];

  await page.route('**/api/*.php*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    let body = {};

    if (pathname.endsWith('check_session.php')) {
      body = {
        status: 'success',
        user: {
          uid: 'pat_viewer',
          role: 'patient',
          name: 'Rayhan Molla',
          profile_pic: null,
          community_pic: null,
          community_cover: null,
          community_enabled: 1,
          is_verified: 1,
        },
      };
    } else if (pathname.endsWith('csrf.php')) {
      body = { csrf_token: 'test-token' };
    } else if (pathname.endsWith('community.php')) {
      const action = url.searchParams.get('action') || '';
      if (action === 'get_feed') {
        body = { posts: samplePosts, next_cursor: null, mode: 'foryou' };
      } else if (action === 'get_notifications') {
        body = [];
      } else if (action === 'get_topics') {
        body = [];
      } else if (action === 'get_preferences') {
        body = { status: 'success', preferences: { followed_topics: ['hydration'], blocked_topics: [], learn_activity: false } };
      }
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/community');

  const docCard = page.locator('#post-101');
  const patCard = page.locator('#post-102');
  await expect(docCard).toBeVisible();
  await expect(patCard).toBeVisible();

  // a & b: No inline feed-reason banner or COMMUNITY QUESTION / DOCTOR'S PERSPECTIVE / DOCTOR'S ANSWER box badges
  await expect(page.locator('.feed-reason')).toHaveCount(0);
  await expect(page.locator('.type-label')).toHaveCount(0);
  await expect(patCard.locator('.doctor-answer-preview')).toContainText('Verified doctor · Answer');

  // a: 3-dot menu has "Why you're seeing this post" and opens explanation modal
  await docCard.locator('summary[aria-label="Post options"]').click();
  await docCard.getByRole('button', { name: "Why you're seeing this post", exact: true }).click();
  const whyDialog = page.locator('dialog[open]');
  await expect(whyDialog).toContainText("Why you're seeing this post");
  await expect(whyDialog).toContainText('From a member you follow');
  await expect(whyDialog).toContainText('#Recovery, #HeartHealth');
  await expect(whyDialog.getByRole('button', { name: /Content preferences/ })).toBeVisible();
  await whyDialog.locator('button[aria-label="Close dialog"]').click();

  // c: Tags render borderlessly and cleanly
  const firstTagBorder = await docCard.locator('.tag').first().evaluate(n => getComputedStyle(n).borderTopWidth);
  expect(firstTagBorder).toBe('0px');

  // d: Long content is collapsed initially; 1st click expands ("See less"), 2nd click on content collapses back ("See more")
  const content = docCard.locator('.post-content');
  const seeMoreBtn = docCard.locator('.post-see-more');
  await expect(content).toHaveClass(/is-collapsed/);
  await expect(seeMoreBtn).toHaveText('See more');
  await content.click();
  await expect(content).not.toHaveClass(/is-collapsed/);
  await expect(seeMoreBtn).toHaveText('See less');
  await expect(docCard.locator('.article-full .article-paragraph')).toHaveCount(5);
  await content.click();
  await expect(content).toHaveClass(/is-collapsed/);
  await expect(seeMoreBtn).toHaveText('See more');

  // Short post does not render a See more toggle
  await expect(patCard.locator('.post-see-more')).toHaveCount(0);

  // e: Verified badge colors match MED (--primary #c43b35) for doctor and LIFE (--secondary #258354) for patient
  const doctorBadgeColor = await docCard.locator('.verified--doctor').evaluate(n => getComputedStyle(n).color);
  const patientBadgeColor = await patCard.locator('.verified--patient').first().evaluate(n => getComputedStyle(n).color);
  expect(doctorBadgeColor).toBe('rgb(196, 59, 53)');
  expect(patientBadgeColor).toBe('rgb(37, 131, 84)');
});

test('desktop notifications open on the far right side with Facebook-style UI and fit cleanly on mobile', async ({ page }) => {
  const pageErrors = [];
  const consoleErrors = [];
  const localFailedRequests = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('requestfailed', req => {
    if (!req.url().startsWith('https://')) localFailedRequests.push(req.url());
  });

  await page.setViewportSize({ width: 1440, height: 900 });

  let markAllCalls = 0;
  let markOneIds = [];
  let notificationsState = [
    {
      id: 201,
      type: 'comment',
      post_id: 501,
      sender_uid: 'pat_2',
      sender_name: 'Daniel Lim',
      sender_pic: null,
      sender_role: 'member',
      sender_verified: 0,
      post_title: 'Managing evening blood sugar spikes after dinner',
      is_read: 0,
      created_at: new Date(Date.now() - 4 * 60000).toISOString(),
    },
    {
      id: 202,
      type: 'answer',
      post_id: 502,
      sender_uid: 'doc_1',
      sender_name: 'Dr. Saifan Khurshed',
      sender_pic: null,
      sender_role: 'doctor',
      sender_verified: 1,
      post_title: 'Post-viral resting heart rate recovery timeline',
      is_read: 0,
      created_at: new Date(Date.now() - 2 * 3600000).toISOString(),
    },
    {
      id: 203,
      type: 'like',
      post_id: 501,
      sender_uid: 'pat_3',
      sender_name: 'Amina Noor',
      sender_pic: null,
      sender_role: 'member',
      sender_verified: 0,
      post_title: 'Managing evening blood sugar spikes after dinner',
      is_read: 1,
      created_at: new Date(Date.now() - 26 * 3600000).toISOString(),
    },
  ];

  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    let body = { status: 'success' };

    if (pathname.endsWith('check_session.php')) {
      body = {
        status: 'success',
        user: { uid: 'pat_1', name: 'Test Member', role: 'patient', community_enabled: 1, community_pic: null, is_verified: 1 },
      };
    } else if (pathname.endsWith('csrf.php')) {
      body = { csrf_token: 'test-token' };
    } else if (pathname.endsWith('community.php')) {
      let action = url.searchParams.get('action') || '';
      if (req.method() === 'POST') {
        const postRaw = req.postData() || '';
        const m = postRaw.match(/name="action"\r?\n\r?\n([^\r\n]+)/);
        if (m) action = m[1];
        if (action === 'mark_notif_read') {
          if (/name="all"\r?\n\r?\ntrue/.test(postRaw)) {
            markAllCalls++;
            notificationsState = notificationsState.map(n => ({ ...n, is_read: 1 }));
          } else {
            const idMatch = postRaw.match(/name="notifId"\r?\n\r?\n(\d+)/);
            if (idMatch) {
              const nid = Number(idMatch[1]);
              markOneIds.push(nid);
              notificationsState = notificationsState.map(n => (n.id === nid ? { ...n, is_read: 1 } : n));
            }
          }
          body = { status: 'success' };
        }
      } else if (action === 'get_feed') {
        body = { posts: [], next_cursor: null, mode: 'foryou' };
      } else if (action === 'get_notifications') {
        body = notificationsState;
      } else if (action === 'get_topics') {
        body = [{ tag: 'Sleep', count: 4 }];
      } else if (action === 'get_preferences') {
        body = { status: 'success', preferences: { followed_topics: [], blocked_topics: [], learn_activity: false } };
      } else if (action === 'get_single_post') {
        body = {
          status: 'success',
          post: {
            id: 501,
            type: 'question',
            author_id: 'pat_1',
            author_name: 'Test Member',
            author_role: 'patient',
            author_verified: 1,
            author_pic: null,
            title: 'Managing evening blood sugar spikes after dinner',
            content: 'Sample post content for notification navigation test.',
            tags: '#Wellness',
            images: [],
            created_at: new Date().toISOString(),
            likes_count: 1,
            comments_count: 1,
            liked_by_user: false,
            saved_by_user: false,
            followed_by_user: false,
            is_anonymous: 0,
            is_pinned: 0,
            is_owner: true,
          },
        };
      } else if (action === 'get_comments') {
        body = [];
      }
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/community');

  const notifBtn = page.locator('#notifications-button');
  await expect(notifBtn.locator('.badge-dot')).toBeVisible();

  // Open desktop notifications
  await notifBtn.click();
  const dialog = page.locator('dialog.notif-dialog[open]');
  await expect(dialog).toBeVisible();

  // Positioned cleanly on the very right side of the desktop 3-column layout (clear of center .main feed)
  const mainBox = await page.locator('#main').boundingBox();
  const dialogBox = await dialog.boundingBox();
  expect(mainBox).not.toBeNull();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox.x).toBeGreaterThanOrEqual(mainBox.x + mainBox.width);
  expect(dialogBox.x + dialogBox.width).toBeGreaterThan(1350);
  expect(dialogBox.y).toBeGreaterThanOrEqual(64);
  expect(dialogBox.y).toBeLessThan(120);

  // Notification popover header, filter pills, New/Earlier section titles, avatars, and unread dots
  await expect(dialog.locator('h2')).toHaveText('Notifications');
  const allPill = dialog.getByRole('button', { name: 'All', exact: true });
  const unreadPill = dialog.getByRole('button', { name: /^Unread/ });
  await expect(allPill).toHaveAttribute('aria-pressed', 'true');
  await expect(unreadPill).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('.notif-group-title')).toHaveText(['New', 'Earlier']);
  await expect(dialog.locator('.notif-item')).toHaveCount(3);
  await expect(dialog.locator('.notif-item.unread')).toHaveCount(2);
  await expect(dialog.locator('.notif-unread-dot')).toHaveCount(2);
  await expect(dialog.locator('.notif-type-badge.is-comment')).toHaveCount(1);
  await expect(dialog.locator('.notif-type-badge.is-answer')).toHaveCount(1);
  await expect(dialog.locator('.notif-type-badge.is-like')).toHaveCount(1);

  // Filter to Unread tab keeps popover open and shows only unread rows
  await unreadPill.click();
  await expect(dialog).toBeVisible();
  await expect(unreadPill).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.notif-item')).toHaveCount(2);

  // Switch back to All, toggle closed by clicking bell again, then reopen
  await allPill.click();
  await expect(dialog.locator('.notif-item')).toHaveCount(3);
  await notifBtn.click();
  await expect(dialog).toHaveCount(0);

  // Reopen, click outside on main heading dismisses popover
  await notifBtn.click();
  await expect(dialog).toBeVisible();
  await page.locator('#main h1').click();
  await expect(dialog).toHaveCount(0);

  // Reopen, press Escape dismisses popover
  await notifBtn.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Reopen and click an unread notification -> marks single item read and navigates cleanly
  await notifBtn.click();
  await dialog.getByRole('button', { name: /Daniel Lim.*replied/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/single-post\?id=501/);
  expect(markOneIds).toEqual([201]);

  // Reopen remaining unread notification, then Mark all as read
  await notifBtn.click();
  await expect(dialog.locator('.notif-item.unread')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Mark all as read', exact: true }).click();
  expect(markAllCalls).toBe(1);
  await expect(notifBtn.locator('.badge-dot')).toHaveCount(0);
  await expect(dialog.locator('.notif-unread-dot')).toHaveCount(0);
  await unreadPill.click();
  await expect(dialog.locator('.notif-empty')).toContainText('No unread notifications');
  await page.keyboard.press('Escape');

  // Mobile 390px responsiveness + zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await notifBtn.click();
  await expect(dialog).toBeVisible();
  const mobileBox = await dialog.boundingBox();
  expect(mobileBox).not.toBeNull();
  expect(mobileBox.x).toBeGreaterThanOrEqual(0);
  expect(mobileBox.x + mobileBox.width).toBeLessThanOrEqual(390);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);

  expect(pageErrors).toEqual([]);
  expect(localFailedRequests).toEqual([]);
  expect(consoleErrors.filter(e => !e.includes('net::ERR_FAILED'))).toEqual([]);
});
