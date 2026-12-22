import { expect, isKnownWarning, test, waitPastLoad } from './fixtures';

const backdrop = (page: import('@playwright/test').Page) => page.locator('[data-bg]');
const nav = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: '주 메뉴' });

test.describe('배경 사진 번갈아 보이기', () => {
  test.use({ fakeTime: '' }); // 실제 로드 뒤 경과 시간(performance.now)을 재서 E2E_FAKE_TIME을 쓰지 않아요
  test('화면(경로)을 옮길 때마다 바뀌어요', async ({ page }) => {
    await page.goto('/');
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
    await nav(page).getByRole('link', { name: '내 여행' }).click();
    await expect(page).toHaveURL(/\/trips$/);
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'blue');
    await nav(page).getByRole('link', { name: '통계' }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
  });

  test('쿼리만 바뀌면(탭 전환) 그대로예요', async ({ page }) => {
    await page.goto('/explore');
    const before = await backdrop(page).getAttribute('data-bg');
    await page.getByRole('tab', { name: '공유 일정' }).click();
    await expect(page).toHaveURL(/\/explore\?tab=shared$/);
    await expect(backdrop(page)).toHaveAttribute('data-bg', before ?? '');
    await page.waitForLoadState('networkidle');
    await expect(backdrop(page)).toHaveAttribute('data-bg', before ?? '');
  });

  test('새로 고치면 지난번과 다른 사진이에요', async ({ page }) => {
    await page.goto('/');
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
    await page.reload();
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'blue');
    await page.reload();
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
  });

  test('저장소를 못 쓰면 sunset으로 시작해요', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('denied');
        },
      });
    });
    await page.goto('/');
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
  });

  test('쓰지 않은 preload 경고 없이 이번 사진만 먼저 불러와요', async ({ page }) => {
    const warnings: string[] = [];
    const requested: string[] = [];
    page.on('console', (message) => message.type() === 'warning' && !isKnownWarning(message.text()) && warnings.push(message.text()));
    page.on('request', (request) => request.url().includes('/bg/') && requested.push(request.url()));
    await page.goto('/');
    await expect(nav(page).getByRole('link', { name: '홈' })).toBeVisible();
    // <link rel=preload>는 쓰지 않아요(화면을 옮기면 버려져 경고가 났어요 — AUDIT P29).
    await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(0);
    // 배경 사진은 첫 화면 사진(LCP)을 칠한 뒤에 받아요(Shell의 data-ready) — 처음 받는 배경이 이번 사진이어야 해요.
    await expect.poll(() => requested[0]).toMatch(/\/bg\/sea-\d+\.webp$/);
    await waitPastLoad(page, 4500);
    expect(warnings).toEqual([]);
  });

  test('불러오자마자 화면을 두 번 옮겨도 경고가 없고 처음 받은 사진을 계속 달아 둬요 (P29)', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => message.type() === 'warning' && !isKnownWarning(message.text()) && warnings.push(message.text()));
    await page.goto('/');
    await nav(page).getByRole('link', { name: '내 여행' }).click();
    await nav(page).getByRole('link', { name: '통계' }).click();
    await nav(page).getByRole('link', { name: '내 여행' }).click();
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'blue');
    const kept = page.locator('[data-bg] > [data-keep]');
    await expect(kept).toHaveCount(1);
    // 배경 사진은 첫 화면을 칠한 뒤(data-ready)에 붙어요 → 붙을 때까지 기다려요
    await expect.poll(() => page.locator('[data-bg] > [data-keep]').evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(/\/bg\/sea-\d+\.webp/);
    await waitPastLoad(page, 4500);
    expect(warnings).toEqual([]);
  });

  test('다른 사진은 한가할 때 미리 받아 둬요', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => request.url().includes('/bg/') && requested.push(request.url()));
    await page.goto('/');
    await expect.poll(() => requested.some((url) => url.includes('sea-blue-'))).toBe(true);
  });

  test('모션 줄이기에서도 바뀌어요', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'sunset');
    await nav(page).getByRole('link', { name: '내 여행' }).click();
    await expect(backdrop(page)).toHaveAttribute('data-bg', 'blue');
    const transition = await page.locator('[data-bg] > div').first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(parseFloat(transition)).toBeLessThan(0.01);
  });
});
