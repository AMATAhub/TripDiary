/**
 * 5.5회차 재진단 수정: 담은 장소 날짜 선택 · 홈 다음 여행 카드(768~1199) · 폰 목록 스크롤 · 날짜 칩 가장자리 ·
 * 현지인에게 보여 주기 가운데 정렬 · 사진 슬라이드 연타 · 설정 판 모서리 · 지도 확대 서체 · 로고 누름 영역 · 여행 이름 서체.
 */
import type { Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';
import { addReelPhotos, photoCard, reelPosition } from './home-helpers';
import { type PlaceSeed, type TripSeed, openWithTrips } from './prd-helpers';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
});

async function openParisPlaces(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 844 });
  await openWith(page, 4, '/plan?trip=demo-paris');
  await page.getByRole('tab', { name: /가고 싶은 곳/ }).click();
  await expect(page.getByRole('list', { name: '담은 장소', exact: true })).toBeVisible();
}

test.describe('계획: 담은 장소', () => {
  for (const width of [360, 390]) {
    test(`${width}px: 넣을 날짜 선택이 읽힐 만큼 넓어요`, async ({ page }) => {
      await openParisPlaces(page, width);
      const select = page.getByRole('list', { name: '담은 장소', exact: true }).getByLabel(/넣을 날짜/).first();
      await expect(select).toBeVisible();
      const box = (await select.boundingBox())!;
      expect(box.width, '선택 칸 너비').toBeGreaterThanOrEqual(160);
      const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollWidth, '가로 스크롤').toBeLessThanOrEqual(metrics.innerWidth);
    });
  }

  test('폰에서는 목록이 페이지와 함께 늘어나고(중첩 스크롤 없음), 데스크톱은 스크롤 상자를 유지해요', async ({ page }) => {
    await openParisPlaces(page, 390);
    const list = page.getByRole('list', { name: '담은 장소', exact: true });
    const phone = await list.evaluate((node) => ({ overflowY: getComputedStyle(node).overflowY, maxHeight: getComputedStyle(node).maxHeight, scrollable: node.scrollHeight > node.clientHeight + 1 }));
    expect(phone.overflowY).toBe('visible');
    expect(phone.maxHeight).toBe('none');
    expect(phone.scrollable).toBe(false);
    await openParisPlaces(page, 1280);
    const desktop = await page.getByRole('list', { name: '담은 장소', exact: true }).evaluate((node) => getComputedStyle(node).overflowY);
    expect(desktop).toBe('auto');
  });

  test('날짜별 일정의 날짜 칩 줄은 넘치는 쪽 가장자리를 흐리게 해요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4, '/plan?trip=demo-paris');
    const row = page.getByRole('group', { name: '날짜 고르기' });
    await expect(row).toBeVisible();
    const state = () => row.evaluate((node) => ({ over: node.scrollWidth > node.clientWidth + 1, start: getComputedStyle(node).getPropertyValue('--day-fade-start'), end: getComputedStyle(node).getPropertyValue('--day-fade-end'), mask: getComputedStyle(node).maskImage }));
    expect((await state()).over, '이 화면 폭에서는 날짜 칩이 넘쳐요').toBe(true);
    expect((await state()).mask).not.toBe('none');
    await expect.poll(async () => (await state()).end).toBe('32px');
    expect((await state()).start).toBe('0px');
    await row.evaluate((node) => node.scrollTo({ left: node.scrollWidth }));
    await expect.poll(async () => (await state()).end).toBe('0px');
    expect((await state()).start).toBe('32px');
  });
});

test.describe('홈: 다음 여행 카드 (768~1199)', () => {
  for (const width of [768, 900, 1100]) {
    test(`${width}px: 동행 아바타가 찌그러지지 않고 칩이 잘린 채 보이지 않아요`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1024 });
      await openWith(page, 4);
      const card = page.locator('section[aria-labelledby="home-next"]');
      await expect(card).toBeVisible();
      const avatars = await card.locator('[role="img"] > span').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
      expect(avatars.length).toBeGreaterThan(0);
      for (const w of avatars) expect(w, '아바타 너비').toBeGreaterThanOrEqual(27.5);
      const result = await card.evaluate((node) => {
        const tags = node.querySelector('a')?.parentElement;
        if (!tags) return null;
        const area = tags.getBoundingClientRect();
        const chips = [...tags.children].map((chip) => chip.getBoundingClientRect());
        const visible = chips.filter((r) => r.top >= area.top - 0.5 && r.bottom <= area.bottom + 0.5);
        return { total: chips.length, visible: visible.length, clipped: visible.filter((r) => r.left < area.left - 0.5 || r.right > area.right + 0.5).length };
      });
      expect(result?.visible, '보이는 칩').toBeGreaterThanOrEqual(1);
      expect(result?.clipped, '잘린 채 보이는 칩').toBe(0);
      const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    });
  }
});

test.describe('홈: 사진 카드', () => {
  async function openWithPhotos(page: Page): Promise<void> {
    await openWith(page, 4);
    await addReelPhotos(page);
    await page.reload();
    await expect(reelPosition(page)).toContainText('1 / 5');
    await page.mouse.move(0, 0);
  }

  test('넘어가는 중에 이전·다음을 눌러도 누른 만큼 넘어가요', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    const next = card.getByRole('button', { name: '다음 사진' });
    await next.click();
    await next.click();
    await next.click();
    await expect(reelPosition(page)).toContainText('4 / 5');
    await card.getByRole('button', { name: '이전 사진' }).click();
    await card.getByRole('button', { name: '이전 사진' }).click();
    await expect(reelPosition(page)).toContainText('2 / 5');
  });

  test('설정 판이 사진 칸을 가장자리까지 덮어요(모서리로 사진이 비치지 않아요)', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    await card.getByRole('button', { name: '사진 보기 설정' }).click();
    const panel = card.getByRole('group', { name: '사진 보기 설정' });
    await expect(panel).toBeVisible();
    const boxes = await panel.evaluate((node) => {
      const stage = node.parentElement!.getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      return { left: rect.left - stage.left, top: rect.top - stage.top, right: stage.right - rect.right, bottom: stage.bottom - rect.bottom };
    });
    for (const [side, gap] of Object.entries(boxes)) expect(gap, side).toBeLessThanOrEqual(-0.5);
  });
});

test.describe('계획: 현지인에게 보여 주기', () => {
  test('번역문이 가로·세로 가운데에 놓여요', async ({ page }) => {
    const place = { id: 'fushimi', name: '후시미 이나리 신사', lat: 34.9671, lng: 135.7727 } as PlaceSeed;
    const seed: TripSeed = { id: 'plan-tr', name: '교토 번역', startDate: '2026-12-10', endDate: '2026-12-12', timezone: 'Asia/Tokyo', destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 }], places: [place], schedule: [] };
    await openWithTrips(page, [seed], '/plan?trip=plan-tr');
    await page.getByRole('tab', { name: /가고 싶은 곳/ }).click();
    const card = page.locator('li[id="place-fushimi"]');
    await card.getByRole('button', { name: '후시미 이나리 신사 자세히' }).click();
    await card.getByRole('button', { name: '후시미 이나리 신사 이름을 일본어로' }).click();
    const translate = page.getByRole('dialog', { name: '번역 사이트에서 번역하기' });
    await translate.getByLabel('일본어 이름 번역').fill('伏見稲荷大社');
    await translate.getByRole('button', { name: '저장' }).click();
    await expect(translate).toBeHidden();
    await card.getByRole('button', { name: '후시미 이나리 신사 현지인에게 보여 주기' }).click();
    const big = page.getByRole('dialog', { name: '후시미 이나리 신사 현지인에게 보여 주기' });
    const text = big.locator('[lang="ja"] p').first();
    await expect(text).toContainText('伏見稲荷大社');
    const metrics = await big.evaluate((dialog) => {
      const body = dialog.querySelector('[lang="ja"]')!.getBoundingClientRect();
      const p = dialog.querySelector('[lang="ja"] p')!;
      const range = document.createRange();
      range.selectNodeContents(p);
      const t = range.getBoundingClientRect();
      const bar = dialog.firstElementChild!.getBoundingClientRect();
      return { x: t.left + t.width / 2, innerWidth: window.innerWidth, y: t.top + t.height / 2, bodyMid: (bar.bottom + body.bottom) / 2 };
    });
    expect(Math.abs(metrics.x - metrics.innerWidth / 2), '가로 가운데').toBeLessThanOrEqual(24);
    expect(Math.abs(metrics.y - metrics.bodyMid), '세로 가운데').toBeLessThanOrEqual(24);
  });
});

test('계획 지도의 확대·축소 단추는 앱 서체예요(Lucida Console 아님)', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/plan?trip=demo-paris');
  const zoomIn = page.getByRole('button', { name: '지도 확대' }).or(page.locator('.leaflet-control-zoom-in')).first();
  await expect(zoomIn).toBeVisible();
  for (const selector of ['.leaflet-control-zoom-in', '.leaflet-control-zoom-out']) {
    const family = await page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontFamily);
    expect(family).not.toMatch(/Lucida/i);
    expect(family).toMatch(/Pretendard/);
  }
});

test.describe('상단 바 로고', () => {
  for (const width of [360, 390]) {
    test(`${width}px: 로고 링크 누름 영역이 24px 이상이고 가로로 넘치지 않아요`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openWith(page, 4);
      const logo = page.getByRole('link', { name: 'TripDiary 홈' });
      const box = (await logo.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(24);
      const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    });
  }
});

test('여행 목록: 여행 이름도 이름 서체(display)예요', async ({ page }) => {
  await openWith(page, 4, '/trips');
  const article = page.locator('article').first();
  await expect(article).toBeVisible();
  const [title, place] = await Promise.all([article.locator('h3').evaluate((node) => ({ cls: node.className, family: getComputedStyle(node).fontFamily })), article.locator('p.display').first().evaluate((node) => getComputedStyle(node).fontFamily)]);
  expect(title.cls).toContain('display');
  expect(title.family).toBe(place);
});
