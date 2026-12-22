import { accountMenuItem, expect, isKnownWarning, openDebug, test, waitPastLoad } from './fixtures';

const isMobile = (name: string) => name === 'mobile';

test.describe('앱 셸', () => {
  test('상단 바에 로고·메뉴 5개·프로필(계정 메뉴: 알림·프로필)·화면 테마·설정·새 여행 CTA가 보여요', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'TripDiary 홈' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    await expect(nav.getByRole('link')).toHaveText(['홈', '내 여행', '다이어리', '탐색', '통계']);
    await expect(page.getByRole('button', { name: /모드로 바꾸기$/ })).toBeVisible();
    await expect(await accountMenuItem(page, /^알림/)).toHaveAttribute('href', '/notifications');
    await expect(await accountMenuItem(page, '프로필')).toHaveAttribute('href', '/profile');
    await expect(page.getByRole('link', { name: '설정', exact: true })).toBeVisible();
    const cta = page.getByRole('link', { name: '새 여행 계획' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', '/trips/new');
    await expect(page.locator('main#main')).toBeVisible();
  });

  test('본문으로 건너뛰기 링크가 키보드 첫 Tab에 나타나요', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible(); // 화면이 그려진 뒤에 눌러요
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: '본문으로 건너뛰기' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
  });

  test('CTA를 누르면 여행 만들기 주소로 가요', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: '새 여행 계획' }).click();
    await expect(page).toHaveURL(/\/trips\/new$/);
  });

  test('디버그 패널 코드는 ?debug=1일 때만 내려받아요', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(requested.filter((url) => url.includes('DebugPanel'))).toEqual([]);
    await expect(page.getByRole('button', { name: '디버그' })).toHaveCount(0);

    await openDebug(page);
    await expect(page.getByRole('button', { name: '디버그' })).toBeVisible();
    expect(requested.some((url) => url.includes('DebugPanel'))).toBe(true);
  });
});

test.describe('메뉴 이동', () => {
  const cases: { path: string; label: string }[] = [
    { path: '/', label: '홈' },
    { path: '/trips', label: '내 여행' },
    { path: '/plan', label: '내 여행' },
    { path: '/diary', label: '다이어리' },
    { path: '/calendar', label: '내 여행' },
    { path: '/trips/new', label: '내 여행' },
    { path: '/explore', label: '탐색' },
    { path: '/explore?tab=shared', label: '탐색' },
    { path: '/shared/abc', label: '탐색' },
    { path: '/stats', label: '통계' },
  ];

  for (const { path, label } of cases) {
    test(`${path} → aria-current는 "${label}"`, async ({ page }) => {
      await page.goto(path);
      const current = page.getByRole('navigation', { name: '주 메뉴' }).locator('[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveText(label);
    });
  }

  for (const path of ['/settings', '/profile', '/notifications']) {
    test(`${path} 에서는 어느 메뉴도 현재로 표시하지 않아요`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('main#main h1')).toBeVisible();
      await expect(page.getByRole('navigation', { name: '주 메뉴' }).locator('[aria-current]')).toHaveCount(0);
    });
  }

  test('메뉴를 누르면 aria-current와 트랙이 따라 움직여요 (다이어리 = /diary)', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    const thumb = nav.locator('[class*="navThumb"]');
    await expect(thumb).toBeVisible();
    // 트랙(하얀 알약)은 현재 메뉴 항목 바로 아래에 와요 (전환이 끝날 때까지 기다려요)
    const expectThumbUnder = async (label: string) => {
      const link = nav.getByRole('link', { name: label });
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect
        .poll(async () => {
          const [t, l] = await Promise.all([thumb.boundingBox(), link.boundingBox()]);
          return t && l ? Math.round(Math.abs(t.x - l.x) + Math.abs(t.width - l.width)) : 999;
        })
        .toBeLessThanOrEqual(2);
    };
    await expectThumbUnder('홈');
    const home = await thumb.boundingBox();

    await nav.getByRole('link', { name: '다이어리' }).click();
    await expect(page).toHaveURL(/\/diary/);
    await expect(nav.locator('[aria-current="page"]')).toHaveText('다이어리');
    await expectThumbUnder('다이어리');
    expect((await thumb.boundingBox())?.x ?? 0).toBeGreaterThan((home?.x ?? 0) + 20);

    await nav.getByRole('link', { name: '탐색' }).click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect(nav.locator('[aria-current="page"]')).toHaveText('탐색');
    await expectThumbUnder('탐색');

    await nav.getByRole('link', { name: '홈' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expectThumbUnder('홈');
  });

  test('메뉴의 다이어리는 다이어리를 열고 현재 메뉴로 표시돼요', async ({ page }) => {
    await page.goto('/trips');
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    await nav.getByRole('link', { name: '다이어리' }).click();
    await expect(page).toHaveURL(/\/diary/);
    await expect(page.locator('main#main')).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveText('다이어리');
    await expect(nav.getByRole('link', { name: '내 여행' })).not.toHaveAttribute('aria-current', 'page');
  });

  test('공유 일정은 탐색 안의 탭으로 열리고 메뉴는 탐색이 현재예요', async ({ page }) => {
    await page.goto('/explore');
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    await expect(nav.getByRole('link', { name: '공유 일정' })).toHaveCount(0);
    await page.getByRole('tablist', { name: '탐색 메뉴' }).getByRole('tab', { name: '공유 일정' }).click();
    await expect(page).toHaveURL(/\/explore\?tab=shared$/);
    await expect(nav.locator('[aria-current="page"]')).toHaveText('탐색');
  });

  test('화면을 옮기면 포커스가 본문으로 가요', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '통계' }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(page.locator('main#main')).toBeFocused();
  });
});

test.describe('모바일 하단 메뉴', () => {
  test('화면 아래에 고정돼 있고 내용을 가리지 않아요', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), '모바일 프로젝트 전용');
    await openDebug(page);
    await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { store: { importTrips: (t: unknown[], p: unknown[], o: unknown) => Promise<unknown> }; demoTrips: (n: number) => unknown[] } }).__ttotteona;
      await api.store.importTrips(api.demoTrips(4), [], { overwrite: true });
    });
    await expect(page.locator('section[aria-labelledby="home-region"]')).toBeVisible();

    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    const holder = nav.locator('xpath=..');
    expect(await holder.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    for (const label of ['홈', '내 여행', '다이어리', '탐색', '통계']) {
      const box = await nav.getByRole('link', { name: label }).boundingBox();
      expect(box?.height ?? 0, `${label} 터치 영역`).toBeGreaterThanOrEqual(44);
    }

    // 맨 아래까지 내려도 마지막 카드가 메뉴에 가려지지 않아요
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY + window.innerHeight))).toBeGreaterThanOrEqual(await page.evaluate(() => document.documentElement.scrollHeight - 2));
    const metrics = await page.evaluate(() => {
      const navEl = document.querySelector('nav[aria-label="주 메뉴"]')?.parentElement?.getBoundingClientRect();
      const cards = [...document.querySelectorAll('main section')].map((el) => el.getBoundingClientRect().bottom);
      return { navTop: navEl?.top ?? 0, navBottom: navEl?.bottom ?? 0, lastCardBottom: Math.max(...cards), innerHeight: window.innerHeight };
    });
    expect(metrics.navBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.navTop).toBeGreaterThan(metrics.innerHeight - 120);
    expect(metrics.lastCardBottom).toBeLessThanOrEqual(metrics.navTop);
  });

  test('데스크톱에서는 하단 고정 메뉴가 아니에요', async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), '데스크톱 전용');
    await page.goto('/');
    const holder = page.getByRole('navigation', { name: '주 메뉴' }).locator('xpath=..');
    expect(await holder.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
  });
});

test.describe('주소로 바로 들어가기', () => {
  test('원본 해시 주소 /#/plan 은 /plan 으로 열려요', async ({ page }) => {
    await page.goto('/#/plan');
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByText('찾는 화면이 없어요')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: '주 메뉴' }).locator('[aria-current="page"]')).toHaveText('내 여행');
  });

  test('쿼리가 붙은 해시 주소도 그대로 옮겨져요', async ({ page }) => {
    await page.goto('/#/plan?trip=abc&date=2026-11-20');
    await expect(page).toHaveURL(/\/plan\?trip=abc&date=2026-11-20$/);
  });

  for (const path of ['/stats', '/trips/x/edit', '/shared/abc', '/diary?trip=nope', '/settings?tab=help', '/profile', '/notifications']) {
    test(`딥링크 ${path} 는 404 없이 열려요`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBeLessThan(400);
      await expect(page.locator('main#main')).toBeVisible();
      await expect(page.getByText('찾는 화면이 없어요')).toHaveCount(0);
      await expect(page.getByText('문제가 생겼어요')).toHaveCount(0);
    });
  }

  test('없는 주소는 안내 화면과 홈으로 가는 길을 보여줘요', async ({ page }) => {
    await page.goto('/no/such/page');
    await expect(page.getByText('찾는 화면이 없어요')).toBeVisible();
    await page.getByRole('link', { name: '홈으로' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('배경 preload', () => {
  // 이번 로드에 쓰는 사진 한 장만 media 조건으로 preload해서, 쓰지 않은 preload 경고가 없어야 해요.
  test.use({ fakeTime: '' }); // 실제 로드 뒤 경과 시간을 재서 E2E_FAKE_TIME을 쓰지 않아요
  test('모바일 배경 preload가 실제로 쓰여서 콘솔 경고가 없어요', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), '모바일 전용');
    const warnings: string[] = [];
    page.on('console', (message) => message.type() === 'warning' && !isKnownWarning(message.text()) && warnings.push(message.text()));
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible();
    await waitPastLoad(page, 4500);
    expect(warnings).toEqual([]);
  });
});
