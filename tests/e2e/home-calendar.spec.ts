import type { Page } from '@playwright/test';
import { lowContrastText } from './contrast';
import { expect, nextFrames, openWith, settleLayout, showCalendar, test } from './fixtures';
import { openWithTrips } from './prd-helpers';

// 데모 여행 날짜는 '오늘' 기준이라, 서울(모바일)·뉴욕(데스크톱) 날짜가 다른 시각에 돌리면 하루 밀려요(예: 파리 11.27–30 → 11.28–12.1).
// 두 시간대 모두 2026-11-15인 시각으로 시계를 맞춰 언제 돌려도 같은 결과가 나오게 해요(시간은 그 뒤로 그대로 흘러요).
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
});

const calendar = (page: Page) => page.locator('section[aria-labelledby="home-calendar"]');
const lanes = (page: Page) => calendar(page).getByRole('list', { name: '이 기간의 여행' });

// 이 파일은 옛 디자인 캘린더(기간 타임라인, 조각 home.calendar classic)를 봐요. 새 디자인은 home.spec.ts에서 봐요.
test.use({ parts: { 'home.calendar': 'classic' } });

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
    // 펼친 직후 줄이 옆에서 미끄러져 들어와요(.lanes 애니메이션) → 끝난 뒤에 위치를 재요
    await settleLayout(page);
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
    const truncated = await long.getByText(LONG, { exact: true }).evaluate((el) => el.scrollWidth > el.clientWidth);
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

type Api = { __ttotteona: { store: { getState: () => { trips: Record<string, unknown>[] }; importTrips: (t: unknown[], p: unknown[], o: { overwrite: boolean }) => Promise<unknown> } } };

/** 파리 샘플을 바탕으로 같은 줄에서 가깝게 이어지는 두 여행(교토 산책 여행 → 둘째 여행)을 넣어요 */
async function addNeighbours(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = (window as unknown as Api).__ttotteona;
    const all = api.store.getState().trips;
    const paris = all.find((trip) => trip.id === 'demo-paris')!;
    // 다른 여행은 보관해서 이 두 여행만 보이게 해요
    const trips = [
      ...all.map((trip) => ({ ...trip, archived: true })),
      // 앞 여행은 11월까지 이어져서(달 경계 제한이 11월 칸 끝) 같은 줄 다음 칩(11월 20일)이 더 가까운 제한이에요. 보이는 달 수가 2개(10~11월)까지 줄어도 둘 다 보여요
      { ...paris, id: 'near-a', name: '교토 산책 여행 둘러보기', startDate: '2026-10-10', endDate: '2026-11-03', isSample: false },
      { ...paris, id: 'near-b', name: '둘째 여행', startDate: '2026-11-20', endDate: '2026-11-22', isSample: false },
    ];
    await api.store.importTrips(trips, [], { overwrite: true });
  });
}

for (const width of [360, 390, 768, 1024, 1280, 1440]) {
  test(`기간 칩은 시작일 위치에서 가로 길이만 공간에 맞춰요 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openWith(page, 4);
    await addNeighbours(page);
    await showCalendar(page);
    const a = lanes(page).getByRole('link', { name: /교토 산책 여행 둘러보기/ });
    const b = lanes(page).getByRole('link', { name: /둘째 여행/ });
    await expect(a).toBeVisible();
    await expect(b).toBeVisible();
    await settleLayout(page);
    const listBox = (await lanes(page).boundingBox())!;
    const boxA = (await a.boundingBox())!;
    const boxB = (await b.boundingBox())!;
    // 시작일이 늦을수록 오른쪽, 최소 폭 이상, 목록 오른쪽 끝을 넘지 않음
    expect(boxB.x).toBeGreaterThan(boxA.x);
    expect(boxA.width).toBeGreaterThanOrEqual(63);
    expect(boxB.x + boxB.width).toBeLessThanOrEqual(listBox.x + listBox.width + 1);
    // 같은 줄이면 앞 칩은 다음 칩 앞에서 끝나요
    if (Math.abs(boxA.y - boxB.y) < 4) expect(boxA.x + boxA.width).toBeLessThanOrEqual(boxB.x);
    // 이름 + 날짜 접근 가능한 이름·title 유지, 원래 칩 모양(둥근 유리 칩)
    await expect(a).toHaveAccessibleName(/교토 산책 여행 둘러보기.*10\.10 – 11\.3/);
    await expect(a).toHaveAttribute('title', /교토 산책 여행 둘러보기 · 10\.10 – 11\.3/);
    expect(boxA.height).toBeGreaterThan(30);
    expect(boxA.height).toBeLessThan(40);
  });
}

/** 다른 여행은 보관하고, 끝나는 달 경계를 시험할 여행만 남겨요 */
async function onlyTrips(page: Page, list: { id: string; name: string; startDate: string; endDate: string }[]): Promise<void> {
  await page.evaluate(async (items) => {
    const api = (window as unknown as Api).__ttotteona;
    const all = api.store.getState().trips;
    const paris = all.find((trip) => trip.id === 'demo-paris')!;
    await api.store.importTrips([...all.map((trip) => ({ ...trip, archived: true })), ...items.map((item) => ({ ...paris, ...item, isSample: false }))], [], { overwrite: true });
  }, list);
}

/** 머리줄에서 "N월" 칸의 상자 */
const monthColumn = (page: Page, label: string) => calendar(page).locator('div[aria-hidden="true"] > span').filter({ hasText: new RegExp(`^${label}$`) });
const monthCount = (page: Page) => calendar(page).locator('div[aria-hidden="true"] > span').count();
const monthBox = async (page: Page, label: string) => (await monthColumn(page, label).boundingBox())!;

/** 폭에 따라 보이는 달 수(달 칸 최소 약 130px): 홈 캘린더 카드 폭은 1280에서 ~405px, 1440에서 ~465px */
for (const [width, months] of [[390, 2], [1280, 3], [1440, 3], [1920, 4], [1024, 6]] as const) {
  test(`기간 보기는 카드 폭에 맞춰 ${months}개월을 보여 줘요 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openWith(page, 4);
    await showCalendar(page);
    await expect.poll(() => monthCount(page)).toBe(months);
    await settleLayout(page);
    // 달 칸은 모두 약 130px 이상
    for (const label of await calendar(page).locator('div[aria-hidden="true"] > span').allInnerTexts()) expect((await monthBox(page, label.replace(/\s/g, ''))).width).toBeGreaterThanOrEqual(129);
    // 오늘(11월)이 보이고, 머리줄 범위 글자가 보이는 달과 같아요
    await expect(monthColumn(page, '11월')).toBeVisible();
    const label = calendar(page).locator('p[aria-live="polite"]');
    await expect(label).toHaveText(months === 3 ? '10월 – 12월' : months === 2 ? '10월 – 11월' : months === 4 ? '2026년 10월 – 2027년 1월' : '2026년 10월 – 2027년 3월');
    // 한 달짜리 여행(교토 10.22–25, 파리 11.27–30)은 이름·날짜·썸네일이 다 보이고 끝나는 달 칸을 넘지 않아요
    for (const [name, month] of [['교토 단풍 여행', '10월'], ['파리 가을 산책', '11월']] as const) {
      const chip = lanes(page).getByRole('link', { name: new RegExp(name) });
      await expect(chip).toBeVisible();
      const box = (await chip.boundingBox())!;
      const col = await monthBox(page, month);
      expect(box.x).toBeGreaterThanOrEqual(col.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(col.x + col.width + 0.5);
      await expect(chip.getByText(name, { exact: true })).toBeVisible();
      expect(await chip.getByText(name, { exact: true }).evaluate((el) => el.scrollWidth <= el.clientWidth), `${name} 이름이 잘리지 않음`).toBe(true);
      await expect(chip).toHaveAttribute('data-thumb', 'true');
    }
  });
}

test('기간 보기의 이전/다음 화살표는 보이는 달 수만큼 옮기고 연도가 바뀌어도 범위 글자가 맞아요', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, 4);
  await showCalendar(page);
  const label = calendar(page).locator('p[aria-live="polite"]');
  await expect(label).toHaveText('10월 – 12월');
  await calendar(page).getByRole('button', { name: '다음 기간' }).click();
  await expect(label).toHaveText('1월 – 3월');
  await expect(calendar(page).getByRole('combobox', { name: '연도 선택' })).toHaveValue('2027');
  // 남프랑스(2.19–23)는 이 기간에서 이름·날짜·썸네일이 다 보여요
  const chip = lanes(page).getByRole('link', { name: /남프랑스/ });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('data-thumb', 'true');
  await calendar(page).getByRole('button', { name: '이전 기간' }).click();
  await expect(label).toHaveText('10월 – 12월');
  // 연도를 바꾸면 그 해 같은 달부터 보이는 달 수만큼
  await calendar(page).getByRole('combobox', { name: '연도 선택' }).selectOption('2027');
  await expect(label).toHaveText('10월 – 12월');
});

for (const width of [1440, 1280, 1024, 390]) {
  test(`기간 칩은 여행이 끝나는 달 칸을 넘지 않아요: 11.29–12.2는 1월 칸에 걸치지 않아요 (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openWith(page, 4);
    await onlyTrips(page, [
      { id: 'edge-a', name: '겹치는 여행', startDate: '2026-11-29', endDate: '2026-12-02' },
      { id: 'edge-c', name: '11월 끝 여행', startDate: '2026-11-27', endDate: '2026-11-30' },
    ]);
    await showCalendar(page);
    await expect(lanes(page).getByRole('link')).toHaveCount(2);
    await settleLayout(page);
    const chipBox = async (name: string) => (await lanes(page).getByRole('link', { name: new RegExp(name) }).boundingBox())!;
    const nov = await monthBox(page, '11월');
    // 11.29–12.2: 11월 칸 안에서 시작해요. 12월 칸이 보이면 그 끝을 넘지 않아요(1월 칸에 걸치지 않음)
    const a = await chipBox('겹치는 여행');
    expect(a.x, '시작은 11월 칸 안').toBeGreaterThanOrEqual(nov.x - 0.5);
    expect(a.x).toBeLessThan(nov.x + nov.width);
    if ((await monthColumn(page, '12월').count()) > 0) {
      const dec = await monthBox(page, '12월');
      expect(a.x + a.width, `오른쪽 끝 ${a.x + a.width} ≤ 12월 칸 끝 ${dec.x + dec.width}`).toBeLessThanOrEqual(dec.x + dec.width + 0.5);
      if ((await monthColumn(page, '1월').count()) > 0) expect(a.x + a.width).toBeLessThanOrEqual((await monthBox(page, '1월')).x);
    }
    // 11월에 끝나는 여행은 11월 칸 안
    const c = await chipBox('11월 끝 여행');
    expect(c.x).toBeGreaterThanOrEqual(nov.x - 0.5);
    expect(c.x + c.width).toBeLessThanOrEqual(nov.x + nov.width + 0.5);
    // 칩 모양은 그대로(둥근 유리 칩, 높이 36)
    expect(a.height).toBeGreaterThan(30);
    expect(a.height).toBeLessThan(40);
  });
}

test(`연말 연시 여행 12.30–1.2는 1월 칸 끝까지만 (1024px, 6개월)`, async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await openWith(page, 4);
  await onlyTrips(page, [{ id: 'edge-b', name: '연말 연시 여행', startDate: '2026-12-30', endDate: '2027-01-02' }]);
  await showCalendar(page);
  await expect(lanes(page).getByRole('link')).toHaveCount(1);
  await settleLayout(page);
  const dec = await monthBox(page, '12월');
  const jan = await monthBox(page, '1월');
  const b = (await lanes(page).getByRole('link', { name: /연말 연시 여행/ }).boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(dec.x - 0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(jan.x + jan.width + 0.5);
});

test('카드 폭을 줄였다 늘리면 칩의 가로 길이도 부드럽게 줄었다 늘어요', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openWith(page, 4);
  await addNeighbours(page);
  await showCalendar(page);
  const a = lanes(page).getByRole('link', { name: /교토 산책 여행 둘러보기/ });
  const b = lanes(page).getByRole('link', { name: /둘째 여행/ });
  await expect(a).toBeVisible();
  const widthOf = async () => Math.round((await a.boundingBox())!.width);
  const sameLane = async () => Math.abs((await a.boundingBox())!.y - (await b.boundingBox())!.y) < 4;
  const samples: number[] = [];
  for (const width of [1440, 1360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(sameLane).toBe(true);
    await nextFrames(page);
    samples.push(await widthOf());
  }
  // 줄어드는 동안 한 번도 늘지 않고, 전체적으로 눈에 띄게 짧아져요
  for (let i = 1; i < samples.length; i += 1) expect(samples[i]!).toBeLessThanOrEqual(samples[i - 1]!);
  expect(samples[samples.length - 1]!).toBeLessThan(samples[0]!);
  // 다시 넓히면 원래 길이로 돌아와요
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect.poll(widthOf).toBe(samples[0]);
});

test('고른 보기(기간/날짜별)를 기억해서 새로고침해도 그대로예요', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await openWith(page, 4);
  await showCalendar(page);
  await expect(calendar(page).getByRole('tab', { name: '기간 보기' })).toHaveAttribute('aria-selected', 'true');
  await calendar(page).getByRole('tab', { name: '날짜별 보기' }).click();
  await expect(calendar(page).getByRole('group', { name: /^\d+년 \d+월 날짜$/ })).toBeVisible();
  await page.reload();
  await showCalendar(page);
  await expect(calendar(page).getByRole('tab', { name: '날짜별 보기' })).toHaveAttribute('aria-selected', 'true');
  await expect(calendar(page).getByRole('group', { name: /^\d+년 \d+월 날짜$/ })).toBeVisible();
  // 잘못된 값이면 기간 보기로 돌아가요
  await page.evaluate(() => localStorage.setItem('ttotteona:home-calendar-view', 'weird'));
  await page.reload();
  await showCalendar(page);
  await expect(calendar(page).getByRole('tab', { name: '기간 보기' })).toHaveAttribute('aria-selected', 'true');
});

test('날짜별 보기에서 여행은 날짜를 가로지르는 띠로 보여요', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await openWith(page, 4);
  await page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: Record<string, unknown>[] }; importTrips: (t: unknown[], p: unknown[], o: { overwrite: boolean }) => Promise<unknown> } } }).__ttotteona;
    const paris = api.store.getState().trips.find((trip) => trip.id === 'demo-paris')!;
    await api.store.importTrips([{ ...paris, id: 'overlap', name: '겹치는 여행', startDate: '2026-11-29', endDate: '2026-12-02', isSample: false }], [], { overwrite: false });
  });
  await showCalendar(page);
  await calendar(page).getByRole('tab', { name: '날짜별 보기' }).click();
  const grid = calendar(page).getByRole('group', { name: /^\d+년 \d+월 날짜$/ });
  const cell = (date: string) => grid.locator(`[data-date="${date}"]`);
  // 띠는 날짜 칸 안의 aria-hidden 조각(날짜 숫자 1개 + 띠 조각들)
  const slices = (date: string) => cell(date).locator('> span[aria-hidden="true"]');
  await expect(cell('2026-11-26')).toBeVisible();
  await expect(slices('2026-11-26')).toHaveCount(1);
  // 파리 11/27–30, 겹치는 여행 11/29–12/2가 겹치는 29일에는 띠가 2개
  await expect(slices('2026-11-27')).toHaveCount(2);
  await expect(slices('2026-11-28')).toHaveCount(2);
  await expect(slices('2026-11-29')).toHaveCount(3);
  // 여행 이름은 띠가 처음 보이는 날(시작일·주의 첫날)에 써요
  await expect(cell('2026-11-27')).toContainText('파리 가을 산책');
  await expect(cell('2026-11-29')).toContainText('겹치는 여행');
  // 띠는 눌림을 가로채지 않고 날짜 이름은 그대로예요
  await expect(cell('2026-11-29')).toHaveAccessibleName(/^29 일요일, 11월 29일, 파리 가을 산책 3일 차, 겹치는 여행 1일 차$/);
  await cell('2026-11-28').click();
  await expect(cell('2026-11-28')).toHaveAttribute('aria-pressed', 'true');
  // 오늘 표시(aria-current)와 고른 날 표시가 같이 있어요
  await expect(grid.locator('[aria-current="date"]')).toHaveCount(1);
  // 이어지는 띠: 28일과 29일 칸의 띠 조각이 서로 맞닿아요(칸 사이 틈 없음)
  const a = (await slices('2026-11-28').nth(1).boundingBox())!;
  const b = (await slices('2026-11-29').nth(1).boundingBox())!;
  expect(b.x - (a.x + a.width)).toBeLessThanOrEqual(1);
});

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
  await calendar(page).getByRole('tab', { name: '기간 보기' }).click();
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

test('홈 프로필 카드는 통째로 /profile 링크이고 안에 다른 눌림 요소가 없어요 (폰 홈에는 없어요)', async ({ page }, testInfo) => {
  await openWith(page, 4);
  const card = page.locator('section[aria-labelledby="home-account"]');
  if (testInfo.project.name === 'mobile') {
    // 폰 홈에는 프로필 띠가 없어요(플래그 home.accountDesktopOnly)
    await expect(page.locator('section[aria-labelledby="home-calendar"]')).toBeVisible();
    await expect(card).toHaveCount(0);
    return;
  }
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

test.describe('처음 보이는 달: 예정된 여행 기준', () => {
  const far = { id: 'far-trip', name: '내년 겨울 여행', startDate: '2027-02-10', endDate: '2027-02-13', timezone: 'Asia/Tokyo', destinations: [{ city: '삿포로', country: '일본', countryCode: '392', lat: 43.06, lng: 141.35 }], places: [], schedule: [] };

  test('예정된 여행이 있으면 날짜별 보기는 그 여행의 달·시작일을 골라 두고, 기간 보기도 그 달이 보여요', async ({ page }) => {
    await openWithTrips(page, [far]);
    await showCalendar(page);
    // 기간 보기: 여행 달(2월)이 창 안에 있어요
    await expect(calendar(page).getByRole('link', { name: /내년 겨울 여행/ })).toBeVisible();
    await calendar(page).getByText('날짜별 보기', { exact: true }).click();
    await expect(calendar(page).getByText('2027년 2월', { exact: true })).toBeVisible();
    await expect(calendar(page)).toContainText('2월 10일');
    await expect(calendar(page)).toContainText('내년 겨울 여행');
  });

  test('예정된 여행이 없으면 지금처럼 오늘 달이에요', async ({ page }) => {
    await openWith(page, 0);
    await showCalendar(page);
    await calendar(page).getByText('날짜별 보기', { exact: true }).click();
    await expect(calendar(page).getByText('2026년 11월', { exact: true })).toBeVisible();
  });
});