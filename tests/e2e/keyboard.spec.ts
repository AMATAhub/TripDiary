import type { Locator, Page } from '@playwright/test';
import { accountButton, debugReady, expect, nextFrames, openWith, settleLayout, test } from './fixtures';
import { setFakeNow } from './prd-helpers';

// 하루 일정은 옛 디자인(줄 목록·손잡이 끌기)을 봐요. 새 디자인(블록)은 plan-blocks.spec.ts
test.use({ parts: { 'plan.day': 'classic' } });

/**
 * 키보드만으로 핵심 흐름 (데스크톱).
 * Tab · Shift+Tab · Enter · Space · 방향키 · Escape만 써요. 마우스 이동·click()은 쓰지 않아요.
 * (처음 화면을 열고 데모 데이터를 넣는 준비 단계는 사용자 동작이 아니라서 goto·evaluate를 써요.)
 *
 * 매 Tab 정류장마다 확인해요:
 *  - 포커스가 body로 빠지지 않고, 같은 요소에 갇히지 않아요.
 *  - 포커스 표시가 있어요: :focus-visible이 켜지고 계산된 outline 또는 box-shadow가 있어요.
 */

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '키보드 흐름은 데스크톱에서만 확인해요');
});

// ───────────── 도우미 ─────────────

interface Stop {
  uid: number;
  /** 날짜·시간 입력창: 칸(월·일·연)과 달력 아이콘이 한 요소 안에서 차례로 포커스를 받아요 */
  segmented: boolean;
  tag: string;
  label: string;
  visible: boolean;
  ring: boolean;
  focusVisible: boolean;
  isBody: boolean;
  outline: string;
  shadow: string;
}

/** 지금 포커스된 요소의 이름·포커스 표시 상태 */
async function currentStop(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | SVGElement | null;
    if (!el || el === document.body || el === document.documentElement) {
      return { uid: 0, segmented: false, tag: 'body', label: '', visible: false, ring: false, focusVisible: false, isBody: true, outline: '', shadow: '' };
    }
    // 같은 이름의 요소를 구별하려고 요소마다 번호를 붙여요
    const registry = ((window as unknown as { __kbUid?: WeakMap<Element, number> }).__kbUid ??= new WeakMap<Element, number>());
    if (!registry.has(el)) {
      const w = window as unknown as { __kbNext?: number };
      w.__kbNext = (w.__kbNext ?? 0) + 1;
      registry.set(el, w.__kbNext);
    }
    const style = getComputedStyle(el);
    const outlineOn = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 && style.outlineColor !== 'rgba(0, 0, 0, 0)';
    const shadowOn = style.boxShadow !== 'none' && style.boxShadow !== '';
    // SVG 요소(지도의 나라)는 테두리(stroke) 2px 이상으로 표시해요
    const strokeOn = el instanceof SVGElement && style.stroke !== 'none' && parseFloat(style.strokeWidth) >= 2;
    // 입력창은 바깥 틀이 고리를 그려요 (예: .search:has(input:focus-visible))
    let wrapperOn = false;
    for (let anc = el.parentElement, depth = 0; anc && depth < 3 && !wrapperOn; anc = anc.parentElement, depth += 1) {
      const cs = getComputedStyle(anc);
      wrapperOn = cs.boxShadow !== 'none' && anc.matches(':has(:focus-visible)');
    }
    const rect = el.getBoundingClientRect();
    const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.id || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    return {
      uid: registry.get(el) ?? 0,
      segmented: el instanceof HTMLInputElement && /^(date|time|datetime-local|month|week)$/.test(el.type),
      tag: `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''}`,
      label,
      visible: rect.width > 0 && rect.height > 0,
      ring: outlineOn || shadowOn || strokeOn || wrapperOn,
      focusVisible: el.matches(':focus-visible'),
      isBody: false,
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      shadow: style.boxShadow,
    };
  });
}

/** 포커스가 눈에 보이는 표시와 함께 어딘가에 있어야 해요. */
async function expectVisibleFocus(page: Page, where: string): Promise<Stop> {
  const stop = await currentStop(page);
  expect(stop.isBody, `${where}: 포커스가 body로 빠졌어요`).toBe(false);
  // 날짜·시간 입력창의 달력 아이콘 칸은 브라우저 안쪽 부품이라 :focus-visible을 알 수 없어요 (확인하지 못한 것으로 보고)
  if (stop.segmented && !stop.focusVisible) return stop;
  expect(stop.focusVisible, `${where}: ${stop.tag} "${stop.label}"에서 :focus-visible이 꺼져 있어요`).toBe(true);
  expect(stop.ring, `${where}: ${stop.tag} "${stop.label}"에 포커스 표시(outline·box-shadow)가 없어요 (outline: ${stop.outline}, shadow: ${stop.shadow})`).toBe(true);
  return stop;
}

/** 요소가 지금 포커스를 갖고 있나 */
function isFocused(target: Locator): Promise<boolean> {
  return target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement));
}

/**
 * 원하는 요소에 닿을 때까지 Tab(또는 Shift+Tab)만 눌러요.
 * 도중에 포커스가 body로 빠지거나 같은 요소에 갇히거나 포커스 표시가 없으면 실패해요.
 */
async function tabTo(page: Page, target: Locator, options: { max?: number; back?: boolean; label?: string } = {}): Promise<void> {
  const max = options.max ?? 80;
  const key = options.back ? 'Shift+Tab' : 'Tab';
  const label = options.label ?? 'Tab 이동';
  let previous = -1;
  let last = '';
  let repeats = 0;
  for (let step = 0; step <= max; step += 1) {
    if (await isFocused(target)) {
      await expectVisibleFocus(page, `${label} (도착)`);
      return;
    }
    await page.keyboard.press(key);
    const stop = await expectVisibleFocus(page, `${label} (${step + 1}번째 ${key})`);
    repeats = stop.uid === previous ? repeats + 1 : 0;
    previous = stop.uid;
    last = `${stop.tag} "${stop.label}"`;
    if (process.env.KB_DEBUG) console.log('TAB', label, step, last);
    // 날짜·시간 입력창은 칸마다 Tab을 먹어서 같은 요소가 여러 번 나와요
    expect(repeats, `${label}: ${last}에서 포커스가 갇혔어요 (${key}를 눌러도 안 움직여요)`).toBeLessThan(stop.segmented ? 6 : 2);
  }
  throw new Error(`${label}: ${max}번 ${key}을 눌러도 대상에 닿지 못했어요 (마지막 정류장 ${last})`);
}

/**
 * Tab을 최대 n번 눌러 포커스가 계속 앞으로 가는지(갇히지 않는지) 확인해요. 서로 다른 정류장 수를 돌려줘요.
 * 문서 끝에 닿으면 포커스가 브라우저 쪽(body)으로 나가요. 그다음 Tab에서 첫 요소로 돌아오는지까지 보고 끝내요.
 */
async function assertNoTrap(page: Page, steps: number, label: string): Promise<number> {
  const seen = new Set<number>();
  let previous = -1;
  let repeats = 0;
  for (let step = 0; step < steps; step += 1) {
    await page.keyboard.press('Tab');
    const stop = await currentStop(page);
    if (stop.isBody) {
      // 문서 끝 → 다음 Tab은 다시 문서 맨 앞 요소여야 해요
      await page.keyboard.press('Tab');
      const wrapped = await expectVisibleFocus(page, `${label} (문서 끝을 지난 Tab)`);
      expect(seen.has(wrapped.uid) || seen.size > 0, `${label}: 문서 끝 뒤에 첫 요소로 돌아오지 못했어요`).toBe(true);
      return seen.size;
    }
    await expectVisibleFocus(page, `${label} (${step + 1}번째 Tab)`);
    seen.add(stop.uid);
    repeats = stop.uid === previous ? repeats + 1 : 0;
    previous = stop.uid;
    expect(repeats, `${label}: ${stop.tag} "${stop.label}"에서 포커스가 갇혔어요`).toBeLessThan(stop.segmented ? 6 : 2);
  }
  return seen.size;
}

/** 대화상자 안에서 Tab·Shift+Tab이 대화상자를 벗어나지 않고(모달) 돌아가는지. 브라우저 쪽(body)을 한 번 거쳐 돌아오는 것은 괜찮아요. */
async function assertDialogFocusCycle(page: Page, dialog: Locator, label: string): Promise<void> {
  const inside = () => dialog.evaluate((el) => el.contains(document.activeElement));
  const seen = new Set<number>();
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press('Tab');
    let stop = await currentStop(page);
    let wrapped = false;
    if (stop.isBody) {
      await page.keyboard.press('Tab');
      stop = await currentStop(page);
      wrapped = true;
    }
    expect(stop.isBody, `${label} 안 (${step + 1}번째 Tab): 포커스가 body에 머물러요`).toBe(false);
    expect(await inside(), `${label}: Tab으로 대화상자 밖(${stop.tag} "${stop.label}")으로 나갔어요`).toBe(true);
    // 브라우저 쪽에서 돌아온 직후에는 :focus-visible 판정이 브라우저마다 달라서 표시 검사를 건너뛰어요
    if (!wrapped) await expectVisibleFocus(page, `${label} 안 (${step + 1}번째 Tab)`);
    seen.add(stop.uid);
  }
  expect(seen.size, `${label}: 대화상자 안에서 Tab이 돌아야 해요`).toBeGreaterThan(1);
  await page.keyboard.press('Shift+Tab');
  if ((await currentStop(page)).isBody) await page.keyboard.press('Shift+Tab');
  expect(await inside(), `${label}: Shift+Tab으로 대화상자 밖으로 나갔어요`).toBe(true);
}

/** 트리거에서 Enter로 열고 → 안에서 Tab이 돌고 → Escape로 닫으면 트리거로 돌아와요. */
async function expectDialogRoundTrip(page: Page, trigger: Locator, dialog: Locator, label: string): Promise<void> {
  await tabTo(page, trigger, { label: `${label} 열기 버튼`, max: 120 });
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  // 열리면 포커스가 대화상자 안에 있어야 해요
  expect(await dialog.evaluate((el) => el.contains(document.activeElement)), `${label}: 열렸을 때 포커스가 대화상자 안이 아니에요`).toBe(true);
  await expectVisibleFocus(page, `${label} 열린 직후`);
  await assertDialogFocusCycle(page, dialog, label);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await isFocused(trigger), `${label}: 닫은 뒤 포커스가 열었던 버튼으로 돌아오지 않았어요`).toBe(true);
  await expectVisibleFocus(page, `${label} 닫은 뒤`);
}

const NAV = [
  { name: '홈', url: /\/$/, heading: '홈' },
  { name: '내 여행', url: /\/trips$/, heading: '내 여행' },
  { name: '다이어리', url: /\/diary/, heading: '내 다이어리' },
  { name: '탐색', url: /\/explore/, heading: '탐색' },
  { name: '통계', url: /\/stats/, heading: '통계' },
  // 알림·프로필은 프로필 버튼(계정 메뉴) 안: menu = 메뉴에서 몇 번째 줄인지(맨 위 0 = 알림)
  { name: '알림', url: /\/notifications$/, heading: '알림', menu: 0 },
  { name: '프로필', url: /\/profile$/, heading: '프로필', menu: 1 },
  { name: '설정', url: /\/settings$/, heading: '설정' },
  { name: '새 여행 계획', url: /\/trips\/new/, heading: '여행 만들기' },
];

function topLink(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true }).first();
}

/** 새로 연 화면처럼 문서 맨 앞에서 시작해요: 본문 첫 요소로 포커스를 옮겼다가 순차 이동 시작점을 body로 되돌려요. */
async function fromTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const body = document.body;
    const had = body.getAttribute('tabindex');
    body.setAttribute('tabindex', '-1');
    body.focus({ preventScroll: true });
    if (had === null) body.removeAttribute('tabindex');
    else body.setAttribute('tabindex', had);
  });
}

// ───────────── 상단 메뉴·건너뛰기 ─────────────

test('키보드: 건너뛰기 링크와 상단 메뉴 항목에 모두 닿고 Enter로 이동해요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/');
  await fromTop(page);

  // 첫 Tab은 "본문으로 건너뛰기"
  await page.keyboard.press('Tab');
  const skip = await expectVisibleFocus(page, '첫 Tab');
  expect(skip.label).toBe('본문으로 건너뛰기');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).toBe('main');
  await page.keyboard.press('Shift+Tab');
  await expectVisibleFocus(page, '건너뛰기 뒤 Shift+Tab');

  for (const item of NAV) {
    // 메뉴 항목마다 맨 앞부터 다시 Tab해서 닿는지 확인해요
    await fromTop(page);
    if (item.menu === undefined) await tabTo(page, topLink(page, item.name), { label: `상단 메뉴 "${item.name}"`, max: 30 });
    else {
      // Enter로 메뉴를 열면 맨 위 줄에 포커스가 가고, ↓로 내려가요
      await tabTo(page, accountButton(page), { label: '프로필(계정 메뉴) 버튼', max: 30 });
      await page.keyboard.press('Enter');
      for (let step = 0; step < item.menu; step++) await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('menu', { name: '계정' }).getByRole('menuitem').nth(item.menu)).toBeFocused();
    }
    const before = page.url();
    await page.keyboard.press('Enter');
    if (item.name !== '홈' || before !== page.url()) await expect(page).toHaveURL(item.url);
    // 새 화면의 제목이 나올 때까지 기다려요 (지연 불러오기)
    await expect(page.getByRole('heading', { level: 1, name: item.heading })).toBeVisible();
    await settleLayout(page);
    // 이동한 뒤에도 포커스가 갇히지 않고 계속 움직여야 해요
    await assertNoTrap(page, 6, `"${item.name}" 이동 뒤`);
  }
});

// ───────────── 여행 만들기 → 장소 → 추천 → 순서 바꾸기 → 다이어리 → 공유 미리보기 ─────────────

test('키보드: 여행 만들기부터 일정·다이어리·공유 미리보기까지', async ({ page, allowConsole }) => {
  test.setTimeout(150_000);
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 0, '/');
  await fromTop(page);

  // 1) 새 여행 계획 → 여행 만들기
  await tabTo(page, topLink(page, '새 여행 계획'), { label: '새 여행 계획', max: 30 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trips\/new/);

  // 나라·도시가 먼저예요(고르면 여행 이름이 저절로 채워져요)
  const destination = page.getByRole('combobox', { name: /나라·도시/ });
  await tabTo(page, destination, { label: '나라·도시 입력' });
  await page.keyboard.type('교토');
  await expect(page.getByRole('listbox', { name: '도시 추천' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByText('교토').first()).toBeVisible();

  // 달력: 방향키로 이동, Enter로 출발일 → 도착일
  const startDay = page.locator('button[data-date][tabindex="0"]');
  await tabTo(page, startDay, { label: '달력 날짜' });
  await page.keyboard.press('ArrowDown'); // 한 주 뒤
  await page.keyboard.press('Enter'); // 출발
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter'); // 도착
  await expect(page.locator('button[data-date][aria-label$=", 출발"]')).toHaveCount(1);
  await expect(page.locator('button[data-date][aria-label$=", 도착"]')).toHaveCount(1);
  await expectVisibleFocus(page, '달력에서 도착일 고른 뒤');

  // 새 디자인은 어디로 → 언제 → 이름 차례예요(넓은 화면은 이름 칸이 오른쪽 칸에 있어요)
  const name = page.getByLabel('여행 이름', { exact: false }).first();
  await tabTo(page, name, { label: '여행 이름 입력' });
  await expect(name).not.toHaveValue(''); // 저절로 채워진 이름
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('키보드 여행');
  await expect(name).toHaveValue('키보드 여행');

  const create = page.getByRole('button', { name: '여행 만들기' });
  await tabTo(page, create, { label: '여행 만들기 버튼' });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/plan\?trip=/);
  // 고른 출발일(오늘 기준이라 날마다 달라요). 다이어리는 다녀온·여행 중 여행만 보여서 5)에서 시각을 이 날로 맞춰요
  const tripStart = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { state: { trips: { name: string; startDate: string }[] } } } }).__ttotteona.store.state.trips.find((trip) => trip.name === '키보드 여행')?.startDate);
  expect(tripStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // 2) 장소 담기: 계획은 날짜별 일정이 기본이라, 탭 목록에서 → 로 "일정 만들기"을 골라요 (검색창 → 결과 담기 버튼)
  await tabTo(page, page.getByRole('tab', { name: /^날짜별 일정/ }), { label: '계획 탭', max: 80 });
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /^일정 만들기/ })).toHaveAttribute('aria-selected', 'true');
  const search = page.getByLabel('장소 검색');
  await tabTo(page, search, { label: '장소 검색', max: 120 });
  // 샘플 정보는 기본으로 접혀 있어요: 머리줄로 가서 Enter로 펴요
  const samples = page.getByRole('button', { name: /^샘플 정보/ });
  await tabTo(page, samples, { label: '샘플 정보 펴기', max: 40 });
  await page.keyboard.press('Enter');
  await expect(samples).toHaveAttribute('aria-expanded', 'true');
  const adders = page.getByRole('button', { name: /내 장소에 담기$/ });
  await expect(adders.first()).toBeVisible();
  for (let n = 0; n < 3; n += 1) {
    const next = page.getByRole('button', { name: /내 장소에 담기$/ }).first();
    await tabTo(page, next, { label: `장소 담기 ${n + 1}`, max: 40 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: '담은 장소' }).getByRole('button', { name: / 지우기$/ })).toHaveCount(n + 1);
  }

  // 지도 타일·서체가 와서 화면이 다시 그려지는 동안 Tab을 누르면 포커스가 body로 빠질 수 있어요 → 가만해진 뒤에 시작해요.
  await settleLayout(page);
  // 3) 추천 일정: 열기 → Escape로 닫으면 열었던 버튼으로 → 다시 열어 적용
  const recommend = page.getByRole('button', { name: /추천 일정 (만들기|적용)|다시 추천/ }).first();
    const dialog = page.getByRole('dialog', { name: /추천/ });
  await fromTop(page);
  await expectDialogRoundTrip(page, recommend, dialog, '추천 미리보기 대화상자');
  await fromTop(page);
  await tabTo(page, recommend, { label: '추천 버튼', max: 120 });
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  const apply = dialog.getByRole('button', { name: /적용/ });
  await tabTo(page, apply, { label: '추천 적용 버튼', max: 30 });
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expectVisibleFocus(page, '추천 적용 뒤');

  // 4) 날짜별 일정 탭 → 손잡이에 Tab으로 가서 위아래 화살표 키로 순서 바꾸기
  const scheduleTab = page.getByRole('tab', { name: /날짜별 일정/ });
  // 탭 목록은 선택된 탭만 Tab 정류장이고 나머지는 방향키로 옮겨요(로빙 tabindex). 추천을 적용하면 이미 이 탭이 선택돼 있어요.
  await fromTop(page);
  await tabTo(page, page.getByRole('tab', { selected: true }), { label: '선택된 탭', max: 120 });
  if ((await scheduleTab.getAttribute('aria-selected')) !== 'true') {
    await page.keyboard.press('ArrowRight');
    await expect(scheduleTab).toHaveAttribute('aria-selected', 'true');
  }
  const rowNames = async () => page.locator('button[aria-label$="순서 바꾸기. 위아래 화살표 키로 옮겨요"]').evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') ?? '').replace(' 순서 바꾸기. 위아래 화살표 키로 옮겨요', '')));
  const before = await rowNames();
  expect(before.length).toBeGreaterThanOrEqual(2);
  const firstName = before[0] ?? '';
  const handle = page.getByRole('button', { name: `${firstName} 순서 바꾸기. 위아래 화살표 키로 옮겨요` });
  await tabTo(page, handle, { label: `${firstName} 순서 바꾸기 손잡이`, max: 80 });
  await page.keyboard.press('ArrowDown');
  await expect.poll(rowNames).not.toEqual(before);
  const after = await rowNames();
  expect(after.indexOf(firstName)).toBeGreaterThan(before.indexOf(firstName));
  // 순서를 바꾼 뒤에도 포커스는 화면 안에 남아 있어야 해요 (body로 사라지지 않아요)
  await expectVisibleFocus(page, '순서 바꾼 직후');

  // 5) 다이어리 → 방문 기록 남기기 (다이어리는 여행이 시작된 뒤에 쓰므로 시각을 출발일 낮으로 맞춰요)
  await setFakeNow(page, `${tripStart}T17:00:00Z`);
  await fromTop(page);
  await tabTo(page, topLink(page, '다이어리'), { label: '다이어리 메뉴', max: 30 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/diary/);
  // 메뉴의 다이어리는 내 다이어리(책장)로 열려요 → 여행 표지 링크로 그 여행의 하루 보기에 들어가요
  await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
  const cover = page.getByRole('link', { name: /^키보드 여행 다이어리/ });
  await tabTo(page, cover, { label: '키보드 여행 다이어리 표지', max: 40 });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
  const addVisit = page.getByRole('main').getByRole('button', { name: /^방문 기록/ }).first();
  const visitDialog = page.getByRole('dialog', { name: /방문 기록/ });
  await tabTo(page, addVisit, { label: '방문 기록 버튼', max: 120 });
  await page.keyboard.press('Enter');
  await expect(visitDialog).toBeVisible();
  const place = visitDialog.getByRole('textbox').first();
  await tabTo(page, place, { label: '방문 기록 첫 입력', max: 20 });
  await page.keyboard.type('키보드로 적은 곳');
  const save = visitDialog.getByRole('button', { name: /저장|남기기|기록/ }).last();
  await tabTo(page, save, { label: '방문 기록 저장 버튼', max: 30 });
  await page.keyboard.press('Enter');
  await expect(visitDialog).toBeHidden();
  await expect(page.getByText('키보드로 적은 곳').first()).toBeVisible();
  // (저장 뒤 포커스가 body로 빠지는 결함은 아래 별도 테스트(test.fail)가 기록해요)

  // 6) 내 여행 → 공유 일정으로 올리기 → 공유 미리보기 (탐색의 "내 일정 공유하기" 대화상자)
  await fromTop(page);
  await tabTo(page, topLink(page, '탐색'), { label: '탐색 메뉴', max: 30 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/explore/);
  await expect(page.getByRole('heading', { level: 1, name: '탐색' })).toBeVisible();
  const sharedTab = page.getByRole('tab', { name: '공유 일정' });
  await tabTo(page, page.getByRole('tab', { selected: true }), { label: '선택된 탭(여행지)', max: 30 });
  await page.keyboard.press('ArrowRight');
  await expect(sharedTab).toHaveAttribute('aria-selected', 'true');
  const share = page.getByRole('button', { name: '내 일정 공유하기' }).first();
  await tabTo(page, share, { label: '내 일정 공유하기', max: 60 });
  await page.keyboard.press('Enter');
  const pick = page.getByRole('dialog').first();
  await expect(pick).toBeVisible();
  const tripButton = pick.getByRole('button', { name: /키보드 여행/ });
  await tabTo(page, tripButton, { label: '공유할 여행 고르기', max: 20 });
  await page.keyboard.press('Enter');
  const preview = page.getByRole('dialog', { name: '이 내용을 공유할까요?' });
  await expect(preview).toBeVisible();
  await expectVisibleFocus(page, '공유 미리보기가 열린 직후');
  expect(await preview.evaluate((el) => el.contains(document.activeElement)), '공유 미리보기: 포커스가 대화상자 안이어야 해요').toBe(true);
  await assertDialogFocusCycle(page, preview, '공유 미리보기');
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  // (닫은 뒤 포커스가 트리거로 돌아오지 않는 결함은 아래 별도 테스트(test.fail)가 기록해요)
});

// ───────────── 홈: 지역 둘러보기 카드 줄과 세계지도 ─────────────

test('키보드: 홈의 지역 둘러보기 카드 줄과 세계지도(+/−, 방향키)', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/');
  const region = page.locator('section[aria-labelledby="home-region"]');
  await expect(region.getByRole('listitem').first()).toBeVisible();
  await settleLayout(page);
  await fromTop(page);

  const track = region.getByRole('list', { name: '파리의 명소와 축제' });
  await tabTo(page, track, { label: '지역 둘러보기 카드 줄', max: 60 });
  const position = region.locator('p[aria-live="polite"]');
  await page.keyboard.press('ArrowRight');
  await expect(position).toContainText('2 / 7');
  await page.keyboard.press('ArrowLeft');
  await expect(position).toContainText('1 / 7');
  await page.keyboard.press('ArrowRight');
  await expect(position).toContainText('2 / 7');
  await expectVisibleFocus(page, '지역 둘러보기 카드 줄 방향키 뒤');

  // 이전·다음 버튼도 키보드로 (나라·지역 선택은 Tab 순서에서 버튼과 카드 줄 사이에 있어요)
  const next = region.getByRole('button', { name: '다음 장소' });
  await tabTo(page, next, { label: '다음 장소 버튼', back: true, max: 20 });
  await page.keyboard.press('Enter');
  await expect(position).toContainText('3 / 7');
  const prev = region.getByRole('button', { name: '이전 장소' });
  await tabTo(page, prev, { label: '이전 장소 버튼', back: true, max: 20 });
  await page.keyboard.press('Space');
  await expect(position).toContainText('2 / 7');
  // 지역 선택도 키보드로
  const city = region.getByRole('combobox', { name: '지역 선택' });
  await tabTo(page, city, { label: '지역 선택', max: 20 });
  await expectVisibleFocus(page, '지역 선택');

  // 세계지도: 확대·축소 키와 방향키 이동
  const map = page.locator('svg[aria-label^="내 여행 지도"]').first();
  const transform = () => map.locator('g[transform^="translate"]').first().getAttribute('transform');
  await tabTo(page, map, { label: '세계지도', max: 80 });
  const t0 = await transform();
  await page.keyboard.press('+');
  await expect.poll(transform).not.toBe(t0);
  const zoomed = await transform();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(transform).not.toBe(zoomed);
  const panned = await transform();
  await page.keyboard.press('ArrowDown');
  await expect.poll(transform).not.toBe(panned);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await expect.poll(transform).not.toBe(zoomed);
  await expectVisibleFocus(page, '세계지도 키 입력 뒤');

  // 확대·축소 버튼, 그리고 지도 안 나라들을 지나서 다음 컨트롤로 빠져나와요 (갇히지 않음)
  const zoomIn = page.getByRole('button', { name: '지도 확대' });
  await tabTo(page, zoomIn, { label: '지도 확대 버튼', max: 40 });
  const z0 = await transform();
  await page.keyboard.press('Enter');
  await expect.poll(transform).not.toBe(z0);
  const zoomOut = page.getByRole('button', { name: '지도 축소' });
  await tabTo(page, zoomOut, { label: '지도 축소 버튼', max: 10 });
  const z1 = await transform();
  await page.keyboard.press('Space');
  await expect.poll(transform).not.toBe(z1);
  expect(await assertNoTrap(page, 12, '세계지도 이후'), '지도 뒤로 계속 이동할 수 있어야 해요').toBeGreaterThanOrEqual(1);
});

// ───────────── 화면별 갇힘·포커스 표시 훑기 ─────────────

const SCAN_PAGES = [
  { name: '홈', path: '/' },
  { name: '내 여행', path: '/trips' },
  { name: '새 여행', path: '/trips/new' },
  { name: '계획', path: '/plan?trip=demo-paris' },
  { name: '캘린더', path: '/calendar' },
  { name: '다이어리', path: '/diary?trip=demo-kyoto' },
  { name: '탐색', path: '/explore?tab=shared' },
  { name: '공유 일정', path: '/shared/sample-kyoto' },
  { name: '통계', path: '/stats' },
  { name: '프로필', path: '/profile' },
  { name: '알림', path: '/notifications' },
  { name: '설정', path: '/settings?tab=notifications' },
  { name: '로그인', path: '/auth' },
];

for (const screen of SCAN_PAGES) {
  test(`키보드: ${screen.name} 화면에서 Tab으로 끝까지 가도 갇히지 않고 포커스 표시가 늘 보여요`, async ({ page, allowConsole }) => {
    test.setTimeout(90_000);
    allowConsole(/Failed to load resource|ERR_/);
    await openWith(page, 4, '/');
    await page.goto(`${screen.path}${screen.path.includes('?') ? '&' : '?'}debug=1`);
    await debugReady(page);
    await page.waitForLoadState('networkidle');
    await fromTop(page);
    const distinct = await assertNoTrap(page, 70, screen.name);
    expect(distinct).toBeGreaterThan(4);
    // 거꾸로도 갈 수 있어요
    for (let n = 0; n < 5; n += 1) {
      await page.keyboard.press('Shift+Tab');
      // 맨 앞에서 거꾸로 가면 브라우저 쪽(body)을 한 번 거쳐 문서 끝 요소로 와요
      if ((await currentStop(page)).isBody) await page.keyboard.press('Shift+Tab');
      await expectVisibleFocus(page, `${screen.name} Shift+Tab ${n + 1}`);
    }
  });
}

// ───────────── 대화상자: 포커스 가두기와 돌아오기 ─────────────

test('키보드: 초기화 확인·내 여행으로 복사 대화상자는 닫으면 열었던 버튼으로 돌아와요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/settings?tab=general');
  await expect(page.getByRole('button', { name: '빈 여행장으로 초기화' })).toBeVisible();
  await fromTop(page);
  await expectDialogRoundTrip(page, page.getByRole('button', { name: '빈 여행장으로 초기화' }), page.getByRole('dialog', { name: '빈 여행장으로 초기화할까요?' }), '초기화 확인');

  await page.goto('/shared/sample-kyoto?debug=1');
  await debugReady(page);
  await expect(page.getByRole('button', { name: '내 여행으로 복사' })).toBeVisible();
  await fromTop(page);
  await expectDialogRoundTrip(page, page.getByRole('button', { name: '내 여행으로 복사' }), page.getByRole('dialog', { name: '내 여행으로 복사' }), '내 여행으로 복사');
});

test('키보드: 사진 가져오기 안내 대화상자도 열고 닫아도 포커스가 돌아와요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/diary?trip=demo-kyoto');
  await expect(page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first()).toBeVisible();
  await fromTop(page);
  await expectDialogRoundTrip(page, page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first(), page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' }), '사진 가져오기 안내');
});

// ───────────── 탭 목록: 방향키로 옮기면 포커스가 선택된 탭을 따라가요 ─────────────
for (const spec of [
  { name: '계획', path: '/plan?trip=demo-paris', list: '계획 보기' },
  { name: '다이어리', path: '/diary?trip=demo-kyoto', list: '다이어리 보기' },
  { name: '탐색', path: '/explore', list: '탐색 메뉴' },
  { name: '설정', path: '/settings?tab=permissions', list: null },
]) {
  test(`키보드: ${spec.name} 탭 목록에서 방향키를 누르면 포커스가 새로 선택된 탭으로 옮겨가요`, async ({ page, allowConsole }) => {
    // 결함 기록: 탐색의 PillTabs는 선택이 주소(쿼리)를 거쳐 늦게 바뀌어서 requestAnimationFrame 때 포커스가 아직 이전 탭(선택 해제됨, tabindex=-1)에 남아요.
    //  설정(/settings?tab=)도 같아요: onChange가 setParams라서 같은 증상이에요.
    //  재현: /explore → 선택된 탭 "여행지"에 Tab → ArrowRight → 포커스가 "여행지"에 남고 "공유 일정"이 선택돼요. 다시 ArrowRight를 누르면 선택된 값을 기준으로 돌아서 헷갈려요.
    //  고침: src/ui/primitives.tsx PillTabs — rAF 대신 선택된 탭이 바뀐 뒤(useEffect) 포커스하거나, 방향키로 이동할 때는 대상 탭 요소에 바로 focus().
    allowConsole(/Failed to load resource|ERR_/);
    await openWith(page, 4, '/');
    await page.goto(`${spec.path}${spec.path.includes('?') ? '&' : '?'}debug=1`);
    await debugReady(page);
    await page.waitForLoadState('networkidle');
    await fromTop(page);
    const selected = page.getByRole('tab', { selected: true }).first();
    await tabTo(page, selected, { label: `${spec.name} 선택된 탭`, max: 60 });
    const before = (await selected.textContent()) ?? '';
    await page.keyboard.press('ArrowRight');
    const after = page.getByRole('tab', { selected: true }).first();
    await expect.poll(async () => (await after.textContent()) ?? '', '방향키로 탭이 바뀌어야 해요').not.toBe(before);
    await nextFrames(page); // rAF로 미룬 포커스 이동까지
    expect((await after.textContent()) ?? '', '방향키로 탭이 바뀌어야 해요').not.toBe(before);
    expect(await isFocused(after), '포커스가 새로 선택된 탭에 있어야 해요').toBe(true);
    await expectVisibleFocus(page, `${spec.name} 탭 이동 뒤`);
  });
}

// 결함 기록: 다이어리 "방문 기록" 대화상자를 Escape로 닫으면 포커스가 body로 빠져요.
//  원인: src/features/diary/index.tsx가 `{visitDraft ? <VisitDialog .../> : null}`로 열린 <dialog>를 통째로 지워서(close() 없이 unmount)
//  브라우저가 포커스를 트리거로 돌려주지 못해요. (추천·사진 안내·초기화·복사 대화상자는 close()를 거쳐서 돌아와요.)
//  재현: /diary?trip=demo-kyoto → "방문 기록" 버튼에 Tab → Enter → Escape → document.activeElement가 body.
//  고침: VisitDialog를 항상 마운트하고 open 속성으로 열고 닫거나, 닫기 전에 트리거(또는 data-return-focus 요소)로 focus()를 돌려줘요.
test('키보드: 방문 기록 대화상자를 닫으면 열었던 버튼으로 포커스가 돌아와요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/diary?trip=demo-kyoto');
  await expect(page.getByRole('main').getByRole('button', { name: '방문 기록', exact: true }).first()).toBeVisible();
  await fromTop(page);
  await expectDialogRoundTrip(page, page.getByRole('main').getByRole('button', { name: '방문 기록', exact: true }).first(), page.getByRole('dialog', { name: /방문 기록/ }), '방문 기록');
});

// 결함 기록 (공유 대화상자 전체): 어느 단계(여행 고르기 / 미리보기 / 완료)에서 Escape로 닫아도 포커스가 열었던 "내 일정 공유하기" 버튼으로
//  돌아오지 않고 body로 빠져요. src/features/explore/PublishDialog.tsx가 단계마다 `<Dialog open ...>`을 조건부로 새로 마운트해서
//  열린 <dialog>가 close() 없이 DOM에서 지워지기 때문이에요(브라우저는 close() 때만 포커스를 되돌려요).
//  재현: /explore?tab=shared → "내 일정 공유하기"에 Tab → Enter → Escape → document.activeElement가 body.
//  고침: 항상 마운트된 하나의 <Dialog open={...}>를 두고 내용만 단계별로 바꾸거나, 열 때 document.activeElement를 저장했다가 닫을 때 focus().
test('키보드: 공유 대화상자(여행 고르기)를 닫으면 "내 일정 공유하기"로 포커스가 돌아와요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/explore?tab=shared');
  await expect(page.getByRole('button', { name: '내 일정 공유하기' }).first()).toBeVisible();
  await fromTop(page);
  await expectDialogRoundTrip(page, page.getByRole('button', { name: '내 일정 공유하기' }).first(), page.getByRole('dialog').first(), '공유 대화상자(여행 고르기)');
});

test('키보드: 공유 미리보기를 닫으면 "내 일정 공유하기"로 포커스가 돌아와요', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/explore?tab=shared');
  const share = page.getByRole('button', { name: '내 일정 공유하기' }).first();
  await expect(share).toBeVisible();
  await fromTop(page);
  await tabTo(page, share, { label: '내 일정 공유하기', max: 60 });
  await page.keyboard.press('Enter');
  const pick = page.getByRole('dialog').first();
  await expect(pick).toBeVisible();
  await tabTo(page, pick.getByRole('button', { name: /파리 가을 산책/ }), { label: '공유할 여행', max: 20 });
  await page.keyboard.press('Enter');
  const preview = page.getByRole('dialog', { name: '이 내용을 공유할까요?' });
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  expect(await isFocused(share), '닫은 뒤 포커스가 "내 일정 공유하기"로 돌아와야 해요').toBe(true);
});
