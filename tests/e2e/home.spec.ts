import { expect, openWith, test } from './fixtures';

const CARDS = ['home-account', 'home-calendar', 'home-next', 'home-past', 'home-map'] as const;
const card = (page: import('@playwright/test').Page, id: (typeof CARDS)[number]) => page.locator(`section[aria-labelledby="${id}"]`);

async function waitForMap(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
}

test.describe('홈 (여행 4개)', () => {
  test('카드 5장이 모두 보이고 1280×800·1440×900에서 스크롤이 0이에요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    for (const size of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await openWith(page, 4);
      for (const id of CARDS) await expect(card(page, id), `${id} @${size.width}`).toBeVisible();
      await expect(card(page, 'home-past').locator('article')).toHaveCount(3);
      await waitForMap(page);
      const metrics = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollHeight, `세로 스크롤 @${size.width}×${size.height}`).toBeLessThanOrEqual(metrics.innerHeight);
      expect(metrics.scrollWidth, `가로 스크롤 @${size.width}`).toBeLessThanOrEqual(metrics.innerWidth);
      // 카드가 화면 밖으로 밀려나지 않아요
      for (const id of CARDS) {
        const box = await card(page, id).boundingBox();
        expect(box && box.y + box.height <= size.height + 1, `${id} 하단 @${size.height}`).toBe(true);
      }
    }
  });

  test('390×844에서 가로 스크롤이 없어요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4);
    for (const id of CARDS) await expect(card(page, id)).toBeVisible();
    await waitForMap(page);
    const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, bodyWidth: document.body.scrollWidth }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(metrics.bodyWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test('다음 여행 카드는 가장 가까운 예정 여행(파리)을 보여줘요', async ({ page }) => {
    await openWith(page, 4);
    await expect(card(page, 'home-next').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
    await expect(card(page, 'home-next').getByText(/D-/).first()).toBeVisible();
  });

  test('캘린더 카드에 여행 칩이 올라와요', async ({ page }, testInfo) => {
    await openWith(page, 4);
    if (testInfo.project.name === 'mobile') await card(page, 'home-calendar').getByRole('button', { name: '달력 펼치기' }).click();
    await expect(card(page, 'home-calendar').getByRole('link', { name: /파리 가을 산책/ })).toBeVisible();
  });

  test('지난 여행 카드: 오른쪽 화살표 키와 › 버튼으로 다음 카드가 앞으로 와요', async ({ page }) => {
    await openWith(page, 4);
    const past = card(page, 'home-past');
    const stack = past.getByRole('group', { name: /지난 여행 3개 중 1번째/ });
    await expect(stack.getByRole('heading', { level: 3 })).toHaveText('교토, 일본');

    await stack.focus();
    await page.keyboard.press('ArrowRight');
    await expect(past.getByRole('group', { name: /2번째/ }).getByRole('heading', { level: 3 })).toHaveText('로마, 이탈리아');

    await past.getByRole('button', { name: '다음 여행' }).click();
    await expect(past.getByRole('group', { name: /3번째/ }).getByRole('heading', { level: 3 })).toHaveText('바르셀로나, 스페인');

    await past.getByRole('button', { name: '이전 여행' }).click();
    await expect(past.getByRole('group', { name: /2번째/ })).toBeVisible();

    await past.getByRole('group').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(past.getByRole('group', { name: /1번째/ }).getByRole('heading', { level: 3 })).toHaveText('교토, 일본');
  });

  test('지도 카드: 다녀온/계획 나라 경로와 범례가 있어요', async ({ page }) => {
    await openWith(page, 4);
    const map = card(page, 'home-map');
    await waitForMap(page);
    await expect(map.locator('path[class*="mapVisited"]').first()).toBeAttached();
    await expect.poll(() => map.locator('path[class*="mapVisited"]').count()).toBeGreaterThanOrEqual(3); // 일본·이탈리아·스페인
    await expect.poll(() => map.locator('path[class*="mapPlanned"]').count()).toBeGreaterThanOrEqual(1); // 프랑스
    const legend = map.locator('div[class*="mapLegend_"]');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('다녀옴');
    await expect(legend).toContainText('계획');
    await expect(legend).toContainText('안 가봄');
    // 통계: 다녀온 나라 3, 계획한 여행 2
    await expect(map.locator('dl dd')).toHaveText([/^\d+$/, '3', '2']);
  });

  test('글자는 어디서도 11px 미만이 아니에요', async ({ page }) => {
    await openWith(page, 4);
    await waitForMap(page);
    expect(await smallTextSweep(page)).toEqual([]);
  });
});

test.describe('홈 (4회차: 도식·달력 접기)', () => {
  test('경로 미니 지도는 도식이라고 밝히고 가짜 길 무늬를 그리지 않아요', async ({ page }) => {
    await openWith(page, 4);
    const next = card(page, 'home-next');
    const note = next.getByText('경로 도식 · 실제 길과 달라요');
    await expect(note).toBeVisible();
    const diagram = next.getByRole('img', { name: /경로 미리보기/ });
    await expect(diagram).toHaveAccessibleDescription('경로 도식 · 실제 길과 달라요');
    await expect(diagram.locator('svg')).toHaveCount(0);
  });

  test('좁은 화면에서 달력은 요약으로 접혀 있고 펼치기·접기 버튼으로 바뀌어요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', '좁은 화면 전용');
    await openWith(page, 4);
    const calendar = card(page, 'home-calendar');
    const toggle = calendar.getByRole('button', { name: '달력 펼치기' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(calendar.getByText(/^다가오는 여행 \d+개 · 다음: /)).toBeVisible();
    await expect(calendar.getByRole('list', { name: '이 기간의 여행' })).toBeHidden();
    // 다음 여행 카드가 달력보다 위에 있어요
    const nextBox = await card(page, 'home-next').boundingBox();
    const calBox = await calendar.boundingBox();
    expect(nextBox && calBox && nextBox.y < calBox.y).toBe(true);
    await toggle.click();
    const opened = calendar.getByRole('button', { name: '달력 접기' });
    await expect(opened).toHaveAttribute('aria-expanded', 'true');
    await expect(calendar.getByRole('list', { name: '이 기간의 여행' })).toBeVisible();
    await opened.click();
    await expect(calendar.getByRole('button', { name: '달력 펼치기' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('넓은 화면에서는 달력 접기 버튼이 없어요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    await openWith(page, 4);
    await expect(card(page, 'home-calendar').getByRole('button', { name: /달력 (펼치기|접기)/ })).toHaveCount(0);
    await expect(card(page, 'home-calendar').getByRole('list', { name: '이 기간의 여행' })).toBeVisible();
  });

  test('저장 표시는 "이 기기에 저장됨"을 보여 줘요 (넓은 화면)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    await openWith(page, 4);
    await expect(page.getByRole('status').getByText('이 기기에 저장됨')).toBeVisible();
  });
});

test.describe('홈 (여행 0개)', () => {
  test('디자인된 빈 상태: 점선 칩, 이곳으로 계획, 겹친 빈 카드, 0 통계', async ({ page }, testInfo) => {
    await openWith(page, 0);
    for (const id of CARDS) await expect(card(page, id)).toBeVisible();

    const calendar = card(page, 'home-calendar');
    if (testInfo.project.name === 'mobile') await calendar.getByRole('button', { name: '달력 펼치기' }).click();
    const dashed = calendar.getByRole('link', { name: '첫 여행 놓기' });
    await expect(dashed).toBeVisible();
    await expect(dashed).toHaveAttribute('href', '/trips/new');
    expect(await dashed.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');

    await expect(card(page, 'home-next').getByText('이곳으로 계획')).toBeVisible();

    const past = card(page, 'home-past');
    await expect(past.locator('[class*="stackGhost"]')).toHaveCount(4);
    await expect(past.getByText('다녀온 여행을 사진으로 남겨요')).toBeVisible();

    const map = card(page, 'home-map');
    await expect(map.locator('dl dd')).toHaveText(['0', '0', '0']);
    await expect(map.getByText('아직 다녀오거나 계획한 나라가 없어요')).toBeAttached();
    await expect(card(page, 'home-account').getByText('첫 여행을 기다리는 중')).toBeVisible();
  });

  test('빈 상태도 1280×800에서 스크롤 없이 한 화면이고, 390에서 가로로 넘치지 않아요', async ({ page }, testInfo) => {
    await openWith(page, 0);
    await waitForMap(page);
    if (testInfo.project.name === 'desktop') {
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollHeight, h: window.innerHeight }));
      expect(m.s).toBeLessThanOrEqual(m.h);
    }
    const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: window.innerWidth }));
    expect(w.s).toBeLessThanOrEqual(w.w);
  });

  test('빈 상태에서도 11px 미만 글자가 없어요', async ({ page }) => {
    await openWith(page, 0);
    await waitForMap(page);
    expect(await smallTextSweep(page)).toEqual([]);
  });
});

/** 화면에 보이는 글자 중 계산된 크기가 11px 미만인 요소 목록 (디버그 패널 제외) */
async function smallTextSweep(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('[data-debug-root]')) continue;
      const hasText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '');
      if (!hasText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size < 11) found.add(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').slice(0, 40)} ${size}px "${(el.textContent ?? '').trim().slice(0, 20)}"`);
    }
    return [...found];
  });
}
