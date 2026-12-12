/**
 * 4회차 계획 화면: 이미 일정에 있는 장소 · 영업시간 미확인 안내 · 이동 시간 출처.
 */
import { expect, test } from './fixtures';
import { type TripSeed, openWithTrips } from './prd-helpers';

// 하루 일정은 옛 디자인(줄 목록·손잡이 끌기)을 봐요. 새 디자인(블록)은 plan-blocks.spec.ts
test.use({ parts: { 'plan.day': 'classic' } });

const trip = (over: Partial<TripSeed> = {}): TripSeed => ({
  id: 'plan-p4',
  name: '계획 4회차',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  timezone: 'Asia/Tokyo',
  destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 }],
  places: [
    { id: 'a', name: '센소지', lat: 35.7148, lng: 139.7967, openTime: '09:00', closeTime: '17:00', hoursVerified: true },
    { id: 'b', name: '메이지 신궁', lat: 35.6764, lng: 139.6993 },
    { id: 'c', name: '시부야 스카이', lat: 35.6585, lng: 139.7022, openTime: '10:00', closeTime: '20:00', hoursVerified: true },
  ],
  schedule: [
    { id: 's1', placeId: 'a', date: '2026-12-10', start: '09:00', end: '10:00' },
    { id: 's2', placeId: 'b', date: '2026-12-10', start: '11:00', end: '12:00' },
  ],
  ...over,
});

const card = (page: import('@playwright/test').Page, name: string) => page.locator('li[id^="place-"]').filter({ has: page.getByRole('button', { name, exact: true }) });

test.describe('계획: 이미 일정에 있는 장소', () => {
  test('일정에 있는 장소는 위치를 보여 주고 옮기기·한 번 더 넣기를 나눠요. 없는 장소는 일정에 넣기', async ({ page }) => {
    await openWithTrips(page, [trip()], '/plan?trip=plan-p4');
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const scheduled = card(page, '센소지');
    await expect(scheduled.getByText('이미 일정에 있어요: 12/10 09:00')).toBeVisible();
    await expect(scheduled.getByRole('button', { name: '일정에 넣기' })).toHaveCount(0);
    await expect(scheduled.getByRole('button', { name: /센소지 .*한 번 더 넣기/ })).toBeVisible();
    await expect(card(page, '시부야 스카이').getByRole('button', { name: '일정에 넣기' })).toBeVisible();

    // 같은 날짜로는 옮길 수 없어요 → 날짜를 바꾸면 옮겨져요
    const move = scheduled.getByRole('button', { name: /센소지 .*옮기기/ });
    await expect(move).toBeDisabled();
    await scheduled.getByLabel('센소지 넣을 날짜').selectOption('2026-12-11');
    await move.click();
    await expect(scheduled.getByText('이미 일정에 있어요: 12/11 09:00')).toBeVisible();
  });

  test('한 번 더 넣기는 같은 장소를 하나 더 만들고 "외 n"으로 보여 줘요', async ({ page }) => {
    await openWithTrips(page, [trip()], '/plan?trip=plan-p4');
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    const scheduled = card(page, '센소지');
    await scheduled.getByLabel('센소지 넣을 날짜').selectOption('2026-12-12');
    await scheduled.getByRole('button', { name: /센소지 .*한 번 더 넣기/ }).click();
    await expect(scheduled.getByText(/이미 일정에 있어요: 12\/10 09:00 외 1/)).toBeVisible();
  });
});

test.describe('계획: 확인할 점', () => {
  test('영업시간을 모르는 곳이 일정에 있으면 "없음" 대신 영업시간 확인 n을 보여 줘요', async ({ page }) => {
    await openWithTrips(page, [trip()], '/plan?trip=plan-p4');
    const checks = page.getByRole('region', { name: '확인할 점' });
    await expect(checks).toContainText('영업시간 확인 1');
    await expect(checks).not.toContainText('없음');
    await expect(checks).toContainText('영업시간을 모르는 곳이 1곳 있어요.');
  });

  test('모두 확인했으면 없음', async ({ page }) => {
    await openWithTrips(page, [trip({ schedule: [{ id: 's1', placeId: 'a', date: '2026-12-10', start: '09:00', end: '10:00' }] })], '/plan?trip=plan-p4');
    const checks = page.getByRole('region', { name: '확인할 점' });
    await expect(checks).toContainText('없음');
    await expect(checks).not.toContainText('영업시간 확인');
  });
});

test.describe('계획: 이동 시간 출처', () => {
  test('추정 이동은 직선거리 기준이라고 밝혀요 (데스크톱 줄 · 팝업)', async ({ page }, testInfo) => {
    await openWithTrips(page, [trip()], '/plan?trip=plan-p4');
    const row = page.locator('li[data-item-id="s2"]');
    // 줄의 이동 안내·칩은 데스크톱 폭에서만 보여요(폰은 "시간 · 이름" 한 줄 요약)
    if (testInfo.project.name === 'desktop') {
      await expect(row).toContainText(/이동 \d+분/);
      await expect(row.getByText('추정', { exact: true })).toHaveAttribute('title', /실제 길찾기/);
      await expect(row.getByText('직선거리 기준')).toBeVisible();
    }
    // 팝업에서는 어느 폭이든 "직선거리 추정"이라고 밝혀요
    await row.getByRole('button', { name: /자세히 보기·고치기$/ }).click();
    await expect(page.getByRole('dialog', { name: '메이지 신궁' })).toContainText(/이동 \d+분 \(직선거리 추정\)/);
  });
});
