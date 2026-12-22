import type { Locator, Page } from '@playwright/test';
import { expect, nextFrames, openWith, test } from './fixtures';

const map = (page: Page) => page.locator('.leaflet-container').first();

/** 지도의 현재 확대 단계(TileMap이 data-zoom으로 남겨요) */
const zoomOf = (page: Page) => map(page).getAttribute('data-zoom').then((value) => (value === null ? -1 : Number(value)));

async function openPlanMap(page: Page, allowConsole: (pattern: RegExp) => void): Promise<void> {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/plan?trip=demo-paris&tab=places');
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

// ───────────── 휠·모아쥐기: 지도 칸 안에서만 (WorldMap·RouteMap·TileMap) ─────────────

const HINT = '두 손가락으로 지도를 움직여요';
const worldSvg = (page: Page) => page.locator('section[aria-labelledby="home-map"] svg[aria-label^="내 여행 지도"]');
const routeSvg = (page: Page) => page.getByRole('img', { name: /경로 미리보기/ });

/** 지도 그룹(<g transform="translate(x y) scale(k)">)의 현재 값 */
const viewOf = (svg: Locator) =>
  svg
    .locator('g[transform^="translate"]')
    .first()
    .getAttribute('transform')
    .then((value) => {
      const match = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(value ?? '');
      return match ? { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) } : null;
    });
const kOf = (svg: Locator) => viewOf(svg).then((view) => view?.k ?? -1);

/** window에 달아 둔 wheel 리스너로 "지도가 휠을 가로챘는지(preventDefault)" 기록해요 */
async function recordWheel(page: Page): Promise<() => Promise<boolean[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __wheel?: boolean[] };
    w.__wheel = [];
    window.addEventListener('wheel', (event) => w.__wheel?.push(event.defaultPrevented), { passive: true });
  });
  return () => page.evaluate(() => (window as unknown as { __wheel: boolean[] }).__wheel);
}

async function openHome(page: Page): Promise<void> {
  await openWith(page, 4);
  // 모바일은 지도 카드가 첫 화면 아래라, 가까이 와야 지도를 불러와요
  await page.locator('section[aria-labelledby="home-map"]').scrollIntoViewIfNeeded();
  await expect(worldSvg(page).locator('path').first()).toBeVisible();
  await worldSvg(page).scrollIntoViewIfNeeded();
  await nextFrames(page);
}

async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('세계지도: 지도 위 휠은 커서 기준으로 확대·축소하고, 지도 밖 휠은 건드리지 않아요', async ({ page, isMobile }) => {
  test.skip(isMobile, '휴대폰에는 마우스 휠이 없어요');
  await openHome(page);
  const wheelLog = await recordWheel(page);
  const svg = worldSvg(page);
  const k0 = await kOf(svg);
  // 지도 왼쪽 위 쪽에 커서를 두고 확대하면, 그 지점 아래 지도가 제자리에 있어요(가운데 기준이 아니라 커서 기준)
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => kOf(svg)).toBeGreaterThan(k0);
  const zoomed = (await viewOf(svg))!;
  expect(Math.abs(zoomed.x) + Math.abs(zoomed.y), '커서 기준이라 화면 가운데 기준과 이동량이 달라요').toBeGreaterThan(1);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => kOf(svg)).toBeLessThan(zoomed.k);
  // 지도 밖: 확대 그대로, 휠 이벤트도 가로채지 않아요(페이지 스크롤은 브라우저 몫)
  const kBefore = await kOf(svg);
  await page.mouse.move(2, 2);
  await page.mouse.wheel(0, -300);
  await nextFrames(page);
  expect(await kOf(svg)).toBe(kBefore);
  const log = await wheelLog();
  expect(log.slice(0, 2), '지도 위 휠은 가로채요').toEqual([true, true]);
  expect(log.at(-1), '지도 밖 휠은 가로채지 않아요').toBe(false);
});

test('세계지도: 최대 8배를 넘지 않고, 확대하면 자세한 지도로 바뀌어도 계속 확대돼요', async ({ page, isMobile }) => {
  test.skip(isMobile, '휴대폰에는 마우스 휠이 없어요');
  await openHome(page);
  const svg = worldSvg(page);
  const at = await centerOf(svg);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 4; i += 1) {
    const k = await kOf(svg);
    await page.mouse.wheel(0, -600);
    if (k < 8) await expect.poll(() => kOf(svg)).toBeGreaterThan(k);
  }
  await expect.poll(() => kOf(svg)).toBeCloseTo(8, 5);
  await expect(page.getByRole('button', { name: '지도 확대' })).toBeDisabled();
  // 지도 데이터가 바뀌어도(1:110m → 1:50m) 지도와 나라 모양이 그대로 보여요
  await expect(svg.locator('path').first()).toBeVisible();
});

test('세계지도: 마우스로 끌면 이동해요', async ({ page, isMobile }) => {
  test.skip(isMobile, '마우스 조작');
  await openHome(page);
  const svg = worldSvg(page);
  const at = await centerOf(svg);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => kOf(svg)).toBeGreaterThan(1);
  const before = (await viewOf(svg))!;
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await viewOf(svg))!.x).toBeGreaterThan(before.x + 5);
});

test.describe('경로 도식 (옛 홈 다음 여행)', () => {
  // 경로 도식은 옛 디자인 홈 다음 여행 카드에만 있어요
  test.use({ parts: { 'home.next': 'classic' } });
test('경로 도식: 휠로 확대하고 "원래 크기"로 되돌려요, 지도 밖 휠·설명 글은 그대로예요', async ({ page, isMobile }) => {
  test.skip(isMobile, '휴대폰에는 마우스 휠이 없어요');
  await openWith(page, 4);
  const svg = routeSvg(page);
  await expect(svg).toBeVisible();
  const note = page.getByText('경로 도식 · 실제 길과 달라요');
  const frame = svg.locator('xpath=..');
  await expect(frame.getByRole('button', { name: '원래 크기' })).toHaveCount(0);
  const noteBefore = await note.boundingBox();
  const wheelLog = await recordWheel(page);
  const at = await centerOf(svg);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => kOf(svg)).toBeGreaterThan(1);
  const reset = frame.getByRole('button', { name: '원래 크기' });
  await expect(reset).toBeVisible();
  expect(await note.boundingBox(), '설명 글은 확대되지 않고 제자리에 있어요').toEqual(noteBefore);
  await expect(svg).toHaveAccessibleDescription('경로 도식 · 실제 길과 달라요');
  // 더 축소하면 원래 크기 밑으로는 안 내려가요
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => kOf(svg)).toBe(1);
  await expect(reset).toHaveCount(0);
  await page.mouse.wheel(0, -400);
  await expect(reset).toBeVisible();
  await reset.click();
  await expect.poll(() => kOf(svg)).toBe(1);
  await expect(reset).toHaveCount(0);
  // 지도 밖
  await page.mouse.move(2, 2);
  await page.mouse.wheel(0, -300);
  await nextFrames(page);
  expect(await kOf(svg)).toBe(1);
  expect((await wheelLog()).at(-1)).toBe(false);
});
});

test.describe('경로 도식 (옛 홈 다음 여행)', () => {
  // 경로 도식은 옛 디자인 홈 다음 여행 카드에만 있어요
  test.use({ parts: { 'home.next': 'classic' } });
test('경로 도식: 키보드 +/-와 끌기로도 움직여요', async ({ page, isMobile }) => {
  test.skip(isMobile, '키보드·마우스 조작');
  await openWith(page, 4);
  const svg = routeSvg(page);
  await expect(svg).toBeVisible();
  await svg.locator('xpath=..').focus();
  await page.keyboard.press('+');
  await expect.poll(() => kOf(svg)).toBeGreaterThan(1);
  const zoomed = await kOf(svg);
  await page.keyboard.press('-');
  await expect.poll(() => kOf(svg)).toBeLessThan(zoomed);
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await expect.poll(() => kOf(svg)).toBeGreaterThan(zoomed);
  const before = (await viewOf(svg))!;
  const at = await centerOf(svg);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 25, at.y - 15, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await viewOf(svg))!.x).toBeLessThan(before.x - 5);
});
});

// ───── 터치: 한 손가락은 페이지, 두 손가락은 지도 (CDP 터치 입력) ─────

interface Finger {
  x: number;
  y: number;
}
async function touchGesture(page: Page, steps: Finger[][]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const points = (fingers: Finger[]) => fingers.map((finger, id) => ({ x: finger.x, y: finger.y, id }));
  const [first, ...rest] = steps;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(first!) });
  for (const step of rest) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(step) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
/** 두 손가락이 가운데에서 양옆으로 벌어지는 동작 */
const spread = (c: Finger, from: number, to: number): Finger[][] =>
  Array.from({ length: 6 }, (_, i) => {
    const half = from + ((to - from) * i) / 5;
    return [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }];
  });
/** 한 손가락이 가로로 끄는 동작 */
const dragOne = (c: Finger): Finger[][] => Array.from({ length: 6 }, (_, i) => [{ x: c.x - 40 + i * 16, y: c.y }]);

test('세계지도(터치): 두 손가락 모아쥐기로 확대하고, 한 손가락 끌기는 지도를 움직이지 않고 안내만 보여요', async ({ page, isMobile }) => {
  test.skip(!isMobile, '터치 전용');
  await openHome(page);
  const svg = worldSvg(page);
  const c = await centerOf(svg);
  const k0 = await kOf(svg);
  const v0 = (await viewOf(svg))!;
  await touchGesture(page, dragOne(c));
  await expect(page.getByText(HINT)).toBeVisible();
  const v1 = (await viewOf(svg))!;
  expect({ x: v1.x, y: v1.y, k: v1.k }, '한 손가락은 지도를 움직이지 않아요').toEqual(v0);
  await touchGesture(page, spread(c, 20, 90));
  await expect.poll(() => kOf(svg)).toBeGreaterThan(k0 * 1.5);
});

test.describe('경로 도식 (옛 홈 다음 여행)', () => {
  // 경로 도식은 옛 디자인 홈 다음 여행 카드에만 있어요
  test.use({ parts: { 'home.next': 'classic' } });
test('경로 도식(터치): 두 손가락 모아쥐기로 확대하고, 한 손가락 끌기는 안내만 보여요', async ({ page, isMobile }) => {
  test.skip(!isMobile, '터치 전용');
  await openWith(page, 4);
  const svg = routeSvg(page);
  await svg.scrollIntoViewIfNeeded();
  await nextFrames(page);
  const c = await centerOf(svg);
  await touchGesture(page, dragOne(c));
  await expect(page.getByText(HINT)).toBeVisible();
  expect(await kOf(svg)).toBe(1);
  await touchGesture(page, spread(c, 15, 60));
  await expect.poll(() => kOf(svg)).toBeGreaterThan(1.5);
  await expect(page.getByRole('button', { name: '원래 크기' })).toBeVisible();
});
});

test('거리 지도(터치): 두 손가락으로 확대하고, 한 손가락 끌기는 지도를 움직이지 않고 안내만 보여요', async ({ page, allowConsole, isMobile }) => {
  test.skip(!isMobile, '터치 전용');
  await openPlanMap(page, allowConsole);
  const pane = page.locator('.leaflet-map-pane');
  const paneStyle = () => pane.getAttribute('style');
  await map(page).scrollIntoViewIfNeeded();
  await nextFrames(page);
  const c = await centerOf(map(page));
  const start = await zoomOf(page);
  const before = await paneStyle();
  await touchGesture(page, dragOne({ x: c.x, y: c.y }));
  await expect(page.getByText(HINT)).toBeVisible();
  expect(await paneStyle(), '한 손가락 끌기로 지도가 움직이지 않아요').toBe(before);
  await touchGesture(page, spread(c, 20, 100));
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(start);
});
