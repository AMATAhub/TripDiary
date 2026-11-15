/**
 * 내 여행 ← 떠나기 전 합치기: 예정 여행 카드의 "떠나기 전 준비"(D-day · 일정/담은 곳 수 · 기대되는 점 메모).
 * 메모는 다이어리 첫날 감상 노트와 같은 곳에 저장돼요. 시각은 2026-11-15 12:00(도쿄)로 고정.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, flushStore, settleLayout, test } from './fixtures';
import { type TripSeed, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-11-15T03:00:00Z';
const START = '2026-12-20T03:00:00Z';

const TRIPS: TripSeed[] = [
  {
    id: 'soon',
    name: '겨울 교토',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    places: [
      { id: 'k1', name: '기요미즈데라' },
      { id: 'k2', name: '기온 거리' },
      { id: 'k3', name: '후시미 이나리' },
    ],
    schedule: [
      { id: 'ks1', placeId: 'k1', date: '2026-12-20', start: '10:00', end: '11:00' },
      { id: 'ks2', placeId: 'k2', date: '2026-12-20', start: '13:00', end: '14:00' },
    ],
  },
  { id: 'later', name: '봄 제주', startDate: '2027-04-01', endDate: '2027-04-03' },
  { id: 'past', name: '가을 삿포로', startDate: '2026-10-01', endDate: '2026-10-04' },
];

async function open(page: Page, path = '/trips', now = NOW): Promise<void> {
  await openWithTrips(page, TRIPS, '/');
  await setFakeNow(page, now);
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await debugReady(page);
}

const card = (page: Page, name: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });

test.describe('내 여행: 떠나기 전 준비', () => {
  test('예정 여행 카드에 D-day가 보이고, 준비 패널은 눌러야 펼쳐져요 (지난 여행에는 없어요)', async ({ page }) => {
    await open(page);
    const soon = card(page, '겨울 교토');
    await expect(soon).toContainText('D-35');
    const toggle = soon.getByRole('button', { name: '겨울 교토 떠나기 전 준비' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(soon.getByLabel('기대되는 점')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(soon).toContainText('일정 2곳 · 담은 곳 3곳');
    await expect(soon).toContainText('첫날 다이어리에 함께 남아요');
    await expect(soon.getByRole('link', { name: '계획 보러 가기' })).toHaveAttribute('href', '/plan?trip=soon');
    await expect(soon.getByRole('link', { name: '겨울 교토 수정' })).toBeVisible();
    // 지난 여행은 내 여행에 카드가 없고 다이어리에 있어요
    await expect(card(page, '가을 삿포로')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '지난 여행 1개는 다이어리에 있어요' })).toHaveAttribute('href', '/diary');
  });

  test('?trip= 으로 오면 그 여행의 준비 패널이 펼쳐져 있고, 분류 필터는 그대로 동작해요', async ({ page }) => {
    await open(page, '/trips?trip=later');
    await expect(card(page, '봄 제주').getByRole('button', { name: '봄 제주 떠나기 전 준비' })).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page, '겨울 교토').getByRole('button', { name: '겨울 교토 떠나기 전 준비' })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: /^지난/ })).toHaveCount(0);
    await page.getByRole('button', { name: /^여행 중/ }).click();
    await expect(card(page, '봄 제주')).toHaveCount(0);
    await page.getByRole('button', { name: /^예정/ }).click();
    await expect(card(page, '봄 제주')).toBeVisible();
    await expect(card(page, '가을 삿포로')).toHaveCount(0);
  });

  test('기대되는 점은 저장돼 새로고침해도 남고, 여행이 시작되면 다이어리 첫날 감상에 나타나요', async ({ page }) => {
    await open(page, '/trips?trip=soon');
    const field = card(page, '겨울 교토').getByRole('textbox', { name: '기대되는 점' });
    await field.fill('금각사 눈 구경이 기대돼요');
    await expect(card(page, '겨울 교토').getByText('저장됨')).toBeVisible();
    await flushStore(page);
    await page.reload();
    await debugReady(page);
    await expect(card(page, '겨울 교토').getByRole('textbox', { name: '기대되는 점' })).toHaveValue('금각사 눈 구경이 기대돼요');

    // 같은 곳: 여행 첫날(startDate)의 감상 노트
    const notes = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; notes: { date: string; text: string }[] }[] } } } }).__ttotteona.store.getState().trips.find((trip) => trip.id === 'soon')?.notes);
    expect(notes).toEqual([expect.objectContaining({ date: '2026-12-20', text: '금각사 눈 구경이 기대돼요' })]);

    // 여행이 시작된 날 다이어리를 열면 첫날 감상 칸에 들어 있어요
    await setFakeNow(page, START);
    await page.goto('/diary?trip=soon&debug=1');
    await debugReady(page);
    await expect(page.getByRole('textbox', { name: '12월 20일의 감상' })).toHaveValue('금각사 눈 구경이 기대돼요');
  });

  test('다이어리에서 먼저 적어 둔 첫날 감상은 여기서 이어 써요 (지워지지 않아요)', async ({ page }) => {
    await openWithTrips(page, [{ ...TRIPS[0]!, notes: [{ date: '2026-12-20', text: '예전에 적은 글' }] }], '/');
    await setFakeNow(page, NOW);
    await page.goto('/trips?trip=soon&debug=1');
    await debugReady(page);
    const field = card(page, '겨울 교토').getByRole('textbox', { name: '기대되는 점' });
    await expect(field).toHaveValue('예전에 적은 글');
    await field.fill('예전에 적은 글 + 새 글');
    await expect(card(page, '겨울 교토').getByText('저장됨')).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 내 여행(준비 패널 펼침) 심각·치명 위반 0 (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page, '/trips?trip=soon');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(card(page, '겨울 교토').getByRole('textbox', { name: '기대되는 점' })).toBeVisible();
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('main').exclude('[data-debug-root]').analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(serious).toEqual([]);
    });
  }
});
