const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', timezoneId: 'Asia/Kuala_Lumpur' });

const samplePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNgGAWjABAAABAAAQAlrM9RAAAAAElFTkSuQmCC',
  'base64'
);

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
});

test('community profile renders image-only avatars (no initials/letters) and supports system & custom cover images', async ({ page }) => {
  let profilePic = 'uploads/avatars/existing_avatar.png';
  let communityCover = null;
  const coverRequests = [];

  await page.route('**/api/*.php*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    if (pathname.endsWith('file.php')) {
      await route.fulfill({ status: 200, contentType: 'image/png', body: samplePng });
      return;
    }
    const postText = (req.postDataBuffer() || Buffer.alloc(0)).toString('latin1');
    let body = {};

    if (pathname.endsWith('check_session.php')) {
      body = {
        status: 'success',
        user: {
          uid: 'pat_media_1',
          role: 'patient',
          name: 'Rayhan Molla',
          profile_pic: null,
          community_pic: profilePic,
          community_cover: communityCover,
          community_enabled: 1,
          is_verified: 0,
        },
      };
    } else if (pathname.endsWith('csrf.php')) {
      body = { csrf_token: 'test-token' };
    } else if (pathname.endsWith('community.php')) {
      const action = url.searchParams.get('action') || (() => {
        const match = postText.match(/name="action"\r?\n\r?\n([^\r\n]+)/);
        return match ? match[1] : '';
      })();

      if (action === 'get_profile') {
        body = {
          status: 'success',
          profile: {
            uid: 'pat_media_1',
            name: 'Rayhan Molla',
            role: 'patient',
            profile_pic: profilePic,
            community_cover: communityCover,
            health_profile_pic: null,
            created_at: '2026-02-10 08:00:00',
            is_verified: 0,
            bio: 'Im a student',
            location: 'Kuchai Lama',
            education: 'City University',
            profession: 'Student',
            languages: 'English',
            social_links: '{}',
            is_owner: true,
            locked: false,
            followed_by_user: false,
            join_month_year: 'February 2026',
            followers_count: 2,
            following_count: 3,
          },
        };
      } else if (action === 'get_feed') {
        body = { posts: [], next_cursor: null, mode: 'recent' };
      } else if (action === 'get_notifications') {
        body = { unread: 0, items: [] };
      } else if (action === 'get_preferences') {
        body = { status: 'success', preferences: { followed_topics: [], blocked_topics: [], learn_activity: false } };
      } else if (action === 'update_community_cover') {
        if (postText.includes('name="mode"\r\n\r\npreset')) {
          const presetMatch = postText.match(/name="preset"\r?\n\r?\n([^\r\n]+)/);
          const preset = presetMatch ? presetMatch[1] : 'horizon-teal';
          communityCover = 'preset:' + preset;
          coverRequests.push({ mode: 'preset', preset });
        } else if (postText.includes('name="mode"\r\n\r\ndefault')) {
          communityCover = null;
          coverRequests.push({ mode: 'default' });
        } else {
          communityCover = 'uploads/covers/custom_banner_test.jpg';
          coverRequests.push({ mode: 'upload' });
        }
        body = { status: 'success', community_cover: communityCover };
      }
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/community-profile');

  // 1. Verify profile and chrome avatars render ONLY <img> with zero letter initials
  const avatars = page.locator('.avatar');
  await expect(avatars.first()).toBeVisible();
  const avatarText = await avatars.evaluateAll(nodes => nodes.map(n => n.textContent.trim()));
  expect(avatarText.every(t => t === '')).toBe(true);
  await expect(page.locator('.profile-avatar-edit .avatar img')).toBeVisible();

  // 2. Verify system-built default cover artwork renders
  const coverImg = page.locator('.profile-cover-img');
  await expect(coverImg).toBeVisible();
  await expect(coverImg).toHaveAttribute('src', 'covers/horizon-teal.svg');

  // 3. Open cover customizer and select a system preset
  await page.locator('.profile-cover-btn').click();
  await expect(page.locator('.ml-photo-dialog')).toBeVisible();
  await expect(page.locator('.ml-photo-preset')).toHaveCount(5);
  await page.locator('.ml-photo-preset[data-preset-id="pulse-crimson"]').click();
  await expect(page.locator('.ml-photo-dialog')).toHaveCount(0);
  await expect(coverImg).toHaveAttribute('src', 'covers/pulse-crimson.svg');

  // 4. Open cover customizer and upload + crop a custom cover photo
  await page.locator('.profile-cover-btn').click();
  await page.locator('.ml-photo-file-input').setInputFiles({
    name: 'banner.png',
    mimeType: 'image/png',
    buffer: samplePng,
  });
  await expect(page.locator('.ml-cropper-stage--cover')).toBeVisible();
  await expect(page.locator('.ml-cropper-ring--rect')).toBeVisible();
  await page.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.locator('.ml-photo-dialog')).toHaveCount(0);
  await expect(coverImg).toHaveAttribute('src', /api\/file\.php\?path=uploads%2Fcovers%2Fcustom_banner_test\.jpg/);

  // 5. Reset back to default system-built cover
  await page.locator('.profile-cover-btn').click();
  await page.locator('[data-action="reset-default-cover"]').click();
  await expect(coverImg).toHaveAttribute('src', 'covers/horizon-teal.svg');

  expect(coverRequests).toEqual([
    { mode: 'preset', preset: 'pulse-crimson' },
    { mode: 'upload' },
    { mode: 'default' },
  ]);

  // 6. Verify when community_pic is empty, avatar falls back to avatar-placeholder.svg (still zero text letters)
  profilePic = null;
  await page.reload();
  const fallbackTexts = await page.locator('.avatar').evaluateAll(nodes => nodes.map(n => n.textContent.trim()));
  expect(fallbackTexts.every(t => t === '')).toBe(true);
  await expect(page.locator('.profile-avatar-edit .avatar img')).toHaveAttribute('src', 'avatar-placeholder.svg');
});
