/**
 * 장애 주입 (PROMPT_FINAL "장애 주입"): 오프라인 · 지도 타일 지연/500/중단/무응답 · 느린 4G · ?debug=1의 저장 실패/용량 초과/지연/오프라인/타일 실패.
 *
 * 각 경우에 (1) 사용자에게 상태가 보이고 (2) 기록이 사라지지 않고(새로고침으로 확인) (3) 일부러 막은 네트워크 요청 외의
 * 콘솔 오류가 없어야 해요. 일부러 막은 요청의 메시지만 `allowConsole`로 정확히 허용해요.
 *
 * 확인하지 못한 것: 서비스 워커가 없어서 "처음부터 오프라인인 채로 주소 열기"는 브라우저가 페이지를 못 받아요(앱이 할 수 있는 일이 아님).
 * 그래서 오프라인은 "열어 둔 화면 + 오프라인 전환" 기준으로 확인해요.
 */
import type { Page } from '@playwright/test';
import { debugReady, expect, flushStore, openWith, settleLayout, test } from './fixtures';

// 1×1 투명 PNG (타일 대용)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const TILE_HOST = /^https:\/\/([abc]\.)?tile\.openstreetmap\.org\//;
const FAIL_MESSAGE = '지도를 불러오지 못했어요. 저장한 장소와 일정은 그대로예요.';

type TileMode = 'ok' | 'delay3s' | 'http500' | 'abort' | 'hang';

/** 지도 타일 요청을 모드대로 다뤄요. 실제 인터넷으로는 절대 나가지 않아요. */
async function routeTiles(page: Page, mode: TileMode): Promise<void> {
  await page.route(TILE_HOST, async (route) => {
    switch (mode) {
      case 'ok':
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      case 'delay3s':
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG }).catch(() => undefined);
      case 'http500':
        return route.fulfill({ status: 500, contentType: 'text/plain', body: 'boom' });
      case 'abort':
        return route.abort('failed');
      case 'hang':
        return new Promise<void>(() => undefined); // 응답 없음 (앱의 9초 제한 시간이 처리해요)
    }
  });
}

const mapRoot = (page: Page) => page.locator('[role="region"][aria-label*="지도"]').first();
const failNote = (page: Page) => mapRoot(page).getByRole('status').filter({ hasText: FAIL_MESSAGE });

async function openPlan(page: Page): Promise<void> {
  await openWith(page, 4, '/plan?trip=demo-paris&tab=places');
  await expect(mapRoot(page)).toBeVisible();
}

async function openDiaryMap(page: Page): Promise<void> {
  await openWith(page, 4, '/diary?trip=demo-kyoto');
  await page.getByRole('tab', { name: /^지도/ }).click();
}

/** 지도 카드에 회색 빈 판이 아니라 (타일이 그려졌거나) 벡터 지도 + 안내가 있어요. */
async function expectVectorFallback(page: Page): Promise<void> {
  await expect(failNote(page)).toBeVisible({ timeout: 15_000 });
  const svg = mapRoot(page).locator('svg[role="img"]');
  await expect(svg).toBeVisible();
  const box = await svg.boundingBox();
  expect(box?.width ?? 0, '벡터 지도가 실제 크기로 그려져요').toBeGreaterThan(150);
  expect(box?.height ?? 0).toBeGreaterThan(100);
  await expect(mapRoot(page).getByText('배경 지도 없이 위치만 표시')).toBeVisible();
  // 같은 장소가 목록으로도 있어요(키보드·낭독기)
  await expect(mapRoot(page).getByRole('button', { name: /^목록 \d+곳$/ })).toBeVisible();
  // Leaflet 판(회색 빈 판)은 더 이상 없어요
  await expect(mapRoot(page).locator('.leaflet-container')).toHaveCount(0);
}

async function placesAfterReload(page: Page, id: string): Promise<number> {
  await page.reload();
  await debugReady(page);
  return page.evaluate((tripId) => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; places: unknown[] }[] } } } }).__ttotteona;
    return api.store.getState().trips.find((trip) => trip.id === tripId)?.places.length ?? -1;
  }, id);
}

// ───────────────────────── 오프라인 ─────────────────────────

const OFFLINE_ROUTES = [
  { path: '/', heading: '홈', wait: (page: Page) => expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible() },
  { path: '/plan?trip=demo-paris&tab=places', heading: '여행 계획', wait: (page: Page) => expect(mapRoot(page)).toBeVisible() },
  { path: '/diary?trip=demo-kyoto', heading: '여행 다이어리', wait: (page: Page) => expect(page.getByRole('tab', { name: /^지도/ })).toBeVisible() },
  // 첫 화면은 이번 달 추천이라 달 숫자를 박아 두지 않아요 (새 디자인 explore.filters는 "N월에 가기 좋은 곳 TOP 10")
  { path: '/explore', heading: '탐색', wait: (page: Page) => expect(page.getByText(/^\d{1,2}월(에 가기 좋은 곳| 추천) TOP 10$/)).toBeVisible() },
  { path: '/stats', heading: '통계', wait: (page: Page) => expect(page.getByRole('heading', { name: /^다녀온 나라( 지도)?$/ })).toBeVisible() },
] as const;

test.describe('오프라인', () => {
  test.describe('"인터넷 없이 열기"를 끄면 예전 그대로예요', () => {
    test.use({ flags: { 'shell.offline': false } });
    test('지도 자리는 벡터 지도와 안내가 먼저고, 목록을 펴도 안내가 남아요. 맨 위 오프라인 줄은 없어요', async ({ page, context, allowConsole }) => {
      allowConsole(/ERR_INTERNET_DISCONNECTED http:\/\/localhost:\d+\/fonts\//);
      await routeTiles(page, 'ok');
      await openWith(page, 4, '/plan?trip=demo-paris&tab=places');
      await expect(mapRoot(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await context.setOffline(true);
      await expect(failNote(page)).toBeVisible();
      await expect(mapRoot(page).getByText('인터넷에 연결되면 다시 불러올게요.')).toBeVisible();
      await expect(mapRoot(page).locator('svg[role="img"]')).toBeVisible();
      await mapRoot(page).getByRole('button', { name: /^목록 \d+곳$/ }).click();
      await expect(failNote(page)).toBeVisible();
      await expect(page.getByText('저장된 일정이에요.', { exact: false })).toHaveCount(0);
    });
  });

  for (const route of OFFLINE_ROUTES) {
    test(`${route.path}: 열어 둔 화면이 오프라인으로 바뀌어도 그대로 쓰이고, 기록이 남아요`, async ({ page, context, allowConsole }) => {
      // 서체는 글자가 처음 쓰일 때 조각(unicode-range)별로 받아요. 오프라인 뒤에 필요해진 조각 요청이 막히는 것은 의도한 상황이고 앱은 기본 서체로 이어 가요.
      allowConsole(/ERR_INTERNET_DISCONNECTED http:\/\/localhost:\d+\/fonts\//);
      await routeTiles(page, 'ok');
      await openWith(page, 4, route.path);
      await route.wait(page);
      // 지도 조각(TileMap)·서체·세계지도 데이터가 다 온 뒤에 연결을 끊어요(그 뒤 새 요청만 실패하는 상황을 보려는 거예요)
      if (route.path.startsWith('/diary')) {
        await page.getByRole('tab', { name: /^지도/ }).click();
        await expect(mapRoot(page)).toBeVisible();
      }
      if (route.path === '/stats') await expect(page.getByRole('main').locator('svg path[d*="L"], svg path[d*="l"]').filter({ visible: true }).nth(40)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      const before = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string }[] } } } }).__ttotteona.store.getState().trips.map((trip) => trip.id).sort());
      expect(before).toHaveLength(5);

      await context.setOffline(true);
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);

      // 화면이 그대로 있고, 오류 화면으로 바뀌지 않았어요
      await expect(page.getByRole('main').getByText('이 화면을 불러오지 못했어요')).toHaveCount(0);
      await expect(page.getByRole('main')).toContainText(route.heading);

      // 지도가 있는 화면: 새 디자인은 순서 목록이 먼저고(shell.offline), "지도 보기"를 누르면 회색 빈 판 대신 벡터 지도와 "인터넷에 연결되면" 안내
      if (route.path.startsWith('/plan') || route.path.startsWith('/diary')) {
        await expect(mapRoot(page).getByRole('list').getByRole('button').first()).toBeVisible();
        await mapRoot(page).getByRole('button', { name: '지도 보기' }).click();
      }
      if (route.path.startsWith('/plan')) {
        await expect(failNote(page)).toBeVisible();
        await expect(mapRoot(page).getByText('인터넷에 연결되면 다시 불러올게요.')).toBeVisible();
        await expect(mapRoot(page).locator('svg[role="img"]')).toBeVisible();
      }
      if (route.path.startsWith('/diary')) {
        await expect(failNote(page)).toBeVisible();
        await expect(mapRoot(page).locator('svg[role="img"]')).toBeVisible();
      }

      // 오프라인에서도 기기 저장소에는 쓸 수 있어요
      const saved = await page.evaluate(async () => {
        const api = (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, fn: (trip: Record<string, unknown>) => Record<string, unknown>) => unknown; flush: () => Promise<void>; getState: () => { failedWrites: number } } } }).__ttotteona;
        api.store.updateTrip('demo-nice', (trip) => ({ ...trip, name: '오프라인에서 바꾼 이름' }));
        await api.store.flush();
        return api.store.getState().failedWrites;
      });
      expect(saved, '오프라인에서도 저장은 실패하지 않아요').toBe(0);

      // 다시 연결되면 지도가 돌아오고(타일 대체 표시가 사라짐), 새로고침해도 기록이 그대로예요
      await context.setOffline(false);
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
      if (route.path.startsWith('/plan') || route.path.startsWith('/diary')) await expect(failNote(page)).toHaveCount(0);
      await page.reload();
      await debugReady(page);
      const after = await page.evaluate(() => {
        const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; name: string }[] } } } }).__ttotteona;
        const trips = api.store.getState().trips;
        return { ids: trips.map((trip) => trip.id).sort(), nice: trips.find((trip) => trip.id === 'demo-nice')?.name };
      });
      expect(after.ids).toEqual(before);
      expect(after.nice).toBe('오프라인에서 바꾼 이름');
    });
  }

  test('아직 받지 않은 화면으로 오프라인에서 이동하면 안내가 뜨고, 기록과 다른 화면은 그대로예요', async ({ page, context, allowConsole }) => {
    // 일부러 막은 화면 조각(js/css) 요청과 그 결과로 앱이 남기는 경고만 허용해요.
    allowConsole(/ERR_INTERNET_DISCONNECTED/);
    allowConsole(/Unable to preload CSS/);
    allowConsole(/\[ErrorBoundary\] screen/);
    // 홈 세계지도는 첫 화면 뒤에 늦게 받아요. 그 전에 오프라인이 되면 지도 조각도 못 받는데, 지도 카드만 안내로 바뀌는 게 의도한 동작이에요.
    allowConsole(/Failed to fetch dynamically imported module: .*WorldMap/);
    allowConsole(/\[ErrorBoundary\] 지도를/);
    await routeTiles(page, 'ok');
    await openWith(page, 4, '/');
    await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('navigation').getByRole('link', { name: /통계/ }).first().click();
    await expect(page.getByText('이 화면을 불러오지 못했어요.')).toBeVisible();
    await expect(page.getByText('저장한 여행 기록은 그대로예요.')).toBeVisible();
    // 홈으로 돌아가면 기록은 그대로
    await page.getByRole('navigation').getByRole('link', { name: /홈/ }).first().click();
    await expect(page.locator('section[aria-labelledby="home-calendar"]')).toBeVisible();
    await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
  });

  // 결함 D1: React.lazy가 실패한 import를 기억해서, 다시 연결돼도 "다시 시도"·재이동이 새로고침 전까지 계속 실패해요.
  // 재현: 홈에서 오프라인 → 통계 이동(안내 표시) → 온라인 → "다시 시도" 클릭 → 그대로 안내.
  // 고칠 곳: src/app/routes.tsx lazyRoute — 실패하면 lazy 인스턴스를 새로 만들거나(`useState`로 key) import를 다시 호출하게 해야 해요.
  test('결함 D1: 다시 연결된 뒤 "다시 시도"를 누르면 못 받은 화면이 열려야 해요', async ({ page, context, allowConsole }) => {
    allowConsole(/ERR_INTERNET_DISCONNECTED/);
    allowConsole(/Unable to preload CSS/);
    allowConsole(/\[ErrorBoundary\] screen/);
    await routeTiles(page, 'ok');
    await openWith(page, 4, '/');
    await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('navigation').getByRole('link', { name: /통계/ }).first().click();
    await expect(page.getByText('이 화면을 불러오지 못했어요.')).toBeVisible();
    await context.setOffline(false);
    await page.getByRole('button', { name: '다시 시도' }).click();
    await expect(page.getByRole('heading', { name: /^다녀온 나라( 지도)?$/ })).toBeVisible({ timeout: 5000 });
  });
});

// ───────────────────────── 지도 타일 ─────────────────────────

const SCREENS = [
  { name: '여행 계획', open: openPlan, trip: 'demo-paris' },
  { name: '다이어리', open: openDiaryMap, trip: 'demo-kyoto' },
] as const;

for (const screen of SCREENS) {
  test.describe(`지도 타일 장애: ${screen.name}`, () => {
    test('타일이 3초 늦게 와도 지도가 비어 보이지 않고, 오면 타일이 그려져요', async ({ page }) => {
      await routeTiles(page, 'delay3s');
      await screen.open(page);
      await expect(mapRoot(page)).toBeVisible();
      // 기다리는 동안에도 장소 목록 버튼과 지도 판이 실제 크기로 있어요(회색 빈 판 + 무언가 없는 상태가 아님)
      await expect(mapRoot(page).getByRole('button', { name: /^목록 \d+곳$/ })).toBeVisible();
      const box = await mapRoot(page).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThan(150);
      await expect(failNote(page)).toHaveCount(0);
      await expect(mapRoot(page).locator('.leaflet-tile-loaded').first()).toBeAttached({ timeout: 12_000 });
      await expect(failNote(page)).toHaveCount(0);
      expect(await placesAfterReload(page, screen.trip)).toBeGreaterThan(0);
    });

    test('타일 HTTP 500 → 벡터 지도 + 안내 + 다시 시도, 기록은 그대로', async ({ page, allowConsole }) => {
      allowConsole(/status of 500/);
      await routeTiles(page, 'http500');
      await screen.open(page);
      await expectVectorFallback(page);
      // 다시 시도: 이번엔 타일이 와요
      await page.unroute(TILE_HOST);
      await routeTiles(page, 'ok');
      await mapRoot(page).getByRole('button', { name: '지도 다시 시도' }).click();
      await expect(failNote(page)).toHaveCount(0);
      await expect(mapRoot(page).locator('.leaflet-tile-loaded').first()).toBeAttached({ timeout: 10_000 });
      expect(await placesAfterReload(page, screen.trip)).toBeGreaterThan(0);
    });

    test('타일 요청 중단(abort) → 벡터 지도 + 안내', async ({ page, allowConsole }) => {
      allowConsole(/net::ERR_FAILED/);
      await routeTiles(page, 'abort');
      await screen.open(page);
      await expectVectorFallback(page);
      expect(await placesAfterReload(page, screen.trip)).toBeGreaterThan(0);
    });

    test('타일 응답 없음(타임아웃) → 9초 안에 벡터 지도 + 안내', async ({ page }) => {
      test.setTimeout(60_000);
      await routeTiles(page, 'hang');
      await screen.open(page);
      // 기다리는 동안은 안내 없이 지도 판만 있어요 → 제한 시간이 지나면 벡터로 바뀌어요
      await expectVectorFallback(page);
      expect(await placesAfterReload(page, screen.trip)).toBeGreaterThan(0);
    });
  });
}

// ───────────────────────── 느린 4G ─────────────────────────

test.describe('느린 4G', () => {
  test('홈: 느린 4G에서도 카드가 채워지고 레이아웃이 밀리지 않아요 (CLS < 0.1)', async ({ page, context }) => {
    test.setTimeout(90_000);
    await openWith(page, 4, '/');
    await expect(page.locator('section[aria-labelledby="home-calendar"]')).toBeVisible();
    await flushStore(page);

    await context.addInitScript(() => {
      const w = window as unknown as { __cls: number; __sawSkeleton: boolean; __firstContentAt: number; __skeletonAt: number };
      w.__cls = 0;
      w.__sawSkeleton = false;
      w.__skeletonAt = 0;
      w.__firstContentAt = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) w.__cls += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
      const tick = () => {
        if (!w.__sawSkeleton && document.querySelector('[class*="skeleton" i]')) {
          w.__sawSkeleton = true;
          w.__skeletonAt = performance.now();
        }
        if (!w.__firstContentAt && document.querySelector('section[aria-labelledby="home-calendar"]')) w.__firstContentAt = performance.now();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    // Slow 4G: 1.6Mbps 내려받기, 750Kbps 올리기, 왕복 150ms
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await page.goto('/?debug=1');
    await expect(page.locator('section[aria-labelledby="home-calendar"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('section[aria-labelledby="home-next"]')).toBeVisible();
    await settleLayout(page); // 서체·이미지가 다 오고 화면이 가만해진 뒤의 CLS를 재요
    const metrics = await page.evaluate(() => {
      const w = window as unknown as { __cls: number; __sawSkeleton: boolean; __skeletonAt: number; __firstContentAt: number };
      return { cls: w.__cls, sawSkeleton: w.__sawSkeleton, skeletonAt: w.__skeletonAt, contentAt: w.__firstContentAt };
    });
    console.log(`[slow-4g home] CLS ${metrics.cls.toFixed(4)} skeleton=${metrics.sawSkeleton}@${Math.round(metrics.skeletonAt)}ms content@${Math.round(metrics.contentAt)}ms`);
    expect(metrics.cls, `CLS ${metrics.cls.toFixed(3)}`).toBeLessThan(0.1);
    // 뼈대가 보였다면 내용보다 먼저여야 해요
    if (metrics.sawSkeleton) expect(metrics.skeletonAt).toBeLessThanOrEqual(metrics.contentAt);
    // 모든 카드가 데이터로 채워졌어요
    await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
    // 지도는 화면 가까이 와야 불러와요(useDeferredMap). 폰 홈이 길어져 첫 화면 밖이면 내려 본 뒤에 채워졌는지 봐요
    await page.locator('section[aria-labelledby="home-map"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[class*="skeleton" i]')).toHaveCount(0, { timeout: 30_000 });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  });
});

// ───────────────────────── 세계지도 데이터 ─────────────────────────

for (const mode of ['http500', 'abort'] as const) {
  test(`홈·통계 세계지도 데이터가 ${mode === 'http500' ? 'HTTP 500' : '중단'}이면 안내가 뜨고 지도 카드가 비어 보이지 않아요`, async ({ page, allowConsole }) => {
    allowConsole(mode === 'http500' ? /status of 500/ : /net::ERR_FAILED/);
    await page.route('**/geo/countries-*.json', (route) => (mode === 'http500' ? route.fulfill({ status: 500, body: 'boom' }) : route.abort('failed')));
    for (const [path, section] of [['/', 'section[aria-labelledby="home-map"]'], ['/stats', 'main']] as const) {
      await openWith(page, 4, path);
      const scope = page.locator(section);
      // 모바일 홈은 지도 카드가 첫 화면 아래라, 가까이 와야 지도 데이터를 받아요
      await scope.first().scrollIntoViewIfNeeded();
      await expect(scope.getByRole('status').filter({ hasText: FAIL_MESSAGE }).first()).toBeVisible({ timeout: 15_000 });
    }
    // 기록은 그대로
    expect((await storeState(page)).tripCount).toBe(5);
    await page.goto('/?debug=1');
    await debugReady(page);
    await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
  });
}

// ───────────────────────── ?debug=1 장애 스위치 ─────────────────────────

async function openDebugPanel(page: Page) {
  const toggle = page.getByRole('button', { name: '디버그' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const panel = page.getByRole('region', { name: '디버그 패널' });
  await expect(panel).toBeVisible();
  return panel;
}

async function setFault(page: Page, label: string, on: boolean): Promise<void> {
  const panel = await openDebugPanel(page);
  const box = panel.getByRole('group', { name: '장애 주입' }).getByLabel(label);
  if (on) await box.check();
  else await box.uncheck();
}

async function storeState(page: Page) {
  return page.evaluate(() => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; notes: { date: string; text: string }[] }[]; failedWrites: number; save: string } } } }).__ttotteona;
    const s = api.store.getState();
    return { tripCount: s.trips.length, notes: s.trips.find((trip) => trip.id === 'demo-kyoto')?.notes ?? [], failedWrites: s.failedWrites, save: s.save };
  });
}

test.describe('?debug=1 장애 스위치', () => {
  test('저장 실패: 안내가 뜨고 이전 기록은 그대로이며, 장애를 끈 뒤 새로고침하면 쓰던 글이 임시본으로 돌아와요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed .*StorageWriteFailed/); // 주입한 저장 실패를 앱이 남기는 한 줄 경고
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    const before = await storeState(page);
    await setFault(page, '저장 실패', true);
    await page.keyboard.press('Escape');
    await page.getByRole('textbox', { name: /의 감상$/ }).fill('저장 실패 중에 쓴 감상');
    await expect(page.getByRole('status').filter({ hasText: '저장하지 못했어요. 방금 변경은 되돌렸고, 이전 기록은 그대로예요.' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('아직 저장을 확인하지 못했어요.')).toBeVisible();
    const during = await storeState(page);
    expect(during.notes, '저장소의 이전 기록은 그대로').toEqual(before.notes);
    expect(during.failedWrites).toBeGreaterThan(0);

    // 장애를 끄고 새로고침: 여행·이전 기록은 그대로, 쓰던 글은 임시본에서 돌아와 저장돼요
    await setFault(page, '저장 실패', false);
    await page.reload();
    await debugReady(page);
    const after = await storeState(page);
    expect(after.tripCount).toBe(before.tripCount);
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue('저장 실패 중에 쓴 감상');
  });

  // 결함 D2: 저장이 실패하면 저장소가 이전 글로 되돌아가고, 감상 칸도 그 글로 덮여서 방금 쓴 글이 화면에서 사라져요.
  // 그런데 안내는 "글은 화면에 그대로 있어요."라고 말해요. (임시본이 있어서 새로고침하면 돌아오지만, 화면에서는 사라진 것처럼 보여요.)
  // 재현: /diary?trip=demo-kyoto&debug=1 → 디버그 > 저장 실패 켜기 → 감상 칸에 글 쓰기 → 잠시 뒤 칸이 이전 글로 바뀜.
  // 고칠 곳: src/features/diary/NotesCard.tsx — `saved !== lastSaved` 분기에서 롤백으로 바뀐 saved를 draft에 덮지 말고,
  // 저장 실패(save === 'error')거나 마지막으로 쓴 글이 아직 저장 안 됐으면 draft를 유지해야 해요.
  test('결함 D2: 저장 실패 뒤에도 방금 쓴 글이 감상 칸에 그대로 있어야 해요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed .*StorageWriteFailed/);
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    await setFault(page, '저장 실패', true);
    await page.keyboard.press('Escape');
    const note = page.getByRole('textbox', { name: /의 감상$/ });
    await note.fill('저장 실패 중에 쓴 감상');
    await expect(page.getByText('아직 저장을 확인하지 못했어요. 글은 화면에 그대로 있어요.')).toBeVisible({ timeout: 10_000 });
    await expect(note).toHaveValue('저장 실패 중에 쓴 감상');
  });

  test('용량 초과: 저장 공간 부족 안내, 기록은 그대로', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed .*QuotaExceededError/);
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    const before = await storeState(page);
    await setFault(page, '용량 초과', true);
    await page.keyboard.press('Escape');
    await page.getByRole('textbox', { name: /의 감상$/ }).fill('용량 초과 중에 쓴 감상');
    await expect(page.getByRole('status').filter({ hasText: '기기 저장 공간이 부족해서 저장하지 못했어요. 방금 변경은 되돌렸고, 이전 기록은 그대로예요.' })).toBeVisible({ timeout: 10_000 });
    expect((await storeState(page)).notes).toEqual(before.notes);
    await setFault(page, '용량 초과', false);
    await page.reload();
    await debugReady(page);
    const after = await storeState(page);
    expect(after.tripCount).toBe(before.tripCount);
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue('용량 초과 중에 쓴 감상');
  });

  test('저장 지연: "저장 중…"이 보이다가 끝나면 저장되고, 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    const panel = await openDebugPanel(page);
    await panel.getByLabel('저장 지연 (ms)').fill('2500');
    await page.keyboard.press('Escape');
    const note = page.getByRole('textbox', { name: /의 감상$/ });
    await note.fill('느리게 저장되는 감상');
    // 감상 노트의 저장 표시 (상단 바 저장 상태와 구분해 본문에서 찾아요)
    await expect(page.getByRole('main').getByText('저장 중…')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('main').getByText('저장됨', { exact: true })).toBeVisible({ timeout: 15_000 });
    // 지연을 끄고 새로고침
    const again = await openDebugPanel(page);
    await again.getByLabel('저장 지연 (ms)').fill('0');
    await page.reload();
    await debugReady(page);
    const after = await storeState(page);
    expect(after.notes.some((item) => item.text === '느리게 저장되는 감상')).toBe(true);
  });

  test('저장 지연 중에 새로고침하면 쓰던 글이 임시본으로 되살아나요', async ({ page }) => {
    await openWith(page, 4, '/diary?trip=demo-kyoto');
    const panel = await openDebugPanel(page);
    await panel.getByLabel('저장 지연 (ms)').fill('8000');
    await page.keyboard.press('Escape');
    const note = page.getByRole('textbox', { name: /의 감상$/ });
    await note.fill('지연 중 새로고침 감상');
    await expect(page.getByRole('main').getByText('저장 중…')).toBeVisible({ timeout: 5000 });
    // 저장이 끝나기 전에 새로고침 (지연은 다시 0으로)
    await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (patch: object) => void } }).__ttotteona.setFaults({ delayMs: 0 }));
    await page.reload();
    await debugReady(page);
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue('지연 중 새로고침 감상', { timeout: 10_000 });
  });

  test('오프라인 스위치: 홈 세계지도가 안내로 바뀌고 기록은 그대로예요', async ({ page }) => {
    await openWith(page, 4, '/');
    await setFault(page, '오프라인', true);
    await page.keyboard.press('Escape');
    await page.reload();
    await debugReady(page);
    const map = page.locator('section[aria-labelledby="home-map"]');
    await map.scrollIntoViewIfNeeded();
    await expect(map.getByRole('status').filter({ hasText: FAIL_MESSAGE })).toBeVisible({ timeout: 10_000 });
    expect((await map.boundingBox())?.height ?? 0, '지도 카드가 접히지 않아요').toBeGreaterThan(150);
    // 나머지 카드와 기록은 그대로
    await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
    expect((await storeState(page)).tripCount).toBe(5);
    await setFault(page, '오프라인', false);
    await page.reload();
    await debugReady(page);
    await page.locator('section[aria-labelledby="home-map"]').scrollIntoViewIfNeeded();
    await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
  });

  test('타일 실패 스위치: 계획·다이어리 지도가 벡터 + 안내로 바뀌고 장소는 그대로예요', async ({ page }) => {
    await routeTiles(page, 'ok');
    await openWith(page, 4, '/plan?trip=demo-paris&tab=places');
    await setFault(page, '지도 타일 실패', true);
    await page.keyboard.press('Escape');
    await expectVectorFallback(page);
    expect(await placesAfterReload(page, 'demo-paris')).toBeGreaterThan(0);
    // 장애가 sessionStorage에 남아서 새로고침 뒤에도 같은 상태예요
    await expectVectorFallback(page);
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    await page.getByRole('tab', { name: /^지도/ }).click();
    await expectVectorFallback(page);
  });

  test('타일 실패 스위치: 홈 세계지도에는 회색 빈 판이 없어요', async ({ page }) => {
    await openWith(page, 4, '/');
    await setFault(page, '지도 타일 실패', true);
    await page.keyboard.press('Escape');
    await page.reload();
    await debugReady(page);
    await page.locator('section[aria-labelledby="home-map"]').scrollIntoViewIfNeeded();
    await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
    const box = await page.locator('section[aria-labelledby="home-map"]').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThan(150);
  });
});
