/**
 * 5회차 계획: 담은 장소 목록 자체 스크롤 · 날짜별 일정 접기/펴기 · 앱 전체 스크롤바.
 * 데모 여행 날짜가 기기의 '오늘'에 기대므로 시계를 고정해요(NOTES §18).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openButton } from './plan-helpers';
import { type TripSeed, openWithTrips } from './prd-helpers';

// 하루 일정은 옛 디자인(줄 목록·손잡이 끌기)을 봐요. 새 디자인(블록)은 plan-blocks.spec.ts
test.use({ parts: { 'plan.day': 'classic' } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
});

const names = ['센소지', '메이지 신궁', '시부야 스카이', '쓰키지 시장', '우에노 공원', '아사쿠사', '오다이바', '도쿄 타워', '긴자', '신주쿠 교엔', '하라주쿠', '아키하바라', '롯폰기 힐스', '이케부쿠로'];
const trip = (): TripSeed => ({
  id: 'plan-r5',
  name: '계획 5회차',
  startDate: '2026-11-28',
  endDate: '2026-11-30',
  timezone: 'Asia/Tokyo',
  destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 }],
  places: names.map((name, i) => ({ id: `p${i}`, name, lat: 35.6 + i * 0.01, lng: 139.7 + i * 0.01 })),
  schedule: [
    { id: 's1', placeId: 'p0', date: '2026-11-28', start: '09:30', end: '10:30' },
    { id: 's2', placeId: 'p1', date: '2026-11-28', start: '12:00', end: '13:00' },
    { id: 's3', placeId: 'p2', date: '2026-11-28', start: '15:00', end: '15:45' },
    { id: 's4', placeId: 'p3', date: '2026-11-29', start: '10:00', end: '11:00' },
  ],
});
const open = (page: Page, query = '') => openWithTrips(page, [trip()], `/plan?trip=plan-r5${query}`);
const toggle = (page: Page, day: string, state: '접기' | '펴기') => page.getByRole('button', { name: `${day} 일정 ${state}` });

test.describe('계획: 날짜별 일정 접기', () => {
  test('날짜 머리글의 버튼으로 접고 펴요: 접으면 한 줄 요약, 새로고침해도 기억해요', async ({ page }) => {
    await open(page);
    const first = toggle(page, '11월 28일', '접기');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(openButton(page, '센소지')).toBeVisible();
    await first.click();
    const reopen = toggle(page, '11월 28일', '펴기');
    await expect(reopen).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText('3곳 · 09:30–15:45')).toBeVisible();
    await expect(page.locator('#item-s1')).toBeHidden();
    await page.reload();
    await expect(toggle(page, '11월 28일', '펴기')).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page, '11월 29일', '접기')).toHaveAttribute('aria-expanded', 'true');
    await toggle(page, '11월 28일', '펴기').click();
    await expect(page.locator('#item-s1')).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.getItem('ttotteona:plan-collapsed:plan-r5'))).toBeNull();
  });

  test('모두 접기 / 모두 펴기, 일정 없는 날은 "일정 없음"', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '모두 접기' }).click();
    await expect(page.getByRole('tabpanel', { name: '날짜별 일정' }).getByText('일정 없음', { exact: true })).toBeVisible();
    await expect(page.getByText('1곳 · 10:00–11:00')).toBeVisible();
    await expect(toggle(page, '11월 30일', '펴기')).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: '모두 펴기' }).click();
    await expect(page.locator('#item-s1')).toBeVisible();
    await expect(page.locator('#item-s4')).toBeVisible();
  });

  test('주소의 ?date= 로 고른 날은 접어 두었어도 펴져요', async ({ page }) => {
    await open(page);
    await toggle(page, '11월 29일', '접기').click();
    await expect(toggle(page, '11월 29일', '펴기')).toBeVisible();
    await page.goto('/plan?trip=plan-r5&date=2026-11-29&debug=1');
    await expect(toggle(page, '11월 29일', '접기')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#item-s4')).toBeVisible();
  });

  test('접어 둔 날에 장소를 넣으면 그 날이 펴져요', async ({ page }) => {
    await open(page);
    await toggle(page, '11월 30일', '접기').click();
    await expect(toggle(page, '11월 30일', '펴기')).toBeVisible();
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const card = page.locator('#place-p5');
    await card.getByLabel('아사쿠사 넣을 날짜').selectOption('2026-11-30');
    await card.getByRole('button', { name: '일정에 넣기' }).click();
    await page.getByRole('tab', { name: /날짜별 일정/ }).click();
    await expect(toggle(page, '11월 30일', '접기')).toHaveAttribute('aria-expanded', 'true');
    await expect(openButton(page, '아사쿠사')).toBeVisible();
  });

  test('접었다 펴도 위·아래 이동은 그대로 돼요', async ({ page }) => {
    await open(page);
    await toggle(page, '11월 29일', '접기').click();
    await toggle(page, '11월 28일', '접기').click();
    await toggle(page, '11월 28일', '펴기').click();
    const rows = page.locator('#item-s1, #item-s2, #item-s3');
    await expect(rows.first()).toBeVisible();
    await page.locator('#item-s2').getByRole('button', { name: /자세히 보기·고치기$/ }).click();
    const moveDialog = page.getByRole('dialog');
    await moveDialog.getByRole('button', { name: '앞으로', exact: true }).click();
    await moveDialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);
    await expect(page.locator('#day-body-2026-11-28 li[id^="item-"]').first()).toHaveAttribute('data-item-id', 's2');
  });
});

test.describe('계획: 담은 장소 스크롤', () => {
  test('목록이 자체 스크롤 영역이고, 끝의 장소도 키보드로 닿고 일정에 넣을 수 있어요', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const list = page.getByRole('list', { name: '담은 장소', exact: true });
    await expect(list).toBeVisible();
    const sizes = await list.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight, overflowY: getComputedStyle(el).overflowY }));
    expect(sizes.overflowY).toBe('auto');
    expect(sizes.scroll).toBeGreaterThan(sizes.client);
    expect(sizes.client).toBeLessThanOrEqual(800);
    const last = page.locator('#place-p13');
    await last.getByRole('button', { name: '이케부쿠로 지우기' }).focus();
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await last.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(last.getByText(/이미 일정에 있어요/)).toBeVisible();
  });

  test('다른 탭에 갔다 와도 스크롤 위치를 기억해요 (스크롤 상자가 있는 태블릿·데스크톱 폭)', async ({ page }) => {
    // 폰(≤767px)에서는 목록이 페이지와 함께 늘어나서 안쪽 스크롤이 없어요(r55-fixes.spec.ts)
    await page.setViewportSize({ width: 1024, height: 800 });
    await open(page);
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const list = page.getByRole('list', { name: '담은 장소', exact: true });
    await list.evaluate((el) => el.scrollTo(0, 300));
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(300);
    await page.getByRole('tab', { name: /날짜별 일정/ }).click();
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    await expect.poll(() => page.getByRole('list', { name: '담은 장소', exact: true }).evaluate((el) => el.scrollTop)).toBe(300);
  });
});

test.describe('앱 전체 스크롤바', () => {
  test('얇은 스크롤바 토큰이 담은 장소 목록에 적용돼요', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const styles = await page.getByRole('list', { name: '담은 장소', exact: true }).evaluate((el) => {
      const cs = getComputedStyle(el);
      return { width: cs.scrollbarWidth, color: cs.scrollbarColor };
    });
    expect(styles.width).toBe('thin');
    expect(styles.color).not.toBe('auto');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 계획 두 탭 (${scheme}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await toggle(page, '11월 28일', '접기').click();
      for (const tab of [/날짜별 일정/, /일정 만들기/]) {
        await page.getByRole('tab', { name: tab }).click();
        const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
        expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
      }
    });
  }
});
