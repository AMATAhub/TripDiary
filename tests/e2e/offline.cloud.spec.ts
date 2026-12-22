import type { Page } from '@playwright/test';
import { CLOUD_ORIGIN, type CloudMock, SESSION, mockCloud } from './cloud-mock';
import { debugReady, expect, openWith, test } from './fixtures';

/**
 * 인터넷 없이 열기 × 로그인 (OFF-6·7). 접속 표(1시간)가 지난 채 오프라인으로 새로 열어도 로그인한 상태로 보이고,
 * 그때 적은 경비는 연결된 뒤 서버에 한 번만 올라가요.
 */
test.use({ serviceWorkers: 'allow' });

type Trip = { id: string; isSample?: boolean };
const firstTrip = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: Trip[] } } } }).__ttotteona.store.getState().trips.find((trip: { isSample?: boolean }) => !trip.isSample)?.id ?? '');

const expensesOf = (cloud: CloudMock, tripId: string) => ((cloud.trips.get(tripId)?.payload as { expenses?: { amount: number }[] } | undefined)?.expenses ?? []).map((item) => item.amount);

test.beforeEach(({ allowConsole }) => {
  allowConsole(/net::ERR_/);
  allowConsole(/WebSocket/i);
  allowConsole(/status of 40[01]/);
});

async function readyThenOffline(page: Page, cloud: CloudMock): Promise<{ tripId: string; network: { off: boolean } }> {
  const network = { off: false };
  // 가짜 서버는 오프라인에서도 답해요 → 끊긴 동안에는 요청을 끊어요
  await page.context().route(`${CLOUD_ORIGIN}/**`, (route) => (network.off ? route.abort('internetdisconnected') : route.fallback()));
  await openWith(page, 1);
  const tripId = await firstTrip(page);
  await expect.poll(() => cloud.trips.has(tripId), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))?.active && !!(await caches.match('/index.html'))), { timeout: 20_000 }).toBe(true);
  await page.evaluate((session) => localStorage.setItem('ttotteona:auth', JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 600 })), SESSION);
  await page.goto('about:blank');
  network.off = true;
  await page.context().setOffline(true);
  return { tripId, network };
}

async function addExpense(tab: Page, amount: string): Promise<void> {
  await tab.getByRole('tab', { name: /여행 경비/ }).click();
  await tab.getByRole('button', { name: /첫 경비 적기|경비 추가/ }).first().click();
  await tab.getByLabel('금액').fill(amount);
  await tab.getByRole('dialog').getByRole('button', { name: '저장' }).click();
}

test('OFF-6: 접속 표가 지난 채 오프라인으로 열어 적은 경비가, 연결되면 한 번만 올라가요', async ({ page, context }) => {
  const cloud = await mockCloud(context, { signedIn: true });
  const { tripId, network } = await readyThenOffline(page, cloud);

  const tab = await context.newPage();
  await tab.goto(`/plan?trip=${tripId}&debug=1`);
  await debugReady(tab);
  await expect(tab.getByText('저장된 일정이에요. 고친 내용은 연결되면 동기화할게요.')).toBeVisible();
  await addExpense(tab, '1850');
  await expect(tab.getByText('이 기기에 저장했어요. 연결되면 동기화할게요.')).toBeVisible();
  // 계정 메뉴도 로그인한 모습 그대로예요
  await expect(tab.getByRole('button', { name: /로그인 전/ })).toHaveCount(0);

  const before = cloud.find('/rest/v1/rpc/push_trip_v2').length;
  network.off = false;
  await context.setOffline(false);
  await expect.poll(() => expensesOf(cloud, tripId), { timeout: 60_000 }).toEqual([1850]);
  await expect(tab.getByText('저장된 일정이에요.', { exact: false })).toHaveCount(0);
  // 새 표를 받아 로그인한 요청으로 올렸어요
  expect(cloud.calls.some((call) => call.path === '/auth/v1/token' && call.search.includes('refresh_token'))).toBe(true);
  const pushes = cloud.find('/rest/v1/rpc/push_trip_v2').slice(before);
  expect(pushes.every((call) => call.authorization.startsWith('Bearer ey'))).toBe(true);
  expect(pushes.filter((call) => JSON.stringify(call.body).includes('1850'))).toHaveLength(1);
});

test('오프라인 동안 로그인이 끊겼으면(서버가 갱신을 거절): 연결되면 로그아웃 상태가 되고 적은 것은 기기에 남아요', async ({ page, context }) => {
  const cloud = await mockCloud(context, { signedIn: true });
  const { tripId, network } = await readyThenOffline(page, cloud);
  await context.route(`${CLOUD_ORIGIN}/auth/v1/token**`, (route) =>
    network.off ? route.abort('internetdisconnected') : route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }) }),
  );
  // 진짜 서버처럼: 로그인 표 없이(공개 키로) 온 여행 RPC는 거절해요 (0005: authenticated에게만 실행 권한)
  await context.route(`${CLOUD_ORIGIN}/rest/v1/rpc/*trip*`, (route) =>
    network.off ? route.abort('internetdisconnected') : (route.request().headers().authorization ?? '').startsWith('Bearer ey') ? route.fallback() : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'permission denied' }) }),
  );
  const tab = await context.newPage();
  await tab.goto(`/plan?trip=${tripId}&debug=1`);
  await debugReady(tab);
  await addExpense(tab, '2400');
  network.off = false;
  await context.setOffline(false);
  await expect.poll(() => tab.evaluate(() => localStorage.getItem('ttotteona:auth')), { timeout: 60_000 }).toBeNull();
  await expect(tab.locator('main')).toContainText('2,400');
  expect(expensesOf(cloud, tripId)).toEqual([]);
});
