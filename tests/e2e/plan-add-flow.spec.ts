/**
 * 새 디자인 여행 계획: 날짜별 일정에서 바로 넣기(plan.quickAdd) · 일정 사이에 넣기(plan.insertBetween) · 30분씩 고치기(plan.timeNudge)
 * · 데스크톱 담은 장소 칸(plan.savedPanel) · 폰 첫 화면(plan.compactPhone) · 이동 수단별 시간(plan.travelModes).
 * 끄거나 옛 디자인이면 예전 화면 그대로예요.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScheduleItem, scheduleRow } from './plan-helpers';
import { type TripSeed, openWithTrips } from './prd-helpers';

const DAY1 = '2026-11-20';
const DAY2 = '2026-11-21';

const trip = (over: Partial<TripSeed> = {}): TripSeed => ({
  id: 'add-flow',
  name: '도쿄 나들이',
  startDate: DAY1,
  endDate: '2026-11-22',
  places: [
    { id: 'a', name: '센소지', lat: 35.7148, lng: 139.7967 },
    { id: 'b', name: '도쿄 국립박물관', lat: 35.7188, lng: 139.7765 },
    { id: 'c', name: '우에노 공원', lat: 35.7156, lng: 139.7745, stayMinutes: 60 },
    { id: 'd', name: '아메요코 시장', lat: 35.7101, lng: 139.7745, stayMinutes: 90 },
  ],
  schedule: [
    { id: 's1', placeId: 'a', date: DAY1, start: '09:00', end: '10:00' },
    { id: 's2', placeId: 'b', date: DAY1, start: '11:00', end: '12:00' },
  ],
  ...over,
});

interface Item {
  id: string;
  placeId: string;
  date: string;
  start: string;
  end: string;
  travelMinutes: number;
  travelSource: string;
}
const schedule = (page: Page): Promise<Item[]> =>
  page.evaluate(() => {
    const store = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; schedule: unknown[] }[] } } } }).__ttotteona.store;
    return (store.getState().trips.find((entry) => entry.id === 'add-flow')?.schedule ?? []) as never;
  });
const times = async (page: Page, date: string) =>
  (await schedule(page))
    .filter((item) => item.date === date)
    .sort((x, y) => x.start.localeCompare(y.start))
    .map((item) => `${item.start} ${item.placeId}`);

const open = (page: Page, seed = trip()) => openWithTrips(page, [seed], '/plan?trip=add-flow');
const addButton = (page: Page) => page.getByRole('button', { name: '일정 추가', exact: true });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-15T03:00:00Z'));
});

test.describe('날짜별 일정에서 바로 넣기', () => {
  test('일정 추가 → 한 번 누르면 들어가고, 창은 그대로라 이어서 넣어요. 되돌리기도 창에서 돼요', async ({ page }) => {
    await open(page);
    await addButton(page).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await expect(sheet.getByRole('list', { name: '담은 장소' }).getByRole('listitem')).toHaveCount(4);
    // 넣기 전에 몇 시에 들어갈지 알려 주고, 그대로 들어가요
    const row = sheet.getByRole('button', { name: /^우에노 공원/ });
    const hint = (await row.innerText()).match(/(\d\d:\d\d)에 들어가요/)?.[1];
    expect(hint).toBeTruthy();
    await row.click();
    await expect(row).toContainText('에 넣었어요');
    await expect.poll(async () => await times(page, DAY1)).toContain(`${hint} c`);
    await sheet.getByRole('button', { name: /^아메요코 시장/ }).click();
    await expect.poll(async () => (await times(page, DAY1)).length).toBe(4);
    await sheet.getByRole('button', { name: '되돌리기' }).last().click();
    await expect.poll(async () => (await times(page, DAY1)).map((entry) => entry.slice(6)).sort()).toEqual(['a', 'b', 'c']);
    await sheet.getByRole('button', { name: '닫기', exact: true }).last().click();
    await expect(sheet).toHaveCount(0);
    // 이미 있던 일정은 시각이 그대로예요
    expect(await times(page, DAY1)).toEqual(expect.arrayContaining(['09:00 a', '11:00 b']));
  });

  test('같은 줄을 빠르게 두 번 눌러도 한 번만 들어가요', async ({ page }) => {
    await open(page);
    await addButton(page).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await sheet.getByRole('button', { name: /^우에노 공원/ }).dblclick();
    await expect(sheet.getByRole('button', { name: /^우에노 공원/ })).toContainText('에 넣었어요');
    expect((await times(page, DAY1)).filter((entry) => entry.endsWith(' c'))).toHaveLength(1);
  });

  test('빈 날의 "장소 넣기"는 그날로 맞춰 열리고, 날짜 칩으로 다른 날에도 넣어요', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '11월 21일에 장소 넣기' }).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await expect(sheet).toContainText('첫 일정으로 들어가요');
    await sheet.getByRole('button', { name: /^우에노 공원/ }).click();
    await expect.poll(() => times(page, DAY2)).toEqual(['09:00 c']);
    await sheet.getByRole('group', { name: '넣을 날짜' }).getByRole('button', { name: /^3일/ }).click();
    await sheet.getByRole('button', { name: /^아메요코 시장/ }).click();
    await expect.poll(() => times(page, '2026-11-22')).toEqual(['09:00 d']);
  });

  test('새 장소 찾기는 일정 만들기의 장소 찾기로 가요', async ({ page }) => {
    await open(page);
    await addButton(page).click();
    await page.getByRole('dialog', { name: '장소 넣기' }).getByRole('button', { name: '새 장소 찾기' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /일정 만들기/ })).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('일정 사이에 넣기', () => {
  test('사이 버튼은 그 자리에 넣고 창을 닫아요. 뒤 일정은 필요한 만큼만 밀리고 앞은 그대로예요', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /센소지·도쿄 국립박물관 사이에 넣기/ }).filter({ visible: true }).click();
    const sheet = page.getByRole('dialog', { name: '장소 넣기' });
    await expect(sheet.getByLabel('넣을 자리')).toHaveValue('1');
    const row = sheet.getByRole('button', { name: /^아메요코 시장/ });
    await expect(row).toContainText('뒤 일정 1개가 최대');
    await row.click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(async () => (await times(page, DAY1)).map((entry) => entry.slice(6))).toEqual(['a', 'd', 'b']);
    const after = await schedule(page);
    expect(after.find((item) => item.id === 's1')).toMatchObject({ start: '09:00', end: '10:00' });
    expect(after.find((item) => item.id === 's2')!.start > '11:00').toBe(true);
    // 되돌리기 한 번이면 밀린 일정까지 처음 그대로예요
    await page.getByRole('button', { name: '되돌리기' }).last().click();
    await expect.poll(() => times(page, DAY1)).toEqual(['09:00 a', '11:00 b']);
  });

  test('고정한 일정은 밀지 않고, 겹치면 넣기 전에 알려 줘요', async ({ page }) => {
    const seed = trip();
    seed.schedule![1] = { ...seed.schedule![1]!, fixed: true };
    await open(page, seed);
    await page.getByRole('button', { name: /센소지·도쿄 국립박물관 사이에 넣기/ }).filter({ visible: true }).click();
    const row = page.getByRole('dialog', { name: '장소 넣기' }).getByRole('button', { name: /^아메요코 시장/ });
    await expect(row).toContainText('겹치거나 너무 늦은 시간이에요');
    await row.click();
    await expect.poll(async () => (await schedule(page)).length).toBe(3);
    expect((await schedule(page)).find((item) => item.id === 's2')).toMatchObject({ start: '11:00', end: '12:00' });
  });
});

test.describe('일정 팝업', () => {
  test('30분 늘리기는 뒤 일정을 필요한 만큼만 밀고, 줄여도 당기지 않아요', async ({ page }) => {
    await open(page);
    const dialog = await openScheduleItem(page, '센소지');
    const nudge = dialog.getByRole('group', { name: '머무는 시간 30분씩 바꾸기' });
    await nudge.getByRole('button', { name: '30분 늘리기' }).click();
    await expect.poll(async () => (await schedule(page)).find((item) => item.id === 's1')?.end).toBe('10:30');
    await nudge.getByRole('button', { name: '30분 늘리기' }).click();
    await expect.poll(async () => (await schedule(page)).find((item) => item.id === 's1')?.end).toBe('11:00');
    const pushed = (await schedule(page)).find((item) => item.id === 's2')!.start;
    expect(pushed > '11:00').toBe(true);
    await nudge.getByRole('button', { name: '30분 줄이기' }).click();
    await expect.poll(async () => (await schedule(page)).find((item) => item.id === 's1')?.end).toBe('10:30');
    expect((await schedule(page)).find((item) => item.id === 's2')!.start).toBe(pushed);
  });

  test('이동 수단을 고르면 그 시간이 직접 입력으로 들어가고, 길찾기는 구글 지도예요', async ({ page }) => {
    await open(page);
    const dialog = await openScheduleItem(page, '도쿄 국립박물관');
    const modes = dialog.getByRole('group', { name: '이동 수단별 어림 시간' });
    const walk = modes.getByRole('button', { name: /^걸어서 \d+분$/ });
    const minutes = Number((await walk.innerText()).match(/(\d+)분/)![1]);
    await walk.click();
    await expect(walk).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await schedule(page)).find((item) => item.id === 's2')).toMatchObject({ travelMinutes: minutes, travelSource: 'user' });
    const link = modes.getByRole('link', { name: /구글 지도에서 길찾기/ });
    await expect(link).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=.+&destination=.+&travelmode=walking$/);
    await expect(link).toHaveAttribute('rel', /noopener/);
  });

  test('첫 일정이나 좌표를 모르는 장소에는 이동 수단 시간을 지어내지 않아요', async ({ page }) => {
    const seed = trip();
    seed.places![1] = { id: 'b', name: '도쿄 국립박물관' };
    await open(page, seed);
    for (const name of ['센소지', '도쿄 국립박물관']) {
      const dialog = await openScheduleItem(page, name);
      await expect(dialog.getByRole('group', { name: '이동 수단별 어림 시간' })).toHaveCount(0);
      await dialog.getByRole('button', { name: '닫기', exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
  });
});

test.describe('화면 폭별', () => {
  test('폰: 계획을 열면 첫 일정이 첫 화면(844px) 안에 있고 옆으로 넘치지 않아요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const box = (await scheduleRow(page, '센소지').boundingBox())!;
    expect(box.y).toBeLessThan(760);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('데스크톱: 오른쪽 담은 장소 칸에서 +를 누르면 보고 있는 날에 들어가요', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const panel = page.getByRole('region', { name: '담은 장소', exact: true });
    await expect(panel).toContainText('아직 일정에 없는 곳 2');
    await panel.getByRole('button', { name: '우에노 공원 11월 20일 일정에 넣기' }).click();
    await expect(panel).toContainText('아직 일정에 없는 곳 1');
    await expect.poll(async () => (await times(page, DAY1)).length).toBe(3);
  });
});

test.describe('옛 디자인', () => {
  test.use({ parts: { 'plan.summary': 'classic' } });
  test('옛 여행 요약을 고르면 새 넣기 버튼·30분 버튼·이동 수단이 나오지 않아요', async ({ page }) => {
    await open(page);
    await expect(scheduleRow(page, '센소지')).toBeVisible();
    await expect(page.getByRole('button', { name: /사이에 넣기|에 장소 넣기/ })).toHaveCount(0);
    const dialog = await openScheduleItem(page, '도쿄 국립박물관');
    await expect(dialog.getByRole('button', { name: /30분/ })).toHaveCount(0);
    await expect(dialog.getByRole('group', { name: '이동 수단별 어림 시간' })).toHaveCount(0);
  });
});
