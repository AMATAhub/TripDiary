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
const KNOWN_WARNINGS: RegExp[] = [/was preloaded using link preload but not used within a few seconds/];

interface Fixtures {
  allowedConsole: RegExp[];
  allowConsole: (pattern: RegExp) => void;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  allowedConsole: async ({}, provide) => {
    await provide([]);
  },
  allowConsole: async ({ allowedConsole }, provide) => {
    await provide((pattern) => allowedConsole.push(pattern));
  },
  page: async ({ page, context, allowedConsole }, provide) => {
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

/** 빈 여행장 → 데모 n개 (0이면 빈 상태 그대로) */
export async function openWith(page: Page, count: 0 | 1 | 4 | 50, path = '/'): Promise<void> {
  await openDebug(page, path);
  await reset(page);
  if (count !== 0) await seed(page, count);
}
