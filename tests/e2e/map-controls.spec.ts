import type { Page } from '@playwright/test';
import { expect, nextFrames, openWith, test } from './fixtures';

const map = (page: Page) => page.locator('.leaflet-container').first();

/** 지도의 현재 확대 단계(TileMap이 data-zoom으로 남겨요) */
const zoomOf = (page: Page) => map(page).getAttribute('data-zoom').then((value) => (value === null ? -1 : Number(value)));

async function openPlanMap(page: Page, allowConsole: (pattern: RegExp) => void): Promise<void> {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/plan?trip=demo-paris');
  await expect(map(page)).toBeVisible();
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(0);
  await nextFrames(page);
}

test('지도: 마우스 휠로 확대되고, 지도 밖 휠은 페이지를 움직여요', async ({ page, allowConsole, isMobile }) => {
  // 마우스 휠은 데스크톱 조작이에요. 휴대폰 확대는 아래 버튼 테스트가 확인해요.
  test.skip(isMobile, '휴대폰에는 마우스 휠이 없어요');
  await openPlanMap(page, allowConsole);
  const before = await zoomOf(page);
  const box = (await map(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(before);
  // 지도 위에서만 지도가 반응해요: 지도 밖에서 휠을 굴려도 지도 확대는 그대로
  const zoomed = await zoomOf(page);
  await page.mouse.move(2, 2);
  await page.mouse.wheel(0, 300);
  await nextFrames(page);
  expect(await zoomOf(page)).toBe(zoomed);
});

test('지도: 확대·축소 버튼과 키보드(+/-)가 동작해요', async ({ page, allowConsole }) => {
  await openPlanMap(page, allowConsole);
  const start = await zoomOf(page);
  await page.getByRole('button', { name: '지도 확대' }).click();
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(start);
  const afterButton = await zoomOf(page);
  await map(page).focus();
  await page.keyboard.press('-');
  await expect.poll(() => zoomOf(page)).toBeLessThan(afterButton);
  const afterMinus = await zoomOf(page);
  await page.keyboard.press('+');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(afterMinus);
});

test('지도: 장소가 가까워도 마커 누름 칸이 서로 24px 이상 떨어져 있어요', async ({ page, allowConsole }) => {
  await openPlanMap(page, allowConsole);
  // 확대·이동 애니메이션이 끝난 뒤의 위치를 봐야 해서, 조건이 맞을 때까지 다시 재요(고정 대기 없음).
  const worstSeparation = () =>
    page.evaluate(() => {
      const list = Array.from(document.querySelectorAll('.leaflet-marker-icon')).map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
      });
      let worst = Infinity;
      for (let i = 0; i < list.length; i += 1) {
        worst = Math.min(worst, list[i]!.w);
        for (let j = i + 1; j < list.length; j += 1) worst = Math.min(worst, Math.max(Math.abs(list[i]!.x - list[j]!.x), Math.abs(list[i]!.y - list[j]!.y)));
      }
      return list.length > 1 ? worst : 0;
    });
  // 처음 화면과 한 단계 축소한 화면 모두: 크기 24px 이상, 서로 한 축으로 24px 이상 벌어져 있어요
  for (let round = 0; round < 2; round += 1) {
    await expect.poll(worstSeparation).toBeGreaterThanOrEqual(24);
    await page.getByRole('button', { name: '지도 축소' }).click();
  }
});

test('지도: 화면 크기가 바뀌어도 지도가 컨테이너를 채워요', async ({ page, allowConsole }) => {
  await openPlanMap(page, allowConsole);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect
    .poll(async () => {
      const sizes = await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>('.leaflet-container');
        const root = container?.closest<HTMLElement>('[role="region"]');
        if (!container || !root) return null;
        return { cw: container.clientWidth, rw: root.clientWidth, ch: container.clientHeight, rh: root.clientHeight };
      });
      return !!sizes && Math.abs(sizes.cw - sizes.rw) <= 1 && Math.abs(sizes.ch - sizes.rh) <= 1;
    })
    .toBe(true);
  await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();
});
