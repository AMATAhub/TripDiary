/**
 * 개선점 분석의 급한 다섯 가지 (2026-12-22): 뒤로가기는 창만 닫기, 정산 이름, 쉼표 소수점, 기록 백업 링크, 앱의 백업 안내.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openWithTrips } from './prd-helpers';

const TRIP = { id: 'pa', name: '파리 가을', startDate: '2027-03-01', endDate: '2027-03-04', destinations: [{ city: '파리', country: '프랑스', countryCode: '250' }] };
const expenses = [
  { id: 'e1', title: '호텔', amount: 90000, currency: 'KRW', category: '숙박', date: '2027-03-01', payer: '민수', split: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
  { id: 'e2', title: '저녁', amount: 60000, currency: 'KRW', category: '식사', date: '2027-03-01', payer: '나', split: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
];
type Store = { getState: () => { trips: { id: string; expenses?: { title: string; amount: number; payer: string; split: string[] }[] }[] }; updateTrip: (id: string, change: (trip: object) => object) => void; flush: () => Promise<void> };
const store = (page: Page) => page.evaluateHandle(() => (window as unknown as { __ttotteona: { store: Store } }).__ttotteona.store);
const saved = async (page: Page) => (await store(page)).evaluate((s) => s.getState().trips.find((trip) => trip.id === 'pa')?.expenses ?? []);

async function openExpenses(page: Page, seed = false) {
  await openWithTrips(page, [TRIP], '/trips');
  if (seed) await (await store(page)).evaluate(async (s, list) => { s.updateTrip('pa', (trip) => ({ ...trip, companions: [{ name: '민수' }, { name: '지영' }], expenses: list })); await s.flush(); }, expenses);
  await page.goto('/plan?trip=pa&debug=1');
  await page.getByRole('tab', { name: /경비/ }).click();
}
const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });

test.describe('뒤로가기는 창만 닫아요', () => {
  test('쓰던 경비가 있으면 먼저 묻고, 쓰던 내용은 그대로예요. 버튼으로 닫은 뒤에는 한 번에 이전 화면으로 가요', async ({ page }) => {
    await openExpenses(page);
    const url = page.url();
    await page.getByRole('button', { name: '경비 추가' }).first().click();
    const box = dialog(page, '경비 추가');
    await box.getByLabel('금액').fill('32');
    await page.goBack();
    await expect(box.getByRole('alertdialog')).toBeVisible();
    expect(page.url()).toBe(url);
    // 한 번 더 뒤로 = 계속 쓰기
    await page.goBack();
    await expect(box.getByRole('alertdialog')).toHaveCount(0);
    await expect(box.getByLabel('금액')).toHaveValue('32');
    await page.goBack();
    await box.getByRole('button', { name: '나가기' }).click();
    await expect(box).toHaveCount(0);
    expect(page.url()).toBe(url);
    expect(await saved(page)).toEqual([]);
    // 남은 기록 칸이 없어서 다음 뒤로가기는 바로 내 여행으로
    await expect.poll(() => page.evaluate(() => 'tripiBackGuard' in (history.state ?? {}))).toBe(false);
    await page.goBack();
    await expect(page).toHaveURL(/\/trips/);
  });

  test('쓰던 것이 없으면 뒤로가기 한 번에 창만 닫혀요. 다시 열고 닫기를 되풀이해도 기록이 쌓이지 않아요', async ({ page }) => {
    await openExpenses(page);
    for (let i = 0; i < 3; i += 1) {
      await page.getByRole('button', { name: '경비 추가' }).first().click();
      await expect(dialog(page, '경비 추가')).toBeVisible();
      if (i % 2 === 0) await page.goBack();
      else await dialog(page, '경비 추가').getByRole('button', { name: '취소' }).click();
      await expect(dialog(page, '경비 추가')).toHaveCount(0);
      await expect(page).toHaveURL(/\/plan\?trip=pa/);
      await expect.poll(() => page.evaluate(() => 'tripiBackGuard' in (history.state ?? {}))).toBe(false);
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/trips/);
  });

  test('창 안에서 다른 화면으로 간 뒤 뒤로 오면 원래 화면으로 한 번에 돌아와요', async ({ page }) => {
    await openWithTrips(page, [{ ...TRIP, startDate: '2026-05-01', endDate: '2026-05-03' }], '/trips');
    await page.goto('/diary?debug=1');
    await page.getByRole('main').getByRole('button', { name: /지난 여행 기록하기/ }).first().click();
    await dialog(page, /./).getByRole('link', { name: /직접/ }).click();
    await expect(page).toHaveURL(/\/trips\/new/);
    await page.goBack();
    await expect(page).toHaveURL(/\/diary/);
    await expect.poll(() => page.evaluate(() => 'tripiBackGuard' in (history.state ?? {}))).toBe(false);
    await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/trips/);
  });
});

test.describe('쓰던 내용과 주소', () => {
  const PAST = { ...TRIP, startDate: '2026-05-01', endDate: '2026-05-03' };
  test('방문 기록을 쓰다가 뒤로 가면 먼저 물어요', async ({ page }) => {
    await openWithTrips(page, [PAST], '/diary?trip=pa&date=2026-05-01');
    await page.getByRole('button', { name: /방문.*(추가|남기기|기록)/ }).first().click();
    const box = dialog(page, '방문 기록 남기기');
    await box.getByLabel('다녀온 곳·기록 제목').fill('에펠탑');
    await page.goBack();
    await expect(box.getByRole('alertdialog')).toBeVisible();
    await box.getByRole('button', { name: '계속 쓰기' }).click();
    await expect(box.getByLabel('다녀온 곳·기록 제목')).toHaveValue('에펠탑');
  });

  test('창이 열린 채 주소가 바뀌었어도 뒤로 와서 옛 주소로 돌아가지 않아요', async ({ page }) => {
    await openWithTrips(page, [PAST], '/diary');
    await page.goto('/diary?trip=pa&import=1&debug=1');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).not.toHaveURL(/import=1/);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/trip=pa/);
    await expect(page).not.toHaveURL(/import=1/);
  });

  test('창이 열린 채 새로고침해도 뒤로가기는 한 번에 이전 화면으로 가요', async ({ page }) => {
    await openExpenses(page);
    await page.getByRole('button', { name: '경비 추가' }).first().click();
    await expect(dialog(page, '경비 추가')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: /경비/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/trips/);
  });
});

test('쉼표를 소수점으로 쓴 금액은 저장하기 전에 읽은 값을 보여 주고, 천 단위 쉼표는 그대로예요', async ({ page }) => {
  await openExpenses(page);
  await page.getByRole('button', { name: '경비 추가' }).first().click();
  const box = dialog(page, '경비 추가');
  await expect(box.getByLabel('통화')).toHaveValue('EUR');
  await box.getByLabel('금액').fill('12,50');
  await expect(box.getByText('12.5 EUR로 저장해요')).toBeVisible();
  await box.getByRole('button', { name: '저장' }).click();
  await page.getByRole('button', { name: '경비 추가' }).first().click();
  await box.getByLabel('금액').fill('1,250');
  await box.getByRole('button', { name: '저장' }).click();
  await expect.poll(async () => (await saved(page)).map((item) => item.amount)).toEqual([12.5, 1250]);
});

test('동행 이름을 바꾸면 경비와 정산의 이름도 바뀌고, 동행을 빼도 정산은 그대로예요', async ({ page }) => {
  await openExpenses(page, true);
  await page.goto('/trips/pa/edit?debug=1');
  await page.getByText('스타일·세부 설정').click();
  await page.getByRole('button', { name: '민수 빼기' }).click();
  const box = dialog(page, '민수 · 경비 2건에 있어요');
  await box.getByLabel('이름').fill('지영');
  await box.getByRole('button', { name: '이름 바꾸기' }).click();
  await expect(box.getByText('이미 있는 이름이에요. 다른 이름을 적어 주세요.')).toBeVisible();
  await box.getByLabel('이름').fill('김민수');
  await box.getByRole('button', { name: '이름 바꾸기' }).click();
  await expect(box).toHaveCount(0);
  await page.getByRole('button', { name: '지영 빼기' }).click();
  await dialog(page, '지영 · 경비 2건에 있어요').getByRole('button', { name: '동행에서 빼기' }).click();
  await expect(page.getByRole('list', { name: '함께 가는 사람 목록' }).getByRole('button')).toHaveText(['김민수']);
  await page.locator('#tf-submit').click();
  await expect.poll(async () => (await saved(page)).map((item) => [item.payer, item.split])).toEqual([['김민수', ['나', '김민수', '지영']], ['나', ['나', '김민수', '지영']]]);
  await page.goto('/plan?trip=pa&debug=1');
  await page.getByRole('tab', { name: /경비/ }).click();
  await page.getByRole('button', { name: '정산' }).click();
  await expect(dialog(page, '정산').getByRole('listitem')).toHaveText([/지영.*김민수.*40,000원/, /지영.*나.*10,000원/]);
});

test('프로필의 기록 백업은 백업이 있는 화면을 열어요', async ({ page }) => {
  await openWithTrips(page, [TRIP], '/profile');
  await page.getByRole('link', { name: /기록 백업/ }).click();
  await expect(page).toHaveURL(/tab=security/);
  await expect(page.getByRole('button', { name: '기록 내려받기', exact: true })).toBeVisible();
});

test('앱에서는 내려받기 버튼 대신 백업 파일을 저장할 수 없다고 알려요', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { ReactNativeWebView: object }).ReactNativeWebView = { postMessage: () => undefined };
  });
  await openWithTrips(page, [TRIP], '/settings?tab=security');
  const card = page.getByRole('region', { name: '기록 백업' });
  await expect(card.getByText(/앱에서는 아직 백업 파일을 저장할 수 없어요/)).toBeVisible();
  await expect(card.getByRole('button', { name: /내려받기/ })).toHaveCount(0);
  await expect(card.getByRole('button', { name: /끌어다 놓거나 눌러서 고르기/ })).toBeVisible();
});
