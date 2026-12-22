/**
 * 공유 일정 화면 ↔ Supabase 연결 (네트워크 없음 — 메모리 가짜 Supabase 클라이언트).
 * 클라우드가 설정된 빌드에서 훅이 쓰는 함수(src/features/shared/cloud.ts)와 서버 API(sharedApi.ts)를 확인해요.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { SAMPLE_SHARED } from '@/data/sampleShared';
import { type SharedItinerary, sharedItinerarySchema } from '@/domain/types';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const UID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const fake = vi.hoisted(() => ({
  client: null as unknown,
  auth: { status: 'signed-in', user: { id: '11111111-1111-4111-8111-111111111111', email: null }, recovery: false, linkError: null } as {
    status: string;
    user: { id: string; email: null } | null;
    recovery: boolean;
    linkError: null;
    kept?: boolean;
  },
}));

vi.mock('@/data/supabase/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/data/supabase/config')>()), isCloudConfigured: () => true }));
vi.mock('@/data/supabase/client', () => ({ getSupabase: async () => fake.client, isSupabaseLoaded: () => true }));
vi.mock('@/data/supabase/auth', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/data/supabase/auth')>()), getAuthState: () => fake.auth }));

// mock 다음에 불러와요
const { getSharedApi, NETWORK_ERROR } = await import('@/data/supabase/sharedApi');
const cloud = await import('@/features/shared/cloud');
const { isMine, findPublished, LOCAL_AUTHOR_ID } = await import('@/features/shared/model');

// ───────────── 가짜 Supabase ─────────────

interface Row {
  token: string;
  owner_id: string;
  author_name: string;
  title: string;
  month: string;
  days: number;
  style: string;
  payload: Record<string, unknown>;
  visibility: 'public' | 'link';
  origin_token: string | null;
  copies: number;
  created_at: string;
}

type Result = { data: unknown; error: { code?: string; message: string } | null };

class FakeSupabase {
  rows = new Map<string, Row>();
  reports: { reporter_id: string; shared_token: string; reason: string }[] = [];
  blocks: { blocker_id: string; blocked_id: string; blocked_name: string }[] = [];
  copiesBy = new Set<string>();
  calls: string[] = [];
  /** true면 모든 요청이 네트워크 오류를 돌려줘요 */
  down = false;
  private seq = 0;

  uid(): string | null {
    return fake.auth.status === 'signed-in' ? (fake.auth.user?.id ?? null) : null;
  }

  seed(shared: SharedItinerary, owner = OTHER, visibility: 'public' | 'link' = 'public'): Row {
    const row: Row = {
      token: shared.token,
      owner_id: owner,
      author_name: shared.author.name,
      title: shared.title,
      month: shared.month,
      days: shared.days,
      style: shared.companionStyle,
      payload: strip(shared),
      visibility,
      origin_token: null,
      copies: shared.copies,
      created_at: '2026-11-20T01:02:03.456789+00:00',
    };
    this.rows.set(row.token, row);
    return row;
  }

  toJson(row: Row): Record<string, unknown> {
    return {
      ...row.payload,
      token: row.token,
      title: row.title,
      month: row.month,
      days: row.days,
      author: { id: row.owner_id, name: row.author_name },
      visibility: row.visibility,
      copies: row.copies,
      isSample: false,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private fail(): Result {
    return { data: null, error: { message: 'fetch failed' } };
  }

  async rpc(name: string, args: Record<string, unknown>): Promise<Result> {
    this.calls.push(`rpc:${name}`);
    if (this.down) return this.fail();
    const uid = this.uid();
    if (name === 'list_public_shared') {
      const blocked = new Set(this.blocks.filter((b) => b.blocker_id === uid).map((b) => b.blocked_id));
      return { data: [...this.rows.values()].filter((r) => r.visibility === 'public' && !blocked.has(r.owner_id)).map((r) => this.toJson(r)), error: null };
    }
    if (name === 'get_shared_by_token') {
      const row = this.rows.get(String(args.p_token));
      return { data: row ? this.toJson(row) : null, error: null };
    }
    if (name === 'publish_shared') {
      if (!uid) return { data: null, error: { code: '28000', message: 'not authenticated' } };
      const payload = args.p_payload as Record<string, unknown>;
      if ('tripId' in payload) throw new Error('tripId는 서버로 보내지 않아요');
      const token = `srv${String(++this.seq).padStart(29, '0')}`;
      const row: Row = {
        token,
        owner_id: uid,
        author_name: String((payload.author as { name?: string } | undefined)?.name ?? ''),
        title: String(payload.title),
        month: String(payload.month),
        days: Number(payload.days),
        style: String(payload.companionStyle ?? ''),
        payload: strip(payload),
        visibility: args.p_visibility as 'public' | 'link',
        origin_token: (args.p_origin_token as string | null) ?? null,
        copies: 0,
        created_at: '2026-11-26T09:00:00.000+00:00',
      };
      this.rows.set(token, row);
      return { data: this.toJson(row), error: null };
    }
    if (name === 'copy_shared') {
      const row = this.rows.get(String(args.p_token));
      if (!row) return { data: null, error: null };
      if (uid && uid !== row.owner_id && !this.copiesBy.has(`${uid}:${row.token}`)) {
        this.copiesBy.add(`${uid}:${row.token}`);
        row.copies += 1;
      }
      return { data: this.toJson(row), error: null };
    }
    return { data: null, error: { message: `unknown rpc ${name}` } };
  }

  from(table: string): QueryBuilder {
    return new QueryBuilder(this, table);
  }
}

/** 서버가 payload에 남기지 않는 값을 빼요 (publish_shared의 v_clean) */
function strip(input: Record<string, unknown> | SharedItinerary): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };
  for (const key of ['token', 'author', 'visibility', 'copies', 'createdAt', 'isSample', 'tripId']) delete out[key];
  return out;
}

class QueryBuilder implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private filters: [string, unknown][] = [];
  private value: Record<string, unknown> | null = null;
  private returning = false;

  constructor(
    private db: FakeSupabase,
    private table: string,
  ) {}

  select(): this {
    if (this.op === 'select') this.op = 'select';
    else this.returning = true;
    return this;
  }
  insert(value: Record<string, unknown>): this {
    this.op = 'insert';
    this.value = value;
    return this;
  }
  update(value: Record<string, unknown>): this {
    this.op = 'update';
    this.value = value;
    return this;
  }
  delete(): this {
    this.op = 'delete';
    return this;
  }
  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }
  order(): this {
    return this;
  }

  then<A = Result, B = never>(onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null, onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(onFulfilled, onRejected);
  }

  private matches(row: Record<string, unknown>): boolean {
    return this.filters.every(([column, value]) => row[column] === value);
  }

  private run(): Result {
    const db = this.db;
    db.calls.push(`${this.op}:${this.table}`);
    if (db.down) return { data: null, error: { message: 'fetch failed' } };
    const uid = db.uid();
    if (this.table === 'shared_itineraries') {
      // RLS: 본인 행 또는 public
      const visible = [...db.rows.values()].filter((row) => row.visibility === 'public' || row.owner_id === uid);
      if (this.op === 'select') return { data: visible.filter((row) => this.matches(row as unknown as Record<string, unknown>)), error: null };
      if (this.op === 'update') {
        if (!uid) return { data: [], error: null };
        const targets = visible.filter((row) => row.owner_id === uid && this.matches(row as unknown as Record<string, unknown>));
        for (const key of Object.keys(this.value ?? {})) {
          if (!['author_name', 'title', 'month', 'days', 'style', 'payload', 'visibility'].includes(key)) return { data: null, error: { code: '42501', message: `permission denied for column ${key}` } };
        }
        targets.forEach((row) => Object.assign(row, this.value));
        return { data: this.returning ? targets.map((row) => ({ ...row })) : null, error: null };
      }
      if (this.op === 'delete') {
        visible.filter((row) => row.owner_id === uid && this.matches(row as unknown as Record<string, unknown>)).forEach((row) => db.rows.delete(row.token));
        return { data: null, error: null };
      }
    }
    if (this.table === 'reports' && this.op === 'insert') {
      if (!uid) return { data: null, error: { code: '42501', message: 'permission denied' } };
      const token = String(this.value?.shared_token);
      if (db.reports.some((r) => r.reporter_id === uid && r.shared_token === token)) return { data: null, error: { code: '23505', message: 'duplicate' } };
      db.reports.push({ reporter_id: uid, shared_token: token, reason: String(this.value?.reason) });
      return { data: null, error: null };
    }
    if (this.table === 'blocks') {
      if (!uid) return { data: null, error: { code: '42501', message: 'permission denied' } };
      if (this.op === 'insert') {
        db.blocks.push({ blocker_id: uid, blocked_id: String(this.value?.blocked_id), blocked_name: String(this.value?.blocked_name) });
        return { data: null, error: null };
      }
      if (this.op === 'select') {
        return { data: db.blocks.filter((b) => b.blocker_id === uid).map((b) => ({ blocked_id: b.blocked_id, blocked_name: b.blocked_name })), error: null };
      }
      if (this.op === 'delete') {
        db.blocks = db.blocks.filter((b) => !(b.blocker_id === uid && this.matches(b as unknown as Record<string, unknown>)));
        return { data: null, error: null };
      }
    }
    return { data: null, error: { message: `unsupported ${this.op} ${this.table}` } };
  }
}

// ───────────── 도우미 ─────────────

function makeShared(token: string, over: Partial<SharedItinerary> = {}): SharedItinerary {
  return sharedItinerarySchema.parse({
    token,
    title: `공유 ${token}`,
    author: { id: OTHER, name: '다른 여행자' },
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    timezone: 'Asia/Tokyo',
    month: '2026-10',
    days: 3,
    items: [{ day: 1, name: '기요미즈데라', category: '문화' }],
    visibility: 'public',
    createdAt: '2026-11-01T00:00:00.000Z',
    ...over,
  });
}

function shareableTrip(id = 'trip_a') {
  return makeTrip({
    id,
    name: '가을 도쿄',
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    places: [makePlace('p1', { name: '센소지', category: '문화' })],
    schedule: [makeItem('s1', 'p1', '2026-10-01', '09:00', '10:00')],
  });
}

let db: FakeSupabase;
let store: AppStore;

function signIn(id = UID) {
  fake.auth = { status: 'signed-in', user: { id, email: null }, recovery: false, linkError: null };
}
function signOut() {
  fake.auth = { status: 'signed-out', user: null, recovery: false, linkError: null };
}

beforeEach(async () => {
  db = new FakeSupabase();
  fake.client = db;
  signIn();
  store = new AppStore(new MemoryRepository());
  await store.init();
});
afterEach(async () => {
  await store.flush();
  vi.restoreAllMocks();
});

const opts = { visibility: 'link' as const, includeNotes: false };
const NOW = new Date('2026-11-26T09:00:00.000Z');

// ───────────── 작성자 ─────────────

describe('내 일정 판단 (isMine)', () => {
  it('기기 전용 공유(local)는 언제나 내 것, 서버 공유는 로그인한 계정 id와 같을 때만 내 것', () => {
    expect(isMine({ author: { id: LOCAL_AUTHOR_ID, name: '' } })).toBe(true);
    expect(isMine({ author: { id: UID, name: '' } })).toBe(false);
    expect(isMine({ author: { id: UID, name: '' } }, UID)).toBe(true);
    expect(isMine({ author: { id: OTHER, name: '' } }, UID)).toBe(false);
  });

  it('findPublished는 로그인한 계정의 공유본도 찾아요', () => {
    const list = [makeShared('aaaa1', { author: { id: UID, name: '나' }, tripId: 'trip_a' })];
    expect(findPublished(list, 'trip_a')).toBeUndefined();
    expect(findPublished(list, 'trip_a', UID)?.token).toBe('aaaa1');
  });
});

// ───────────── 목록 ─────────────

describe('목록 불러오기와 합치기', () => {
  it('서버 공개 일정 + 샘플 + 기기 전용 공개 일정을 겹치지 않게 합쳐요. 차단한 작성자는 빠져요', async () => {
    db.seed(makeShared('srvpub1'));
    db.seed(makeShared('srvlink1'), OTHER, 'link');
    db.seed(makeShared('srvbad1', { author: { id: '33333333-3333-4333-8333-333333333333', name: '차단됨' } }), '33333333-3333-4333-8333-333333333333');
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' } }));
    store.updatePreferences((p) => ({ ...p, blockedAuthors: [{ id: '33333333-3333-4333-8333-333333333333', name: '차단됨' }] }));
    const state = store.getState();

    const server = await cloud.loadCloudCatalog(getSharedApi(store), { signedIn: true, savedTokens: [], local: state.shared });
    expect(server.error).toBeNull();
    const catalog = cloud.mergeCloudCatalog({ server, local: state.shared, preferences: state.preferences, userId: UID });
    const tokens = catalog.discover.map((s) => s.token);
    expect(tokens).toContain('srvpub1');
    expect(tokens).toContain('devonly1');
    expect(tokens).not.toContain('srvlink1');
    expect(tokens).not.toContain('srvbad1');
    for (const sample of SAMPLE_SHARED) expect(tokens).toContain(sample.token);
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it('로그인하면 내가 서버에 올린 일정(링크만 포함)이 "내가 공유한 일정"에 나오고 기기의 여행 id가 붙어요', async () => {
    db.seed(makeShared('mine0001', { author: { id: UID, name: '나' } }), UID, 'link');
    db.seed(makeShared('mine0002', { author: { id: UID, name: '나' } }), UID, 'public');
    db.seed(makeShared('other001'));
    // 이 기기에서 올렸던 공유본 (여행 id 기억)
    store.putShared({ ...makeShared('mine0001', { author: { id: UID, name: '나' }, visibility: 'link' }), tripId: 'trip_a' });
    const state = store.getState();

    const server = await cloud.loadCloudCatalog(getSharedApi(store), { signedIn: true, savedTokens: [], local: state.shared });
    const catalog = cloud.mergeCloudCatalog({ server, local: state.shared, preferences: state.preferences, userId: UID });
    expect(catalog.mine.map((s) => s.token).sort()).toEqual(['mine0001', 'mine0002']);
    expect(catalog.mine.find((s) => s.token === 'mine0001')?.tripId).toBe('trip_a');
  });

  it('로그아웃 상태에서는 서버의 "내 일정"을 묻지 않고 기기 전용 공유만 내 것으로 보여요', async () => {
    signOut();
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' }, visibility: 'link' }));
    store.putShared(makeShared('cached01', { author: { id: UID, name: '나' } }));
    const state = store.getState();
    const server = await cloud.loadCloudCatalog(getSharedApi(store), { signedIn: false, savedTokens: [], local: state.shared });
    expect(db.calls).not.toContain('select:shared_itineraries');
    const catalog = cloud.mergeCloudCatalog({ server, local: state.shared, preferences: state.preferences, userId: null });
    expect(catalog.mine.map((s) => s.token)).toEqual(['devonly1']);
  });

  it('저장한 링크 공유는 토큰으로 서버에서 받아 와요', async () => {
    db.seed(makeShared('srvlink1'), OTHER, 'link');
    store.updatePreferences((p) => ({ ...p, savedShared: ['srvlink1', SAMPLE_SHARED[0]!.token] }));
    const state = store.getState();
    const server = await cloud.loadCloudCatalog(getSharedApi(store), { signedIn: true, savedTokens: state.preferences.savedShared, local: state.shared });
    const catalog = cloud.mergeCloudCatalog({ server, local: state.shared, preferences: state.preferences, userId: UID });
    expect(catalog.saved.map((s) => s.token).sort()).toEqual(['srvlink1', SAMPLE_SHARED[0]!.token].sort());
    expect(db.calls.filter((c) => c === 'rpc:get_shared_by_token')).toHaveLength(1);
  });

  it('서버에 닿지 못하면 안내 문구를 돌려주고 기기에 있는 일정(샘플 포함)으로 보여요', async () => {
    db.down = true;
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' } }));
    const state = store.getState();
    const server = await cloud.loadCloudCatalog(getSharedApi(store), { signedIn: true, savedTokens: [], local: state.shared });
    expect(server.error).toBe(NETWORK_ERROR);
    const catalog = cloud.mergeCloudCatalog({ server, local: state.shared, preferences: state.preferences, userId: UID });
    expect(catalog.discover.map((s) => s.token)).toContain('devonly1');
    expect(catalog.discover.length).toBe(1 + SAMPLE_SHARED.filter((s) => s.visibility === 'public').length);
    expect(catalog.mine.map((s) => s.token)).toEqual(['devonly1']);
  });
});

// ───────────── 링크로 열기 ─────────────

describe('링크로 열기 (fetchSharedCloud)', () => {
  it('서버에 있는 링크 공유를 열어요', async () => {
    db.seed(makeShared('srvlink1'), OTHER, 'link');
    const result = await cloud.fetchSharedCloud(getSharedApi(store), 'srvlink1', store.getState().shared);
    expect(result.kind).toBe('found');
    if (result.kind === 'found') expect(result.shared.author.id).toBe(OTHER);
  });

  it('서버가 없다고 하면 missing (공유가 멈췄어요)', async () => {
    const result = await cloud.fetchSharedCloud(getSharedApi(store), 'gone0001', store.getState().shared);
    expect(result).toEqual({ kind: 'missing' });
  });

  it('샘플과 기기 전용 공유는 서버에 묻지 않아요', async () => {
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' }, visibility: 'link' }));
    expect((await cloud.fetchSharedCloud(getSharedApi(store), SAMPLE_SHARED[0]!.token, store.getState().shared)).kind).toBe('found');
    expect((await cloud.fetchSharedCloud(getSharedApi(store), 'devonly1', store.getState().shared)).kind).toBe('found');
    expect(db.calls).toEqual([]);
  });

  it('네트워크 오류면 error (없다고 말하지 않아요)', async () => {
    db.down = true;
    const result = await cloud.fetchSharedCloud(getSharedApi(store), 'srvlink1', store.getState().shared);
    expect(result).toEqual({ kind: 'error', message: NETWORK_ERROR });
  });

  it('SDK를 못 불러왔을 때(오프라인)도 기기에 없으면 error', async () => {
    fake.client = null;
    const result = await cloud.fetchSharedCloud(getSharedApi(store), 'srvlink1', store.getState().shared);
    expect(result.kind).toBe('error');
  });

  it('원본 확인: 서버에 없으면 false, 연결 오류면 true(사라졌다고 단정하지 않아요)', async () => {
    db.seed(makeShared('origin01'));
    const api = getSharedApi(store);
    expect(await cloud.checkOriginCloud(api, 'origin01', [])).toBe(true);
    expect(await cloud.checkOriginCloud(api, 'gone0001', [])).toBe(false);
    db.down = true;
    expect(await cloud.checkOriginCloud(api, 'gone0002', [])).toBe(true);
  });
});

// ───────────── 공유하기 ─────────────

describe('공유하기 (publishCloud)', () => {
  it('로그인하지 않았으면 서버에 아무것도 보내지 않고 로그인 안내를 돌려줘요', async () => {
    signOut();
    const outcome = await cloud.publishCloud(getSharedApi(store), store, shareableTrip(), opts, { name: '나' }, null, NOW);
    expect(outcome).toEqual({ ok: false, reason: 'auth', message: '공유 링크를 만들려면 로그인해 주세요. 기기의 여행은 그대로예요.' });
    expect(db.calls).toEqual([]);
  });

  it('처음 공유하면 publish_shared로 올리고(여행 id는 보내지 않아요) 기기에 여행 id와 함께 기억해요', async () => {
    const outcome = await cloud.publishCloud(getSharedApi(store), store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.shared.author.id).toBe(UID);
    expect(outcome.link).toContain(`/shared/${outcome.shared.token}`);
    expect(db.rows.get(outcome.shared.token)?.visibility).toBe('link');
    const cached = store.getState().shared.find((s) => s.token === outcome.shared.token);
    expect(cached?.tripId).toBe('trip_a');
    expect(findPublished(store.getState().shared, 'trip_a', UID)?.token).toBe(outcome.shared.token);
  });

  it('같은 여행을 다시 공유하면 새 링크 없이 서버 행을 고쳐요 (토큰·복사 수 유지)', async () => {
    const api = getSharedApi(store);
    const first = await cloud.publishCloud(api, store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    if (!first.ok) throw new Error('first publish failed');
    db.rows.get(first.shared.token)!.copies = 5;
    const second = await cloud.publishCloud(api, store, shareableTrip(), { visibility: 'public', includeNotes: false }, { name: '나' }, UID, NOW);
    expect(second.ok && second.shared.token).toBe(first.shared.token);
    expect(db.rows.size).toBe(1);
    expect(db.rows.get(first.shared.token)?.visibility).toBe('public');
    expect(second.ok && second.shared.copies).toBe(5);
  });

  it('기억해 둔 공유본이 서버에서 지워졌으면 새로 올리고 옛 기억은 지워요', async () => {
    const api = getSharedApi(store);
    const first = await cloud.publishCloud(api, store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    if (!first.ok) throw new Error('first publish failed');
    db.rows.delete(first.shared.token); // 다른 기기에서 공유를 멈췄어요
    const second = await cloud.publishCloud(api, store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.shared.token).not.toBe(first.shared.token);
    expect(store.getState().shared.map((s) => s.token)).toEqual([second.shared.token]);
  });

  it('로그인 전에 기기에만 공유해 둔 여행은 서버로 올리고 기기 전용 공유본을 바꿔요', async () => {
    store.putShared({ ...makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' } }), tripId: 'trip_a' });
    const outcome = await cloud.publishCloud(getSharedApi(store), store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    expect(outcome.ok).toBe(true);
    expect(store.getState().shared.map((s) => s.token)).toEqual([outcome.ok ? outcome.shared.token : '']);
  });

  it('샘플·빈 여행은 서버에 묻기 전에 막아요 (기존 이유 그대로)', async () => {
    const outcome = await cloud.publishCloud(getSharedApi(store), store, makeTrip({ id: 'trip_e' }), opts, { name: '나' }, UID, NOW);
    expect(outcome).toEqual({ ok: false, reason: 'empty' });
    expect(db.calls).toEqual([]);
  });

  it('서버 오류면 reason error와 해요체 문구', async () => {
    db.down = true;
    const outcome = await cloud.publishCloud(getSharedApi(store), store, shareableTrip(), opts, { name: '나' }, UID, NOW);
    expect(outcome.ok).toBe(false);
    if (outcome.ok || outcome.reason !== 'error') throw new Error('expected error');
    expect(outcome.message).toMatch(/요\.$/);
    expect(store.getState().shared).toEqual([]);
  });
});

// ───────────── 공유 멈추기·링크 다시 만들기 ─────────────

describe('공유 멈추기·링크 다시 만들기', () => {
  it('서버 공유는 로그인해야 멈출 수 있어요. 로그아웃이면 링크가 열린 채로 남고 그렇게 알려요', async () => {
    db.seed(makeShared('mine0001', { author: { id: UID, name: '나' } }), UID);
    store.putShared(makeShared('mine0001', { author: { id: UID, name: '나' } }));
    signOut();
    const result = await cloud.unpublishCloud(getSharedApi(store), store, 'mine0001', null);
    expect(result).toEqual({ ok: false, message: '공유를 멈추려면 로그인해 주세요. 링크는 아직 열려 있어요.' });
    expect(db.rows.has('mine0001')).toBe(true);
    expect(store.getState().shared).toHaveLength(1);
  });

  it('로그인했으면 서버 행을 지우고 기기의 기억도 지워요', async () => {
    db.seed(makeShared('mine0001', { author: { id: UID, name: '나' } }), UID);
    store.putShared(makeShared('mine0001', { author: { id: UID, name: '나' } }));
    const result = await cloud.unpublishCloud(getSharedApi(store), store, 'mine0001', UID);
    expect(result).toEqual({ ok: true });
    expect(db.rows.has('mine0001')).toBe(false);
    expect(store.getState().shared).toEqual([]);
  });

  it('기기 전용 공유는 서버에 묻지 않고 지우고 되돌리기를 줘요', async () => {
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' } }));
    const result = await cloud.unpublishCloud(getSharedApi(store), store, 'devonly1', UID);
    expect(result.ok && typeof result.undo).toBe('function');
    expect(db.calls).toEqual([]);
    if (result.ok) result.undo?.();
    expect(store.getState().shared.map((s) => s.token)).toEqual(['devonly1']);
  });

  it('링크 다시 만들기: 새 행을 올리고 옛 행을 지워요. 저장 목록의 토큰도 옮겨요', async () => {
    db.seed(makeShared('mine0001', { author: { id: UID, name: '나' } }), UID, 'link');
    store.putShared({ ...makeShared('mine0001', { author: { id: UID, name: '나' }, visibility: 'link' }), tripId: 'trip_a' });
    store.updatePreferences((p) => ({ ...p, savedShared: ['mine0001'] }));
    const result = await cloud.reissueCloud(getSharedApi(store), store, 'mine0001', UID);
    expect(result.kind).toBe('done');
    if (result.kind !== 'done') return;
    expect(result.shared.token).not.toBe('mine0001');
    expect(result.shared.visibility).toBe('link');
    expect(db.rows.has('mine0001')).toBe(false);
    expect(db.rows.has(result.shared.token)).toBe(true);
    expect(store.getState().shared.find((s) => s.token === result.shared.token)?.tripId).toBe('trip_a');
    expect(store.getState().preferences.savedShared).toEqual([result.shared.token]);
  });

  it('링크 다시 만들기: 기기 전용 공유는 기존 기기 방식(local)으로 넘겨요', async () => {
    store.putShared(makeShared('devonly1', { author: { id: LOCAL_AUTHOR_ID, name: '나' } }));
    expect(await cloud.reissueCloud(getSharedApi(store), store, 'devonly1', UID)).toEqual({ kind: 'local' });
  });

  it('링크 다시 만들기: 로그아웃이면 실패 안내', async () => {
    db.seed(makeShared('mine0001', { author: { id: UID, name: '나' } }), UID);
    signOut();
    const result = await cloud.reissueCloud(getSharedApi(store), store, 'mine0001', null);
    expect(result.kind).toBe('failed');
    expect(db.rows.has('mine0001')).toBe(true);
  });
});

// ───────────── 신고·차단·복사 수 ─────────────

describe('신고·차단·복사 수', () => {
  it('로그인했으면 신고를 서버 reports에 넣어요. 같은 일정을 다시 신고해도 접수로 봐요', async () => {
    db.seed(makeShared('srvpub1'));
    const api = getSharedApi(store);
    expect(await cloud.reportCloud(api, 'srvpub1', '광고·스팸')).toEqual({ ok: true, message: '신고가 접수됐어요. 확인한 뒤 조치할게요.' });
    expect(await cloud.reportCloud(api, 'srvpub1', '광고·스팸')).toEqual({ ok: true, message: '신고가 접수됐어요. 확인한 뒤 조치할게요.' });
    expect(db.reports).toEqual([{ reporter_id: UID, shared_token: 'srvpub1', reason: '광고·스팸' }]);
  });

  it('로그아웃이면 신고는 로그인 안내, 서버에 보내지 않아요', async () => {
    signOut();
    const result = await cloud.reportCloud(getSharedApi(store), 'srvpub1', '광고·스팸');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('로그인');
    expect(db.reports).toEqual([]);
  });

  it('차단은 기기에 바로 적용하고 로그인했으면 서버 blocks에도 넣어요. 풀면 둘 다 풀려요', async () => {
    const api = getSharedApi(store);
    await api.block({ id: OTHER, name: '다른 여행자' });
    expect(store.getState().preferences.blockedAuthors.map((a) => a.id)).toEqual([OTHER]);
    expect(db.blocks).toEqual([{ blocker_id: UID, blocked_id: OTHER, blocked_name: '다른 여행자' }]);
    await api.unblock(OTHER);
    expect(store.getState().preferences.blockedAuthors).toEqual([]);
    expect(db.blocks).toEqual([]);
  });

  it('접속 표를 아직 못 받았으면(kept) 내 공유·차단 목록을 묻지 않고 못 받은 것으로 답해요. 비어 있다고 하지 않아요', async () => {
    const api = getSharedApi(store);
    const before = fake.auth;
    fake.auth = { ...before, kept: true };
    db.calls.length = 0;
    expect(await api.listMine()).toEqual({ ok: false, error: NETWORK_ERROR });
    expect(await api.listBlocks()).toEqual({ ok: false, error: NETWORK_ERROR });
    expect(db.calls).toEqual([]);
    fake.auth = before;
    expect((await api.listMine()).ok).toBe(true);
  });

  it('listBlocks는 서버 blocks(내 것만)를 읽고, 로그아웃이면 읽지 않고 빈 목록, 서버 오류면 실패예요', async () => {
    const api = getSharedApi(store);
    db.blocks.push({ blocker_id: UID, blocked_id: OTHER, blocked_name: '다른 여행자' }, { blocker_id: 'someone-else', blocked_id: '44444444-4444-4444-8444-444444444444', blocked_name: '남의 차단' });
    expect(await api.listBlocks()).toEqual({ ok: true, data: [{ id: OTHER, name: '다른 여행자' }], mode: 'cloud' });
    await api.unblock(OTHER);
    expect(await api.listBlocks()).toEqual({ ok: true, data: [], mode: 'cloud' });
    db.down = true;
    expect((await api.listBlocks()).ok).toBe(false);
    db.down = false;
    signOut();
    db.calls.length = 0;
    expect(await api.listBlocks()).toEqual({ ok: true, data: [], mode: 'local' });
    expect(db.calls).toEqual([]);
  });

  it('남의 서버 일정을 복사하면 copy_shared로 복사 수를 세요. 샘플·내 일정은 세지 않아요', async () => {
    db.seed(makeShared('srvpub1'));
    const api = getSharedApi(store);
    await cloud.countCopyCloud(api, makeShared('srvpub1'), UID);
    expect(db.rows.get('srvpub1')?.copies).toBe(1);
    db.calls = [];
    await cloud.countCopyCloud(api, SAMPLE_SHARED[0]!, UID);
    await cloud.countCopyCloud(api, makeShared('mine0001', { author: { id: UID, name: '나' } }), UID);
    expect(db.calls).toEqual([]);
  });
});
