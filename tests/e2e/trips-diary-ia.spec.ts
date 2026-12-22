/**
 * 정보 구조 (2026-11-15 소유자 결정): "지난 여행 → 다이어리, 계획 / 예정된 여행 → 내 여행".
 * - 내 여행(/trips)은 예정·여행 중 여행만, 맨 아래 "지난 여행 n개는 다이어리에 있어요".
 * - 다이어리 책장(/diary)이 지난 여행의 집: 표지의 "더 보기" 메뉴로 수정·공유·보관·삭제.
 * - 예전 주소(?filter=past, ?filter=archived(지난 여행만), 지난 여행의 ?trip=)는 다이어리로.
 * 시각은 2026-11-15 12:00(도쿄)로 고정해요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, settleLayout, test } from './fixtures';
import { type TripSeed, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-11-15T03:00:00Z';

const TRIPS: TripSeed[] = [
  { id: 'live', name: '지금 오사카', startDate: '2026-11-14', endDate: '2026-11-17', notes: [{ date: '2026-11-14', text: '도착!' }] },
  { id: 'soon', name: '겨울 교토', startDate: '2026-12-20', endDate: '2026-12-22' },
  { id: 'tidy', name: '가을 삿포로', startDate: '2026-10-01', endDate: '2026-10-04', notes: [{ date: '2026-10-01', text: '첫날 감상' }] },
  { id: 'done', name: '여름 오키나와', startDate: '2026-08-01', endDate: '2026-08-01', notes: [{ date: '2026-08-01', text: '바다' }] },
  { id: 'arch', name: '보관한 부산', startDate: '2025-03-01', endDate: '2025-03-02', archived: true },
];

async function open(page: Page, path: string, trips: TripSeed[] = TRIPS): Promise<void> {
  await openWithTrips(page, trips, '/');
  await setFakeNow(page, NOW);
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await debugReady(page);
}

const main = (page: Page) => page.getByRole('main');
const tripCard = (page: Page, name: string) => main(page).getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const book = (page: Page, name: string) => main(page).getByRole('link', { name: new RegExp(`^${name} 다이어리`) });
const menuButton = (page: Page, name: string) => main(page).getByRole('button', { name: `${name} 더 보기` });
const menu = (page: Page, name: string) => page.getByRole('menu', { name: `${name} 관리` });
const tripIds = (page: Page) => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; archived?: boolean }[] } } } }).__ttotteona.store.getState().trips.map((trip) => `${trip.id}${trip.archived ? ':archived' : ''}`).sort());

test.describe('내 여행: 예정·여행 중만', () => {
  // 옛 디자인(배너·분류 칩·버튼 카드) 동작을 지켜요. 새 디자인은 trips-tripi.spec.ts
  test.use({ parts: { 'trips.list': 'classic' } });
  test('지난 여행 카드는 없고, 여행 중 여행이 맨 위(오늘 기록하기)이며, 맨 아래에 지난 여행 수와 다이어리 링크가 있어요', async ({ page }) => {
    await open(page, '/trips');
    await expect(tripCard(page, '지금 오사카')).toBeVisible();
    await expect(tripCard(page, '겨울 교토')).toBeVisible();
    for (const name of ['가을 삿포로', '여름 오키나와', '보관한 부산']) await expect(tripCard(page, name)).toHaveCount(0);
    // 여행 중 배너: 오늘 기록하기 → 다이어리 그날, 오늘 일정 → 계획 그날
    const banner = main(page).getByRole('region', { name: '지금 여행 중' });
    await expect(banner.getByRole('link', { name: '오늘 기록하기' })).toHaveAttribute('href', '/diary?trip=live&date=2026-11-15');
    await expect(banner.getByRole('link', { name: '오늘 일정' })).toHaveAttribute('href', '/plan?trip=live&date=2026-11-15');
    // 첫 카드는 여행 중
    await expect(main(page).getByRole('article').first()).toContainText('지금 오사카');
    // 분류는 전체·예정·여행 중 (보관한 예정 여행이 없으니 보관 칩도 없어요)
    await expect(main(page).getByRole('group', { name: '여행 분류' }).getByRole('button')).toHaveText([/^전체 2/, /^예정 1/, /^여행 중 1/]);
    // 지난 여행 3개(보관한 지난 여행 포함)는 다이어리에
    const link = main(page).getByRole('link', { name: '지난 여행 3개는 다이어리에 있어요' });
    await expect(link).toHaveAttribute('href', '/diary');
    await link.click();
    await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
  });

  test('여행 중 여행은 내 여행과 다이어리 책장 맨 위에 함께 있어요', async ({ page }) => {
    await open(page, '/diary');
    await expect(main(page).getByRole('region', { name: /^여행 중/ }).getByRole('link', { name: '오늘 기록하기' })).toHaveAttribute('href', '/diary?trip=live&date=2026-11-15');
    await page.goto('/trips?debug=1');
    await debugReady(page);
    await expect(tripCard(page, '지금 오사카')).toBeVisible();
  });

  test('다가오는 여행이 없으면 "다가오는 여행이 없어요" + 새 여행 계획 + 다이어리 보기', async ({ page }) => {
    await open(page, '/trips', TRIPS.filter((trip) => trip.id === 'tidy' || trip.id === 'done'));
    await expect(main(page)).toContainText('다가오는 여행이 없어요');
    await expect(main(page).getByRole('link', { name: '새 여행 계획' })).toHaveAttribute('href', '/trips/new');
    await expect(main(page).getByRole('link', { name: '다이어리 보기' })).toHaveAttribute('href', '/diary');
    await expect(main(page).getByRole('searchbox')).toHaveCount(0);
  });

  test('예정 여행을 보관하면 내 여행의 보관 분류로 가고, 책장에는 나타나지 않아요', async ({ page }) => {
    await open(page, '/trips');
    await tripCard(page, '겨울 교토').getByRole('button', { name: '겨울 교토 보관' }).click();
    await expect(page.getByText('“겨울 교토” 여행을 보관함으로 옮겼어요.')).toBeVisible();
    const chip = main(page).getByRole('button', { name: /^보관 1/ });
    await chip.click();
    await expect(tripCard(page, '겨울 교토')).toBeVisible();
    await expect(page).toHaveURL(/filter=archived/);
    // 새로고침해도(지난 여행이 아닌 보관 여행이 있으니) 다이어리로 보내지 않아요
    await page.reload();
    await debugReady(page);
    await expect(tripCard(page, '겨울 교토')).toBeVisible();
    await page.goto('/diary?debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: /^보관한 여행/ }).click();
    await expect(book(page, '보관한 부산')).toBeVisible();
    await expect(book(page, '겨울 교토')).toHaveCount(0);
  });
});

test.describe('예전 주소는 다이어리로', () => {
  // 분류 칩(aria-pressed)과 옛 여행 카드로 재요
  test.use({ parts: { 'trips.list': 'classic' } });
  test('/trips?filter=past → /diary (기록을 기다리지 않아요)', async ({ page }) => {
    await open(page, '/trips?filter=past');
    await expect(page).toHaveURL(/\/diary\?debug=1$/);
    await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
    // 뒤로 가기로 예전 주소에 돌아가지 않아요(replace)
    expect(await page.evaluate(() => location.pathname)).toBe('/diary');
  });

  test('/trips?filter=archived (보관한 여행이 모두 지난 여행) → /diary, 지난 여행의 ?trip= → 그 다이어리', async ({ page }) => {
    await open(page, '/trips?filter=archived');
    await expect(page).toHaveURL(/\/diary\?debug=1$/);
    await expect(page.getByRole('button', { name: /^보관한 여행 1/ })).toBeVisible();
    await page.goto('/trips?trip=tidy&debug=1');
    await expect(page).toHaveURL(/\/diary\?trip=tidy&debug=1$/);
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(page.getByRole('region', { name: '가을 삿포로' })).toBeVisible();
  });

  test('/trips?filter=upcoming 과 예정 여행의 ?trip= 는 그대로 내 여행이에요', async ({ page }) => {
    await open(page, '/trips?filter=upcoming');
    await expect(page.getByRole('heading', { level: 1, name: '내 여행' })).toBeVisible();
    await expect(main(page).getByRole('button', { name: /^예정 1/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/trips\?filter=upcoming/);
    await page.goto('/trips?trip=soon&debug=1');
    await debugReady(page);
    await expect(tripCard(page, '겨울 교토').getByRole('link', { name: '겨울 교토 여행 수정' })).toBeVisible();
    await expect(page).toHaveURL(/\/trips\?trip=soon/);
  });
});

test.describe('다이어리 책장: 지난 여행 관리', () => {
  test('지난 여행을 수정하면 저장·취소 뒤 내 여행이 아니라 그 다이어리로 돌아와요', async ({ page }) => {
    await open(page, '/diary');
    await menuButton(page, '가을 삿포로').click();
    await menu(page, '가을 삿포로').getByRole('menuitem', { name: '수정' }).click();
    await expect(page).toHaveURL(/\/trips\/tidy\/edit/);
    await page.getByRole('button', { name: '취소' }).click();
    await expect(page).toHaveURL(/\/diary\?trip=tidy/);

    await page.goto('/trips/tidy/edit?debug=1');
    await debugReady(page);
    await page.getByLabel('여행 이름').fill('가을 삿포로 산책');
    // 여행 수정 2단계: 다음 → 여행 계획 → 변경 저장 (지난 여행이면 다이어리로 마무리)
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await expect(page).toHaveURL(/\/plan\?trip=tidy&flow=edit/);
    await page.getByRole('button', { name: '변경 저장' }).click();
    await expect(page).toHaveURL(/\/diary\?trip=tidy/);
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
  });

  test('더 보기 메뉴: 수정·공유는 각 화면으로, 표지 링크는 그 책을 펼쳐요 (링크 안에 버튼 없음)', async ({ page }) => {
    await open(page, '/diary');
    await expect(book(page, '가을 삿포로')).toHaveAttribute('href', /book=tidy$/);
    await expect(book(page, '가을 삿포로').locator('button')).toHaveCount(0);
    const trigger = menuButton(page, '가을 삿포로');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(menu(page, '가을 삿포로').getByRole('menuitem')).toHaveText(['수정', '공유', '보관', '삭제']);
    await expect(menu(page, '가을 삿포로').getByRole('menuitem', { name: '공유' })).toHaveAttribute('href', '/explore?tab=shared&share=tidy');
    await menu(page, '가을 삿포로').getByRole('menuitem', { name: '수정' }).click();
    await expect(page).toHaveURL(/\/trips\/tidy\/edit/);
    await expect(page.getByLabel('여행 이름')).toHaveValue('가을 삿포로');

    await page.goto('/diary?debug=1');
    await debugReady(page);
    await menuButton(page, '가을 삿포로').click();
    await menu(page, '가을 삿포로').getByRole('menuitem', { name: '공유' }).click();
    await expect(page).toHaveURL(/\/explore\?tab=shared&share=tidy/);
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('키보드: ↓로 열고 방향키로 옮기고 Esc로 닫으면 버튼으로 돌아와요', async ({ page }) => {
    await open(page, '/diary');
    const trigger = menuButton(page, '가을 삿포로');
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    const items = menu(page, '가을 삿포로').getByRole('menuitem');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page, '가을 삿포로')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  // 다꾸 다이어리(diary.scrapbook)를 끈 첫 화면. 켠 화면은 diary-scrapbook.spec.ts가 봐요
  test.describe('큰 표지와 카드 (다꾸 다이어리 끔)', () => {
    test.use({ flags: { 'diary.scrapbook': false } });
    test('보관하면 지난 여행은 "보관한 여행" 칸으로 가고, 되돌리기·보관 해제로 돌아와요', async ({ page }) => {
      await open(page, '/diary');
      await menuButton(page, '가을 삿포로').click();
      await menu(page, '가을 삿포로').getByRole('menuitem', { name: '보관' }).click();
      await expect(page.getByText('“가을 삿포로” 여행을 보관함으로 옮겼어요.')).toBeVisible();
      await expect(main(page).getByRole('heading', { level: 2, name: /^다녀온 여행\s*1/ })).toBeVisible(); // 다녀온 여행은 기록을 얼마나 했든 한 칸(오키나와만 남아요)
      await expect(main(page).getByRole('button', { name: /^보관한 여행 2/ })).toBeVisible();
      // 되돌리기 (토스트는 6초 뒤 사라져요 → 바로 눌러요)
      await page.getByRole('button', { name: '되돌리기' }).click();
      await expect(main(page).getByRole('heading', { level: 2, name: /^다녀온 여행\s*2/ })).toBeVisible();
      await expect.poll(() => tripIds(page)).toContain('tidy');
      // 다시 보관하면 접힌 "보관한 여행" 칸 안에 있어요
      await menuButton(page, '가을 삿포로').click();
      await menu(page, '가을 삿포로').getByRole('menuitem', { name: '보관' }).click();
      await main(page).getByRole('button', { name: /^보관한 여행 2/ }).click();
      await expect(book(page, '가을 삿포로')).toBeVisible();
      await menuButton(page, '가을 삿포로').click();
      await menu(page, '가을 삿포로').getByRole('menuitem', { name: '보관 해제' }).click();
      await expect(main(page).getByRole('heading', { level: 2, name: /^다녀온 여행\s*2/ })).toBeVisible();
      // 보관한 부산은 메뉴에서 보관 해제 → 다녀온 여행으로
      await menuButton(page, '보관한 부산').click();
      await expect(menu(page, '보관한 부산').getByRole('menuitem')).toHaveText(['수정', '보관 해제', '삭제']);
      await menu(page, '보관한 부산').getByRole('menuitem', { name: '보관 해제' }).click();
      await expect(main(page).getByRole('heading', { level: 2, name: /^다녀온 여행\s*3/ })).toBeVisible();
      await expect(main(page).getByRole('button', { name: /^보관한 여행/ })).toHaveCount(0);
      // 저장소에도 보관 표시가 없어요
      await expect.poll(() => tripIds(page)).toEqual(['arch', 'done', 'live', 'soon', 'tidy']);
    });
  });

  test('삭제는 되돌리기 토스트로, 되돌리면 표지가 다시 나와요', async ({ page }) => {
    await open(page, '/diary');
    await menuButton(page, '여름 오키나와').click();
    await menu(page, '여름 오키나와').getByRole('menuitem', { name: '삭제' }).click();
    await expect(page.getByText('“여름 오키나와” 여행을 삭제했어요.')).toBeVisible();
    await expect(book(page, '여름 오키나와')).toHaveCount(0);
    await expect.poll(() => tripIds(page)).not.toContain('done');
    // 포커스는 본문으로 (사라진 표지에 남지 않아요)
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(book(page, '여름 오키나와')).toBeVisible();
    await expect.poll(() => tripIds(page)).toContain('done');
  });

  test('검색창으로 이름·도시를 걸러요 (보관한 여행도 펼쳐서)', async ({ page }) => {
    const many: TripSeed[] = [
      ...TRIPS,
      { id: 'p1', name: '봄 타이베이', startDate: '2026-04-01', endDate: '2026-04-03', destinations: [{ city: '타이베이', country: '대만', countryCode: '158' }] },
      { id: 'p2', name: '여름 방콕', startDate: '2026-06-01', endDate: '2026-06-03', destinations: [{ city: '방콕', country: '태국', countryCode: '764' }] },
      { id: 'p3', name: '겨울 삿포로 눈', startDate: '2025-12-01', endDate: '2025-12-03', archived: true },
    ];
    await open(page, '/diary', many);
    const search = main(page).getByRole('searchbox', { name: '다이어리 검색' });
    await search.fill('삿포로');
    await expect(main(page).getByRole('status').filter({ hasText: '검색 결과' })).toHaveText('“삿포로” 검색 결과 2개');
    await expect(book(page, '가을 삿포로')).toBeVisible();
    await expect(book(page, '겨울 삿포로 눈')).toBeVisible();
    await expect(book(page, '여름 방콕')).toHaveCount(0);
    await expect(main(page).getByRole('region', { name: /^여행 중/ })).toHaveCount(0);
    await search.fill('bangkok');
    await expect(book(page, '여름 방콕')).toBeVisible();
    await expect(main(page).getByRole('status').filter({ hasText: '검색 결과' })).toHaveText('“bangkok” 검색 결과 1개');
    await search.fill('없는곳zzz');
    await expect(main(page)).toContainText('찾는 다이어리가 보이지 않아요');
    await main(page).getByRole('button', { name: '검색 지우기', exact: true }).click();
    await expect(search).toHaveValue('');
    await expect(book(page, '여름 방콕')).toBeVisible();
    await expect(main(page).getByRole('region', { name: /^여행 중/ })).toBeVisible();
  });

  test('여행 다이어리 머리에는 "일정 보기"와 설정이 그대로 있어요', async ({ page }) => {
    await open(page, '/diary?trip=tidy');
    const banner = page.getByRole('region', { name: '가을 삿포로' });
    await expect(banner.getByRole('link', { name: '일정 보기' })).toHaveAttribute('href', '/plan?trip=tidy');
    await expect(banner.getByRole('link', { name: '가을 삿포로 설정' })).toHaveAttribute('href', '/trips/tidy/edit');
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: 내 여행(여행 중·다이어리 링크)과 다이어리(메뉴 열림) 심각·치명 위반 0 (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const check = async () => {
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('main').exclude('[data-debug-root]').analyze();
      return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    };
    await open(page, '/trips');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(main(page).getByRole('link', { name: '지난 여행 3개는 다이어리에 있어요' })).toBeVisible();
    expect(await check()).toEqual([]);
    await page.goto('/diary?debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: /^보관한 여행/ }).click();
    await menuButton(page, '가을 삿포로').click();
    await expect(menu(page, '가을 삿포로')).toBeVisible();
    expect(await check()).toEqual([]);
  });
}
