import type { BrowserContext, Page } from '@playwright/test';
import { SiteServer, buildSite } from './offline-server';
import { debugReady, expect, seed, test } from './fixtures';

/**
 * 인터넷 없이 열기 (docs/design/offline.md OFF-1~12). 서비스 워커를 실제로 켜고, 이 spec만의 서버로 봐요:
 * 배포 두 벌(A·B)과 끄는 배포(OFF)를 만들어 바꿔 끼우고, 서버를 멈추거나 내려요.
 */
test.use({ serviceWorkers: 'allow' });
test.describe.configure({ mode: 'default', timeout: 60_000 });

let site: SiteServer;
let builds: { a: string; b: string; off: string };

// eslint-disable-next-line no-empty-pattern
test.beforeAll(async ({}, info) => {
  const dir = (name: string) => `.e2e/offline-${info.project.name}-${info.workerIndex}-${name}`;
  const [a, b, off] = await Promise.all([buildSite(dir('a')), buildSite(dir('b'), { VITE_FLIGHT_ENDPOINT: '/api/flight?build=b' }), buildSite(dir('off'), { VITE_OFFLINE_WORKER: 'off' })]);
  builds = { a, b, off };
});

test.beforeEach(async ({ allowConsole }) => {
  site = new SiteServer(builds.a);
  await site.start();
  // 끊긴 상태의 네트워크 실패 기록 (앱 오류가 아니에요)
  allowConsole(/net::ERR_(INTERNET_DISCONNECTED|CONNECTION_REFUSED|FAILED|CONNECTION_RESET|EMPTY_RESPONSE|NETWORK_CHANGED|TIMED_OUT)/);
});

test.afterEach(async () => {
  await site.stop();
});

const registrations = (page: Page) => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
const cacheNames = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('tripdiary-offline-')));

/** 워커가 켜지고 화면 틀이 담길 때까지 */
async function offlineReady(page: Page, entry = site.entry()): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (file) => {
          const active = (await navigator.serviceWorker.getRegistration('/'))?.active;
          const shell = await caches.match('/index.html');
          return !!active && active.state === 'activated' && !!shell && !!(await caches.match(file));
        }, entry),
      { timeout: 20_000 },
    )
    .toBe(true);
}

/** 워커를 켤 때가 지났는지: 첫 화면 사진을 다 칠했고(배경 data-ready), 그 뒤 브라우저가 한가해졌어요 */
async function settled(page: Page): Promise<void> {
  await expect(page.locator('[data-bg][data-ready="1"]')).toBeAttached();
  await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => requestIdleCallback(() => resolve()))));
}

async function goOffline(context: BrowserContext): Promise<void> {
  await site.stop();
  await context.setOffline(true);
}

type Api = { store: { getState: () => { trips: TripLike[] }; updateTrip: (id: string, change: (trip: TripLike) => TripLike) => void } };
interface TripLike {
  id: string;
  name: string;
  isSample?: boolean;
  places: { id: string; address?: string }[];
  schedule: { placeId: string }[];
  expenses?: { title: string }[];
}

/** 여행을 넣고 한 번 연 상태 (인터넷 있음). 일정이 가장 많은 여행의 id와 첫 일정 장소의 주소를 돌려줘요. */
const ADDRESS = 'Jardin des Tuileries, 75001 Paris';
async function openOnce(page: Page): Promise<string> {
  await page.goto(`${site.origin}/?debug=1`);
  await seed(page, 4);
  const id = await page.evaluate((address) => {
    const { store } = (window as unknown as { __ttotteona: Api }).__ttotteona;
    const trip = store
      .getState()
      .trips.filter((item) => !item.isSample)
      .sort((x, y) => y.schedule.length - x.schedule.length)[0];
    if (!trip) throw new Error('no trip');
    store.updateTrip(trip.id, (current) => ({ ...current, places: current.places.map((place) => ({ ...place, address })) }));
    return trip.id;
  }, ADDRESS);
  await offlineReady(page);
  return id;
}

test('OFF-1·2·7: 한 번 연 뒤에는 새 탭이 인터넷 없이도 열리고, 일정·주소·경비를 보고 적을 수 있어요', async ({ page, context }) => {
  const tripId = await openOnce(page);
  await expect(page.getByText('인터넷 없이도 볼 수 있어요.', { exact: false })).toBeVisible();
  await expect(page.getByText('저장된 일정이에요.', { exact: false })).toHaveCount(0);
  await goOffline(context);

  const tab = await context.newPage();
  await tab.goto(`${site.origin}/plan?trip=${tripId}`);
  await expect(tab.getByText('저장된 일정이에요. 고친 내용은 이 기기에 저장돼요.')).toBeVisible();
  // 화면 이동부터 첫 화면까지 (테스트 기계가 바빠도 넉넉한 한도)
  expect(await tab.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0)).toBeLessThan(2_000);

  // 일정 팝업: 지도 자리에 순서 목록, 주소와 복사
  await tab.locator('main button[aria-haspopup="dialog"]:visible').filter({ hasText: /\d{2}:\d{2}/ }).first().click();
  const dialog = tab.getByRole('dialog');
  await expect(dialog.getByRole('list', { name: /동선 지도/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '지도 보기' })).toBeVisible();
  await expect(dialog.getByText(ADDRESS)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '주소 복사' })).toBeVisible();
  await dialog.getByRole('button', { name: '닫기' }).click();

  // 경비 적기: 손님에게는 동기화를 말하지 않아요
  await tab.getByRole('tab', { name: /여행 경비/ }).click();
  await tab.getByRole('button', { name: /첫 경비 적기|경비 추가/ }).first().click();
  await tab.getByLabel('금액').fill('1850');
  await tab.getByRole('dialog').getByRole('button', { name: '저장' }).click();
  await expect(tab.getByText('이 기기에 저장했어요.', { exact: true })).toBeVisible();
  await expect(tab.getByText('동기화', { exact: false })).toHaveCount(0);
  // 준비 알림은 처음 한 번뿐이에요
  await expect(tab.getByText('인터넷 없이도 볼 수 있어요.', { exact: false })).toHaveCount(0);

  await tab.reload();
  await tab.getByRole('tab', { name: /여행 경비/ }).click();
  await expect(tab.locator('main')).toContainText('1,850');
  for (const path of ['/', '/trips', `/diary?trip=${tripId}`, '/stats', '/settings', '/calendar', '/explore']) {
    await tab.goto(`${site.origin}${path}`);
    await expect(tab.getByText('오프라인', { exact: true }).first(), path).toBeVisible();
    await expect(tab.locator('main h1, main h2').first(), path).toBeVisible();
    await expect(tab.getByText('화면을 불러오지 못했어요', { exact: false }), path).toHaveCount(0);
  }

  // 다시 연결되면 안내가 사라져요
  await site.start();
  await context.setOffline(false);
  await expect(tab.getByText('저장된 일정이에요.', { exact: false })).toHaveCount(0);
});

test('OFF-3: 연결은 됐는데 답이 없거나 서버가 고장 나면 저장된 화면을 열어요', async ({ page, context, allowConsole }) => {
  allowConsole(/status of 503/);
  const tripId = await openOnce(page);
  site.mode = 'hang';
  const slow = await context.newPage();
  const started = Date.now();
  await slow.goto(`${site.origin}/plan?trip=${tripId}`);
  await expect(slow.locator('main h1, main h2').first()).toBeVisible();
  const took = Date.now() - started;
  expect(took).toBeGreaterThan(2_500);
  expect(took).toBeLessThan(8_000);
  site.mode = 'error';
  const broken = await context.newPage();
  await broken.goto(`${site.origin}/plan?trip=${tripId}`);
  await expect(broken.locator('main h1, main h2').first()).toBeVisible();
});

test('OFF-4: 새 배포는 연결된 첫 새로고침에 바로 보이고, 열려 있던 옛 탭도 화면을 옮길 수 있어요', async ({ page, context }) => {
  await openOnce(page);
  const oldEntry = site.entry();
  site.swap(builds.b);
  const newEntry = site.entry();
  expect(newEntry).not.toBe(oldEntry);

  const tab = await context.newPage();
  await tab.goto(`${site.origin}/`);
  const entryOf = (target: Page) => target.evaluate(() => new URL(document.querySelector<HTMLScriptElement>('script[type="module"]')?.src ?? '', location.href).pathname);
  expect(await entryOf(tab)).toBe(newEntry);
  await offlineReady(tab, newEntry);
  await expect.poll(async () => (await cacheNames(tab)).filter((name) => name.includes('-build-')).length).toBe(2);

  // 옛 탭: 서버에는 이제 없는 옛 코드 파일도 바로 앞 묶음에서 읽어요
  expect(await entryOf(page)).toBe(oldEntry);
  for (const name of ['내 여행', '다이어리', '탐색', '통계']) {
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name }).click();
    await expect(page.locator('main h1, main h2').first(), name).toBeVisible();
  }
  expect(await entryOf(page)).toBe(oldEntry);

  // 끊긴 뒤 새로 열면 새 배포 한 벌이에요
  await goOffline(context);
  const later = await context.newPage();
  await later.goto(`${site.origin}/trips`);
  await expect(later.locator('main h1, main h2').first()).toBeVisible();
  expect(await entryOf(later)).toBe(newEntry);
});

test('OFF-5: 담는 것은 화면 틀 한 장과 우리 정적 파일뿐이고, 로그인·초대·서버 주소는 건드리지 않아요', async ({ page, context, allowConsole }) => {
  allowConsole(/status of 404/);
  const tripId = await openOnce(page);
  for (const path of [`/plan?trip=${tripId}`, '/shared/secret-token-1234', '/explore?q=%EB%B9%84%EB%B0%80', '/settings?code=secret-code']) {
    await page.goto(`${site.origin}${path}`);
    await expect(page.locator('#root > *').first()).toBeAttached();
  }
  await page.evaluate(() => fetch('/api/flight?no=KE1').catch(() => undefined));
  const urls = await page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) out.push(...(await (await caches.open(name)).keys()).map((request) => request.url));
    return out;
  });
  const outside = urls.filter((url) => !url.startsWith(`${site.origin}/`) || !/^\/(index\.html$|assets\/|fonts\/|geo\/|img\/|bg\/|favicon\.svg$)/.test(new URL(url).pathname));
  expect(outside).toEqual([]);
  expect(urls.filter((url) => url.endsWith('/index.html'))).toHaveLength(1);
  expect(urls.join('\n')).not.toMatch(/secret|code=|trip=|\/ocr\/|blob:/);

  await goOffline(context);
  for (const path of ['/auth?code=abc', '/join/some-token', '/settings?code=abc']) {
    const tab = await context.newPage();
    await expect(tab.goto(`${site.origin}${path}`), path).rejects.toThrow(/ERR_/);
    await tab.close();
  }
});

test('OFF-8: 설정에서 끄면 워커와 담은 것만 사라지고 여행 기록은 그대로예요', async ({ page }) => {
  const tripId = await openOnce(page);
  await page.goto(`${site.origin}/settings?tab=design&debug=1`);
  await page.getByRole('switch', { name: '인터넷 없이 열기' }).click();
  await expect.poll(() => registrations(page)).toBe(0);
  await expect.poll(() => cacheNames(page)).toEqual([]);
  await page.goto(`${site.origin}/plan?trip=${tripId}&debug=1`);
  await debugReady(page);
  await expect(page.locator('main')).toContainText(/\d{2}:\d{2}/);
  expect(await registrations(page)).toBe(0);
  expect(await cacheNames(page)).toEqual([]);
});

test('OFF-9: 옛 디자인(?ui=classic)에서는 새로 켜지 않아요', async ({ page, context }) => {
  await page.goto(`${site.origin}/?ui=classic&debug=1`);
  await seed(page, 1);
  await settled(page);
  expect(await registrations(page)).toBe(0);
  await context.setOffline(true);
  await expect(page.getByText('저장된 일정이에요.', { exact: false })).toHaveCount(0);
});

test('OFF-10: 앱 안(WebView)에서는 켜지 않아요', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = { postMessage: () => undefined };
  });
  await page.goto(`${site.origin}/?debug=1`);
  await seed(page, 1);
  await settled(page);
  expect(await registrations(page)).toBe(0);
  expect(await cacheNames(page)).toEqual([]);
});

test('OFF-12: 첫 화면을 그린 뒤에 담고, 새로 받는 양은 3MB 안쪽이에요', async ({ page }) => {
  await page.goto(`${site.origin}/?debug=1`);
  await seed(page, 1);
  await offlineReady(page);
  const first = await page.evaluate(() => {
    const paint = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    return paint;
  });
  expect(first).toBeGreaterThan(0);
  const order = site.requests.map((request) => request.split(' ')[1] ?? '');
  // 워커 파일은 앱 코드와 첫 화면 파일을 받은 뒤에 청해요
  expect(order.indexOf('/sw.js')).toBeGreaterThan(order.indexOf(site.entry()));
  const files = await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.includes('-build-')) ?? '';
    const cache = await caches.open(name);
    let bytes = 0;
    for (const request of await cache.keys()) {
      const body = await (await cache.match(request))?.arrayBuffer();
      if (!body) continue;
      const zipped = new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip')));
      bytes += (await zipped.arrayBuffer()).byteLength;
    }
    return bytes;
  });
  expect(files).toBeGreaterThan(500_000);
  expect(files).toBeLessThan(3_000_000);
});

test('끄는 배포(VITE_OFFLINE_WORKER=off): 켜져 있던 기기에서도 워커와 담은 것이 사라져요', async ({ page }) => {
  await openOnce(page);
  site.swap(builds.off);
  await page.goto(`${site.origin}/?debug=1`);
  await debugReady(page);
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))?.update().catch(() => undefined));
  await expect.poll(() => registrations(page), { timeout: 15_000 }).toBe(0);
  await expect.poll(() => cacheNames(page)).toEqual([]);
  await page.reload();
  await debugReady(page);
  expect(await registrations(page)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.length)).toBeGreaterThan(3);
});
