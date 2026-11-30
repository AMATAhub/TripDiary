/**
 * 같이 편집 동기화 (네트워크 없음 — 여러 계정이 함께 쓰는 메모리 가짜 서버).
 * - 경비·준비물 3방향 병합과 충돌 고르기
 * - v2 경로: 소유자·역할은 동기화 메타에만, 남의 여행은 ownerId를 붙여 올려요
 * - 접근을 잃으면(빠짐·나감·소유자 삭제·TD002) 새 id 사본으로 남기고 내 계정에 다시 올리지 않아요
 * - 편집자가 기기에서 지우면 서버 삭제 대신 나가기(leave_trip)
 */
import { describe, expect, it } from 'vitest';
import { type Expense, type PackingItem, type Trip, expenseSchema, packingItemSchema, tripSchema } from '@/domain/types';
import { CloudSync, LOCAL_ONLY_KEY, type LocalTrips, type SyncMeta, applyConflictChoice, mergeWithBase } from '@/data/supabase/sync';
import type { PushInput, PushResult, RemoteTripRecord, RemoteTrips } from '@/data/supabase/remoteTrips';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const T3 = '2026-11-04T00:00:00.000Z';

const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const EDITOR = 'bbbbbbbb-0000-4000-8000-000000000002';

const exp = (id: string, at = T0, over: Partial<Expense> = {}): Expense =>
  expenseSchema.parse({ id, title: `경비 ${id}`, amount: 1000, currency: 'KRW', category: '식사', date: '2026-12-01', createdAt: T0, updatedAt: at, ...over });
const pack = (id: string, at: string | undefined = T0, over: Partial<PackingItem> = {}): PackingItem => packingItemSchema.parse({ id, text: `준비물 ${id}`, updatedAt: at, ...over });

function makeTrip(id: string, patch: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id,
    name: `여행 ${id}`,
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    timezone: 'Asia/Tokyo',
    places: [{ id: 'p1', name: '기요미즈데라', updatedAt: T0 }],
    expenses: [exp('e1'), exp('e2')],
    packing: [pack('k1'), pack('k2')],
    rev: 1,
    createdAt: T0,
    updatedAt: T0,
    ...patch,
  });
}

const bump = (trip: Trip, at: string, patch: Partial<Trip>): Trip => ({ ...trip, ...patch, rev: trip.rev + 1, updatedAt: at });
const ids = (list: readonly { id: string }[] | undefined) => (list ?? []).map((item) => item.id).sort();

// ─────────────────── 경비·준비물 3방향 병합 ───────────────────

describe('mergeWithBase — 경비·준비물 항목 단위', () => {
  const base = makeTrip('t');

  it('양쪽이 서로 다른 경비를 더하고 고쳐도 둘 다 남고 충돌이 아니에요', () => {
    const local = bump(base, T1, { expenses: [exp('e1', T1, { amount: 5000 }), exp('e2'), exp('mine', T1)] });
    const remote = bump(base, T2, { expenses: [exp('e1'), exp('e2', T2, { amount: 7000 }), exp('theirs', T2)] });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    expect(ids(trip.expenses)).toEqual(['e1', 'e2', 'mine', 'theirs']);
    expect(trip.expenses?.find((item) => item.id === 'e1')?.amount).toBe(5000);
    expect(trip.expenses?.find((item) => item.id === 'e2')?.amount).toBe(7000);
    expect(conflicts).toEqual([]);
  });

  it('여행 필드 비교에서 경비·준비물은 빠져요 (목록만 바뀌면 trip 충돌이 아니에요)', () => {
    const local = bump(base, T1, { packing: [...(base.packing ?? []), pack('mine', T1)] });
    const remote = bump(base, T2, { expenses: [...(base.expenses ?? []), exp('theirs', T2)] });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    expect(conflicts.map((conflict) => conflict.kind)).not.toContain('trip');
    expect(ids(trip.packing)).toEqual(['k1', 'k2', 'mine']);
    expect(ids(trip.expenses)).toEqual(['e1', 'e2', 'theirs']);
  });

  it('같은 경비를 양쪽에서 다르게 고치면 나중 것을 먼저 고르고 충돌로 알려요 — 고르기로 바꿀 수 있어요', () => {
    const local = bump(base, T1, { expenses: [exp('e1', T3, { amount: 5000 }), exp('e2')] });
    const remote = bump(base, T2, { expenses: [exp('e1', T2, { amount: 7000 }), exp('e2')] });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    expect(trip.expenses?.find((item) => item.id === 'e1')?.amount).toBe(5000);
    expect(conflicts).toHaveLength(1);
    const conflict = conflicts[0]!;
    expect(conflict).toMatchObject({ kind: 'expense', id: 'e1', chosen: 'local', key: 't:expense:e1' });
    const chosen = applyConflictChoice(trip, conflict, 'remote');
    expect(chosen.expenses?.find((item) => item.id === 'e1')?.amount).toBe(7000);
    expect(ids(chosen.expenses)).toEqual(['e1', 'e2']);
  });

  it('준비물 충돌(updatedAt 없는 옛 항목 포함)도 고를 수 있어요', () => {
    const old = makeTrip('t', { packing: [packingItemSchema.parse({ id: 'k1', text: '여권' })] });
    const local = bump(old, T1, { packing: [pack('k1', T1, { text: '여권', done: true })] });
    const remote = bump(old, T2, { packing: [pack('k1', T2, { text: '여권 사본' })] });
    const { trip, conflicts } = mergeWithBase(old, local, remote);
    expect(conflicts.map((conflict) => [conflict.kind, conflict.id, conflict.chosen])).toEqual([['packing', 'k1', 'remote']]);
    expect(trip.packing?.[0]?.text).toBe('여권 사본');
    const chosen = applyConflictChoice(trip, conflicts[0]!, 'local');
    expect(chosen.packing).toEqual([expect.objectContaining({ id: 'k1', done: true, text: '여권' })]);
  });

  it('한쪽이 지운 경비는 다른 쪽이 그대로면 지워져요 (표식으로)', () => {
    const local = bump(base, T1, { expenses: [exp('e2')], deleted: { places: {}, schedule: {}, visits: {}, notes: {}, expenses: { e1: T1 }, packing: {} } });
    const remote = bump(base, T2, { packing: [...(base.packing ?? []), pack('new', T2)] });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    expect(ids(trip.expenses)).toEqual(['e2']);
    expect(trip.deleted?.expenses).toEqual({ e1: T1 });
    expect(conflicts).toEqual([]);
  });

  it('지운 뒤 다른 쪽에서 고친 준비물은 남고 충돌로 알려요 (기록을 조용히 잃지 않아요)', () => {
    const local = bump(base, T1, { packing: [pack('k2')], deleted: { places: {}, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: { k1: T1 } } });
    const remote = bump(base, T2, { packing: [pack('k1', T2, { done: true }), pack('k2')] });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    expect(trip.packing?.find((item) => item.id === 'k1')?.done).toBe(true);
    expect(conflicts).toEqual([expect.objectContaining({ kind: 'packing', id: 'k1', local: null, chosen: 'remote' })]);
  });

  it('어느 쪽에도 경비·준비물이 없으면 없는 채로 둬요 (옛 여행 모양)', () => {
    const bare = makeTrip('t', { expenses: undefined, packing: undefined });
    const { trip } = mergeWithBase(bare, bump(bare, T1, { name: '가' }), bump(bare, T2, { places: [] }));
    expect('expenses' in trip).toBe(false);
    expect('packing' in trip).toBe(false);
  });

  it('trip 충돌을 고르면 경비·준비물 목록은 그대로예요', () => {
    const local = bump(base, T1, { name: '내 이름', expenses: [exp('mine', T1)] });
    const remote = bump(base, T2, { name: '남의 이름' });
    const { trip, conflicts } = mergeWithBase(base, local, remote);
    const top = conflicts.find((conflict) => conflict.kind === 'trip')!;
    expect(top.local).not.toHaveProperty('expenses');
    const chosen = applyConflictChoice(trip, top, 'local');
    expect(chosen.name).toBe('내 이름');
    expect(chosen.expenses).toEqual(trip.expenses);
  });
});

// ─────────────────── 여러 계정이 쓰는 가짜 서버 ───────────────────

interface Row {
  ownerId: string;
  id: string;
  rev: number;
  updatedAt: string;
  deleted: boolean;
  trip: Trip | null;
  updatedBy: string;
}

class Server {
  rows = new Map<string, Row>();
  members = new Map<string, Map<string, 'owner' | 'editor'>>();
  pushes: { as: string; input: PushInput }[] = [];
  leaves: { as: string; ownerId: string; id: string }[] = [];
  getCalls = 0;

  key(ownerId: string, id: string) {
    return `${ownerId}/${id}`;
  }
  addMember(ownerId: string, id: string, userId: string) {
    const key = this.key(ownerId, id);
    const map = this.members.get(key) ?? new Map();
    map.set(ownerId, 'owner');
    map.set(userId, 'editor');
    this.members.set(key, map);
  }
  removeMember(ownerId: string, id: string, userId: string) {
    this.members.get(this.key(ownerId, id))?.delete(userId);
  }
  roleOf(as: string, row: Row): 'owner' | 'editor' | null {
    if (row.ownerId === as) return 'owner';
    return this.members.get(this.key(row.ownerId, row.id))?.get(as) === 'editor' ? 'editor' : null;
  }
  record(row: Row, as: string): RemoteTripRecord {
    return structuredClone({ id: row.id, ownerId: row.ownerId, role: this.roleOf(as, row) ?? undefined, rev: row.rev, updatedAt: row.updatedAt, updatedBy: row.updatedBy, deleted: row.deleted, trip: row.trip });
  }
  remoteFor(as: string): RemoteTrips & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      list: async () => {
        calls.push('list');
        return [...this.rows.values()].filter((row) => this.roleOf(as, row)).map((row) => this.record(row, as));
      },
      get: async (ownerId, id) => {
        this.getCalls += 1;
        calls.push(`get:${ownerId}/${id}`);
        const row = this.rows.get(this.key(ownerId, id));
        return row && this.roleOf(as, row) ? this.record(row, as) : undefined;
      },
      push: async (input): Promise<PushResult> => {
        this.pushes.push({ as, input: structuredClone(input) });
        const ownerId = input.ownerId ?? as;
        const row = this.rows.get(this.key(ownerId, input.id));
        if (ownerId !== as) {
          if (!row || this.roleOf(as, row) !== 'editor') return { ok: false, denied: 'no-access' };
          if (input.trip === null) return { ok: false, denied: 'forbidden' };
        }
        if ((row?.rev ?? null) !== input.expectedRev || (row?.deleted && ownerId !== as)) return { ok: false, current: row ? this.record(row, as) : null };
        const rev = (row?.rev ?? 0) + 1;
        this.rows.set(this.key(ownerId, input.id), { ownerId, id: input.id, rev, updatedAt: input.updatedAt, deleted: input.trip === null, trip: input.trip ? structuredClone(input.trip) : null, updatedBy: as });
        return { ok: true, rev };
      },
      leave: async (ownerId, id) => {
        this.leaves.push({ as, ownerId, id });
        const had = this.members.get(this.key(ownerId, id))?.delete(as) ?? false;
        return had;
      },
    };
  }
}

class MemoryLocal implements LocalTrips {
  trips = new Map<string, Trip>();
  replaced: { from: string; to: string }[] = [];
  constructor(trips: Trip[] = []) {
    trips.forEach((trip) => this.trips.set(trip.id, trip));
  }
  list(): Trip[] {
    return [...this.trips.values()];
  }
  async apply(trips: Trip[]): Promise<void> {
    trips.forEach((trip) => this.trips.set(trip.id, structuredClone(trip)));
  }
  async remove(id: string): Promise<void> {
    this.trips.delete(id);
  }
  update(id: string, updater: (trip: Trip) => Trip): void {
    const trip = this.trips.get(id);
    if (trip) this.trips.set(id, { ...updater(trip), rev: trip.rev + 1, updatedAt: T3 });
  }
  restore(trip: Trip): void {
    this.trips.set(trip.id, trip);
  }
  async replaceId(fromId: string, copy: Trip): Promise<void> {
    this.replaced.push({ from: fromId, to: copy.id });
    this.trips.set(copy.id, structuredClone(copy));
    this.trips.delete(fromId);
  }
}

class MemoryMeta implements SyncMeta {
  data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async set(key: string, value: unknown): Promise<void> {
    this.data.set(key, structuredClone(value));
  }
}

function device(server: Server, userId: string, trips: Trip[] = []) {
  const local = new MemoryLocal(trips);
  const meta = new MemoryMeta();
  const remote = server.remoteFor(userId);
  let n = 0;
  const sync = new CloudSync({ local, remote, meta, userId, now: () => new Date(T3), newId: () => `copy_${(n += 1)}` });
  return { local, meta, remote, sync };
}

/** 소유자가 여행을 올리고 편집자를 멤버로 넣은 뒤, 편집자 기기가 받아 온 상태 */
async function sharedSetup() {
  const server = new Server();
  const owner = device(server, OWNER, [makeTrip('t')]);
  await owner.sync.sync();
  server.addMember(OWNER, 't', EDITOR);
  const editor = device(server, EDITOR);
  const report = await editor.sync.sync();
  return { server, owner, editor, report };
}

describe('CloudSync — 같이 쓰는 여행 (v2)', () => {
  it('멤버가 된 여행을 받아요. 주인·역할은 메타에만 있고 여행 payload에는 없어요', async () => {
    const { editor, report } = await sharedSetup();
    expect(report.pulled).toBe(1);
    expect(editor.local.trips.get('t')?.name).toBe('여행 t');
    expect(await editor.sync.accessMap()).toEqual({ t: { ownerId: OWNER, role: 'editor' } });
    expect(JSON.stringify(editor.local.trips.get('t'))).not.toContain(OWNER);
    expect(await editor.sync.refOf('t')).toEqual({ ownerId: OWNER, id: 't' });
  });

  it('편집자가 고친 것은 소유자 여행으로 올라가요 (ownerId를 붙여서) — 내 계정에 새 여행을 만들지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    const trip = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(trip, T1, { expenses: [...(trip.expenses ?? []), exp('fromEditor', T1)] }));
    await editor.sync.sync();
    const sent = server.pushes.filter((push) => push.as === EDITOR);
    expect(sent.map((push) => push.input.ownerId)).toEqual([OWNER]);
    expect(server.rows.has(`${EDITOR}/t`)).toBe(false);
    expect(ids(server.rows.get(`${OWNER}/t`)?.trip?.expenses)).toEqual(['e1', 'e2', 'fromEditor']);
  });

  it('소유자와 편집자가 동시에 다른 경비를 더하면 둘 다 남아요', async () => {
    const { server, owner, editor } = await sharedSetup();
    const o = owner.local.trips.get('t')!;
    owner.local.trips.set('t', bump(o, T1, { expenses: [...(o.expenses ?? []), exp('byOwner', T1)] }));
    const e = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(e, T2, { expenses: [...(e.expenses ?? []), exp('byEditor', T2)] }));
    await owner.sync.sync();
    const report = await editor.sync.sync();
    expect(report.conflicts).toEqual([]);
    await owner.sync.sync();
    for (const trip of [server.rows.get(`${OWNER}/t`)?.trip, owner.local.trips.get('t'), editor.local.trips.get('t')]) {
      expect(ids(trip?.expenses)).toEqual(['byEditor', 'byOwner', 'e1', 'e2']);
    }
  });

  it('빠지면(전체 목록에 없음) 새 id의 내 사본으로 남기고, 내 계정에 다시 올리지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    server.removeMember(OWNER, 't', EDITOR);
    const report = await editor.sync.sync();
    expect(report.detached).toEqual([{ fromId: 't', toId: 'copy_1', name: '여행 t', ownerId: OWNER, reason: 'removed' }]);
    expect(editor.local.trips.has('t')).toBe(false);
    expect(editor.local.trips.get('copy_1')?.expenses).toHaveLength(2);
    expect(editor.local.replaced).toEqual([{ from: 't', to: 'copy_1' }]);
    expect(await editor.sync.accessMap()).toEqual({});
    expect(editor.meta.data.get(LOCAL_ONLY_KEY)).toEqual(['copy_1']);
    // 다음 동기화에서도 사본은 올라가지 않아요
    await editor.sync.sync();
    expect(server.pushes.filter((push) => push.as === EDITOR)).toEqual([]);
    expect(await editor.sync.pendingCount()).toBe(0);
  });

  it('사용자가 고르면(allowUpload) 사본을 내 여행으로 올려요', async () => {
    const { server, editor } = await sharedSetup();
    server.removeMember(OWNER, 't', EDITOR);
    await editor.sync.sync();
    await editor.sync.allowUpload('copy_1');
    await editor.sync.sync();
    expect(server.rows.get(`${EDITOR}/copy_1`)?.trip?.name).toBe('여행 t');
  });

  it('소유자가 여행을 지우면(묘비) 편집자 기기에는 사본이 남아요', async () => {
    const { owner, editor } = await sharedSetup();
    owner.local.trips.delete('t');
    await owner.sync.sync();
    const report = await editor.sync.sync();
    expect(report.detached.map((item) => [item.fromId, item.reason])).toEqual([['t', 'deleted']]);
    expect(editor.local.trips.get('copy_1')?.name).toBe('여행 t');
  });

  it('올리다가 TD002(접근 없음)를 받으면 사본으로 남기고 다시 시도하지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    const trip = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(trip, T1, { name: '고친 이름' }));
    // 목록은 아직 보이지만(같은 순간에 빠짐) 쓰기는 거절돼요
    const remote = editor.remote;
    const original = remote.push.bind(remote);
    remote.push = async (input) => {
      server.removeMember(OWNER, 't', EDITOR);
      return original(input);
    };
    const report = await editor.sync.sync();
    expect(report.detached).toEqual([expect.objectContaining({ fromId: 't', reason: 'removed' })]);
    expect(editor.local.trips.get('copy_1')?.name).toBe('고친 이름');
    expect(server.pushes.filter((push) => push.as === EDITOR)).toHaveLength(1);
  });

  it('편집자가 기기에서 지우면 서버 여행을 지우지 않고 나가요 (leave_trip)', async () => {
    const { server, editor } = await sharedSetup();
    editor.local.trips.delete('t');
    const report = await editor.sync.sync();
    expect(report.left).toBe(1);
    expect(server.leaves).toEqual([{ as: EDITOR, ownerId: OWNER, id: 't' }]);
    expect(server.pushes.filter((push) => push.as === EDITOR)).toEqual([]);
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(false);
    expect(await editor.sync.accessMap()).toEqual({});
  });

  it('나가기(detach left): 사본을 남기고 같이 쓰는 기록을 잊어요', async () => {
    const { editor } = await sharedSetup();
    const detached = await editor.sync.detach('t', 'left');
    expect(detached).toMatchObject({ fromId: 't', toId: 'copy_1', reason: 'left' });
    expect(await editor.sync.accessMap()).toEqual({});
    expect(await editor.sync.detach('copy_1', 'left')).toBeNull(); // 내 여행은 그대로
  });

  it('남의 여행 id가 이 기기의 내 여행과 겹치면 받지 않아요 (내 기록을 섞지 않아요)', async () => {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('same', { name: '소유자 여행' })]);
    await owner.sync.sync();
    server.addMember(OWNER, 'same', EDITOR);
    const editor = device(server, EDITOR, [makeTrip('same', { name: '내 여행' })]);
    const report = await editor.sync.sync();
    expect(report.skippedClash).toBe(1);
    expect(editor.local.trips.get('same')?.name).toBe('내 여행');
    expect(server.rows.get(`${EDITOR}/same`)?.trip?.name).toBe('내 여행');
    expect(server.rows.get(`${OWNER}/same`)?.trip?.name).toBe('소유자 여행');
    expect(await editor.sync.accessMap()).toEqual({});
  });

  it('여행 하나만 받기(syncTrip)는 get으로 그 여행만 물어요', async () => {
    const { owner, editor } = await sharedSetup();
    const o = owner.local.trips.get('t')!;
    owner.local.trips.set('t', bump(o, T1, { name: '소유자가 고침' }));
    await owner.sync.sync();
    editor.remote.calls.length = 0;
    const report = await editor.sync.syncTrip({ ownerId: OWNER, id: 't' });
    expect(editor.remote.calls).toEqual([`get:${OWNER}/t`]);
    expect(report.pulled).toBe(1);
    expect(editor.local.trips.get('t')?.name).toBe('소유자가 고침');
    expect(await editor.sync.remoteRevOf({ ownerId: OWNER, id: 't' })).toBe(2);
  });

  it('소유자의 내 여행은 예전처럼 id 그대로의 base로 맞춰요 (옛 기록과 호환)', async () => {
    const { owner } = await sharedSetup();
    const base = owner.meta.data.get(`cloud:base:${OWNER}`) as Record<string, unknown>;
    expect(Object.keys(base)).toEqual(['t']);
    const editorKeys = Object.keys(((await sharedSetup()).editor.meta.data.get(`cloud:base:${EDITOR}`) ?? {}) as Record<string, unknown>);
    expect(editorKeys).toEqual([`${OWNER}:t`]);
  });
});

// ─────────────────── 실제 어댑터의 v2 경로 (가짜 클라이언트) ───────────────────

describe('SupabaseRemoteTrips — 같이 편집 경로', () => {
  function fakeClient(reply: { data?: unknown; error?: { code: string; message: string } | null }) {
    const calls: { fn: string; args: unknown }[] = [];
    const client = {
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn, args });
        return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
      },
    };
    return { client: client as unknown as import('@supabase/supabase-js').SupabaseClient, calls };
  }

  it('남의 여행은 p_owner_id를 붙여 push_trip_v2로, 내 여행은 null로 올려요', async () => {
    const { SupabaseRemoteTrips } = await import('@/data/supabase/remoteTrips');
    const { client, calls } = fakeClient({ data: { ok: true, rev: 3 } });
    const remote = new SupabaseRemoteTrips(client, EDITOR);
    const trip = makeTrip('t');
    await remote.push({ id: 't', ownerId: OWNER, trip, expectedRev: 2, updatedAt: T1 });
    await remote.push({ id: 'mine', ownerId: EDITOR, trip: makeTrip('mine'), expectedRev: null, updatedAt: T1 });
    expect(calls.map((call) => [call.fn, (call.args as { p_owner_id: unknown }).p_owner_id])).toEqual([
      ['push_trip_v2', OWNER],
      ['push_trip_v2', null],
    ]);
  });

  it('TD002는 접근 없음, TD003은 역할 거절로 돌려주고, 그 밖의 오류는 던져요', async () => {
    const { SupabaseRemoteTrips } = await import('@/data/supabase/remoteTrips');
    const push = (code: string) => new SupabaseRemoteTrips(fakeClient({ error: { code, message: code } }).client, EDITOR).push({ id: 't', ownerId: OWNER, trip: null, expectedRev: 1, updatedAt: T1 });
    expect(await push('TD002')).toEqual({ ok: false, denied: 'no-access' });
    expect(await push('TD003')).toEqual({ ok: false, denied: 'forbidden' });
    await expect(push('TD001')).rejects.toMatchObject({ code: 'TD001' });
  });

  it('나가기는 leave_trip(p_owner_id, p_trip_id). 이미 빠졌으면(TD002) false', async () => {
    const { SupabaseRemoteTrips } = await import('@/data/supabase/remoteTrips');
    const ok = fakeClient({ data: true });
    expect(await new SupabaseRemoteTrips(ok.client, EDITOR).leave(OWNER, 't')).toBe(true);
    expect(ok.calls).toEqual([{ fn: 'leave_trip', args: { p_owner_id: OWNER, p_trip_id: 't' } }]);
    const gone = fakeClient({ error: { code: 'TD002', message: 'no_trip_access' } });
    expect(await new SupabaseRemoteTrips(gone.client, EDITOR).leave(OWNER, 't')).toBe(false);
  });

  it('list_trips_v2 행의 owner_id(소문자)·role·updated_by를 기록에 붙여요', async () => {
    const { rowToRecord } = await import('@/data/supabase/remoteTrips');
    const trip = makeTrip('t');
    expect(rowToRecord({ owner_id: OWNER.toUpperCase(), id: 't', rev: 2, updated_at: T1, deleted_at: null, payload: trip, updated_by: EDITOR, role: 'editor' })).toMatchObject({ ownerId: OWNER, role: 'editor', updatedBy: EDITOR, trip });
    expect(rowToRecord({ owner_id: OWNER, id: 't', rev: 2, updated_at: T1, deleted_at: null, payload: trip, role: 'boss' }).role).toBeUndefined();
  });
});
