/** 마우스가 안쪽 목록 위에 있어도 페이지가 휠로 움직여요 (안에서 더 움직일 곳이 없을 때 휠을 붙잡지 않아요) */
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, settleLayout, test } from './fixtures';
import { openWithTrips, setFakeNow, tokyoDay } from './prd-helpers';

test.skip(({ isMobile }) => isMobile === true, '마우스 휠은 데스크톱에서만 봐요');

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** target을 화면 가운데에 두고 그 위에서 휠을 위·아래로 굴려요 */
async function expectWheelMovesPage(page: Page, target: Locator, both = true): Promise<void> {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height, 400) / 2);
  const start = await scrollY(page);
  expect(start).toBeGreaterThan(40);
  await page.mouse.wheel(0, -40);
  await expect.poll(() => scrollY(page)).toBeLessThan(start);
  if (!both) return;
  const up = await scrollY(page);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => scrollY(page)).toBeGreaterThan(up);
}

for (const view of ['기간 보기', '날짜별 보기']) {
  test(`홈 캘린더(${view}) 위에서 휠을 굴리면 페이지가 움직여요`, async ({ page }) => {
    await page.setViewportSize({ width: 1162, height: 700 });
    await openWithTrips(page, [{ id: 'next', name: '겨울 교토', startDate: '2027-01-05', endDate: '2027-01-08' }], '/');
    await setFakeNow(page, '2026-12-22T03:00:00Z');
    await page.goto('/?debug=1');
    await debugReady(page);
    const card = page.locator('section[aria-labelledby="home-calendar"]');
    await card.getByRole('tab', { name: view }).click();
    await settleLayout(page);
    await expectWheelMovesPage(page, card);
  });
}

test('여행 계획의 담은 장소 목록이 맨 위에 있으면 그 위에서 휠을 올릴 때 페이지가 움직여요', async ({ page }) => {
  await page.setViewportSize({ width: 1162, height: 500 });
  await openWithTrips(page, [tokyoDay()], '/plan?trip=prd-tokyo&tab=places');
  const list = page.getByRole('list', { name: '담은 장소' }).first();
  await expect(list).toBeVisible();
  await settleLayout(page);
  await expectWheelMovesPage(page, list, false);
});
