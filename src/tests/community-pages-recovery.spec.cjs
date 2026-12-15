const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
});

async function setupCommunityApi(page, overrides = {}) {
  const viewer = {
    uid: 'pat_viewer',
    role: 'patient',
    name: 'Rayhan Molla',
    profile_pic: null,
    community_pic: null,
    community_cover: null,
    community_enabled: 1,
    is_verified: 1,
  };

  await page.route('**/api/*.php*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const action = url.searchParams.get('action') || '';
    let body = { status: 'success' };

    if (overrides.handle && (await overrides.handle(url, req, val => { body = val; })) === true) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }

    if (pathname.endsWith('check_session.php')) {
      body = { status: 'success', user: viewer };
    } else if (pathname.endsWith('csrf.php')) {
      body = { csrf_token: 'test-token' };
    } else if (pathname.endsWith('community.php')) {
      if (action === 'get_preferences') {
        body = { preferences: { followed_topics: ['recovery'], blocked_topics: [], learn_activity: true } };
      } else if (action === 'get_privacy') {
        body = { privacy: { bio: 'everyone' } };
      } else if (action === 'get_profile') {
        body = {
          status: 'success',
          profile: overrides.profile || {
            uid: viewer.uid,
            name: viewer.name,
            role: viewer.role,
            profile_pic: null,
            community_cover: null,
            health_profile_pic: null,
            created_at: '2026-02-01 00:00:00',
            is_verified: 0,
            bio: null,
            education: null,
            location: null,
            profession: null,
            languages: null,
            social_links: null,
            is_owner: true,
            locked: false,
            followed_by_user: false,
            join_month_year: 'February 2026',
            followers_count: 2,
            following_count: 3,
            privacy_settings: { bio: 'everyone' },
          },
        };
      } else if (action === 'get_feed' || action === 'get') {
        body = { posts: [], next_cursor: null, mode: 'recent' };
      } else if (action === 'get_topics') {
        body = [{ tag: 'test', posts: 2 }];
      } else {
        body = { status: 'success', data: [] };
      }
    } else if (pathname.endsWith('messages.php')) {
      if (action === 'get_conversations') {
        body = { status: 'success', data: overrides.conversations || [] };
      } else if (action === 'get_messages') {
        body = {
          status: 'success',
          data: overrides.messages || [],
          convo_status: 'accepted',
          is_recipient: false,
        };
      }
    } else if (pathname.endsWith('insights_api.php') && action === 'get_insights') {
      const days = Number(url.searchParams.get('days') || 14);
      const daily_series = Array.from({ length: Math.min(days, 14) }, (_, idx) => ({
        date: `2026-11-${String(idx + 1).padStart(2, '0')}`,
        posts: idx % 3 === 0 ? 1 : 0,
        reactions: idx + 1,
        replies: idx % 2,
        followers: idx % 4 === 0 ? 1 : 0,
        views: 5 + idx * 2,
        engagement: 6 + idx * 3,
      }));
      body = {
        status: 'success',
        data: {
          days,
          total_posts: 6,
          total_likes: 24,
          total_comments: 9,
          total_followers: 12,
          total_views: 140,
          saves_received: 8,
          replies_received: 11,
          period_current: { posts: 3, reactions: 14, replies: 5, followers: 4, views: 88, saves: 5 },
          period_previous: { posts: 2, reactions: 9, replies: 3, followers: 2, views: 52, saves: 3 },
          daily_series,
          audience: { followers_pct: 62, non_followers_pct: 38, total_interactions: 35, from_followers: 22 },
          top_topics: [
            { tag: 'recovery', posts: 3, engagement: 21 },
            { tag: 'hydration', posts: 2, engagement: 14 },
          ],
          content_formats: [
            { key: 'article', label: 'Articles', posts: 4, engagement: 25 },
            { key: 'question', label: 'Questions', posts: 2, engagement: 10 },
          ],
          top_posts: [
            {
              id: 201,
              type: 'article',
              title: 'Recovery pacing after viral illness',
              content: 'Steady hydration and light movement helped me recover smoothly.',
              likes_count: 14,
              comments_count: 6,
              views_count: 85,
              saves_count: 5,
              created_at: '2026-11-10T08:00:00Z',
            },
          ],
        },
      };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
}

test('messages page loads cleanly for empty inbox and active threads with fallback ciphertexts', async ({ page }) => {
  await setupCommunityApi(page, { conversations: [] });
  await page.goto('/messages');
  await expect(page.getByRole('heading', { name: 'A more personal conversation.' })).toBeVisible();
  await expect(page.getByText("We couldn't open this page.")).toHaveCount(0);
  await expect(page.getByText('No conversations yet.')).toBeVisible();

  await page.unroute('**/api/*.php*');
  await setupCommunityApi(page, {
    conversations: [
      {
        id: 1,
        other_uid: 'doc_1',
        other_name: 'Dr. Saifan Khurshed',
        other_pic: null,
        other_role: 'doctor',
        other_verified: 1,
        last_message: '[Encrypted message unavailable]',
        unread_count: 0,
      },
    ],
    messages: [
      {
        id: 10,
        sender_id: 'doc_1',
        message_text: '[Encrypted message unavailable]',
        created_at: '2026-11-15 09:00:00',
        is_deleted: 0,
        reply_to: null,
        reactions: [],
      },
      {
        id: 11,
        sender_id: 'pat_viewer',
        message_text: 'Thanks for checking in!',
        created_at: '2026-11-15 09:05:00',
        is_deleted: 0,
        reply_to: null,
        reactions: [],
      },
    ],
  });

  await page.goto('/messages?chat=1');
  await expect(page.getByText("We couldn't open this page.")).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Dr. Saifan Khurshed', exact: true })).toBeVisible();
  await expect(page.locator('.bubble')).toHaveCount(2);
  await expect(page.locator('.bubble').first()).toContainText('[Encrypted message unavailable]');
  await expect(page.locator('.bubble.mine')).toContainText('Thanks for checking in!');
  await expect(page.getByRole('searchbox', { name: 'Filter conversations' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /All/ })).toBeVisible();

  await page.getByRole('button', { name: 'Conversation options', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Clear for me' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('.bubble.mine').getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.locator('.msg-reply-banner')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel reply', exact: true }).click();
  await expect(page.locator('.msg-reply-banner')).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Back to conversations', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to conversations', exact: true }).click();
  await expect(page.locator('.msg-sidebar')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('insights page loads full creator dashboard cleanly without errors', async ({ page }) => {
  await setupCommunityApi(page);
  await page.goto('/insights');
  await expect(page.getByText("We couldn't open this page.")).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Performance over time', exact: true })).toBeVisible();
  await expect(page.locator('.insights-main-svg')).toBeVisible();
  await page.getByRole('button', { name: 'Bar chart', exact: true }).click();
  await expect(page.locator('.chart-bar-rect').first()).toBeVisible();
  await page.getByRole('button', { name: 'Last 28 days', exact: true }).click();
  await expect(page.locator('#insights-window-label')).toContainText('28 days');
  await expect(page.getByRole('heading', { name: 'How people interact', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Audience and topic reach', exact: true })).toBeVisible();
  await expect(page.getByText('Followers 62%')).toBeVisible();
});

test('community profile page renders cleanly with null cover and empty posts', async ({ page }) => {
  await setupCommunityApi(page);
  await page.goto('/community-profile');
  await expect(page.getByText("We couldn't open this page.")).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Rayhan Molla' })).toBeVisible();
  await expect(page.locator('.profile-cover-img')).toHaveAttribute('src', /covers\/horizon-teal\.svg/);
  await expect(page.getByRole('button', { name: 'Edit profile', exact: true })).toBeVisible();
});
