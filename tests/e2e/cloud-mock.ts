/**
 * 클라우드 빌드 E2E용 가짜 Supabase (playwright.cloud.config.ts가 https://example-test.supabase.co로 빌드해요).
 * 실제 서버에는 아무것도 보내지 않아요: /auth/v1·/rest/v1·/storage/v1 요청을 모두 page.route로 받아서 흉내 내요.
 * 계정을 만들거나 메일을 보내는 일은 일어나지 않아요.
 */
import type { BrowserContext, Page } from '@playwright/test';

export const CLOUD_ORIGIN = 'https://example-test.supabase.co';
export const USER_ID = '11111111-2222-4333-8444-555555555555';
export const USER_EMAIL = 'tester@example.com';
export const GOOD_PASSWORD = 'right-password-1';

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const EXP = Math.floor(Date.UTC(2030, 0, 1) / 1000);
/** 모양만 맞춘 액세스 토큰 (서명은 가짜 — 가짜 서버는 확인하지 않아요) */
const ACCESS_TOKEN = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, role: 'authenticated', aud: 'authenticated', email: USER_EMAIL, exp: EXP })}.signature`;
const USER = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: USER_EMAIL, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
export const SESSION = { access_token: ACCESS_TOKEN, token_type: 'bearer', expires_in: 3600, expires_at: EXP, refresh_token: 'refresh-token', user: USER };

export interface CloudCall {
  method: string;
  /** /auth/v1/token 처럼 출처를 뺀 경로 */
  path: string;
  search: string;
  body: unknown;
  authorization: string;
  apikey: string;
}

interface TripRow {
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  payload: unknown;
}

export interface CloudMock {
  calls: CloudCall[];
  /** 서버의 trips 행 */
  trips: Map<string, TripRow>;
  /** 서버의 공유 일정 (shared_to_json 모양) */
  shared: Record<string, unknown>[];
  /** 서버의 내 차단 목록 (blocks 행) */
  blocks: { blocked_id: string; blocked_name: string }[];
  /** true면 trips 읽기가 500으로 실패해요 */
  failTrips: boolean;
  /** 마지막으로 /auth/v1/authorize에 보낸 제공자 (kakao·google·apple) */
  oauthProvider: string | null;
  /** 이 경로·이름으로 보낸 요청 */
  find: (path: string) => CloudCall[];
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * 가짜 서버를 붙여요.
 * - firstRun이 아니면(기본) "나중에 할게요"를 눌렀던 기기처럼 ttotteona:login-later=1을 처음 한 번 넣어 둬요(로그아웃 상태로 /를 열면 첫 실행 로그인 화면으로 바뀌어 다른 점검을 가려요).
 * - oauthReturn이면 /auth/v1/authorize가 제공자 화면을 건너뛰고 곧바로 redirect_to?code=…로 돌려보내고, /auth/v1/token(PKCE)이 SESSION을 줘요(외부 계정 로그인 한 바퀴).
 * - signedIn이면 처음 여는 페이지에 로그인 세션을 넣어 둬요(새로고침·새 창에서는 다시 넣지 않아요 — 로그아웃 확인용). provider를 주면 그 제공자로 로그인한 세션이에요(기본은 이메일).
 */
export async function mockCloud(context: BrowserContext, options: { signedIn?: boolean; provider?: 'kakao' | 'google' | 'apple'; firstRun?: boolean; oauthReturn?: boolean } = {}): Promise<CloudMock> {
  const mock: CloudMock = {
    calls: [],
    trips: new Map(),
    shared: [],
    blocks: [],
    failTrips: false,
    oauthProvider: null,
    find: (path) => mock.calls.filter((call) => call.path === path),
  };
  if (!options.firstRun) {
    await context.addInitScript(() => {
      if (location.protocol !== 'http:') return;
      if (localStorage.getItem('e2e:later-seeded')) return;
      localStorage.setItem('e2e:later-seeded', '1');
      localStorage.setItem('ttotteona:login-later', '1');
    });
  }
  if (options.signedIn) {
    await context.addInitScript((session) => {
      if (location.protocol !== 'http:') return; // 새 창의 about:blank에서는 저장소를 못 써요
      if (localStorage.getItem('e2e:seeded')) return;
      localStorage.setItem('e2e:seeded', '1');
      localStorage.setItem('ttotteona:auth', JSON.stringify(session));
    }, options.provider ? { ...SESSION, user: { ...USER, app_metadata: { provider: options.provider } } } : SESSION);
  }
  await context.route(`${CLOUD_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    const headers = request.headers();
    mock.calls.push({ method: request.method(), path, search: url.search, body, authorization: headers.authorization ?? '', apikey: headers.apikey ?? '' });
    const input = (body ?? {}) as Record<string, unknown>;

    // ── 인증 ──
    if (path === '/auth/v1/signup') return route.fulfill(json({ ...USER, email: input.email, identities: [{}], confirmation_sent_at: '2026-11-26T00:00:00Z' }));
    if (path === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') return route.fulfill(json(SESSION));
      if (url.searchParams.get('grant_type') === 'pkce') return route.fulfill(json({ ...SESSION, user: { ...USER, email: 'tester@example.com', app_metadata: { provider: mock.oauthProvider ?? 'google' } } }));
      if (input.password === GOOD_PASSWORD) return route.fulfill(json(SESSION));
      return route.fulfill(json({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400));
    }
    if (path === '/auth/v1/recover') return route.fulfill(json({}));
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (path === '/auth/v1/user') return route.fulfill(json(USER));
    // 구글 로그인: SDK가 이 주소로 화면을 넘겨요(PKCE). 실제 구글로는 가지 않고 빈 화면을 돌려줘요.
    if (path === '/auth/v1/authorize') mock.oauthProvider = url.searchParams.get('provider');
    if (path === '/auth/v1/authorize' && options.oauthReturn) {
      const back = new URL(url.searchParams.get('redirect_to') ?? '');
      back.searchParams.set('code', 'mock-auth-code');
      return route.fulfill({ status: 302, headers: { location: back.href }, body: '' });
    }
    if (path === '/auth/v1/authorize') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>google</title>' });

    // ── 여행 동기화 ──
    if (path === '/rest/v1/trips') {
      if (mock.failTrips) return route.fulfill(json({ code: 'XX000', message: 'boom' }, 500));
      return route.fulfill(json([...mock.trips.values()]));
    }
    if (path === '/rest/v1/rpc/push_trip') {
      const id = String(input.p_id);
      const row = mock.trips.get(id);
      if ((row?.rev ?? null) !== (input.p_expected_rev ?? null)) return route.fulfill(json({ ok: false, current: row ?? null }));
      const rev = (row?.rev ?? 0) + 1;
      mock.trips.set(id, { id, rev, updated_at: String(input.p_updated_at), deleted_at: input.p_deleted ? String(input.p_updated_at) : null, payload: input.p_deleted ? null : input.p_payload });
      return route.fulfill(json({ ok: true, rev }));
    }

    // ── 공유 일정 ──
    if (path === '/rest/v1/rpc/list_public_shared') return route.fulfill(json(mock.shared.filter((item) => item.visibility === 'public')));
    if (path === '/rest/v1/rpc/get_shared_by_token' || path === '/rest/v1/rpc/copy_shared') {
      const found = mock.shared.find((item) => item.token === input.p_token) ?? null;
      if (found && path.endsWith('copy_shared')) found.copies = Number(found.copies) + 1;
      return route.fulfill(json(found));
    }
    if (path === '/rest/v1/rpc/publish_shared') {
      const payload = (input.p_payload ?? {}) as Record<string, unknown>;
      const author = (payload.author ?? {}) as { name?: string };
      const row = { ...payload, token: `srv${String(mock.shared.length + 1).padStart(13, '0')}`, author: { id: USER_ID, name: author.name ?? '' }, visibility: input.p_visibility, copies: 0, isSample: false, createdAt: '2026-11-26T00:00:00.000Z' };
      mock.shared.push(row);
      return route.fulfill(json(row));
    }
    if (path === '/rest/v1/shared_itineraries' && request.method() === 'GET') {
      // 내 공유 목록(listMine): owner_id=eq.<uid> 로 묻고, 서버 행 모양(owner_id·author_name·payload…)으로 받아요
      const owner = url.searchParams.get('owner_id')?.replace(/^eq\./, '');
      const rows = mock.shared
        .filter((item) => (item.author as { id?: string } | undefined)?.id === owner)
        .map(({ token, author, title, month, days, visibility, copies, createdAt, isSample: _isSample, ...payload }) => {
          void _isSample;
          const who = (author ?? {}) as { id?: string; name?: string };
          return { token, owner_id: who.id, author_name: who.name ?? '', title, month, days, style: payload.companionStyle ?? '', payload, visibility, origin_token: null, copies, created_at: createdAt };
        });
      return route.fulfill(json(rows));
    }
    if (path === '/rest/v1/shared_itineraries' && request.method() === 'DELETE') {
      const token = url.searchParams.get('token')?.replace(/^eq\./, '');
      mock.shared = mock.shared.filter((item) => item.token !== token);
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/rest/v1/blocks') {
      if (request.method() === 'GET') return route.fulfill(json(mock.blocks));
      if (request.method() === 'DELETE') {
        const id = url.searchParams.get('blocked_id')?.replace(/^eq\./, '');
        mock.blocks = mock.blocks.filter((row) => row.blocked_id !== id);
        return route.fulfill({ status: 204, body: '' });
      }
      if (request.method() === 'POST') {
        mock.blocks.push({ blocked_id: String(input.blocked_id), blocked_name: String(input.blocked_name) });
        return route.fulfill({ status: 201, body: '' });
      }
    }
    if (path === '/rest/v1/reports') return route.fulfill({ status: 201, body: '' });

    // ── 회원탈퇴 ──
    if (path === '/storage/v1/object/list/photos') return route.fulfill(json([]));
    if (path === '/rest/v1/rpc/remaining_photo_objects') return route.fulfill(json(0));
    if (path === '/rest/v1/rpc/delete_my_account') return route.fulfill({ status: 204, body: '' });

    return route.fulfill(json({ message: `가짜 서버에 없는 경로: ${request.method()} ${path}` }, 404));
  });
  return mock;
}

/** 저장소(디버그 부품)를 써서 설정을 바꿔요. 페이지는 `?debug=1`로 열려 있어야 해요. */
export async function setPreference(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((next) => {
    const api = (window as unknown as { __ttotteona: { store: { updatePreferences: (fn: (p: Record<string, unknown>) => Record<string, unknown>) => void } } }).__ttotteona;
    api.store.updatePreferences((prefs) => ({ ...prefs, ...next }));
  }, patch);
}
