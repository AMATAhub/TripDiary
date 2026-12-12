/**
 * 블록으로 하루 일정 짜기(조각 plan.day 새 디자인): 블록 사이 +로 담은 장소를 그 자리에 끼워 넣고(시각 자동),
 * 블록을 누르면 ±30분·위아래·빼기, 떠 있는 "일정 추가"는 장소 넣기 창을 열어요.
 */
import type { Page } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';
import { openWithTrips, tokyoDay } from './prd-helpers';

test.use({ parts: { 'plan.day': 'tripi', 'plan.summary': 'tripi' } });

async function openPlan(page: Page): Promise<void> {
  const base = tokyoDay();
  await openWithTrips(page, [{ ...base, places: [...(base.places ?? []), { id: 'p5', name: '우에노 공원', lat: 35.7156, lng: 139.7745, stayMinutes: 60 }, { id: 'p6', name: '아메요코 시장', lat: 35.7101, lng: 139.7745, stayMinutes: 60 }] }], '/');
  await page.goto('/plan?trip=prd-tokyo&debug=1');
  await debugReady(page);
}

const blocks = (page: Page, label: string) => page.getByRole('list', { name: `${label} 하루 블록` });

test.describe('블록으로 하루 일정 짜기', () => {
  test('블록 사이 +로 그 자리에 담은 장소를 끼워 넣고, 뒤 일정은 밀려요', async ({ page }) => {
    await openPlan(page);
    const day = blocks(page, '11월 3일');
    await expect(day.getByRole('listitem')).toHaveCount(4);
    await expect(page.getByRole('region', { name: /11월 4일/ })).toContainText('이 날은 아직 비어 있어요');

    await day.getByRole('button', { name: '메이지 신궁 앞에 장소 넣기' }).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await expect(sheet).toContainText('메이지 신궁 앞에 들어가요');
    // 아직 일정에 없는 담은 장소가 위에 와요
    await expect(sheet.getByRole('list', { name: '담은 장소' }).getByRole('button').first()).toContainText('우에노 공원');
    await sheet.getByRole('button', { name: /우에노 공원/ }).click();
    await expect(sheet).toBeHidden();

    await expect(day.getByRole('listitem')).toHaveCount(5);
    const second = day.getByRole('listitem').nth(1);
    await expect(second).toContainText('우에노 공원');
    await expect(day.getByRole('listitem').nth(2)).toContainText('메이지 신궁');
  });

  test('블록을 누르면 30분 늘리기·빼기를 바로 할 수 있어요', async ({ page }) => {
    await openPlan(page);
    const day = blocks(page, '11월 3일');
    const first = day.getByRole('listitem').first();
    await first.getByRole('button', { name: /^09:00/ }).click();
    await first.getByRole('button', { name: '센소지 30분 늘리기' }).click();
    await expect(first).toContainText('10:30');
    await expect(first).toContainText('1시간 30분');
    await first.getByRole('button', { name: '센소지 일정에서 빼기' }).click();
    await expect(day.getByRole('listitem')).toHaveCount(3);
    await expect(day).not.toContainText('센소지');
  });

  test('떠 있는 "일정 추가"는 장소 넣기 창을 열고, 날짜를 바꿔 빈 날에 넣을 수 있어요', async ({ page }) => {
    await openPlan(page);
    await page.getByRole('button', { name: '일정 추가' }).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await sheet.getByRole('group', { name: '넣을 날짜' }).getByRole('button', { name: /^2일/ }).click();
    await expect(sheet).toContainText('첫 일정으로 들어가요');
    await sheet.getByRole('button', { name: /아메요코 시장/ }).click();
    const next = blocks(page, '11월 4일');
    await expect(next.getByRole('listitem')).toHaveCount(1);
    await expect(next).toContainText('09:00');
    await expect(next).toContainText('아메요코 시장');
  });
});
