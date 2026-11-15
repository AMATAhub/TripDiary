import type { Page } from '@playwright/test';
import { lowContrastText } from './contrast';
import { expect, nextFrames, openWith, settleLayout, showCalendar, test } from './fixtures';

const calendar = (page: Page) => page.locator('section[aria-labelledby="home-calendar"]');
const lanes = (page: Page) => calendar(page).getByRole('list', { name: '이 기간의 여행' });

const LONG = '아주아주 긴 이름의 여행 제목이라서 칩 안에 다 들어가지 않는 경우';

/** 다가오는 여행(파리)을 같은 날짜로 6개 더 복제해요 → 한 칸에 7개가 겹쳐요 */
async function addOverlapping(page: Page): Promise<void> {
  await page.evaluate(async (long) => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: Record<string, unknown>[] }; importTrips: (t: unknown[], p: unknown[], o: { overwrite: boolean }) => Promise<unknown> } } }).__ttotteona;
    const paris = api.store.getState().trips.find((trip) => trip.id === 'demo-paris');
    if (!paris) throw new Error('demo-paris 없음');
    const kyoto = api.store.getState().trips.find((trip) => trip.id === 'demo-kyoto');
    if (!kyoto) throw new Error('demo-kyoto 없음');
    // 가장 먼저 시작하는 교토 여행의 이름을 길게 → 항상 첫 줄에 보여요
    const renamed = { ...kyoto, name: long };
    const copies = [renamed, ...['짧은 여행', '다른 긴 이름 가을 단풍과 온천 마을 일주 여행기', '넷째 여행', '다섯째 여행', '여섯째 여행'].map((name, index) => ({ ...paris, id: `extra-${index}`, name, isSample: false }))];
    await api.store.importTrips(copies, [], { overwrite: true });
  }, LONG);
}

for (const width of [360, 390, 768, 1280]) {
  test(`캘린더 칩이 칸 안에 들어가고 넘치면 "+n 더 보기"로 모여요 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openWith(page, 4);
    await addOverlapping(page);
    await showCalendar(page);
    await expect(lanes(page)).toBeVisible();
    await expect(lanes(page).getByRole('link', { name: new RegExp(LONG.slice(0, 12)) })).toHaveCount(1);
    // 가로 넘침 없음
    const metrics = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(metrics.sw).toBeLessThanOrEqual(metrics.iw);
    // 모든 칩이 목록 상자 안에 있어요
    const listBox = (await lanes(page).boundingBox())!;
    const chips = lanes(page).getByRole('link');
    const count = await chips.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const box = (await chips.nth(i).boundingBox())!;
      expect(box.x, `칩 ${i} 왼쪽`).toBeGreaterThanOrEqual(listBox.x - 1);
      expect(box.x + box.width, `칩 ${i} 오른쪽`).toBeLessThanOrEqual(listBox.x + listBox.width + 1);
    }
    // 보이는 칩끼리 겹치지 않아요
    const boxes = await Promise.all(Array.from({ length: count }, (_, i) => chips.nth(i).boundingBox()));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
        expect(overlap, `칩 ${i}·${j} 겹침`).toBe(false);
      }
    }
    // 긴 이름은 말줄임(…) + 전체 이름은 title과 접근 가능한 이름에
    const long = lanes(page).getByRole('link', { name: new RegExp(LONG.slice(0, 12)) });
    await expect(long).toHaveAttribute('title', new RegExp(LONG));
    const truncated = await long.locator('span').first().evaluate((el) => (el.firstElementChild ?? el).scrollWidth > (el.firstElementChild ?? el).clientWidth);
    expect(truncated).toBe(true);
    await expect(long).toHaveAccessibleName(new RegExp(LONG));
    // 넘친 여행은 "+n 더 보기"에 모여요
    const more = calendar(page).getByRole('button', { name: /^\+\d+ 더 보기$/ });
    await expect(more).toBeVisible();
    const hidden = Number((await more.innerText()).match(/\d+/)![0]);
    await more.click();
    const panel = calendar(page).getByRole('region', { name: '더 있는 여행' });
    await expect(panel.getByRole('link')).toHaveCount(hidden);
    await calendar(page).getByRole('button', { name: '닫기' }).click();
    await expect(panel).toHaveCount(0);
  });
}

test('날짜별 달력은 그 자리에서 달 격자로 바뀌고 이동하지 않아요', async ({ page }) => {
  await openWith(page, 4);
  await showCalendar(page);
  const url = page.url();
  await calendar(page).getByRole('tab', { name: '날짜별 보기' }).click();
  expect(page.url()).toBe(url);
  const grid = calendar(page).getByRole('group', { name: /^\d+년 \d+월 날짜$/ });
  await expect(grid).toBeVisible();
  await expect(lanes(page)).toHaveCount(0);
  // 여행이 있는 날은 이름과 일차가 버튼 이름에 들어 있어요(파리: 오늘 이후 첫 여행)
  const parisDay = grid.getByRole('button', { name: /파리 가을 산책 1일 차/ });
  await expect(parisDay).toBeVisible();
  await parisDay.click();
  const detail = calendar(page).getByRole('region', { name: '고른 날짜의 일정' });
  await expect(detail.getByRole('link', { name: /파리 가을 산책/ })).toBeVisible();
  await expect(parisDay).toHaveAttribute('aria-pressed', 'true');
  // 달 이동 + 보는 달 유지한 채 보기 전환
  const label = calendar(page).locator('p[aria-live="polite"]');
  const before = await label.innerText();
  await calendar(page).getByRole('button', { name: '다음 달' }).click();
  await expect(label).not.toHaveText(before);
  const moved = await label.innerText();
  await calendar(page).getByRole('tab', { name: '6개월 보기' }).click();
  await expect(lanes(page)).toBeVisible();
  await calendar(page).getByRole('tab', { name: '날짜별 보기' }).click();
  await expect(calendar(page).locator('p[aria-live="polite"]')).toHaveText(moved);
  await expect(calendar(page).getByRole('link', { name: '크게 보기' })).toHaveAttribute('href', '/calendar');
});

test('날짜 격자는 화살표 키로 움직이고 탭 정지는 하나예요', async ({ page }) => {
  await openWith(page, 4);
  await showCalendar(page);
  await calendar(page).getByRole('tab', { name: '날짜별 보기' }).click();
  const grid = calendar(page).getByRole('group', { name: /날짜$/ });
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
  const current = grid.locator('button[tabindex="0"]');
  await current.focus();
  const date = (await current.getAttribute('data-date'))!;
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-date'))).not.toBe(date);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(calendar(page).getByRole('region', { name: '고른 날짜의 일정' }).getByRole('heading')).toBeVisible();
  // 다음 달로 넘어가는 화살표
  await page.keyboard.press('PageDown');
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1);
});

test('홈 프로필 카드는 통째로 /profile 링크이고 안에 다른 눌림 요소가 없어요', async ({ page }) => {
  await openWith(page, 4);
  const card = page.locator('section[aria-labelledby="home-account"]');
  const link = card.getByRole('link', { name: '내 프로필 열기' });
  await expect(link).toHaveAttribute('href', '/profile');
  await expect(link.locator('a, button, [role="button"], input, select')).toHaveCount(0);
  await expect(card.getByRole('link', { name: '프로필 설정' })).toHaveCount(0);
  const box = (await card.boundingBox())!;
  const linkBox = (await link.boundingBox())!;
  expect(linkBox.width).toBeGreaterThanOrEqual(box.width - 2);
  expect(linkBox.height).toBeGreaterThanOrEqual(box.height - 2);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`다이어리 N일 차·날짜 칩 글자 대비가 충분해요 (${scheme})`, async ({ page, allowConsole }) => {
    allowConsole(/Failed to load resource|ERR_/);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    await expect(page.getByRole('navigation', { name: '여행 날짜 이동' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await settleLayout(page);
    await nextFrames(page);
    const problems = (await lowContrastText(page)).filter((line) => /day(Number|Date|Zone|Chip)/.test(line));
    expect(problems).toEqual([]);
    // 첫날의 "이전 날"은 흐리게 하지 않고 색으로 쓸 수 없음을 보여 줘요(투명도 1)
    const prev = page.getByRole('button', { name: '이전 날' });
    await expect(prev).toBeDisabled();
    expect(await prev.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
}
