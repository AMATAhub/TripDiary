import type { Page } from '@playwright/test';
import { expect, openWith, settleLayout, test } from './fixtures';
import { freezeClock } from './home-helpers';

type Id = 'account' | 'calendar' | 'next' | 'region' | 'map';
type Item = { id: Id; visible: boolean; size: 'S' | 'M' | 'L' };
const card = (id: Id, size: Item['size'] = 'S', visible = true): Item => ({ id, visible, size });

async function setLayout(page: Page, desktop: Item[]): Promise<void> {
  await page.evaluate(async (items) => {
    const { store } = (window as unknown as { __ttotteona: { store: { updatePreferences: (fn: (p: object) => object) => void; flush: () => Promise<void> } } }).__ttotteona;
    const mobile = items.map(({ id, visible }) => ({ id, visible }));
    store.updatePreferences((current) => ({ ...current, homeLayout: { version: 1, desktop: items, mobile } }));
    await store.flush();
  }, desktop);
}

/** 카드가 격자를 빈칸 없이 채우는지: 카드 넓이(간격 포함)의 합 = 격자 넓이 */
async function emptyArea(page: Page): Promise<number> {
  return page.evaluate(() => {
    const slots = [...document.querySelectorAll<HTMLElement>('[data-slot-id]')];
    const grid = slots[0]!.parentElement!;
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    const boxes = slots.map((slot) => slot.getBoundingClientRect());
    const width = Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)) + gap;
    const height = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top)) + gap;
    const used = boxes.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0);
    return Math.round(Math.abs(1 - used / (width * height)) * 1000) / 10;
  });
}

const LAYOUTS: Record<string, Item[]> = {
  '기본 배치': [card('account'), card('calendar', 'L'), card('next', 'M'), card('region'), card('map', 'M')],
  '내 계정 숨김(반 칸 카드 셋)': [card('account', 'S', false), card('calendar', 'M'), card('next', 'M'), card('region'), card('map', 'M')],
  '다음 여행을 크게(반 칸 카드 셋)': [card('next', 'L'), card('account'), card('region'), card('calendar', 'M'), card('map', 'M')],
  '차례 바꿈': [card('map', 'M'), card('next', 'M'), card('region'), card('account'), card('calendar', 'M')],
};

test.describe('홈 배치: 너비가 달라도 빈칸이 없어요', () => {
  test.skip(({ isMobile }) => !!isMobile, '폰은 한 줄에 한 장이라 데스크톱에서 너비를 바꿔 봐요');

  for (const [name, layout] of Object.entries(LAYOUTS)) {
    test(name, async ({ page }) => {
      await freezeClock(page);
      await openWith(page, 4);
      await setLayout(page, layout);
      for (const width of [768, 934, 1067, 1199]) {
        await page.setViewportSize({ width, height: 816 });
        await settleLayout(page);
        await expect.poll(() => emptyArea(page), `빈 넓이(%) @${width}`).toBeLessThan(0.5);
        // 늘어난 칸을 카드도 함께 채워요
        const short = await page.locator('[data-slot-id]').evaluateAll((slots) => slots.filter((slot) => slot.getBoundingClientRect().height - slot.querySelector('section, article, [class*="card"]')!.getBoundingClientRect().height > 1).map((slot) => (slot as HTMLElement).dataset.slotId));
        expect(short, `칸보다 짧은 카드 @${width}`).toEqual([]);
      }
    });
  }

  test('넓은 화면의 캘린더는 두 보기 모두 남는 높이를 채워요', async ({ page }) => {
    await freezeClock(page);
    await openWith(page, 4);
    for (const size of [{ width: 1240, height: 800 }, { width: 1440, height: 900 }, { width: 1900, height: 1000 }]) {
      await page.setViewportSize(size);
      await settleLayout(page);
      for (const view of ['기간 보기', '날짜별 보기']) {
        await page.locator('[data-slot-id="calendar"]').getByText(view, { exact: true }).click();
        await expect
          .poll(
            () =>
              page.locator('[data-slot-id="calendar"]').evaluate((slot) => {
                const list = slot.querySelector('section[aria-labelledby="home-upcoming"]')!;
                return slot.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
              }),
            `캘린더 아래 여백 ${view} @${size.width}`,
          )
          .toBeLessThan(32);
      }
    }
  });
});
