/**
 * 클라우드 빌드(VITE_SUPABASE_URL·VITE_SUPABASE_ANON_KEY 있음)의 화면 — npm run e2e:cloud 로만 돌아요(playwright.cloud.config.ts).
 * 서버는 tests/e2e/cloud-mock.ts의 가짜예요. 로그인(이메일·구글)·가입·재설정·자동 동기화·공유·회원탈퇴·테마·CSP를 봐요.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, flushStore, openDebug, openWith, test } from './fixtures';
import { CLOUD_ORIGIN, GOOD_PASSWORD, USER_EMAIL, mockCloud } from './cloud-mock';

const vercel = JSON.parse(readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const CSP = vercel.headers.find((entry) => entry.source === '/(.*)')?.headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';

async function submit(page: Page): Promise<void> {
  await page.locator('form').getByRole('button', { name: /로그인|회원가입|재설정 메일 보내기|비밀번호 바꾸기/ }).click();
}

const accountCard = (page: Page) => page.locator('[aria-labelledby="set-account"]');

test.describe('클라우드 빌드 — 로그인 화면 (손님)', () => {
  test('가입하면 확인 메일 안내, 틀린 비밀번호는 해요체 오류, 재설정은 같은 안내, ?mode=update는 재설정으로', async ({ page, context, allowConsole }) => {
    allowConsole(/status of 400/); // 틀린 비밀번호에 가짜 서버가 400으로 답해요 (브라우저가 남기는 기본 로그)
    const cloud = await mockCloud(context);
    await page.goto('/auth?mode=signup');
    await page.getByLabel('이메일').fill('new-user@example.com');
    await page.getByLabel('비밀번호', { exact: true }).fill('abcdefgh12');
    await page.getByLabel('비밀번호 확인').fill('abcdefgh12');
    await submit(page);
    await expect(page.locator('#auth-message')).toHaveText('가입 확인 메일을 보냈어요. 받은 편지함에서 인증해 주세요.');
    const signup = cloud.find('/auth/v1/signup')[0];
    expect(signup?.search).toContain(encodeURIComponent(`${new URL(page.url()).origin}/auth`));
    expect(signup?.apikey).toBe('sb_publishable_e2e_dummy_key'); // 새 형식(JWT가 아닌) 공개 키로도 그대로 보내요

    await page.getByRole('tab', { name: '로그인' }).click();
    await page.getByLabel('이메일').fill('new-user@example.com');
    await page.getByLabel('비밀번호', { exact: true }).fill('wrong-password');
    await submit(page);
    await expect(page.locator('#auth-message')).toHaveText('이메일 또는 비밀번호가 맞지 않아요.');

    await page.getByRole('tab', { name: '비밀번호 재설정' }).click();
    await page.getByLabel('이메일').fill('new-user@example.com');
    await submit(page);
    await expect(page.locator('#auth-message')).toHaveText('가입한 이메일이면 재설정 메일이 도착해요. 받은 편지함을 확인해 주세요.');
    expect(cloud.find('/auth/v1/recover')[0]?.search).toContain(encodeURIComponent('/auth?mode=update'));

    await page.goto('/auth?mode=update');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('비밀번호를 잊으셨나요?');
  });

  test('Google로 계속하기: Supabase 인증 주소로 넘어가고 /auth로 돌아올 주소와 PKCE 값을 보내요', async ({ page, context }) => {
    await mockCloud(context);
    await page.goto('/auth');
    const origin = new URL(page.url()).origin;
    await page.getByRole('button', { name: 'Google로 계속하기' }).click();
    await page.waitForURL(`${CLOUD_ORIGIN}/auth/v1/authorize**`);
    const authorize = new URL(page.url());
    expect(authorize.searchParams.get('provider')).toBe('google');
    expect(authorize.searchParams.get('redirect_to')).toBe(`${origin}/auth`);
    expect(authorize.searchParams.get('code_challenge')).toBeTruthy();
  });

  test('다른 브라우저에서 연 메일 링크(?code=…)는 로그인을 안내하고 주소에서 code를 지워요', async ({ page, context }) => {
    await mockCloud(context);
    await page.goto('/auth?code=from-another-browser');
    await expect(page.locator('#auth-message')).toContainText('이메일 인증은 끝났을 수 있으니 여기서 로그인해 주세요.');
    await expect.poll(() => new URL(page.url()).searchParams.has('code')).toBe(false);
    await page.goto('/auth?mode=update&code=from-another-browser');
    await expect(page.locator('#auth-message')).toContainText('재설정 링크는 메일을 요청한 브라우저에서 열어야 해요.');
  });
});

test.describe('클라우드 빌드 — 로그인한 사용자', () => {
  test('로그인하면 저절로 동기화해서 여행(번역·주소 포함)을 올리고, 로그아웃해도 기기 기록은 그대로예요', async ({ page, context }) => {
    const cloud = await mockCloud(context);
    await openWith(page, 1);
    const tripId = await page.evaluate(() => {
      const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; isSample: boolean }[] }; updateTrip: (id: string, fn: (trip: { places: Record<string, unknown>[] }) => unknown) => void } } }).__ttotteona;
      const trip = api.store.getState().trips.find((candidate) => !candidate.isSample);
      if (!trip) throw new Error('데모 여행이 없어요');
      api.store.updateTrip(trip.id, (current) => ({
        ...current,
        places: current.places.map((place, index) => (index === 0 ? { ...place, address: '파리 18구', local: { lang: 'fr', name: 'Montmartre', source: 'user', at: '2026-11-20T00:00:00.000Z' } } : place)),
      }));
      return trip.id;
    });
    await flushStore(page);

    await page.goto('/auth');
    await page.getByLabel('이메일').fill(USER_EMAIL);
    await page.getByLabel('비밀번호', { exact: true }).fill(GOOD_PASSWORD);
    await submit(page);
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/settings?tab=security');
    await expect(accountCard(page)).toContainText(USER_EMAIL);
    await expect(accountCard(page).getByText('로그인됨')).toBeVisible();
    await expect(page.getByRole('switch', { name: '클라우드 동기화' })).toBeChecked(); // 따로 켜지 않아도 켜져 있어요
    await expect(accountCard(page)).toContainText('동기화됨 ·');
    await expect.poll(() => cloud.trips.has(tripId)).toBe(true);
    const pushed = cloud.trips.get(tripId)?.payload as { places: { address?: string; local?: { name?: string } }[] };
    expect(pushed.places[0]?.address).toBe('파리 18구');
    expect(pushed.places[0]?.local?.name).toBe('Montmartre');
    // 동기화한 요청은 로그인 토큰으로 보내요 (공개 키를 Bearer로 쓰지 않아요)
    expect(cloud.find('/rest/v1/rpc/push_trip_v2')[0]?.authorization).toMatch(/^Bearer ey/); // 새 번들은 내 여행도 v2로 올려요

    await accountCard(page).getByRole('button', { name: '로그아웃' }).click();
    await expect(accountCard(page).getByRole('link', { name: '이메일 로그인' })).toBeVisible();
    await page.goto('/trips');
    await expect(page.getByRole('main')).toContainText('파리');
  });

  test('회원탈퇴: 확인창 → 사진 확인 → 계정 삭제 → 로그아웃 상태, 이 기기의 기록은 그대로예요', async ({ page, context }) => {
    const cloud = await mockCloud(context, { signedIn: true });
    await page.goto('/settings?tab=security');
    await accountCard(page).getByRole('button', { name: '회원탈퇴' }).click();
    const dialog = page.getByRole('dialog', { name: '회원탈퇴할까요?' });
    await expect(dialog).toContainText(`로그인 계정(${USER_EMAIL})`);
    await dialog.getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }).click();
    await expect(accountCard(page)).toContainText('탈퇴했어요. 클라우드의 계정과 기록을 모두 지웠어요. 이 기기의 기록은 그대로예요.');
    await expect(accountCard(page).getByRole('link', { name: '이메일 로그인' })).toBeVisible();
    const order = cloud.calls.map((call) => call.path).filter((p) => /photos|remaining_photo_objects|delete_my_account|logout/.test(p));
    expect(order).toEqual(['/storage/v1/object/list/photos', '/rest/v1/rpc/remaining_photo_objects', '/rest/v1/rpc/delete_my_account', '/auth/v1/logout']);
  });

  test('차단한 작성자: 서버에 차단한 작성자가 설정에 보이고, 차단 해제하면 서버 blocks에서 지워요', async ({ page, context }) => {
    const BLOCKED = '99999999-8888-4777-8666-555555555555';
    const cloud = await mockCloud(context, { signedIn: true });
    cloud.blocks.push({ blocked_id: BLOCKED, blocked_name: '서버차단님' });
    await page.goto('/settings?tab=security');
    const card = page.locator('[aria-labelledby="set-blocked"]');
    await expect(card).toContainText('서버차단님');
    await expect(card).toContainText('1명');
    await card.getByRole('button', { name: '차단 해제' }).click();
    await expect(page.getByText('서버차단님님 차단을 풀었어요.')).toBeVisible();
    await expect(card.getByText('차단한 작성자가 없어요')).toBeVisible();
    await expect.poll(() => cloud.find('/rest/v1/blocks').filter((call) => call.method === 'DELETE').map((call) => decodeURIComponent(call.search))).toEqual([`?blocked_id=eq.${BLOCKED}`]);
    expect(cloud.blocks).toEqual([]);
  });

  test('화면 테마: 로그인 사용자는 저장돼 새 창에서도 그대로, 손님은 새 창에서 기기 설정으로 돌아가요', async ({ page, context }) => {
    await mockCloud(context, { signedIn: true });
    await page.emulateMedia({ colorScheme: 'light' });
    await openDebug(page, '/settings?tab=security');
    await expect(accountCard(page).getByText('로그인됨')).toBeVisible();
    await page.getByRole('button', { name: '다크 모드로 바꾸기' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await flushStore(page);

    const second = await context.newPage(); // 새 창 = 새 방문 (sessionStorage 없음)
    await second.emulateMedia({ colorScheme: 'light' });
    await second.goto('/settings?tab=general');
    await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark');
    await second.close();

    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(accountCard(page).getByRole('link', { name: '이메일 로그인' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light'); // 손님은 이번 방문 선택(기기 설정)
    await page.getByRole('button', { name: '다크 모드로 바꾸기' }).click();
    const third = await context.newPage();
    await third.emulateMedia({ colorScheme: 'light' });
    await third.goto('/');
    await expect(third.getByRole('button', { name: '다크 모드로 바꾸기' })).toBeVisible();
    await expect(third.locator('html')).toHaveAttribute('data-theme', 'light');
    await third.close();
  });
});

test.describe('클라우드 빌드 — 공유 일정', () => {
  test('손님: 서버의 공개 목록을 묻고, 공유하려면 로그인 안내, 서버에 없는 링크는 없음 안내', async ({ page, context }) => {
    const cloud = await mockCloud(context);
    await openWith(page, 1);
    await page.goto('/explore?tab=shared');
    await expect.poll(() => cloud.find('/rest/v1/rpc/list_public_shared').length).toBeGreaterThan(0);
    expect(cloud.find('/rest/v1/rpc/list_public_shared')[0]?.authorization).not.toMatch(/^Bearer ey/); // 손님은 로그인 토큰 없이

    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /파리/ }).first().click();
    const dialog = page.getByRole('dialog', { name: '이 내용을 공유할까요?' });
    await expect(dialog).toContainText('공유 링크를 만들려면 로그인해 주세요.');
    await expect(dialog.getByRole('link', { name: '로그인', exact: true })).toHaveAttribute('href', '/auth');
    await page.keyboard.press('Escape');

    await page.goto('/shared/abcdefghijklmnop');
    await expect(page.getByText('이 공유 일정은 더 이상 볼 수 없어요')).toBeVisible();
    expect(cloud.find('/rest/v1/rpc/get_shared_by_token').map((call) => (call.body as { p_token: string }).p_token)).toContain('abcdefghijklmnop');
  });

  test('로그인: 공유 → 링크로 열기 → 남의 일정을 내 여행으로 복사(복사 수는 서버가 세요) → 공유 멈추기', async ({ page, context }) => {
    const cloud = await mockCloud(context, { signedIn: true });
    await openWith(page, 1);
    await page.goto('/explore?tab=shared');
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /파리/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: '링크로 공유하기' }).click();
    const done = page.getByRole('dialog', { name: '공유했어요' });
    await expect(done).toBeVisible();
    const link = await done.getByLabel('공유 링크').inputValue();
    expect(link).toMatch(/\/shared\/srv0+1$/);
    const sent = cloud.find('/rest/v1/rpc/publish_shared')[0]?.body as { p_payload: Record<string, unknown> };
    expect(sent.p_payload).not.toHaveProperty('tripId'); // 원래 여행 id는 기기에만 둬요
    await done.getByRole('button', { name: '닫기' }).click();
    await expect(page.locator('section[aria-labelledby="shared-mine"]')).toContainText('파리');

    await page.goto(new URL(link).pathname);
    await expect(page.getByRole('button', { name: '공유 멈추기' })).toBeVisible();

    // 다른 사람이 같은 일정을 올렸다고 쳐요 → 그 링크에서 복사하면 서버가 복사 수를 세요
    const other = { ...cloud.shared[0], token: 'othr000000000001', author: { id: '99999999-8888-4777-8666-555555555555', name: '다른 여행자' } };
    cloud.shared.push(other);
    await page.goto('/shared/othr000000000001');
    await expect(page.getByText('다른 여행자').first()).toBeVisible();
    await page.getByRole('button', { name: '내 여행으로 복사' }).click();
    await page.getByRole('dialog', { name: '내 여행으로 복사' }).getByRole('button', { name: '복사하기' }).click();
    await expect(page).toHaveURL(/\/plan\?trip=/);
    await expect.poll(() => cloud.find('/rest/v1/rpc/copy_shared').map((call) => (call.body as { p_token: string }).p_token)).toEqual(['othr000000000001']);
    cloud.shared = cloud.shared.filter((item) => item.token !== 'othr000000000001');

    await page.goto(new URL(link).pathname);
    await page.getByRole('button', { name: '공유 멈추기' }).click();
    await expect(page.getByText('공유를 멈췄어요. 이 주소로는 더 이상 열 수 없어요.')).toBeVisible();
    expect(cloud.shared).toEqual([]);
  });
});

test.describe('클라우드 빌드 — CSP (vercel.json)', () => {
  test('vercel.json의 CSP를 걸어도 Supabase 요청·SDK 청크가 막히지 않아요', async ({ page, context }) => {
    const cloud = await mockCloud(context);
    await context.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (event) => w.__csp.push(`${event.violatedDirective} ← ${event.blockedURI}`));
    });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': CSP } });
    });
    await page.goto('/auth?mode=reset');
    await page.getByLabel('이메일').fill('someone@example.com');
    await submit(page);
    await expect(page.locator('#auth-message')).toContainText('재설정 메일');
    await page.goto('/explore?tab=shared');
    await expect.poll(() => cloud.find('/rest/v1/rpc/list_public_shared').length).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  });
});
