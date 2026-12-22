/**
 * 클라우드 빌드 E2E용 가짜 Supabase (playwright.cloud.config.ts가 https://example-test.supabase.co로 빌드해요).
 * 실제 서버에는 아무것도 보내지 않아요: /auth/v1·/rest/v1·/storage/v1 요청을 모두 page.route로 받아서 흉내 내요.
 * 계정을 만들거나 메일을 보내는 일은 일어나지 않아요.
 *
 * 같이 편집(0005): 여러 브라우저 컨텍스트가 한 서버(createCloudServer)를 나눠 쓸 수 있어요.
 *   const server = createCloudServer();
 *   const a = await mockCloud(ownerContext, { signedIn: true, server });                   // USER (소유자)
 *   const b = await mockCloud(editorContext, { signedIn: true, server, user: SECOND_USER }); // 편집자
 * RPC(list_trips_v2·push_trip_v2·초대·멤버)와 Realtime 웹소켓(비공개 채널 trip:<owner>:<trip>, presence,
 * 서버 신호 trip_changed·members_changed)을 README §8 계약대로 흉내 내요.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { BrowserContext, Page, WebSocketRoute } from '@playwright/test';

export const CLOUD_ORIGIN = 'https://example-test.supabase.co';
export const USER_ID = '11111111-2222-4333-8444-555555555555';
export const USER_EMAIL = 'tester@example.com';
export const GOOD_PASSWORD = 'right-password-1';

/** 같이 편집 시험용 두 번째 계정 */
export const SECOND_USER = { id: '99999999-8888-4777-8666-555555555555', email: 'friend@example.com', name: '친구' };

export interface MockUser {
  id: string;
  email: string;
  /** 닉네임 (profiles.display_name) */
  name?: string;
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const EXP = Math.floor(Date.UTC(2030, 0, 1) / 1000);

function userObject(user: MockUser) {
  return { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
}

/** 모양만 맞춘 세션 (서명은 가짜 — 가짜 서버는 확인하지 않아요) */
export function sessionFor(user: MockUser) {
  const accessToken = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, exp: EXP })}.signature`;
  return { access_token: accessToken, token_type: 'bearer', expires_in: 3600, expires_at: EXP, refresh_token: `refresh-${user.id}`, user: userObject(user) };
}

const PRIMARY: MockUser = { id: USER_ID, email: USER_EMAIL, name: '여행자' };
export const SESSION = sessionFor(PRIMARY);

export interface CloudCall {
  method: string;
  /** /auth/v1/token 처럼 출처를 뺀 경로 */
  path: string;
  search: string;
  body: unknown;
  authorization: string;
  apikey: string;
}

export interface TripRow {
  owner_id: string;
  id: string;
  rev: number;
  updated_at: string;
  synced_at: string;
  deleted_at: string | null;
  payload: unknown;
  updated_by: string | null;
}

export interface InviteRow {
  id: string;
  owner_id: string;
  trip_id: string;
  kind: 'link' | 'email';
  role: 'editor';
  token: string | null;
  email: string | null;
  created_at: string;
  expires_at: string | null;
  max_uses: number;
  uses: number;
  revoked: boolean;
  accepted_by: string | null;
  declined: boolean;
}

/** 여러 컨텍스트가 함께 쓰는 가짜 서버 상태 */
export interface CloudServer {
  /** 소유자 id → (여행 id → 행) */
  trips: Map<string, Map<string, TripRow>>;
  /** `소유자/여행` → (user_id → 역할·들어온 시각). 소유자 행 포함 */
  members: Map<string, Map<string, { role: 'owner' | 'editor'; joined_at: string }>>;
  invites: InviteRow[];
  users: Map<string, MockUser>;
  /** public.photos: `소유자/사진 id` → 행 */
  photos: Map<string, Record<string, unknown>>;
  /** Storage photos 버킷: 경로 → 파일 */
  files: Map<string, Buffer>;
  /** 열린 Realtime 연결 */
  sockets: Set<RealtimeSocket>;
  /** 가짜 시계 (synced_at·초대 기한) */
  now: () => string;
  tripsOf: (ownerId: string) => Map<string, TripRow>;
  /** 서버 신호 보내기 (트리거 흉내) */
  broadcast: (topic: string, event: string, payload: Record<string, unknown>) => void;
}

interface RealtimeSocket {
  userId: string;
  ws: WebSocketRoute;
  /** topic(realtime: 접두사 포함) → join_ref */
  joined: Map<string, string>;
  /** topic → 내 presence meta */
  presence: Map<string, Record<string, unknown>>;
}

export function createCloudServer(): CloudServer {
  const server: CloudServer = {
    trips: new Map(),
    members: new Map(),
    invites: [],
    users: new Map(),
    photos: new Map(),
    files: new Map(),
    sockets: new Set(),
    now: () => new Date().toISOString(),
    tripsOf: (ownerId) => {
      let map = server.trips.get(ownerId);
      if (!map) {
        map = new Map();
        server.trips.set(ownerId, map);
      }
      return map;
    },
    broadcast: (topic, event, payload) => {
      const full = `realtime:${topic}`;
      for (const socket of server.sockets) {
        const joinRef = socket.joined.get(full);
        if (joinRef !== undefined) socket.ws.send(JSON.stringify([null, null, full, 'broadcast', { type: 'broadcast', event, payload }]));
      }
    },
  };
  return server;
}

export interface CloudMock {
  calls: CloudCall[];
  /** 서버의 trips 행 (이 계정이 소유자인 것, 여행 id → 행) */
  trips: Map<string, TripRow>;
  /** 함께 쓰는 서버 (다른 컨텍스트와 공유) */
  server: CloudServer;
  user: MockUser;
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
export async function mockCloud(
  context: BrowserContext,
  options: { signedIn?: boolean; user?: MockUser; server?: CloudServer; provider?: 'kakao' | 'google' | 'apple'; firstRun?: boolean; oauthReturn?: boolean } = {},
): Promise<CloudMock> {
  const server = options.server ?? createCloudServer();
  const me: MockUser = options.user ?? PRIMARY;
  server.users.set(me.id, me);
  const meUser = userObject(me);
  const meSession = sessionFor(me);
  const mock: CloudMock = {
    calls: [],
    trips: server.tripsOf(me.id),
    server,
    user: me,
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
    }, options.provider ? { ...meSession, user: { ...meUser, app_metadata: { provider: options.provider } } } : meSession);
  }
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => handleRealtime(server, me.id, ws));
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
    if (path === '/auth/v1/signup') return route.fulfill(json({ ...meUser, email: input.email, identities: [{}], confirmation_sent_at: '2026-11-26T00:00:00Z' }));
    if (path === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') return route.fulfill(json(meSession));
      if (url.searchParams.get('grant_type') === 'pkce') return route.fulfill(json({ ...meSession, user: { ...meUser, app_metadata: { provider: mock.oauthProvider ?? 'google' } } }));
      if (input.password === GOOD_PASSWORD) return route.fulfill(json(meSession));
      return route.fulfill(json({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400));
    }
    if (path === '/auth/v1/recover') return route.fulfill(json({}));
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (path === '/auth/v1/user') return route.fulfill(json(meUser));
    // 구글 로그인: SDK가 이 주소로 화면을 넘겨요(PKCE). 실제 구글로는 가지 않고 빈 화면을 돌려줘요.
    if (path === '/auth/v1/authorize') mock.oauthProvider = url.searchParams.get('provider');
    if (path === '/auth/v1/authorize' && options.oauthReturn) {
      const back = new URL(url.searchParams.get('redirect_to') ?? '');
      back.searchParams.set('code', 'mock-auth-code');
      return route.fulfill({ status: 302, headers: { location: back.href }, body: '' });
    }
    if (path === '/auth/v1/authorize') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>google</title>' });

    // ── 여행 동기화·같이 편집 (README §8) ──
    if (path === '/rest/v1/trips') {
      if (mock.failTrips) return route.fulfill(json({ code: 'XX000', message: 'boom' }, 500));
      // 소유자·멤버 읽기 RLS. owner_id·id 필터(eq.)를 지켜요
      const owner = url.searchParams.get('owner_id')?.replace(/^eq\./, '');
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const rows = visibleRows(server, me.id).filter((row) => (!owner || row.owner_id === owner) && (!id || row.id === id));
      return route.fulfill(json(rows.map(({ owner_id, id: rowId, rev, updated_at, deleted_at, payload, updated_by }) => ({ owner_id, id: rowId, rev, updated_at, deleted_at, payload, updated_by }))));
    }
    if (path === '/rest/v1/trip_members') {
      // 읽기 RLS: 내가 소유자인 여행의 줄과 내 줄. owner_id=eq.·role=neq. 필터를 지켜요
      const owner = url.searchParams.get('owner_id')?.replace(/^eq\./, '');
      const notRole = url.searchParams.get('role')?.replace(/^neq\./, '');
      const rows: { owner_id: string; trip_id: string; user_id: string; role: string; joined_at: string }[] = [];
      for (const [key, map] of server.members) {
        const [ownerId = '', tripId = ''] = key.split('/');
        for (const [userId, info] of map) {
          if (ownerId !== me.id && userId !== me.id) continue;
          if (owner && ownerId !== owner) continue;
          if (notRole && info.role === notRole) continue;
          rows.push({ owner_id: ownerId, trip_id: tripId, user_id: userId, role: info.role, joined_at: info.joined_at });
        }
      }
      return route.fulfill(json(rows));
    }
    if (path === '/rest/v1/profiles') {
      // 내 닉네임(profiles.display_name): 본인 줄만 읽고 써요. 닉네임은 server.users의 name으로 둬요
      const self = server.users.get(me.id);
      if (request.method() === 'GET') {
        const row = { display_name: self?.name ?? '' };
        return route.fulfill(request.headers().accept?.includes('vnd.pgrst.object') ? json(row) : json([row]));
      }
      if (request.method() === 'PATCH' && self) {
        self.name = String(input.display_name ?? '');
        return route.fulfill(json([{ display_name: self.name }]));
      }
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const result = collabRpc(server, me.id, path.slice('/rest/v1/rpc/'.length), input, url, mock);
      if (result) return route.fulfill(result);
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
    const photo = photoApi(server, me.id, request.method(), url, request.postDataBuffer(), input, headers.accept ?? '');
    if (photo) return route.fulfill(photo);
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

// ───────────── 같이 편집 흉내 (supabase/README.md §8) ─────────────

type Fulfill = { status: number; contentType?: string; body: string };

const memberKey = (ownerId: string, tripId: string) => `${ownerId}/${tripId}`;
const pgError = (code: string, message: string): Fulfill => json({ code, message, details: null, hint: null }, 400);

function roleOf(server: CloudServer, userId: string, row: Pick<TripRow, 'owner_id' | 'id'>): 'owner' | 'editor' | null {
  if (row.owner_id === userId) return 'owner';
  const role = server.members.get(memberKey(row.owner_id, row.id))?.get(userId)?.role;
  return role === 'editor' ? 'editor' : null;
}

function visibleRows(server: CloudServer, userId: string): TripRow[] {
  const rows: TripRow[] = [];
  for (const map of server.trips.values()) for (const row of map.values()) if (roleOf(server, userId, row)) rows.push(row);
  return rows.sort((a, b) => (a.owner_id + a.id < b.owner_id + b.id ? -1 : 1));
}

function hasOtherMembers(server: CloudServer, ownerId: string, tripId: string): boolean {
  return [...(server.members.get(memberKey(ownerId, tripId))?.keys() ?? [])].some((userId) => userId !== ownerId);
}

function topicOf(ownerId: string, tripId: string): string {
  return `trip:${ownerId}:${tripId}`;
}

function ensureOwnerMember(server: CloudServer, ownerId: string, tripId: string): void {
  const key = memberKey(ownerId, tripId);
  const map = server.members.get(key) ?? new Map();
  if (!map.has(ownerId)) map.set(ownerId, { role: 'owner', joined_at: server.now() });
  server.members.set(key, map);
}

/** 멤버 넣기 (collab_add_member 흉내): joined | already_member | member_limit */
function addMember(server: CloudServer, ownerId: string, tripId: string, userId: string): 'joined' | 'already_member' | 'member_limit' {
  if (userId === ownerId) return 'already_member';
  ensureOwnerMember(server, ownerId, tripId);
  const map = server.members.get(memberKey(ownerId, tripId))!;
  if (map.has(userId)) return 'already_member';
  if (map.size >= 10) return 'member_limit';
  map.set(userId, { role: 'editor', joined_at: server.now() });
  server.broadcast(topicOf(ownerId, tripId), 'members_changed', { owner_id: ownerId, trip_id: tripId, user_id: userId, change: 'joined' });
  return 'joined';
}

function removeMemberRow(server: CloudServer, ownerId: string, tripId: string, userId: string): boolean {
  const map = server.members.get(memberKey(ownerId, tripId));
  if (!map || userId === ownerId || !map.delete(userId)) return false;
  server.broadcast(topicOf(ownerId, tripId), 'members_changed', { owner_id: ownerId, trip_id: tripId, user_id: userId, change: 'left' });
  return true;
}

function writeTrip(server: CloudServer, writer: string, ownerId: string, input: Record<string, unknown>, row: TripRow | undefined): number {
  const id = String(input.p_id);
  const rev = (row?.rev ?? 0) + 1;
  const deleted = input.p_deleted === true;
  const now = server.now();
  server.tripsOf(ownerId).set(id, { owner_id: ownerId, id, rev, updated_at: String(input.p_updated_at ?? now), synced_at: now, deleted_at: deleted ? now : null, payload: deleted ? null : input.p_payload, updated_by: writer });
  if (row && hasOtherMembers(server, ownerId, id)) server.broadcast(topicOf(ownerId, id), 'trip_changed', { owner_id: ownerId, trip_id: id, rev, updated_by: writer, deleted });
  return rev;
}

/** 여행 사진(public.photos 행과 Storage 파일). 본인 폴더·본인 행만 되는 RLS도 흉내 내요 */
function photoApi(server: CloudServer, me: string, method: string, url: URL, raw: Buffer | null, input: Record<string, unknown>, accept: string) {
  const bucket = '/storage/v1/object/photos';
  if (url.pathname === bucket && method === 'DELETE') {
    for (const file of input.prefixes as string[]) if (file.startsWith(`${me}/`)) server.files.delete(file);
    return json([]);
  }
  if (url.pathname.startsWith(`${bucket}/`)) {
    const file = decodeURIComponent(url.pathname.slice(bucket.length + 1));
    if (!file.startsWith(`${me}/`)) return json({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }, 400);
    if (method === 'GET') {
      const found = server.files.get(file);
      return found ? { status: 200, contentType: 'image/jpeg', body: found } : json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
    }
    // multipart의 마지막 칸이 파일이에요
    const body = raw ?? Buffer.alloc(0);
    const boundary = body.subarray(0, body.indexOf('\r\n'));
    const end = body.lastIndexOf(Buffer.concat([Buffer.from('\r\n'), boundary]));
    const start = body.lastIndexOf('Content-Type: image/jpeg\r\n\r\n') + 'Content-Type: image/jpeg\r\n\r\n'.length;
    server.files.set(file, body.subarray(start, end));
    return json({ Id: file, Key: `photos/${file}` });
  }
  if (url.pathname !== '/rest/v1/photos') return null;
  const eq = (name: string) => url.searchParams.get(name)?.replace(/^eq\./, '');
  if (method === 'POST') {
    const row = { ...input, updated_at: server.now() };
    server.photos.set(`${me}/${String(input.id)}`, row);
    return json(accept.includes('vnd.pgrst.object') ? row : [row], 201);
  }
  if (method === 'PATCH') {
    const row = server.photos.get(`${me}/${eq('id') ?? ''}`);
    if (!row || row.updated_at !== eq('updated_at')) return json([]);
    Object.assign(row, input, { updated_at: server.now() });
    return json([row]);
  }
  const list = /^in\.\((.*)\)$/.exec(url.searchParams.get('id') ?? '')?.[1]?.split(',').map((id) => id.replace(/^"|"$/g, ''));
  const mine = [...server.photos.entries()].filter(([key, row]) => key.startsWith(`${me}/`) && (!list || list.includes(String(row.id))));
  if (method === 'DELETE') {
    mine.forEach(([key]) => server.photos.delete(key));
    return { status: 204, contentType: 'application/json', body: '' };
  }
  return json(mine.map(([, row]) => row));
}

function inviteUsable(server: CloudServer, invite: InviteRow): boolean {
  const trip = server.tripsOf(invite.owner_id).get(invite.trip_id);
  return !invite.revoked && (invite.expires_at === null || invite.expires_at > server.now()) && invite.uses < invite.max_uses && !!trip && trip.deleted_at === null;
}

function joinResult(server: CloudServer, userId: string, invite: InviteRow): Record<string, unknown> {
  const outcome = addMember(server, invite.owner_id, invite.trip_id, userId);
  if (outcome === 'member_limit') return { ok: false, reason: 'member_limit' };
  if (outcome === 'joined') invite.uses += 1;
  const role = invite.owner_id === userId ? 'owner' : 'editor';
  return { ok: true, owner_id: invite.owner_id, trip_id: invite.trip_id, role, already_member: outcome === 'already_member' };
}

/** 같이 편집 RPC. 모르는 이름이면 null (공유 일정 등 아래 처리로 넘겨요) */
function collabRpc(server: CloudServer, me: string, name: string, input: Record<string, unknown>, url: URL, mock: CloudMock): Fulfill | null {
  switch (name) {
    case 'list_trips_v2': {
      if (mock.failTrips) return json({ code: 'XX000', message: 'boom' }, 500);
      const since = typeof input.p_since === 'string' ? input.p_since : null;
      const rows = visibleRows(server, me)
        .filter((row) => !since || row.synced_at > since)
        .map((row) => ({ ...row, role: roleOf(server, me, row) }));
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? rows.length);
      return json(rows.slice(offset, offset + limit));
    }
    case 'push_trip': {
      // 옛 번들: 내 여행만. 나 말고 멤버가 있으면 TD001
      const id = String(input.p_id);
      if (hasOtherMembers(server, me, id)) return pgError('TD001', 'shared_trip_requires_v2');
      const row = server.tripsOf(me).get(id);
      if ((row?.rev ?? null) !== (input.p_expected_rev ?? null)) return json({ ok: false, current: row ?? null });
      return json({ ok: true, rev: writeTrip(server, me, me, input, row) });
    }
    case 'push_trip_v2': {
      const ownerId = typeof input.p_owner_id === 'string' ? input.p_owner_id : me;
      const id = String(input.p_id);
      const row = server.tripsOf(ownerId).get(id);
      const role = ownerId === me ? 'owner' : row ? roleOf(server, me, row) : null;
      if (!role) return pgError('TD002', 'no_trip_access');
      if (input.p_deleted === true && role !== 'owner') return pgError('TD003', 'role_forbidden');
      if (!row) {
        if (input.p_expected_rev !== null && input.p_expected_rev !== undefined) return json({ ok: false, current: null });
        return json({ ok: true, rev: writeTrip(server, me, ownerId, input, undefined) });
      }
      if (row.rev !== input.p_expected_rev || (row.deleted_at !== null && role !== 'owner')) return json({ ok: false, current: row });
      return json({ ok: true, rev: writeTrip(server, me, ownerId, input, row) });
    }
    case 'create_trip_link_invite': {
      const tripId = String(input.p_trip_id);
      const trip = server.tripsOf(me).get(tripId);
      if (!trip || trip.deleted_at) return pgError('TD002', 'no_trip_access');
      for (const invite of server.invites) if (invite.owner_id === me && invite.trip_id === tripId && invite.kind === 'link') invite.revoked = true;
      const now = server.now();
      const invite: InviteRow = {
        id: randomUUID(),
        owner_id: me,
        trip_id: tripId,
        kind: 'link',
        role: 'editor',
        token: randomBytes(32).toString('hex'),
        email: null,
        created_at: now,
        expires_at: new Date(Date.parse(now) + 7 * 86_400_000).toISOString(),
        max_uses: 10,
        uses: 0,
        revoked: false,
        accepted_by: null,
        declined: false,
      };
      server.invites.push(invite);
      ensureOwnerMember(server, me, tripId);
      return json({ invite_id: invite.id, token: invite.token, role: 'editor', expires_at: invite.expires_at, max_uses: 10 });
    }
    case 'revoke_trip_invite': {
      const invite = server.invites.find((item) => item.id === input.p_invite_id && item.owner_id === me && !item.revoked && !item.accepted_by && !item.declined);
      if (invite) invite.revoked = true;
      return json(Boolean(invite));
    }
    case 'list_trip_invites':
      return json(
        server.invites
          .filter((item) => item.owner_id === me && item.trip_id === input.p_trip_id && !item.revoked && !item.accepted_by && !item.declined)
          .map((item) => ({ id: item.id, kind: item.kind, role: item.role, email: item.email, created_at: item.created_at, expires_at: item.expires_at, max_uses: item.max_uses, uses: item.uses, usable: (item.expires_at === null || item.expires_at > server.now()) && item.uses < item.max_uses })),
      );
    case 'get_trip_invite':
    case 'accept_trip_invite': {
      const invite = server.invites.find((item) => item.kind === 'link' && item.token === input.p_token);
      if (!invite) return json({ ok: false, reason: 'invalid' });
      const trip = server.tripsOf(invite.owner_id).get(invite.trip_id);
      const member = roleOf(server, me, { owner_id: invite.owner_id, id: invite.trip_id }) !== null;
      if (!inviteUsable(server, invite) && !(name === 'accept_trip_invite' && member && trip && !trip.deleted_at)) return json({ ok: false, reason: 'expired' });
      if (name === 'accept_trip_invite') return json(joinResult(server, me, invite));
      const count = server.members.get(memberKey(invite.owner_id, invite.trip_id))?.size ?? 1;
      return json({ ok: true, trip_title: String((trip?.payload as { name?: string } | null)?.name ?? '').slice(0, 60), owner_name: server.users.get(invite.owner_id)?.name ?? '', role: 'editor', expires_at: invite.expires_at, already_member: member, full: !member && count >= 10 });
    }
    case 'invite_trip_member_by_email': {
      const email = String(input.p_email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return pgError('22023', 'invalid_email');
      const tripId = String(input.p_trip_id);
      const trip = server.tripsOf(me).get(tripId);
      if (!trip || trip.deleted_at) return pgError('TD002', 'no_trip_access');
      const pending = server.invites.filter((item) => item.owner_id === me && item.trip_id === tripId && item.kind === 'email' && !item.revoked && !item.accepted_by && !item.declined);
      let invite = pending.find((item) => item.email === email);
      if (!invite) {
        if (pending.length >= 20) return pgError('TD004', 'limit_reached');
        invite = { id: randomUUID(), owner_id: me, trip_id: tripId, kind: 'email', role: 'editor', token: null, email, created_at: server.now(), expires_at: null, max_uses: 1, uses: 0, revoked: false, accepted_by: null, declined: false };
        server.invites.push(invite);
      }
      ensureOwnerMember(server, me, tripId);
      return json({ ok: true, invite_id: invite.id });
    }
    case 'list_my_email_invites': {
      const email = server.users.get(me)?.email.toLowerCase();
      return json(
        server.invites
          .filter((item) => item.kind === 'email' && item.email === email && !item.revoked && !item.accepted_by && !item.declined && item.owner_id !== me)
          .filter((item) => roleOf(server, me, { owner_id: item.owner_id, id: item.trip_id }) === null)
          .flatMap((item) => {
            const trip = server.tripsOf(item.owner_id).get(item.trip_id);
            if (!trip || trip.deleted_at) return [];
            return [{ invite_id: item.id, owner_id: item.owner_id, trip_id: item.trip_id, trip_title: String((trip.payload as { name?: string } | null)?.name ?? '').slice(0, 60), owner_name: server.users.get(item.owner_id)?.name ?? '', role: item.role, created_at: item.created_at }];
          }),
      );
    }
    case 'accept_email_invite': {
      const email = server.users.get(me)?.email.toLowerCase();
      const invite = server.invites.find((item) => item.id === input.p_invite_id && item.kind === 'email' && item.email === email);
      if (!invite) return json({ ok: false, reason: 'invalid' });
      if (invite.revoked || invite.declined || (invite.accepted_by && invite.accepted_by !== me)) return json({ ok: false, reason: 'expired' });
      const result = joinResult(server, me, { ...invite, max_uses: Number.MAX_SAFE_INTEGER });
      if (result.ok) invite.accepted_by = me;
      return json(result);
    }
    case 'decline_email_invite': {
      const email = server.users.get(me)?.email.toLowerCase();
      const invite = server.invites.find((item) => item.id === input.p_invite_id && item.kind === 'email' && item.email === email && !item.revoked && !item.accepted_by && !item.declined);
      if (invite) invite.declined = true;
      return json(Boolean(invite));
    }
    case 'list_trip_members': {
      const ownerId = String(input.p_owner_id);
      const tripId = String(input.p_trip_id);
      if (!server.tripsOf(ownerId).has(tripId) || !roleOf(server, me, { owner_id: ownerId, id: tripId })) return pgError('TD002', 'no_trip_access');
      const map = server.members.get(memberKey(ownerId, tripId)) ?? new Map();
      const owner = { user_id: ownerId, display_name: server.users.get(ownerId)?.name ?? '', role: 'owner', joined_at: map.get(ownerId)?.joined_at ?? null, is_me: ownerId === me };
      const rest = [...map.entries()]
        .filter(([userId]) => userId !== ownerId)
        .sort((a, b) => (a[1].joined_at < b[1].joined_at ? -1 : 1))
        .map(([userId, value]) => ({ user_id: userId, display_name: server.users.get(userId)?.name ?? '', role: value.role, joined_at: value.joined_at, is_me: userId === me }));
      return json([owner, ...rest]);
    }
    case 'remove_trip_member': {
      if (input.p_user_id === me) return pgError('TD003', 'role_forbidden');
      return json(removeMemberRow(server, me, String(input.p_trip_id), String(input.p_user_id)));
    }
    case 'leave_trip': {
      if (input.p_owner_id === me) return pgError('TD003', 'role_forbidden');
      return json(removeMemberRow(server, String(input.p_owner_id), String(input.p_trip_id), me));
    }
    case 'can_join_trip_topic':
      return json(canJoinTopic(server, me, String(input.p_topic ?? '')));
    default:
      return null;
  }
}

function canJoinTopic(server: CloudServer, userId: string, topic: string): boolean {
  const match = /^trip:([0-9a-f-]{36}):(.+)$/.exec(topic);
  if (!match) return false;
  const row = server.tripsOf(match[1]!).get(match[2]!);
  return !!row && row.deleted_at === null && roleOf(server, userId, row) !== null;
}

/**
 * Realtime 웹소켓 (Phoenix vsn 2.0.0, JSON 배열 [join_ref, ref, topic, event, payload]).
 * phx_join(비공개 채널 권한 검사)·heartbeat·access_token·presence track/untrack·phx_leave를 받아요.
 * 클라이언트 broadcast 보내기는 막아요(서버 신호만, README §8-5).
 */
function handleRealtime(server: CloudServer, userId: string, ws: WebSocketRoute): void {
  const socket: RealtimeSocket = { userId, ws, joined: new Map(), presence: new Map() };
  server.sockets.add(socket);
  const send = (message: unknown[]) => ws.send(JSON.stringify(message));
  const reply = (joinRef: string | null, ref: string | null, topic: string, status: 'ok' | 'error', response: Record<string, unknown> = {}) => send([joinRef, ref, topic, 'phx_reply', { status, response }]);
  const peersOn = (topic: string) => [...server.sockets].filter((other) => other.joined.has(topic));
  const stateOf = (topic: string) => {
    const state: Record<string, { metas: Record<string, unknown>[] }> = {};
    for (const other of peersOn(topic)) {
      const meta = other.presence.get(topic);
      if (meta) state[other.userId] = { metas: [meta] };
    }
    return state;
  };
  const diff = (topic: string, joins: Record<string, unknown>, leaves: Record<string, unknown>) => {
    for (const other of peersOn(topic)) other.ws.send(JSON.stringify([other.joined.get(topic) ?? null, null, topic, 'presence_diff', { joins, leaves }]));
  };
  const untrack = (topic: string) => {
    const old = socket.presence.get(topic);
    if (!old) return;
    socket.presence.delete(topic);
    diff(topic, {}, { [userId]: { metas: [old] } });
  };
  const leave = (topic: string) => {
    untrack(topic);
    socket.joined.delete(topic);
  };

  ws.onMessage((raw) => {
    let message: unknown;
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
    } catch {
      return; // 바이너리 broadcast 보내기 등은 받지 않아요
    }
    if (!Array.isArray(message)) return;
    const [joinRef, ref, topic, event, payload] = message as [string | null, string | null, string, string, Record<string, unknown>];
    if (topic === 'phoenix' && event === 'heartbeat') return reply(null, ref, topic, 'ok');
    if (event === 'phx_join') {
      const config = (payload?.config ?? {}) as { private?: boolean };
      const name = topic.replace(/^realtime:/, '');
      if (!config.private || !canJoinTopic(server, userId, name)) return reply(joinRef, ref, topic, 'error', { reason: 'Unauthorized: You do not have permissions to read from this Channel topic' });
      socket.joined.set(topic, joinRef ?? '');
      reply(joinRef, ref, topic, 'ok', { postgres_changes: [] });
      send([joinRef, null, topic, 'presence_state', stateOf(topic)]);
      return;
    }
    if (event === 'phx_leave') {
      leave(topic);
      return reply(joinRef, ref, topic, 'ok');
    }
    if (event === 'access_token') return reply(joinRef, ref, topic, 'ok');
    if (event === 'presence' && socket.joined.has(topic)) {
      if (payload?.event === 'track') {
        const old = socket.presence.get(topic);
        const meta = { ...((payload.payload ?? {}) as Record<string, unknown>), phx_ref: randomUUID() };
        socket.presence.set(topic, meta);
        reply(joinRef, ref, topic, 'ok');
        diff(topic, { [userId]: { metas: [meta] } }, old ? { [userId]: { metas: [old] } } : {});
        return;
      }
      if (payload?.event === 'untrack') {
        untrack(topic);
        return reply(joinRef, ref, topic, 'ok');
      }
    }
    if (event === 'broadcast') return reply(joinRef, ref, topic, 'error', { reason: 'broadcast is server-only' });
    return reply(joinRef, ref, topic, 'ok');
  });
  ws.onClose(() => {
    for (const topic of [...socket.joined.keys()]) leave(topic);
    server.sockets.delete(socket);
  });
}
