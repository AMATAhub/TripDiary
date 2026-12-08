/**
 * 다이어리는 여행 단계마다 보이는 순서가 달라요.
 * - 떠나기 전: 배너 바로 아래 비행기 예약 일정·준비물 → 하루 기록 / 오른쪽 칸 여행 경비(준비 비용)
 * - 여행 중: 오늘 일정 → 하루 기록 → 맨 아래 항공편과 준비물 / 오른쪽 칸 여행 경비(오늘 쓴 돈)
 * - 다녀온 후: 하루 기록·사진 앨범 → 맨 아래 항공편과 준비물 / 오른쪽 칸 경비 결산(분류별 비율 막대)
 * ("이 날 한눈에" 카드는 없어지고 그 자리에 경비 카드가 들어갔어요)
 * 도쿄 여행(11.3–11.5, Asia/Tokyo)을 가짜 시각으로 단계마다 열어 봐요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, flushStore, settleLayout, test } from './fixtures';
import { openWithTrips, setFakeNow, tokyoDay } from './prd-helpers';

const BEFORE = '2026-10-20T03:00:00Z';
const DURING = '2026-11-04T03:00:00Z'; // 도쿄 11.4 12:00
const AFTER = '2026-11-10T03:00:00Z';

async function openDiary(page: Page, now: string, setup?: (page: Page) => Promise<void>): Promise<void> {
  await openWithTrips(page, [tokyoDay({ schedule: [...(tokyoDay().schedule ?? []), { id: 's5', placeId: 'p2', date: '2026-11-04', start: '10:00', end: '11:00' }, { id: 's6', placeId: 'p3', date: '2026-11-04', start: '14:00', end: '15:00' }] })], '/');
  if (setup) await setup(page);
  await setFakeNow(page, now);
  await page.goto('/diary?trip=prd-tokyo&debug=1');
  await debugReady(page);
}

/** 경비 몇 건과 예산을 넣어요 */
async function withExpenses(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, fn: (t: Record<string, unknown>) => Record<string, unknown>) => void; flush: () => Promise<void> } } }).__ttotteona;
    const stamp = '2026-11-01T00:00:00.000Z';
    const row = (id: string, amount: number, category: string, date: string, time?: string) => ({ id, title: '', amount, currency: 'KRW', category, date, time, payer: '나', split: [], createdAt: stamp, updatedAt: stamp });
    api.store.updateTrip('prd-tokyo', (trip) => ({
      ...trip,
      budget: 600000,
      expenses: [row('e1', 320000, '여행 준비', '2026-10-01'), row('e2', 42000, '식사', '2026-11-03', '12:10'), row('e3', 18000, '교통', '2026-11-03', '09:00'), row('e4', 25000, '쇼핑', '2026-11-04', '11:30')],
    }));
    await api.store.flush();
  });
}

const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? Number.NaN;
const dayRecords = (page: Page) => page.getByRole('region', { name: '일차별 기록' });
const prepSection = (page: Page) => page.getByRole('region', { name: '항공편과 준비물' });
const aside = (page: Page) => page.getByRole('complementary', { name: '이 날 요약' });

test.describe('다이어리: 여행 단계별 화면', () => {
  test('떠나기 전: 비행기 예약 일정·준비물이 하루 기록보다 위, 오른쪽 칸에 여행 경비(준비 분류), "이 날 한눈에"는 없어요', async ({ page }) => {
    await openDiary(page, BEFORE);
    const flights = page.getByRole('heading', { name: '비행기 예약 일정' });
    await expect(flights).toBeVisible();
    expect(await top(flights)).toBeLessThan(await top(dayRecords(page)));
    await expect(prepSection(page)).toHaveCount(0);
    const money = aside(page).getByRole('region', { name: '여행 경비' });
    await expect(money).toBeVisible();
    await expect(money.getByRole('group', { name: '분류로 바로 적기' }).getByRole('button')).toHaveText([/여행 준비/, /숙박/, /교통/, /액티비티/]);
    await expect(page.getByRole('region', { name: '이 날 한눈에' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '경비 결산' })).toHaveCount(0);
  });

  test('여행 중: 오늘 일정이 맨 위, 여행 경비는 오른쪽 칸, 항공편과 준비물은 하루 기록 아래', async ({ page }) => {
    await openDiary(page, DURING, withExpenses);
    const plan = page.getByRole('region', { name: '오늘 일정' });
    const money = aside(page).getByRole('region', { name: '여행 경비' });
    await expect(plan).toBeVisible();
    await expect(money).toBeVisible();
    expect(await top(plan)).toBeLessThan(await top(dayRecords(page)));
    expect(await top(prepSection(page))).toBeGreaterThan(await top(dayRecords(page)));
    // 처음에는 접혀 있어요: + 를 눌러 펼쳐요
    await expect(prepSection(page).getByRole('heading', { name: '비행기 예약 일정' })).toHaveCount(0);
    await prepSection(page).getByRole('button', { name: '항공편과 준비물 펼치기' }).click();
    await expect(prepSection(page).getByRole('button', { name: '항공편과 준비물 접기' })).toHaveAttribute('aria-expanded', 'true');
    await expect(prepSection(page).getByRole('heading', { name: '비행기 예약 일정' })).toBeVisible();
    await expect(prepSection(page).getByRole('heading', { name: '준비물 체크리스트' })).toBeVisible();

    // 오늘 일정: 11.4 두 곳, 12:00 기준 다음 일정(14:00)이 "지금"
    const rows = plan.getByRole('list', { name: '오늘 일정 목록' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('지금');

    // 경비: 오늘 25,000 · 지금까지 405,000 · 예산 600,000 → 남은 2일(오늘 포함) 하루 (195,000+25,000)/2 = 110,000
    await expect(money).toContainText('오늘 쓴 돈25,000원');
    await expect(money).toContainText('지금까지405,000원');
    await expect(money).toContainText('남은 2일 하루110,000원');
    await expect(money).toContainText('예산 600,000원 중 68% 썼어요');

    // 분류를 누르면 그 분류로 바로 적고, 오늘 경비에 들어가요
    await money.getByRole('group', { name: '분류로 바로 적기' }).getByRole('button', { name: '카페·간식' }).click();
    const dialog = page.getByRole('dialog', { name: '경비 추가' });
    await expect(dialog.getByRole('button', { name: '카페·간식' })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByLabel('금액').fill('5500');
    await dialog.getByLabel('통화').selectOption('KRW');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(money).toContainText('오늘 쓴 돈30,500원');
    await expect(money.getByRole('button', { name: /카페·간식 5,500원 고치기$/ })).toBeVisible();
    await flushStore(page);
  });

  test('다녀온 후: 하루 기록이 맨 위, 경비 결산(분류별 비율 막대)은 오른쪽 칸, 맨 아래 항공편과 준비물', async ({ page }) => {
    await openDiary(page, AFTER, withExpenses);
    const recap = aside(page).getByRole('region', { name: '경비 결산' });
    await expect(recap).toBeVisible();
    await expect(page.getByRole('region', { name: '오늘 일정' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '여행 경비' })).toHaveCount(0);
    expect(await top(dayRecords(page))).toBeLessThan(await top(prepSection(page)));

    // 경비 사용표(분류별 비율)가 다이어리 안에 바로 보여요
    const bars = recap.getByRole('list', { name: '분류별 지출 비율' }).getByRole('listitem');
    await expect(bars).toHaveCount(4);
    await expect(bars.first()).toContainText('여행 준비');
    await expect(bars.first()).toContainText('79%');
    await expect(recap).toContainText('모두 쓴 돈405,000원');
    await expect(recap.getByRole('link', { name: '날짜별 전체 경비 ›' })).toHaveAttribute('href', '/plan?trip=prd-tokyo&tab=expenses');
  });

  for (const [label, now] of [['여행 중', DURING], ['다녀온 후', AFTER]] as const) {
    test(`axe: ${label} 다이어리 심각·치명 위반 0 (dark)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await openDiary(page, now, withExpenses);
      await expect(page.getByRole('region', { name: '항공편과 준비물' })).toBeVisible();
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('main').exclude('[data-debug-root]').analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(serious).toEqual([]);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${label}-${test.info().project.name}.png`, fullPage: true });
    });
  }
});
