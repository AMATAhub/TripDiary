import { test as base, expect, type Page } from '@playwright/test';

/**
 * 모든 E2E가 쓰는 test.
 * - 콘솔 error/warning, pageerror, 처리 안 된 Promise 거부가 하나라도 있으면 실패해요.
 * - 일부러 오류를 일으키는 테스트는 `allowConsole(/패턴/)`으로 해당 메시지만 허용해요.
 */
/**
 * 알려진 결함으로 따로 기록한 경고. shell.spec.ts의 "모바일 배경 preload" 테스트(test.fail)가 이 결함을 문서화해요.
 * (index.html이 모바일(390px, DPR 2)에서 sea-1280.webp를 preload하는데 셸은 sea-768.webp를 써서 3초 뒤 경고가 떠요.)
 */
const KNOWN_WARNINGS: RegExp[] = [
  // playwright.config.ts가 서비스 워커를 막아 둬서(serviceWorkers: 'block') 앱이 켜려고 할 때마다 Playwright가 남기는 말이에요
  /Service Worker registration blocked by Playwright/,
];

/** 어느 테스트에서 나와도 괜찮은 콘솔 줄인지. 자기 감시를 따로 두는 spec(새로 연 브라우저 등)도 이걸로 걸러요 */
export const isKnownWarning = (text: string): boolean => KNOWN_WARNINGS.some((pattern) => pattern.test(text));

/** 투명한 1×1 PNG (지도 타일 대신) */
export const BLANK_TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

interface Fixtures {
  allowedConsole: RegExp[];
  allowConsole: (pattern: RegExp) => void;
  /** E2E_FAKE_TIME 스위치를 이 테스트에서 끌 때 `test.use({ fakeTime: '' })`. 실제 로드 시간(performance.now)을 재는 테스트용이에요. */
  fakeTime: string;
  /**
   * 첫 방문 튜토리얼을 띄울지. 기본(false)은 이 기기에서 이미 본 것처럼 'ttotteona:tutorial-done'=1을 처음 한 번 넣어 둬요
   * (홈의 대화상자가 다른 점검을 가리지 않게). 튜토리얼 자체를 보는 spec은 `test.use({ tutorial: true })`.
   */
  tutorial: boolean;
  /**
   * 화면 조각(src/parts)을 이 테스트에서 고정해요. 예: `test.use({ parts: { 'home.calendar': 'classic' } })`.
   * 옛 디자인 전용 동작(기간 타임라인 등)을 보는 spec이 써요. 비어 있으면 앱 기본(새 디자인)이에요.
   */
  parts: Record<string, 'classic' | 'tripi'>;
  /** 새 UI 기능(src/parts FEATURE_FLAGS)을 이 테스트에서 켜거나 꺼요. 예: `test.use({ flags: { 'plan.addFab': false } })` */
  flags: Record<string, boolean>;
}

export const test = base.extend<Fixtures>({
  fakeTime: [process.env.E2E_FAKE_TIME ?? '', { option: true }],
  tutorial: [false, { option: true }],
  parts: [{}, { option: true }],
  flags: [{}, { option: true }],
  // eslint-disable-next-line no-empty-pattern
  allowedConsole: async ({}, provide) => {
    await provide([]);
  },
  allowConsole: async ({ allowedConsole }, provide) => {
    await provide((pattern) => allowedConsole.push(pattern));
  },
  page: async ({ page, context, allowedConsole, fakeTime, tutorial, parts, flags }, provide) => {
    if (Object.keys(parts).length + Object.keys(flags).length > 0) {
      // 이동할 때마다 넣어요(테스트가 저장소를 비워도 고정이 유지돼요)
      await context.addInitScript((choice) => {
        try {
          localStorage.setItem('tripi:parts', JSON.stringify(choice));
        } catch {
          /* 저장소를 막은 테스트는 기본 디자인 그대로예요 */
        }
      }, { skins: parts, flags });
    }
    if (!tutorial) {
      // 처음 한 번만 넣어요. 테스트가 저장소를 비우면(localStorage.clear) 다음 이동 때 다시 넣어요.
      await context.addInitScript(() => {
        try {
          if (localStorage.getItem('e2e:tutorial-seeded')) return;
          localStorage.setItem('e2e:tutorial-seeded', '1');
          localStorage.setItem('ttotteona:tutorial-done', '1');
        } catch {
          /* 저장소를 막은 테스트(background.spec 등)는 튜토리얼도 뜨지 않아요 */
        }
      });
    }
    // 지도 타일 서버(OpenStreetMap)는 부르지 않아요: 막힌 환경에서 콘솔 오류로 떨어지지 않게, 그리고 남의 서버에 테스트 요청을 보내지 않게 1×1 그림으로 답해요.
    // 타일 실패를 보는 테스트는 page.route로 덮어써요(page.route가 먼저예요).
    await context.route(/^https:\/\/([a-c]\.)?tile\.openstreetmap\.org\//, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_TILE }));
    const problems: string[] = [];
    const allowed = (text: string) => [...KNOWN_WARNINGS, ...allowedConsole].some((pattern) => pattern.test(text));
    // 새 탭(context.newPage)도 같은 감시를 받아요.
    const watch = (target: Page) => {
      target.on('console', (message) => {
        const type = message.type();
        if (type !== 'error' && type !== 'warning') return;
        const text = `[console.${type}] ${message.text()} ${message.location().url}`;
        if (!allowed(text)) problems.push(text);
      });
      target.on('pageerror', (error) => {
        const text = `[pageerror] ${error.message}`;
        if (!allowed(text)) problems.push(text);
      });
    };
    watch(page);
    context.on('page', watch);
    // 위험한 시각(서울이 뉴욕보다 하루 앞선 때, 월말 등)에서 전체 suite를 돌려 보는 스위치. 예: E2E_FAKE_TIME=2026-11-15T16:00:00Z
    if (fakeTime) await page.clock.install({ time: new Date(fakeTime) });
    await context.addInitScript(() => {
      window.addEventListener('unhandledrejection', (event) => {
        console.error(`[unhandledrejection] ${String((event.reason as Error | undefined)?.message ?? event.reason)}`);
      });
    });
    await provide(page);
    expect(problems, '콘솔 오류·경고·pageerror가 없어야 해요').toEqual([]);
  },
});

export { expect };

type Ttotteona = {
  store: {
    getState: () => { status: string; trips: { id: string }[] };
    importTrips: (trips: unknown[], photos: unknown[], options: { overwrite: boolean }) => Promise<unknown>;
    clearAll: () => Promise<void>;
    repository: { setMeta: (key: string, value: unknown) => Promise<void> };
  };
  demoTrips?: (count: 1 | 4 | 50) => unknown[];
};

/** 저장소가 준비되고 디버그 부품이 올라올 때까지 기다려요. 페이지는 `?debug=1`로 열려 있어야 해요. */
export async function debugReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const api = (window as unknown as { __ttotteona?: Ttotteona }).__ttotteona;
    return !!api && api.store.getState().status === 'ready' && typeof api.demoTrips === 'function';
  });
}

/** 데모 여행 n개(1·4·50)를 넣어요. 같은 id는 덮어써요. */
export async function seed(page: Page, count: 1 | 4 | 50 = 4): Promise<void> {
  await debugReady(page);
  await page.evaluate(async (n) => {
    const api = (window as unknown as { __ttotteona: Ttotteona }).__ttotteona;
    await api.store.importTrips(api.demoTrips?.(n) ?? [], [], { overwrite: true });
  }, count);
}

/** 빈 여행장으로. 새로고침해도 체험용 샘플이 다시 생기지 않게 첫 실행 표시도 남겨요. */
export async function reset(page: Page): Promise<void> {
  await debugReady(page);
  await page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: Ttotteona }).__ttotteona;
    await api.store.clearAll();
    await api.store.repository.setMeta('first-run-done', true);
  });
}

/** `?debug=1`로 열고 저장소가 준비될 때까지 기다려요. */
export async function openDebug(page: Page, path = '/'): Promise<void> {
  const url = path.includes('?') ? `${path}&debug=1` : `${path}?debug=1`;
  await page.goto(url);
  await debugReady(page);
}

/**
 * 홈 캘린더(기간 보기)에서 그 여행 칩을 찾아요. 데모 여행은 실제 오늘 기준이라, 좁은 화면(두 달 보기)에서는
 * 다가오는 달이 창 밖일 수 있어요 → "다음 기간"으로 최대 2번 넘겨 봐요. 찾은 칩 링크를 돌려줘요.
 */
export async function calendarTripChip(page: Page, name: RegExp): Promise<ReturnType<Page['locator']>> {
  const calendar = page.locator('section[aria-labelledby="home-calendar"]');
  const chip = calendar.getByRole('link', { name });
  for (let step = 0; step < 2; step += 1) {
    if (await chip.count()) break;
    const next = calendar.getByRole('button', { name: '다음 기간' });
    if (!(await next.count())) break;
    await next.click();
  }
  return chip;
}

/** 빈 여행장 → 데모 n개 (0이면 빈 상태 그대로) */
export async function openWith(page: Page, count: 0 | 1 | 4 | 50, path = '/'): Promise<void> {
  await openDebug(page, path);
  await reset(page);
  if (count !== 0) await seed(page, count);
}

/** 저장이 끝나길 기다려요(새로고침·내려받기 전에). 페이지는 `?debug=1`로 열려 있어야 해요. */
export async function flushStore(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __ttotteona: { store: { flush: () => Promise<void> } } }).__ttotteona.store.flush());
}

/** 달력에서 12월 20일 → 22일을 골라요. 모바일은 한 달씩 보여서 "다음 달"을 눌러 찾아가요. */
export async function pickDecemberRange(page: Page): Promise<void> {
  const start = page.getByRole('button', { name: /^20 [월화수목금토일]요일, 2026년 12월 20일/ });
  for (let i = 0; i < 3 && (await start.count()) === 0; i += 1) await page.getByRole('button', { name: '다음 달' }).click();
  await start.click();
  await page.getByRole('button', { name: /^22 [월화수목금토일]요일, 2026년 12월 22일/ }).click();
}

/** 화면이 두 프레임 그려질 때까지(rAF로 미뤄 둔 포커스·배치가 끝나도록). 시간이 아니라 프레임을 기다려요. */
export async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/**
 * 화면이 가만해질 때까지 기다려요: 네트워크 조용 + 서체 준비 + 즉시 불러오는 이미지 로드(lazy는 제외) + 끝나는 애니메이션 종료 + 두 프레임.
 * (대비·글자 크기를 재기 전, "페이지가 자리 잡을 때까지"를 시간이 아니라 상태로 기다려요.)
 */
export async function settleLayout(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(
    () =>
      document.fonts.status === 'loaded' &&
      Array.from(document.images).every((image) => image.complete || image.loading === 'lazy') &&
      // 스크롤에 묶인 애니메이션(예: 날짜 칩 줄 끝 흐림)은 시간이 지나도 끝나지 않아서 빼요. 시간으로 도는 애니메이션만 기다려요.
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== 'running' ||
            animation.effect?.getComputedTiming().iterations === Infinity ||
            !(animation.timeline instanceof DocumentTimeline),
        ),
  );
  await nextFrames(page);
}

/**
 * "경고·변화가 없어야 해요" 확인용: 페이지 load 이벤트로부터 ms가 지날 때까지 기다려요(페이지 시계 기준 조건).
 * 브라우저의 미사용 preload 경고는 load 약 3초 뒤에 나와서, 그 뒤까지 지켜본 다음에 콘솔을 확인해요.
 */
export async function waitPastLoad(page: Page, ms: number): Promise<void> {
  await page.waitForFunction((limit) => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return !!nav && nav.loadEventEnd > 0 && performance.now() - nav.loadEventEnd >= limit;
  }, ms);
}

/** 좁은 화면(767px 이하)에서는 홈 달력이 요약으로 접혀 있어요 → 여행 칩을 확인하기 전에 펼쳐요. 넓은 화면에서는 아무 일도 하지 않아요. */
export async function showCalendar(page: Page): Promise<void> {
  const section = page.locator('section[aria-labelledby="home-calendar"]');
  await expect(section).toBeVisible();
  if ((page.viewportSize()?.width ?? 1280) > 767) return;
  // 같은 화면에서 두 번 불러도 되게: 이미 펼쳐져 있으면 그대로 둬요
  const toggle = section.getByRole('button', { name: /^달력 (펼치기|접기)$/ });
  // 새 디자인(조각 home.calendar)은 늘 펼쳐져 있어서 버튼이 없어요(카드와 같은 그리기에서 나와요)
  if ((await toggle.count()) === 0) return;
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** 상단 바 프로필 버튼(계정 메뉴). 이름은 로그인 상태와 안 읽은 알림 수에 따라 달라요("계정 메뉴, 로그인 전, 안 읽은 알림 2개"). */
export function accountButton(page: Page) {
  return page.getByRole('banner').getByRole('button', { name: /^계정 메뉴/ });
}

/**
 * 계정 메뉴의 항목(알림 · 프로필 · 회원가입/로그아웃). 메뉴가 닫혀 있으면 프로필 버튼을 눌러 열어요.
 * 알림 종은 따로 있지 않고 이 메뉴 맨 위에 있어요(소유자 결정 2026-12-10). "알림" 항목 이름은 "알림 (안 읽음 N개)"일 수 있어요.
 */
export async function accountMenuItem(page: Page, name: string | RegExp) {
  const menu = page.getByRole('menu', { name: '계정' });
  if (!(await menu.isVisible())) await accountButton(page).click();
  return menu.getByRole('menuitem', { name });
}
