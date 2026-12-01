/**
 * 같이 편집 동기화 (네트워크 없음 — 여러 계정이 함께 쓰는 메모리 가짜 서버).
 * - 경비·준비물 3방향 병합과 충돌 고르기
 * - v2 경로: 소유자·역할은 동기화 메타에만, 남의 여행은 ownerId를 붙여 올려요
 * - 접근을 잃으면(빠짐·나감·소유자 삭제·TD002) 새 id 사본으로 남기고 내 계정에 다시 올리지 않아요
 * - 편집자가 기기에서 지우면 서버 삭제 대신 나가기(leave_trip)
 */
import { describe, expect, it } from 'vitest';
import { type Expense, type PackingItem, type Trip, expenseSchema, packingItemSchema, tripSchema } from '@/domain/types';
import { CloudSync, DETACH_MESSAGE, LOCAL_ONLY_KEY, type LocalTrips, type SyncMeta, UNDO_WINDOW_MS, applyConflictChoice, heldKey, mergeWithBase, reconcileTrip, storeLocalTrips, storeSyncMeta } from '@/data/supabase/sync';
import { AppStore } from '@/data/store';
import { MemoryRepository } from '@/data/memoryRepository';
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
    expect(report.detached).toEqual([{ fromId: 't', toId: 'copy_1', name: '여행 t', copyName: '여행 t (내 사본)', ownerId: OWNER, reason: 'removed' }]);
    expect(editor.local.trips.get('copy_1')?.name).toBe('여행 t (내 사본)'); // 소유자 결정: 사본 이름 뒤에 " (내 사본)"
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
    expect(server.rows.get(`${EDITOR}/copy_1`)?.trip?.name).toBe('여행 t (내 사본)');
  });

  it('소유자가 여행을 지우면(묘비) 편집자 기기에는 사본이 남아요', async () => {
    const { owner, editor } = await sharedSetup();
    owner.local.trips.delete('t');
    await owner.sync.sync();
    const report = await editor.sync.sync();
    expect(report.detached.map((item) => [item.fromId, item.reason])).toEqual([['t', 'deleted']]);
    expect(editor.local.trips.get('copy_1')?.name).toBe('여행 t (내 사본)');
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
    expect(editor.local.trips.get('copy_1')?.name).toBe('고친 이름 (내 사본)');
    expect(server.pushes.filter((push) => push.as === EDITOR)).toHaveLength(1);
  });

  it('편집자가 기기에서 지우면 서버 여행을 지우지 않고 나가요 (leave_trip) — 되돌리기 창이 끝난 뒤에', async () => {
    const { server, editor } = await sharedSetup();
    // 되돌리기 창을 시계로 재요: 처음 본 때부터 UNDO_WINDOW_MS가 지나야 해요
    let at = new Date(T3).getTime();
    const timed = new CloudSync({ local: editor.local, remote: editor.remote, meta: editor.meta, userId: EDITOR, now: () => new Date(at) });
    editor.local.trips.delete('t');
    await timed.sync();
    expect(server.leaves).toEqual([]);
    at += UNDO_WINDOW_MS;
    const report = await timed.sync();
    expect(report.left).toBe(1);
    expect(server.leaves).toEqual([{ as: EDITOR, ownerId: OWNER, id: 't' }]);
    expect(server.pushes.filter((push) => push.as === EDITOR)).toEqual([]);
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(false);
    expect(await timed.accessMap()).toEqual({});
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

// ─────────────────── 후속: 충돌의 상대·사본 이름·id 겹침·계정 전환 ───────────────────

describe('충돌의 상대 (remoteBy)', () => {
  const base = makeTrip('t');

  it('같은 항목 충돌에는 서버 쪽 항목의 updatedBy가 붙어요 (소문자)', () => {
    const local = bump(base, T1, { expenses: [exp('e1', T3, { amount: 5000, updatedBy: OWNER }), exp('e2')] });
    const remote = bump(base, T2, { expenses: [exp('e1', T2, { amount: 7000, updatedBy: EDITOR.toUpperCase() }), exp('e2')] });
    const { conflicts } = mergeWithBase(base, local, remote);
    expect(conflicts).toEqual([expect.objectContaining({ kind: 'expense', id: 'e1', remoteBy: EDITOR })]);
  });

  it('서버 쪽이 지운 항목·여행 정보 충돌은 누가 했는지 몰라 비워 둬요', () => {
    const local = bump(base, T1, { name: '내 이름', packing: [pack('k1', T1, { done: true, updatedBy: OWNER }), pack('k2')] });
    const remote = bump(base, T2, { name: '남의 이름', packing: [pack('k2')] });
    const { conflicts } = mergeWithBase(base, local, remote);
    expect(conflicts.map((conflict) => [conflict.kind, 'remoteBy' in conflict])).toEqual([
      ['trip', false],
      ['packing', false],
    ]);
  });

  it('여행 삭제 충돌은 서버 행의 updated_by예요', () => {
    const entry = { remoteRev: 1, trip: base };
    const edited = bump(base, T1, { name: '고침' });
    const tomb: RemoteTripRecord = { id: 't', rev: 2, updatedAt: T2, updatedBy: OWNER, deleted: true, trip: null };
    const decision = reconcileTrip(entry, edited, tomb);
    expect(decision.action === 'push' && decision.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', remoteBy: OWNER })]);
    const kept: RemoteTripRecord = { id: 't', rev: 2, updatedAt: T2, updatedBy: EDITOR, deleted: false, trip: bump(base, T2, { name: '남이 고침' }) };
    const pulled = reconcileTrip(entry, undefined, kept);
    expect(pulled.action === 'pull' && pulled.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', remoteBy: EDITOR })]);
  });

  it('동기화로 생긴 충돌에도 상대가 붙어요 (소유자 기기에서 본 편집자)', async () => {
    const { owner, editor } = await sharedSetup();
    const e = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(e, T1, { expenses: [exp('e1', T1, { amount: 7000, updatedBy: EDITOR }), exp('e2')] }));
    await editor.sync.sync();
    const o = owner.local.trips.get('t')!;
    owner.local.trips.set('t', bump(o, T2, { expenses: [exp('e1', T2, { amount: 5000, updatedBy: OWNER }), exp('e2')] }));
    const report = await owner.sync.sync();
    expect(report.conflicts).toEqual([expect.objectContaining({ kind: 'expense', id: 'e1', remoteBy: EDITOR, chosen: 'local' })]);
  });
});

describe('사본 이름과 알림 문구', () => {
  it('사본은 "<이름> (내 사본)"이고 알림 제목·본문이 디자인 9-1과 같아요', async () => {
    const { editor } = await sharedSetup();
    const detached = await editor.sync.detach('t', 'left');
    expect(detached).toMatchObject({ name: '여행 t', copyName: '여행 t (내 사본)' });
    expect(editor.local.trips.get('copy_1')?.name).toBe('여행 t (내 사본)');
    expect(DETACH_MESSAGE.left.title('여행 t')).toBe("'여행 t'에서 나왔어요");
    expect(DETACH_MESSAGE.left.message('여행 t (내 사본)')).toBe("지금까지의 내용은 이 기기에 '여행 t (내 사본)'으로 남겼어요. 사본은 클라우드에 올리지 않아요.");
    expect(DETACH_MESSAGE.removed.title('교토')).toBe("'교토' 함께 편집이 끝났어요");
    expect(DETACH_MESSAGE.removed.message('교토 (내 사본)')).toBe("소유자가 멤버에서 뺐거나 계정을 지웠어요. 지금까지의 내용은 이 기기에 '교토 (내 사본)'으로 남겼어요. 사본은 클라우드에 올리지 않아요.");
    expect(DETACH_MESSAGE.deleted.title('교토')).toBe("소유자가 '교토' 여행을 지웠어요");
  });

  it('60자 이름의 사본은 원래 이름을 줄여 여행 이름 한도 안에 둬요', async () => {
    const server = new Server();
    const long = '가'.repeat(60);
    const owner = device(server, OWNER, [makeTrip('t', { name: long })]);
    await owner.sync.sync();
    server.addMember(OWNER, 't', EDITOR);
    const editor = device(server, EDITOR);
    await editor.sync.sync();
    server.removeMember(OWNER, 't', EDITOR);
    const report = await editor.sync.sync();
    const name = editor.local.trips.get('copy_1')?.name ?? '';
    expect(name.length).toBe(60);
    expect(name.endsWith(' (내 사본)')).toBe(true);
    expect(tripSchema.safeParse(editor.local.trips.get('copy_1')).success).toBe(true);
    expect(report.detached[0]).toMatchObject({ name: long, copyName: name });
  });
});

describe('id가 겹친 같이 쓰는 여행 (clashes · rehome)', () => {
  async function clashSetup() {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('same', { name: '소유자 여행' })]);
    await owner.sync.sync();
    server.addMember(OWNER, 'same', EDITOR);
    const editor = device(server, EDITOR, [makeTrip('same', { name: '내 여행' })]);
    const report = await editor.sync.sync();
    return { server, owner, editor, report };
  }

  it('겹친 여행의 주인·id·이름과 풀 수 있는지를 알려 줘요 (여러 판을 돌아도 한 번만)', async () => {
    const { report } = await clashSetup();
    expect(report.skippedClash).toBe(1);
    expect(report.clashes).toEqual([{ kind: 'shared', ownerId: OWNER, tripId: 'same', name: '소유자 여행', localName: '내 여행', resolvable: true }]);
  });

  it('rehome: 내 여행을 새 id로 옮기면 내 예전 서버 여행은 묘비, 새 id는 내 여행, 같이 쓰는 여행은 예전 id로 받아요', async () => {
    const { server, editor } = await clashSetup();
    const before = editor.local.trips.get('same')!;
    expect(await editor.sync.rehome('same')).toEqual({ fromId: 'same', toId: 'copy_1' });
    expect(editor.local.replaced).toEqual([{ from: 'same', to: 'copy_1' }]);
    expect(editor.local.trips.get('copy_1')).toEqual({ ...before, id: 'copy_1' }); // 이름·내용 그대로

    const first = await editor.sync.sync();
    expect(server.rows.get(`${EDITOR}/same`)?.deleted).toBe(true);
    expect(server.rows.get(`${EDITOR}/copy_1`)?.trip?.name).toBe('내 여행');
    expect(first.skippedClash).toBe(1); // 이번 판에는 아직 내 서버 여행이 살아 있었어요

    const second = await editor.sync.sync();
    expect(second.clashes).toEqual([]);
    expect(editor.local.trips.get('same')?.name).toBe('소유자 여행');
    expect(await editor.sync.accessMap()).toEqual({ same: { ownerId: OWNER, role: 'editor' } });
    expect(server.rows.get(`${OWNER}/same`)?.trip?.name).toBe('소유자 여행');

    // 그 뒤로는 조용해요: 내 묘비가 같이 쓰는 여행을 덮지 않고, 내 여행이 다시 올라가지 않아요
    const pushes = server.pushes.length;
    const third = await editor.sync.sync();
    expect(third).toMatchObject({ pulled: 0, pushed: 0, deleted: 0, clashes: [] });
    expect(server.pushes.length).toBe(pushes);
    expect(await editor.sync.pendingCount()).toBe(0);
  });

  it('rehome은 같이 쓰는 여행·없는 여행·샘플에는 아무것도 하지 않아요', async () => {
    const { editor } = await sharedSetup();
    expect(await editor.sync.rehome('t')).toBeNull();
    expect(await editor.sync.rehome('nope')).toBeNull();
    editor.local.trips.set('sample', makeTrip('sample', { isSample: true }));
    expect(await editor.sync.rehome('sample')).toBeNull();
    expect(editor.local.trips.has('t')).toBe(true);
  });

  it('기기 사본(local-only)을 옮기면 새 id도 기기에만 남아요', async () => {
    const { server, editor } = await clashSetup();
    editor.meta.data.set(LOCAL_ONLY_KEY, ['same']);
    const fresh = new CloudSync({ local: editor.local, remote: editor.remote, meta: editor.meta, userId: EDITOR, now: () => new Date(T3), newId: () => 'moved' });
    await fresh.rehome('same');
    expect(editor.meta.data.get(LOCAL_ONLY_KEY)).toEqual(['moved']);
    await fresh.sync();
    expect(server.rows.has(`${EDITOR}/moved`)).toBe(false);
  });

  it('같이 쓰는 여행이 쓰는 id로 내 서버 여행이 되살아나도 기기의 같이 쓰는 여행을 덮지 않아요 (kind own)', async () => {
    const { server, editor } = await clashSetup();
    await editor.sync.rehome('same');
    await editor.sync.sync();
    await editor.sync.sync();
    // 내 다른 기기가 예전 id의 내 여행을 다시 올렸어요
    const row = server.rows.get(`${EDITOR}/same`)!;
    server.rows.set(`${EDITOR}/same`, { ...row, rev: row.rev + 1, deleted: false, trip: makeTrip('same', { name: '되살아난 내 여행' }) });
    const report = await editor.sync.sync();
    expect(editor.local.trips.get('same')?.name).toBe('소유자 여행');
    expect(report.skippedClash).toBe(0);
    expect(report.clashes).toEqual([expect.objectContaining({ kind: 'own', ownerId: EDITOR, tripId: 'same', name: '되살아난 내 여행', localName: '소유자 여행', resolvable: false })]);
  });

  it('다른 사람의 같은 id 여행이 이미 기기에 있으면 풀 수 없다고 알려요', async () => {
    const THIRD = 'cccccccc-0000-4000-8000-000000000003';
    const { server, editor } = await sharedSetup();
    const third = device(server, THIRD, [makeTrip('t', { name: '셋째 여행' })]);
    await third.sync.sync();
    server.addMember(THIRD, 't', EDITOR);
    const report = await editor.sync.sync();
    expect(report.clashes).toEqual([expect.objectContaining({ kind: 'shared', ownerId: THIRD, tripId: 't', resolvable: false })]);
  });
});

describe('계정 전환 합치기: 참여한 여행은 새 계정에 올리지 않아요 (holdBack)', () => {
  const NEW = 'dddddddd-0000-4000-8000-000000000004';

  async function switchSetup() {
    const { server, owner, editor } = await sharedSetup();
    editor.local.trips.set('mine', makeTrip('mine', { name: '편집자가 만든 여행' }));
    await editor.sync.sync();
    // 같은 기기에서 다른 계정(NEW)으로 로그인
    const next = new CloudSync({ local: editor.local, remote: server.remoteFor(NEW), meta: editor.meta, userId: NEW, now: () => new Date(T3) });
    return { server, owner, editor, next };
  }

  it('이전 계정이 멤버로 참여한 여행 id를 세요 (지금 계정과 같으면 없음)', async () => {
    const { editor, next } = await switchSetup();
    expect(await next.joinedByAccount(EDITOR)).toEqual(['t']);
    expect(await next.joinedByAccount(NEW)).toEqual([]);
    expect(await editor.sync.joinedByAccount(OWNER)).toEqual([]); // 소유자 계정은 참여한 여행이 없어요
  });

  it('빼 둔 여행은 올리지도 받지도 않고, 기기에는 그대로 남아요. 내 여행만 합쳐요', async () => {
    const { server, editor, next } = await switchSetup();
    await next.holdBack(await next.joinedByAccount(EDITOR));
    expect(editor.meta.data.get(heldKey(NEW))).toEqual(['t']);
    expect(await next.pendingCount()).toBe(1); // 'mine'만
    await next.sync();
    expect(server.rows.get(`${NEW}/mine`)?.trip?.name).toBe('편집자가 만든 여행');
    expect(server.rows.has(`${NEW}/t`)).toBe(false);
    expect(editor.local.trips.get('t')?.name).toBe('여행 t');
    expect(await next.pendingCount()).toBe(0);
  });

  it('이전 계정으로 돌아오면 그 여행을 이어서 같이 써요 (나가기·사본 없음)', async () => {
    const { server, editor, next } = await switchSetup();
    await next.holdBack(await next.joinedByAccount(EDITOR));
    await next.sync();
    const trip = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(trip, T2, { name: '돌아와서 고침' }));
    const back = new CloudSync({ local: editor.local, remote: server.remoteFor(EDITOR), meta: editor.meta, userId: EDITOR, now: () => new Date(T3) });
    const report = await back.sync();
    expect(report).toMatchObject({ left: 0, detached: [] });
    expect(server.leaves).toEqual([]);
    expect(server.rows.get(`${OWNER}/t`)?.trip?.name).toBe('돌아와서 고침');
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

// ─────────────────── 회차 끝 수정: 사본 보호·여러 탭·되돌리기 창 ───────────────────

/** 시계를 손으로 움직이는 기기 (되돌리기 창 테스트) */
function clockDevice(server: Server, userId: string, trips: Trip[], isShared?: () => boolean) {
  const local = new MemoryLocal(trips);
  const meta = new MemoryMeta();
  const remote = server.remoteFor(userId);
  const clock = { at: new Date(T3).getTime() };
  const sync = new CloudSync({ local, remote, meta, userId, now: () => new Date(clock.at), newId: () => 'copy_1', ...(isShared ? { isShared } : {}) });
  return { local, meta, remote, sync, clock };
}

describe('사본 보호 (코드리뷰 #1·#2)', () => {
  it('같은 판의 뒤 push가 던져도 사본은 local-only로 남아서, 새 CloudSync가 올리지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    editor.local.trips.set('x', makeTrip('x'));
    server.removeMember(OWNER, 't', EDITOR);
    const original = editor.remote.push.bind(editor.remote);
    editor.remote.push = async () => {
      throw new Error('network');
    };
    await expect(editor.sync.sync()).rejects.toThrow('network');
    expect(editor.local.trips.has('copy_1')).toBe(true);
    expect(editor.meta.data.get(LOCAL_ONLY_KEY)).toEqual(['copy_1']);
    editor.remote.push = original;
    const again = new CloudSync({ local: editor.local, remote: editor.remote, meta: editor.meta, userId: EDITOR, now: () => new Date(T3) });
    await again.sync();
    expect([...server.rows.keys()].filter((key) => key.startsWith(`${EDITOR}/`))).toEqual([`${EDITOR}/x`]);
    expect(await again.accessMap()).toEqual({});
  });

  it('다른 탭(CloudSync)이 만든 사본을 이 탭이 올리지 않고, local-only 기록도 지우지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    const tabB = new CloudSync({ local: editor.local, remote: server.remoteFor(EDITOR), meta: editor.meta, userId: EDITOR, now: () => new Date(T3), newId: () => 'copy_b' });
    await tabB.sync(); // 탭 B가 낡은 값을 캐시해요
    server.removeMember(OWNER, 't', EDITOR);
    await editor.sync.sync(); // 탭 A가 사본(copy_1)을 만들어요
    expect(editor.local.trips.has('copy_1')).toBe(true);
    await tabB.sync();
    expect([...server.rows.keys()].filter((key) => key.startsWith(`${EDITOR}/`))).toEqual([]);
    expect(editor.meta.data.get(LOCAL_ONLY_KEY)).toEqual(['copy_1']);
    expect(await tabB.accessMap()).toEqual({});
    expect([...editor.local.trips.keys()]).toEqual(['copy_1']); // 사본이 둘이 되지 않아요
  });

  it('여행장 초기화(store.clearAll) 뒤에는 캐시한 base·access로 leave_trip을 보내지 않아요', async () => {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('t')]);
    await owner.sync.sync();
    server.addMember(OWNER, 't', EDITOR);
    const store = new AppStore(new MemoryRepository());
    await store.init();
    const sync = new CloudSync({ local: storeLocalTrips(store), remote: server.remoteFor(EDITOR), meta: storeSyncMeta(store), userId: EDITOR, now: () => new Date(T3) });
    await sync.sync();
    expect(store.getTrip('t')).toBeDefined();
    await store.clearAll();
    await sync.sync();
    expect(server.leaves).toEqual([]);
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(false);
  });
});

describe('되돌리기 창 (코드리뷰 #4)', () => {
  it('편집자가 지운 여행은 창이 끝나기 전에는 나가지 않고, 되돌리면 아무 일도 없어요', async () => {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('t')]);
    await owner.sync.sync();
    server.addMember(OWNER, 't', EDITOR);
    const editor = clockDevice(server, EDITOR, []);
    await editor.sync.sync();
    const trip = editor.local.trips.get('t')!;
    editor.local.trips.delete('t');
    await editor.sync.sync();
    expect(server.leaves).toEqual([]);
    expect(await editor.sync.accessMap()).toEqual({ t: { ownerId: OWNER, role: 'editor' } });
    editor.clock.at += UNDO_WINDOW_MS - 1;
    await editor.sync.sync();
    expect(server.leaves).toEqual([]);
    editor.local.trips.set('t', trip); // 되돌리기
    editor.clock.at += 10 * UNDO_WINDOW_MS;
    await editor.sync.sync();
    expect(server.leaves).toEqual([]);
    expect(server.pushes.filter((push) => push.as === EDITOR)).toEqual([]);
    expect(await editor.sync.accessMap()).toEqual({ t: { ownerId: OWNER, role: 'editor' } });
  });

  it('창이 끝난 뒤에도 지워져 있으면 그때 나가요', async () => {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('t')]);
    await owner.sync.sync();
    server.addMember(OWNER, 't', EDITOR);
    const editor = clockDevice(server, EDITOR, []);
    await editor.sync.sync();
    editor.local.trips.delete('t');
    await editor.sync.sync();
    editor.clock.at += UNDO_WINDOW_MS;
    const report = await editor.sync.sync();
    expect(report.left).toBe(1);
    expect(server.leaves).toEqual([{ as: EDITOR, ownerId: OWNER, id: 't' }]);
  });

  it('같이 쓰는 내 여행을 지우면 묘비도 창이 끝난 뒤에 보내고, 되돌리면 보내지 않아요', async () => {
    const server = new Server();
    const owner = clockDevice(server, OWNER, [makeTrip('t')], () => true);
    await owner.sync.sync();
    server.addMember(OWNER, 't', EDITOR);
    const trip = owner.local.trips.get('t')!;
    owner.local.trips.delete('t');
    await owner.sync.sync();
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(false);
    owner.local.trips.set('t', trip); // 되돌리기
    owner.clock.at += 10 * UNDO_WINDOW_MS;
    await owner.sync.sync();
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(false);
    // 다시 지우고 창이 끝나면 묘비
    owner.local.trips.delete('t');
    await owner.sync.sync();
    owner.clock.at += UNDO_WINDOW_MS;
    await owner.sync.sync();
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(true);
  });

  it('같이 쓰지 않는 내 여행은 예전처럼 바로 지워요', async () => {
    const server = new Server();
    const owner = clockDevice(server, OWNER, [makeTrip('t')], () => false);
    await owner.sync.sync();
    owner.local.trips.delete('t');
    await owner.sync.sync();
    expect(server.rows.get(`${OWNER}/t`)?.deleted).toBe(true);
  });
});

describe('동기화 겹침 (코드리뷰 #5·#9·#11, E2E 결함 2)', () => {
  it('전체 목록 때문에 빠진 것처럼 보여도 get으로 확인해서 있으면 사본을 만들지 않아요', async () => {
    const { editor } = await sharedSetup();
    const list = editor.remote.list.bind(editor.remote);
    editor.remote.list = async () => (await list()).filter((record) => record.id !== 't'); // 쪽 사이에 한 줄이 빠진 목록
    const report = await editor.sync.sync();
    expect(report.detached).toEqual([]);
    expect(editor.local.trips.has('t')).toBe(true);
    expect(await editor.sync.accessMap()).toEqual({ t: { ownerId: OWNER, role: 'editor' } });
    expect(editor.remote.calls).toContain(`get:${OWNER}/t`);
  });

  it('돌고 있는 판과 detach가 겹쳐도 사본은 하나예요', async () => {
    const { server, editor } = await sharedSetup();
    server.removeMember(OWNER, 't', EDITOR);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const list = editor.remote.list.bind(editor.remote);
    editor.remote.list = async () => {
      await gate;
      return list();
    };
    const running = editor.sync.sync();
    const leaving = editor.sync.detach('t', 'left');
    release();
    const [, detached] = await Promise.all([running, leaving]);
    expect([...editor.local.trips.keys()]).toEqual(['copy_1']);
    expect(editor.local.replaced).toHaveLength(1);
    expect(detached).toMatchObject({ fromId: 't', toId: 'copy_1' });
  });

  it('나가는 중(beginLeave)에 판이 먼저 돌아도 이유는 left 하나로 같은 사본을 가리켜요', async () => {
    const { server, editor } = await sharedSetup();
    editor.sync.beginLeave('t');
    server.removeMember(OWNER, 't', EDITOR);
    const report = await editor.sync.sync();
    expect(report.detached).toEqual([expect.objectContaining({ toId: 'copy_1', reason: 'left' })]);
    expect(await editor.sync.detach('t', 'left')).toEqual(report.detached[0]);
    expect(editor.local.replaced).toHaveLength(1);
  });

  it('돌고 있는 전체 판이 초대 수락보다 먼저 목록을 받았어도 syncTrip은 새로 받아요', async () => {
    const server = new Server();
    const owner = device(server, OWNER, [makeTrip('t')]);
    await owner.sync.sync();
    const editor = device(server, EDITOR);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const list = editor.remote.list.bind(editor.remote);
    let listed: () => void = () => undefined;
    const listedPromise = new Promise<void>((resolve) => {
      listed = resolve;
    });
    editor.remote.list = async () => {
      const rows = await list(); // 수락 전의 목록
      listed();
      await gate;
      return rows;
    };
    const full = editor.sync.sync();
    await listedPromise;
    server.addMember(OWNER, 't', EDITOR);
    const scoped = editor.sync.syncTrip({ ownerId: OWNER, id: 't' });
    release();
    await full;
    expect((await scoped).pulled).toBe(1);
    expect(await editor.sync.accessMap()).toEqual({ t: { ownerId: OWNER, role: 'editor' } });
  });

  it('범위 지정 판이 돌 때 부른 전체 판은 그 결과를 재사용하지 않고 새로 돌아요', async () => {
    const { editor } = await sharedSetup();
    editor.remote.calls.length = 0;
    const scoped = editor.sync.syncTrip({ ownerId: OWNER, id: 't' });
    const full = editor.sync.sync();
    await Promise.all([scoped, full]);
    expect(editor.remote.calls).toEqual([`get:${OWNER}/t`, 'list']);
  });

  it('fresh 전체 판은 돌고 있는 판이 끝난 뒤 새로 돌아요', async () => {
    const { editor } = await sharedSetup();
    editor.remote.calls.length = 0;
    const first = editor.sync.sync();
    const second = editor.sync.sync({ fresh: true });
    await Promise.all([first, second]);
    expect(editor.remote.calls).toEqual(['list', 'list']);
  });
});

describe('viewer는 올리지 않아요 (니트)', () => {
  it('올리기가 forbidden이면 그 여행은 다음 판에서 다시 올리지 않고, 올릴 것으로 세지 않아요', async () => {
    const { server, editor } = await sharedSetup();
    const trip = editor.local.trips.get('t')!;
    editor.local.trips.set('t', bump(trip, T1, { name: '고침' }));
    const original = editor.remote.push.bind(editor.remote);
    let tries = 0;
    editor.remote.push = async (input) => {
      tries += 1;
      void original;
      void input;
      return { ok: false, denied: 'forbidden' };
    };
    await editor.sync.sync();
    await editor.sync.sync();
    expect(tries).toBe(1);
    expect(await editor.sync.pendingCount()).toBe(0);
    expect(server.pushes).toHaveLength(1); // 소유자의 첫 올리기뿐
  });
});
