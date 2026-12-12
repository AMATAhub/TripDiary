/**
 * 새 디자인 6단계: 내 여행(한 줄 머리말·전환 버튼·사진 카드·⋯ 메뉴·좁은 화면 줄)과 새 여행(인기 도시 사진 칸·아래 고정 만들기 줄·넓은 화면 두 칸).
 * 옛 디자인 동작은 trips-pretrip·trips-diary-ia 등이 trips.list를 classic으로 고정해 따로 지켜요. 시각은 2026-11-15 12:00(도쿄)로 고정.
 */
import type { Page } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';
import { type TripSeed, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-11-15T03:00:00Z';

const TRIPS: TripSeed[] = [
  {
    id: 'soon',
    name: '겨울 교토',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    places: [
      { id: 'k1', name: '기요미즈데라' },
      { id: 'k2', name: '기온 거리' },
    ],
    schedule: [{ id: 'ks1', placeId: 'k1', date: '2026-12-20', start: '10:00', end: '11:00' }],
  },
  { id: 'later', name: '봄 제주', startDate: '2027-04-01', endDate: '2027-04-03' },
  { id: 'past', name: '가을 삿포로', startDate: '2026-10-01', endDate: '2026-10-04' },
];

async function open(page: Page, path = '/trips'): Promise<void> {
  await openWithTrips(page, TRIPS, '/');
  await setFakeNow(page, NOW);
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await debugReady(page);
}

const list = (page: Page) => page.getByRole('list', { name: /여행$/ });
const item = (page: Page, name: string) => list(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });

test.describe('새 디자인: 내 여행', () => {
  test('전환 버튼으로 분류하고, 첫 여행은 사진 카드(D-day·일정 보기), 배너는 없어요', async ({ page }) => {
    await open(page);
    const tabs = page.getByRole('tablist', { name: '여행 분류' });
    await expect(tabs.getByRole('tab', { name: /^전체/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: /곧 떠나는/ })).toHaveCount(0);

    const soon = item(page, '겨울 교토');
    await expect(soon).toContainText('D-35');
    await expect(soon.getByRole('link', { name: '겨울 교토 일정 보기' })).toHaveAttribute('href', /\/plan\?trip=soon/);
    await expect(item(page, '가을 삿포로')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '지난 여행 1개는 다이어리에 있어요' })).toHaveAttribute('href', '/diary');

    await tabs.getByRole('tab', { name: /^여행 중/ }).click();
    await expect(item(page, '겨울 교토')).toHaveCount(0);
    await tabs.getByRole('tab', { name: /^예정/ }).click();
    await expect(item(page, '봄 제주')).toBeVisible();
  });

  test('⋯ 메뉴: 수정은 2단계 수정으로, 보관하면 목록에서 빠져요', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '겨울 교토 더 보기' }).click();
    const menu = page.getByRole('menu', { name: '겨울 교토 관리' });
    await expect(menu.getByRole('menuitem', { name: '수정' })).toHaveAttribute('href', '/trips/soon/edit');
    await menu.getByRole('menuitem', { name: '보관', exact: true }).click();
    await expect(item(page, '겨울 교토')).toHaveCount(0);
    await expect(item(page, '봄 제주')).toBeVisible();
  });

  test('넓은 화면: 제목·전환 버튼·검색이 한 줄 머리말이고, 개수 안내는 화면 낭독기에만 알려요', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    const title = page.getByRole('heading', { level: 1, name: '내 여행' });
    const tabs = page.getByRole('tablist', { name: '여행 분류' });
    const search = page.getByRole('searchbox', { name: '내 여행 검색' });
    const [a, b, c] = await Promise.all([title.boundingBox(), tabs.boundingBox(), search.boundingBox()]);
    const middle = (box: { y: number; height: number } | null) => (box ? box.y + box.height / 2 : -100);
    expect(Math.abs(middle(a) - middle(b))).toBeLessThan(12);
    expect(Math.abs(middle(a) - middle(c))).toBeLessThan(12);
    await expect(page.getByRole('main').getByRole('status')).toHaveClass(/sr-only/);
    await search.fill('제주');
    await expect(page.getByRole('main').getByRole('status')).toHaveText(/“제주” 검색 결과/);
    await expect(item(page, '봄 제주')).toBeVisible();
    await expect(item(page, '겨울 교토')).toHaveCount(0);
  });

  test('좁은 화면: 둘째 여행부터는 한 줄(작은 사진·D-day)로 보여요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const first = item(page, '겨울 교토');
    const second = item(page, '봄 제주');
    await expect(first.getByRole('link', { name: '겨울 교토 일정 보기' })).toBeVisible();
    await expect(second.getByRole('link', { name: '봄 제주 일정 보기' })).toHaveCount(0);
    await expect(second.getByRole('link', { name: /봄 제주/ })).toHaveAttribute('href', /\/plan\?trip=later/);
    const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
    expect(a && b && b.height < a.height / 2).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test.describe('새 디자인: 새 여행', () => {
  test('인기 도시 사진을 누르면 여행지와 이름이 채워지고, 다시 누르면 빠져요', async ({ page }) => {
    await open(page, '/trips/new');
    const grid = page.getByRole('list', { name: /가기 좋은 곳$/ });
    await expect(grid.getByRole('button')).toHaveCount(6);
    const city = grid.getByRole('button').first();
    const cityName = ((await city.locator('strong').textContent()) ?? '').trim();
    await city.click();
    await expect(city).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('list', { name: '고른 여행지' })).toContainText(cityName);
    await expect(page.getByLabel('여행 이름')).toHaveValue(new RegExp(cityName));
    await city.click();
    await expect(city).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('list', { name: '고른 여행지' })).toHaveCount(0);
  });

  test('아래 고정 줄: 이름·기간 미리 보기와 "여행 만들기"가 첫 화면 아래에 보여요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/trips/new');
    const submit = page.getByRole('button', { name: '여행 만들기' });
    await expect(submit).toBeInViewport();
    await expect(page.getByText('기간을 골라 주세요')).toBeVisible();
    await page.getByLabel('여행 이름').fill('작은 산책');
    await expect(page.getByText('작은 산책', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '취소' })).toBeVisible();
  });

  test('넓은 화면: 두 칸(입력 | 미리보기)이고 아래 고정 줄 없이 "여행 만들기" 버튼이 하나예요', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/trips/new');
    await expect(page.getByRole('heading', { level: 1, name: '새 여행 만들기' })).toBeVisible();
    const preview = page.getByRole('region', { name: '이렇게 만들어져요' });
    await expect(preview.getByRole('heading', { level: 3 })).toHaveText('이름 없는 여행');
    await expect(page.getByText('기간을 골라 주세요')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '여행 만들기' })).toHaveCount(1);
    await expect(page.locator('button[type="submit"]')).toHaveCount(1);

    await page.getByRole('combobox', { name: '나라·도시' }).fill('교토');
    await page.keyboard.press('Enter');
    await expect(preview.getByRole('heading', { level: 3 })).toHaveText(/교토/);
    await expect(preview).toContainText('교토');
    // 입력은 왼쪽 칸, 미리보기·이름은 오른쪽 칸
    const [dest, name, card] = await Promise.all([page.getByRole('combobox', { name: '나라·도시' }).boundingBox(), page.getByLabel('여행 이름').boundingBox(), preview.boundingBox()]);
    expect(dest && name && card && name.x > dest.x + dest.width && card.x > dest.x + dest.width).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  });

  test('옛 디자인(editor.head classic)에서는 사진 칸과 고정 줄이 없어요', async ({ page }) => {
    await open(page, '/trips/new?ui=classic');
    await expect(page.getByRole('list', { name: /가기 좋은 곳$/ })).toHaveCount(0);
    await expect(page.getByText('기간을 골라 주세요')).toHaveCount(0);
  });
});
