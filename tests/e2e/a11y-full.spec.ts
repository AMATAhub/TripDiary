import AxeBuilder from '@axe-core/playwright';
import { appendFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, openWith, settleLayout, test, showCalendar } from './fixtures';

/**
 * 전체 접근성 훑기 (axe 전 규칙, WCAG 2.2 AA).
 * 화면 × 상태(빈 여행장 / 데모 데이터 / 오류) × 라이트·다크 × 두 프로젝트(desktop·mobile).
 * 관문: 심각(serious)·치명(critical) 위반 0. 나머지 등급(moderate·minor)은 요약 파일에 숫자로만 남겨요.
 * 글자 대비 픽셀 검사는 a11y.spec.ts가 맡으니 여기서는 axe 규칙만 봐요.
 *
 * 요약 줄은 환경변수 A11Y_SUMMARY(파일 경로)가 있으면 거기에 JSON 한 줄씩 이어 써요.
 */

type Scheme = 'light' | 'dark';
type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const SCHEMES: Scheme[] = ['light', 'dark'];
// 지도 타일 요청은 외부 서버로 나가므로 기본은 1px 그림으로 채워서 네트워크 없이도 같은 화면이 나와요.
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function stubTiles(page: Page, mode: 'ok' | 'blocked'): Promise<void> {
  await page.route(/tile\.openstreetmap\.org/, (route) => (mode === 'blocked' ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG })));
}

async function analyze(page: Page): Promise<AxeResults> {
  // @axe-core/playwright가 받아들이는 Page 타입 버전이 달라서 맞춰 줘요
  return new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withTags(TAGS).exclude('[data-debug-root]').analyze();
}

interface Entry {
  route: string;
  state: string;
  scheme: Scheme;
}

/** 훑고, 요약을 남기고, 심각·치명이 있으면 실패해요. */
async function scan(page: Page, entry: Entry): Promise<void> {
  const results = await analyze(page);
  const count = (impact: string) => results.violations.filter((v) => v.impact === impact).length;
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const line = {
    project: test.info().project.name,
    ...entry,
    total: results.violations.length,
    critical: count('critical'),
    serious: count('serious'),
    moderate: count('moderate'),
    minor: count('minor'),
    rules: results.violations.map((v) => `${v.id}:${v.impact}`),
    incomplete: results.incomplete.length,
  };
  if (process.env.A11Y_SUMMARY) appendFileSync(process.env.A11Y_SUMMARY, `${JSON.stringify(line)}\n`);
  const detail = blocking.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 6).map((n) => `${n.target.join(' ')} :: ${(n.failureSummary ?? '').split('\n').slice(0, 3).join(' | ')}`),
  }));
  expect(detail, `${entry.route} (${entry.state}, ${entry.scheme}) 심각·치명 위반`).toEqual([]);
}

async function settle(page: Page): Promise<void> {
  // 페이지 전환·카드 애니메이션이 끝난 뒤에 훑어요.
  await settleLayout(page);
}

async function prepare(page: Page, scheme: Scheme, count: 0 | 4): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await stubTiles(page, 'ok');
  await openWith(page, count, '/');
}

async function visit(page: Page, path: string, scheme: Scheme): Promise<void> {
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
  await expect(page.locator('main, #main').first()).toBeVisible();
  await settle(page);
}

// ───────────── 알려진 결함 ─────────────
// 키: `${화면 이름}|${상태}` (모든 스킴·프로젝트에 적용). 값: 이유. 실제 결함을 찾으면 여기에 적고 test.fail로 둬요.
//
// 결함 A (serious, label-content-name-mismatch): 날짜 버튼의 접근 가능한 이름이 보이는 글자(날짜 숫자)로 시작하지 않아요.
//  - 새 여행/여행 수정: src/features/trip-editor/RangeCalendar.tsx  button[data-date] — 보이는 글자 "1", aria-label (수정 전) "2026년 11월 1일 일요일".
//  - 캘린더: src/features/calendar/MonthGrid.tsx  div[role=gridcell][aria-label="11월 1일 일요일"] — 보이는 숫자 span은 aria-hidden.
//  - 다이어리 날짜 칩: src/features/diary/DayNav.tsx  button[aria-label="1일 차, 2026년 10월 22일, 기록 있음"] — 보이는 글자 "1일10.22"(span 사이 공백 없음).
//  고침: 이름을 보이는 숫자 + 공백으로 시작하게 하거나("1 일요일, 2026년 11월"; 브라우저에서 확인함), aria-label을 지우고 span 사이에 공백을 둬요.
const KNOWN: Record<string, string> = {};

// ───────────── 화면 목록 ─────────────
/** 탭이 있을 때만 눌러요 (빈 여행장에는 탭이 없는 화면도 있어요) */
function clickTab(name: RegExp): (page: Page) => Promise<void> {
  return async (page) => {
    const tab = page.getByRole('tab', { name });
    if ((await tab.count()) > 0) await tab.first().click();
  };
}

interface Screen {
  name: string;
  path: string;
  /** 화면 안에서 더 보여줄 상태(탭 등)를 만들어요 */
  setup?: (page: Page) => Promise<void>;
}

const SCREENS: Screen[] = [
  { name: '홈', path: '/' },
  { name: '내 여행', path: '/trips' },
  { name: '새 여행', path: '/trips/new' },
  { name: '여행 수정', path: '/trips/demo-paris/edit' },
  { name: '계획', path: '/plan?trip=demo-paris' },
  { name: '계획 (날짜별 일정)', path: '/plan?trip=demo-paris', setup: clickTab(/날짜별 일정/) },
  { name: '캘린더', path: '/calendar' },
  { name: '다이어리 (하루 기록)', path: '/diary?trip=demo-kyoto' },
  { name: '다이어리 (사진 앨범)', path: '/diary?trip=demo-kyoto', setup: clickTab(/사진 앨범/) },
  { name: '다이어리 (지도)', path: '/diary?trip=demo-kyoto', setup: clickTab(/^지도/) },
  { name: '탐색 (여행지)', path: '/explore' },
  { name: '탐색 (공유 일정)', path: '/explore?tab=shared' },
  { name: '공유 일정 (샘플)', path: '/shared/sample-kyoto' },
  { name: '공유 일정 (없는 주소)', path: '/shared/does-not-exist' },
  { name: '통계', path: '/stats' },
  { name: '프로필', path: '/profile' },
  { name: '알림', path: '/notifications' },
  { name: '설정 (권한)', path: '/settings?tab=permissions' },
  { name: '설정 (알림 설정)', path: '/settings?tab=notifications' },
  { name: '설정 (화면·데이터)', path: '/settings?tab=general' },
  { name: '설정 (디자인)', path: '/settings?tab=design' },
  { name: '설정 (계정·보안)', path: '/settings?tab=security' },
  { name: '설정 (도움말)', path: '/settings?tab=help' },
  { name: '로그인', path: '/auth' },
  { name: '없는 화면(404)', path: '/no-such-page' },
];

const STATES = [
  { key: '빈 여행장', count: 0 as const },
  { key: '데모 데이터', count: 4 as const },
];

test.describe('axe 전체 훑기: 화면 × 상태 × 라이트/다크', () => {
  for (const screen of SCREENS) {
    for (const state of STATES) {
      for (const scheme of SCHEMES) {
        test(`${screen.name} · ${state.key} · ${scheme}`, async ({ page, allowConsole }) => {
          test.fail(`${screen.name}|${state.key}` in KNOWN, KNOWN[`${screen.name}|${state.key}`] ?? '');
          allowConsole(/Failed to load resource|ERR_/);
          await prepare(page, scheme, state.count);
          await visit(page, screen.path, scheme);
          if (screen.setup) {
            await screen.setup(page);
            await settle(page);
          }
          await scan(page, { route: screen.name, state: state.key, scheme });
        });
      }
    }
  }
});

// ───────────── 오류 상태 ─────────────
test.describe('axe 전체 훑기: 오류 상태', () => {
  const MAPS: Screen[] = [
    { name: '계획 지도', path: '/plan?trip=demo-paris&tab=places' },
    { name: '다이어리 지도', path: '/diary?trip=demo-kyoto', setup: clickTab(/^지도/) },
  ];
  for (const screen of MAPS) {
    for (const scheme of SCHEMES) {
      test(`${screen.name} · 지도 타일 차단 · ${scheme}`, async ({ page, allowConsole }) => {
        test.fail(`${screen.name}|지도 타일 차단` in KNOWN, KNOWN[`${screen.name}|지도 타일 차단`] ?? '');
        allowConsole(/Failed to load resource|ERR_/);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await openWith(page, 4, '/');
        await page.unroute(/tile\.openstreetmap\.org/).catch(() => undefined);
        await stubTiles(page, 'blocked');
        await visit(page, screen.path, scheme);
        if (screen.setup) await screen.setup(page);
        // 타일이 두 번 이상 실패하면 벡터 지도로 바꾸고 안내(role=status)를 보여줘요.
        await expect(page.getByRole('status').filter({ hasText: /지도/ }).first()).toBeVisible({ timeout: 15_000 });
        await settle(page);
        await scan(page, { route: screen.name, state: '지도 타일 차단', scheme });
      });
    }
  }

  for (const scheme of SCHEMES) {
    test(`프로필 · 저장 실패 토스트 · ${scheme}`, async ({ page, allowConsole }) => {
      test.fail('프로필|저장 실패' in KNOWN, KNOWN['프로필|저장 실패'] ?? '');
      allowConsole(/Failed to load resource|ERR_|StorageWriteFailed/);
      await prepare(page, scheme, 4);
      await visit(page, '/profile', scheme);
      await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (f: { saveFail: boolean }) => void } }).__ttotteona.setFaults({ saveFail: true }));
      // 새 디자인은 이름 칸이 "이름·사진 바꾸기" 버튼 뒤에 있어요
      const edit = page.getByRole('button', { name: '이름·사진 바꾸기' });
      if (await edit.count()) await edit.click();
      const name = page.getByRole('textbox', { name: '이름' });
      await name.fill('저장 실패 시험');
      await name.press('Enter');
      await expect(page.getByText(/저장하지 못했어요/).first()).toBeVisible();
      await scan(page, { route: '프로필', state: '저장 실패', scheme });
      await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (f: { saveFail: boolean }) => void } }).__ttotteona.setFaults({ saveFail: false }));
    });

    test(`다이어리 (하루 기록) · 저장 실패 토스트 · ${scheme}`, async ({ page, allowConsole }) => {
      test.fail('다이어리 (하루 기록)|저장 실패' in KNOWN, KNOWN['다이어리 (하루 기록)|저장 실패'] ?? '');
      allowConsole(/Failed to load resource|ERR_|StorageWriteFailed/);
      await prepare(page, scheme, 4);
      await visit(page, '/diary?trip=demo-kyoto', scheme);
      await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (f: { saveFail: boolean }) => void } }).__ttotteona.setFaults({ saveFail: true }));
      const note = page.getByRole('main').getByRole('textbox').first();
      await note.fill('저장이 실패하는 감상');
      await note.blur();
      await expect(page.getByText(/저장하지 못했어요/).first()).toBeVisible({ timeout: 10_000 });
      await scan(page, { route: '다이어리 (하루 기록)', state: '저장 실패', scheme });
      await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (f: { saveFail: boolean }) => void } }).__ttotteona.setFaults({ saveFail: false }));
    });
  }
});

// ───────────── 대화상자 ─────────────
interface DialogCase {
  name: string;
  path: string;
  count?: 0 | 4;
  /** 대화상자를 열어요 (열린 대화상자 Locator를 돌려줘요) */
  open: (page: Page) => Promise<Locator>;
}

async function dialogNamed(page: Page, name: string | RegExp): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** 다른 작성자가 올린 공유 일정을 하나 만들어 그 토큰을 돌려줘요 (신고 대화상자용). */
async function foreignSharedToken(page: Page): Promise<string> {
  await page.goto('/explore?tab=shared&share=demo-paris&debug=1');
  await debugReady(page);
  const publish = page.getByRole('dialog', { name: '이 내용을 공유할까요?' });
  await expect(publish).toBeVisible();
  await publish.getByRole('button', { name: /공유하기$/ }).click();
  await expect(page.getByRole('dialog', { name: '공유했어요' })).toBeVisible();
  return page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { shared: { token: string; author: { id: string; name: string } }[] }; putShared: (s: unknown) => Promise<unknown>; flush: () => Promise<unknown> } } }).__ttotteona;
    const mine = api.store.getState().shared[0];
    if (!mine) throw new Error('공유본이 없어요');
    await api.store.putShared({ ...mine, author: { id: 'someone-else', name: '다른 여행자' } });
    await api.store.flush();
    return mine.token;
  });
}

const DIALOGS: DialogCase[] = [
  {
    name: '방문 기록 남기기',
    path: '/diary?trip=demo-kyoto',
    open: async (page) => {
      await page.getByRole('button', { name: '방문 기록', exact: true }).first().click();
      return dialogNamed(page, /방문 기록/);
    },
  },
  {
    name: '사진 가져오기 안내',
    path: '/diary?trip=demo-kyoto',
    open: async (page) => {
      await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
      return dialogNamed(page, '여행 사진을 골라 볼까요?');
    },
  },
  {
    name: '사진 가져오기',
    path: '/diary?trip=demo-kyoto',
    open: async (page) => {
      const files = await page.evaluate(async () => {
        const api = (window as unknown as { __ttotteona: { testPhotos: (o: { startDate: string }) => Promise<File[]>; store: { getTrip: (id: string) => { startDate: string } | undefined } } }).__ttotteona;
        const all = await api.testPhotos({ startDate: api.store.getTrip('demo-kyoto')?.startDate ?? '2026-10-22' });
        return Promise.all(all.slice(0, 3).map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
      });
      await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
      // 새 브라우저라 사진 권한이 아직 없어요 → 안내가 꼭 떠요. 안내의 '사진 고르기'와 파일 선택 창을 함께 기다려요
      const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
      await expect(consent).toBeVisible();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), consent.getByRole('button', { name: '사진 고르기' }).click()]);
      await chooser.setFiles(files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })));
      const dialog = await dialogNamed(page, '사진 가져오기');
      await expect(dialog.getByRole('button', { name: /장 적용/ })).toBeVisible({ timeout: 20_000 });
      return dialog;
    },
  },
  {
    name: '공유 (여행 고르기)',
    path: '/explore?tab=shared',
    open: async (page) => {
      await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
      return dialogNamed(page, /공유/);
    },
  },
  {
    name: '공유 (미리보기)',
    path: '/explore?tab=shared&share=demo-paris',
    open: async (page) => dialogNamed(page, '이 내용을 공유할까요?'),
  },
  {
    name: '공유 (완료)',
    path: '/explore?tab=shared&share=demo-paris',
    open: async (page) => {
      const preview = await dialogNamed(page, '이 내용을 공유할까요?');
      await preview.getByRole('button', { name: /공유하기$/ }).click();
      return dialogNamed(page, '공유했어요');
    },
  },
  {
    name: '내 여행으로 복사',
    path: '/shared/sample-kyoto',
    open: async (page) => {
      await page.getByRole('button', { name: '내 여행으로 복사' }).click();
      return dialogNamed(page, '내 여행으로 복사');
    },
  },
  {
    name: '신고',
    path: '/',
    open: async (page) => {
      const token = await foreignSharedToken(page);
      await page.goto(`/shared/${token}?debug=1`);
      await debugReady(page);
      await page.getByRole('button', { name: '신고' }).click();
      return dialogNamed(page, '이 일정을 신고할까요?');
    },
  },
  {
    name: '초기화 확인',
    path: '/settings?tab=general',
    open: async (page) => {
      await page.getByRole('button', { name: '빈 여행장으로 초기화' }).click();
      return dialogNamed(page, '빈 여행장으로 초기화할까요?');
    },
  },
  {
    name: '추천 일정 미리보기',
    path: '/plan?trip=demo-paris',
    open: async (page) => {
      await page.getByRole('button', { name: /추천/ }).first().click();
      return dialogNamed(page, /추천/);
    },
  },
];

test.describe('axe 전체 훑기: 대화상자 열린 상태', () => {
  for (const dialog of DIALOGS) {
    for (const scheme of SCHEMES) {
      test(`${dialog.name} · ${scheme}`, async ({ page, allowConsole }) => {
        test.fail(`대화상자: ${dialog.name}|열림` in KNOWN, KNOWN[`대화상자: ${dialog.name}|열림`] ?? '');
        test.setTimeout(60_000);
        allowConsole(/Failed to load resource|ERR_/);
        await prepare(page, scheme, dialog.count ?? 4);
        await visit(page, dialog.path, scheme);
        const opened = await dialog.open(page);
        await expect(opened).toBeVisible();
        await settleLayout(page);
        await scan(page, { route: `대화상자: ${dialog.name}`, state: '열림', scheme });
      });
    }
  }
});

// ───────────── 포커스 링 대비 (WCAG 2.4.13 방식) ─────────────
// 포커스 표시는 안쪽 흰색(라이트)·어두운색(다크) 2px + 바깥쪽 4px 고리(box-shadow) 두 겹이에요.
// 두 겹이 서로 3:1 이상이면 어떤 배경(밝은 유리·어두운 사진) 위에서도 둘 중 하나는 배경과 구별돼요.
// 그래서 (1) 고리 두 겹의 서로 대비, (2) 고리 겹 각각과 "고리 바로 바깥 배경 픽셀"의 대비 중 큰 쪽이 3:1 이상인지 봐요.

function luminance([r, g, b]: number[]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
}
function ratio(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

interface RingSample {
  label: string;
  rect: { x: number; y: number; w: number; h: number };
  inner: number[];
  outer: number[];
  innerSpread: number;
  outerSpread: number;
  shadow: string;
  outline: string;
}

/** 요소에 포커스를 줘서 box-shadow 고리의 두 색·두께와 요소 사각형을 읽어요. */
async function ringOf(target: Locator, label: string): Promise<RingSample | null> {
  await target.scrollIntoViewIfNeeded();
  // (포커스는 호출한 쪽이 Shift+Tab → Tab으로 줘서 :focus-visible이 켜져 있어요)
  return target.evaluate((el, name) => {
    if (!el.matches(':focus-visible')) return null;
    // 입력창은 바깥 틀(:has(:focus-visible))이 고리를 그리기도 해서, 고리를 가진 가장 가까운 요소를 잡아요
    let host: Element = el;
    for (let cur: Element | null = el, depth = 0; cur && depth < 4; cur = cur.parentElement, depth += 1) {
      if (getComputedStyle(cur).boxShadow !== 'none' && cur.matches(':focus-visible, :has(:focus-visible)')) {
        host = cur;
        break;
      }
    }
    const style = getComputedStyle(host);
    const shadow = style.boxShadow;
    const colors = shadow.match(/rgba?\([^)]+\)/g) ?? [];
    const parse = (c: string | undefined) => (c ? (c.match(/[\d.]+/g) ?? []).map(Number) : [0, 0, 0]);
    // computed box-shadow는 "색 x y blur spread, 색 x y blur spread" 순서예요.
    const parts = shadow.split(/,(?![^(]*\))/).map((part) => part.trim());
    const spread = (part: string | undefined) => {
      const nums = (part ?? '').replace(/rgba?\([^)]+\)/, '').trim().split(/\s+/).map(parseFloat);
      return nums[3] ?? 0;
    };
    const r = host.getBoundingClientRect();
    return {
      label: name,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      inner: parse(colors[0]),
      outer: parse(colors[1] ?? colors[0]),
      innerSpread: spread(parts[0]),
      outerSpread: spread(parts[1] ?? parts[0]),
      shadow,
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
    };
  }, label);
}

/** 고리 바깥 가장자리 바로 밖 배경 색을 (고리를 지운 스크린샷으로) 읽어요. */
async function backdropAround(page: Page, sample: RingSample): Promise<number[][]> {
  const style = await page.addStyleTag({ content: '*:focus-visible{box-shadow:none!important;outline:none!important}' });
  const pad = Math.ceil(sample.outerSpread) + 2;
  const { x, y, w, h } = sample.rect;
  const points = [
    [x + w / 2, y - pad],
    [x + w / 2, y + h + pad],
    [x - pad, y + h / 2],
    [x + w + pad, y + h / 2],
  ].filter(([px, py]) => (px ?? -1) >= 0 && (py ?? -1) >= 0 && (px ?? 0) < (page.viewportSize()?.width ?? 0) && (py ?? 0) < (page.viewportSize()?.height ?? 0));
  const out: number[][] = [];
  const shot = await page.screenshot({ type: 'png' });
  const pixels = await page.evaluate(
    async ({ b64, pts, scale }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) return [];
      g.drawImage(bitmap, 0, 0);
      return pts.map(([px, py]) => Array.from(g.getImageData(Math.round((px ?? 0) * scale), Math.round((py ?? 0) * scale), 1, 1).data.slice(0, 3)));
    },
    { b64: shot.toString('base64'), pts: points, scale: await page.evaluate(() => window.devicePixelRatio) },
  );
  await style.evaluate((node) => (node as Element).remove());
  out.push(...pixels);
  return out;
}

interface FocusTarget {
  area: string;
  path: string;
  find: (page: Page) => Locator;
  prepare?: (page: Page) => Promise<void>;
}

const FOCUS_TARGETS: FocusTarget[] = [
  { area: '셸 · 상단 메뉴 링크', path: '/', find: (p) => p.getByRole('link', { name: '내 여행', exact: true }).first() },
  { area: '셸 · 본문으로 건너뛰기', path: '/', find: (p) => p.getByRole('link', { name: '본문으로 건너뛰기' }) },
  { area: '카드 · 홈 달력 카드 다가오는 여행', path: '/', find: (p) => p.getByRole('list', { name: '다가오는 여행' }).getByRole('link').first(),
    prepare: showCalendar,
  },
  { area: '카드 · 홈 지역 둘러보기 다음 버튼', path: '/', find: (p) => p.getByRole('button', { name: '다음 장소' }) },
  { area: '카드 · 홈 지역 둘러보기 카드 줄', path: '/', find: (p) => p.getByRole('list', { name: /의 명소와 축제$/ }) },
  { area: '카드 · 내 여행 분류 전환', path: '/trips', find: (p) => p.getByRole('tab', { name: /^전체/ }) },
  { area: '카드 · 입력창', path: '/trips', find: (p) => p.getByLabel('내 여행 검색') },
  { area: '카드 · 계획 일정 버튼', path: '/plan?trip=demo-paris', find: (p) => p.getByRole('tab', { name: /날짜별 일정/ }) },
  { area: '사진 위 · 홈 지역 둘러보기 공식 사이트', path: '/', find: (p) => p.getByRole('link', { name: /공식 사이트 \(새 창\)$/ }).first() },
  { area: '사진 위 · 다이어리 표지 더 보기 버튼', path: '/diary', find: (p) => p.getByRole('button', { name: /더 보기$/ }).first() },
];

for (const scheme of SCHEMES) {
  for (const target of FOCUS_TARGETS) {
    test(`포커스 링 대비 3:1 · ${target.area} · ${scheme}`, async ({ page, allowConsole }) => {
      allowConsole(/Failed to load resource|ERR_/);
      await prepare(page, scheme, 4);
      await visit(page, target.path, scheme);
      await target.prepare?.(page);
      const element = target.find(page);
      await expect(element).toBeVisible();
      // 키보드로 포커스를 줘야 :focus-visible이 켜져요 (Tab으로 가기 전 body에서 시작)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await element.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const sample = await ringOf(element, target.area);
      expect(sample, `${target.area}: Tab으로 포커스를 줬을 때 :focus-visible이 켜져야 해요`).not.toBeNull();
      if (!sample) return;
      expect(sample.shadow, `${target.area}: 포커스 표시(box-shadow)가 있어야 해요`).not.toBe('none');
      expect(sample.innerSpread + sample.outerSpread, '포커스 고리 두께 합이 2px 이상이어야 해요').toBeGreaterThanOrEqual(2);
      // (1) 두 겹 서로의 대비
      const between = ratio(sample.inner, sample.outer);
      expect(between, `${target.area}: 고리 두 겹 사이 대비 ${between.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      // (2) 고리와 바로 바깥 배경의 대비 — 안팎 두 겹 중 더 잘 보이는 쪽이 3:1 이상이어야 해요
      const around = await backdropAround(page, sample);
      expect(around.length, '배경 색을 읽을 곳이 있어야 해요').toBeGreaterThan(0);
      const worst = Math.min(...around.map((bg) => Math.max(ratio(sample.inner, bg), ratio(sample.outer, bg))));
      expect(worst, `${target.area}: 고리와 가장 가까운 배경의 대비 ${worst.toFixed(2)}:1 (고리 ${sample.shadow})`).toBeGreaterThanOrEqual(3);
    });
  }
}
