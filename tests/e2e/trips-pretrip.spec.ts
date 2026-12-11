/**
 * 예정 여행: 내 여행 카드의 "여행 수정" → 2단계(1 시간 설정 → 2 여행 계획 → 변경 저장).
 * 떠나기 전 준비(배너의 D-day, 비행기 예약 일정, 준비물 체크리스트)는 다이어리에서 열었을 때만 보여요. 시각은 2026-11-15 12:00(도쿄)로 고정.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, settleLayout, test } from './fixtures';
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
const steps = (page: Page) => page.getByRole('navigation', { name: '여행 수정 단계' });

test.describe('내 여행: 예정 여행 수정 2단계', () => {
  // 옛 디자인(배너·분류 칩·버튼 카드) 동작을 지켜요. 새 디자인은 trips-tripi.spec.ts
  test.use({ parts: { 'trips.list': 'classic' } });
  test('예정 여행 카드: D-day와 "여행 수정"(펜) 버튼, 아래 작은 펜 버튼은 없어요 (지난 여행은 다이어리에)', async ({ page }) => {
    await open(page);
    const soon = card(page, '겨울 교토');
    await expect(soon).toContainText('D-35');
    await expect(soon.getByRole('link', { name: '겨울 교토 여행 수정' })).toHaveAttribute('href', '/trips/soon/edit');
    await expect(soon.getByRole('link', { name: '겨울 교토 수정' })).toHaveCount(0);
    await expect(soon.getByRole('button', { name: '겨울 교토 떠나기 전 준비' })).toHaveCount(0);
    await expect(card(page, '가을 삿포로')).toHaveCount(0);
    await expect(page.getByRole('link', { name: '지난 여행 1개는 다이어리에 있어요' })).toHaveAttribute('href', '/diary');
  });

  test('?trip= 으로 와도 내 여행이고, 분류 필터는 그대로 동작해요', async ({ page }) => {
    await open(page, '/trips?trip=later');
    await expect(card(page, '봄 제주')).toBeVisible();
    await expect(page.getByRole('button', { name: /^지난/ })).toHaveCount(0);
    await page.getByRole('button', { name: /^여행 중/ }).click();
    await expect(card(page, '봄 제주')).toHaveCount(0);
    await page.getByRole('button', { name: /^예정/ }).click();
    await expect(card(page, '봄 제주')).toBeVisible();
  });

  test('여행 수정 → 다음 → 여행 계획 → 변경 저장 (단계는 둘: 시간 설정·여행 계획)', async ({ page }) => {
    await open(page);
    await card(page, '겨울 교토').getByRole('link', { name: '겨울 교토 여행 수정' }).click();
    await expect(steps(page).getByRole('listitem')).toHaveText([/시간 설정/, /여행 계획/]);
    await expect(steps(page).locator('[aria-current="step"]')).toContainText('시간 설정');
    await page.getByRole('button', { name: '다음', exact: true }).click();

    await expect(page).toHaveURL(/\/plan\?trip=soon&flow=edit/);
    await expect(steps(page).locator('[aria-current="step"]')).toContainText('여행 계획');
    await expect(page.getByRole('heading', { name: '준비물 체크리스트' })).toHaveCount(0);
    await page.getByRole('button', { name: '변경 저장' }).click();
    await expect(page).toHaveURL(/\/trips$/);
  });

  test('2단계 여행 계획에도 이전·다음이 있어요: 단계 줄 오른쪽과 화면 맨 아래 (이전 = 시간 설정, 다음 = 저장하고 마무리)', async ({ page }) => {
    await open(page, '/plan?trip=soon&flow=edit');
    await expect(steps(page).getByRole('link', { name: '이전' })).toBeVisible();
    await expect(steps(page).getByRole('button', { name: '다음', exact: true })).toBeVisible();
    // 맨 아래에도 같은 버튼이 있어요
    await expect(page.getByRole('link', { name: '이전' })).toHaveCount(2);
    await expect(page.getByRole('button', { name: '다음', exact: true })).toHaveCount(2);
    await page.getByRole('link', { name: '이전' }).last().click();
    await expect(page).toHaveURL(/\/trips\/soon\/edit$/);
    await expect(steps(page).locator('[aria-current="step"]')).toContainText('시간 설정');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await expect(page).toHaveURL(/\/plan\?trip=soon&flow=edit/);
    await steps(page).getByRole('button', { name: '다음', exact: true }).click();
    await expect(page).toHaveURL(/\/trips$/);
  });

  test('일정 계획을 그냥 열면(여행 수정 단계 밖) 이전·다음이 없어요', async ({ page }) => {
    await open(page, '/plan?trip=soon');
    await expect(steps(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: '이전' })).toHaveCount(0);
  });

  test('떠나기 전 준비(D-day·항공편·준비물)는 다이어리에서 열었을 때만, 단계 표시 없이 보여요', async ({ page }) => {
    await open(page, '/diary?trip=soon');
    await expect(page.getByRole('region', { name: '겨울 교토' })).toContainText('출발까지 35일 남았어요');
    await expect(page.getByRole('heading', { name: '비행기 예약 일정' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '준비물 체크리스트' })).toBeVisible();
    await expect(steps(page)).toHaveCount(0);
    // 예전 주소(&flow=edit)로 와도 단계 표시 없이 다이어리 그대로예요
    await open(page, '/diary?trip=soon&flow=edit');
    await expect(page.getByRole('heading', { name: '비행기 예약 일정' })).toBeVisible();
    await expect(steps(page)).toHaveCount(0);
  });

  test('비행기 예약 일정: 버튼은 "왕복 항공편 설정" 하나, 가는 편 → 오는 편 두 단계로 넣고 다시 열어 고쳐요', async ({ page }) => {
    await open(page, '/diary?trip=soon');
    const flights = page.getByRole('region', { name: '비행기 예약 일정' });
    await expect(flights.getByRole('button')).toHaveCount(1);
    await flights.getByRole('button', { name: '왕복 항공편 설정' }).click();

    const dialog = page.getByRole('dialog', { name: '왕복 항공편 설정' });
    const stepList = dialog.getByRole('list', { name: '항공편 단계' });
    await expect(stepList.locator('[aria-current="step"]')).toContainText('가는 편');
    await dialog.getByLabel('가는 편 편명').fill('ke721');
    await dialog.getByLabel('출발 시각(현지)').fill('08:30');
    await dialog.getByLabel('도착 시각(현지)').fill('10:20');
    await dialog.getByRole('button', { name: '다음: 오는 편' }).click();

    // 오는 편은 가는 편의 반대 방향이 미리 채워져요
    await expect(stepList.locator('[aria-current="step"]')).toContainText('오는 편');
    await expect(stepList).toContainText('KE721 · 12월 20일 08:30');
    await expect(dialog.getByLabel('도착', { exact: true })).toHaveValue('인천');
    // 반쯤 적으면 그 단계에서 알려 줘요 (편명만 적고 시각이 없으면)
    await dialog.getByLabel('오는 편 편명').fill('KE722');
    await dialog.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(dialog.getByRole('alert')).toContainText('오는 편의 출발·도착 시각을 모두 적어 주세요(편명은 몰라도 돼요)');
    await dialog.getByLabel('출발 시각(현지)').fill('18:00');
    await dialog.getByLabel('도착 시각(현지)').fill('20:00');
    await dialog.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(flights.getByRole('listitem')).toHaveCount(2);
    await expect(flights.getByRole('listitem').first()).toContainText('가는 편');
    await expect(flights.getByRole('listitem').first()).toContainText('KE721');
    await expect(flights.getByRole('listitem').last()).toContainText('오는 편');
    await expect(flights.getByRole('listitem').last()).toContainText('KE722');
    await expect(flights.getByRole('button')).toHaveCount(1);

    // 다시 열면 채워져 있고, 오는 편을 비우면 그 편만 빠져요
    await flights.getByRole('button', { name: '왕복 항공편 고치기' }).click();
    await expect(dialog.getByLabel('가는 편 편명')).toHaveValue('KE721');
    await stepList.getByRole('button', { name: /오는 편/ }).click();
    await dialog.getByLabel('오는 편 편명').fill('');
    await dialog.getByLabel('출발 시각(현지)').fill('');
    await dialog.getByLabel('도착 시각(현지)').fill('');
    await dialog.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(flights.getByRole('listitem')).toHaveCount(2);
    await expect(flights).toContainText('오는 편은 아직 없어요');
    await expect(flights).not.toContainText('KE722');
  });

  test('편명을 몰라도 출발·도착 시각만 직접 적으면 넣어져요', async ({ page }) => {
    await open(page, '/diary?trip=soon');
    const flights = page.getByRole('region', { name: '비행기 예약 일정' });
    await flights.getByRole('button', { name: '왕복 항공편 설정' }).click();
    const dialog = page.getByRole('dialog', { name: '왕복 항공편 설정' });
    await dialog.getByLabel('출발', { exact: true }).fill('부산');
    await dialog.getByLabel('출발 시각(현지)').fill('21:05');
    await dialog.getByLabel('도착 시각(현지)').fill('23:45');
    await dialog.getByRole('button', { name: '다음: 오는 편' }).click();
    await expect(dialog.getByRole('list', { name: '항공편 단계' })).toContainText('편명 미정 · 12월 20일 21:05');
    await dialog.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(flights.getByRole('listitem').first()).toContainText('편명 미정');
    await expect(flights.getByRole('listitem').first()).toContainText('21:05');
  });
  test('쓰던 중에 바깥을 누르면 "지금 나가면 저장되지 않아요" 확인이 떠요 (계속 쓰기·나가기, 안 쓴 상태면 바로 닫혀요)', async ({ page }) => {
    await open(page, '/diary?trip=soon');
    const flights = page.getByRole('region', { name: '비행기 예약 일정' });
    const dialog = page.getByRole('dialog', { name: '왕복 항공편 설정' });
    // 아무것도 안 쓰고 바깥을 누르면 바로 닫혀요
    await flights.getByRole('button', { name: '왕복 항공편 설정' }).click();
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);

    await flights.getByRole('button', { name: '왕복 항공편 설정' }).click();
    await dialog.getByLabel('출발 시각(현지)').fill('21:05');
    await page.mouse.click(4, 4);
    const confirm = page.getByRole('alertdialog', { name: '지금 나가면 저장되지 않아요' });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole('button', { name: '계속 쓰기' })).toBeFocused();
    await confirm.getByRole('button', { name: '계속 쓰기' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(dialog.getByLabel('출발 시각(현지)')).toHaveValue('21:05');

    // Esc도 같아요. 이번에는 나가기
    await page.keyboard.press('Escape');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '나가기' }).click();
    await expect(dialog).toHaveCount(0);
  });
  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 다이어리 떠나기 전 준비 심각·치명 위반 0 (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page, '/diary?trip=soon');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(page.getByRole('heading', { name: '준비물 체크리스트' })).toBeVisible();
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('main').exclude('[data-debug-root]').analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(serious).toEqual([]);
    });
  }
});
