/**
 * 클라우드 동기화 충돌 규칙 (네트워크 없음 — 메모리 가짜 서버).
 */
import { describe, expect, it } from 'vitest';
import { type Trip, tripSchema } from '@/domain/types';
import { recordDeletions } from '@/domain/tombstones';
import {
  CloudSync,
  type LocalTrips,
  type SyncMeta,
  applyConflictChoice,
  mergeWithBase,
  reconcileTrip,
  stableStringify,
} from '@/data/supabase/sync';
import type { PushInput, PushResult, RemoteTripRecord, RemoteTrips } from '@/data/supabase/remoteTrips';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const T3 = '2026-11-04T00:00:00.000Z';

function makeTrip(id: string, patch: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id,
    name: `여행 ${id}`,
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    timezone: 'Asia/Tokyo',
    places: [
      { id: 'p1', name: '기요미즈데라', updatedAt: T0 },
      { id: 'p2', name: '니시키 시장', updatedAt: T0 },
    ],
    schedule: [{ id: 's1', placeId: 'p1', date: '2026-12-01', start: '09:30', end: '11:00', updatedAt: T0 }],
    visits: [],
    notes: [{ date: '2026-12-01', text: '첫날', updatedAt: T0 }],
    rev: 1,
    createdAt: T0,
    updatedAt: T0,
    ...patch,
  });
}

/** 기기에서 고친 것처럼 rev·updatedAt을 올려요 */
function edit(trip: Trip, at: string, change: (trip: Trip) => Partial<Trip>): Trip {
  return { ...trip, ...change(trip), rev: trip.rev + 1, updatedAt: at };
}

function placeRenamed(trip: Trip, placeId: string, name: string, at: string): Partial<Trip> {
  return { places: trip.places.map((place) => (place.id === placeId ? { ...place, name, updatedAt: at } : place)) };
}

class FakeRemote implements RemoteTrips {
  rows = new Map<string, RemoteTripRecord>();
  pushes: PushInput[] = [];
  /** 다음 push 직전에 서버를 바꿔요 (경합 재현) */
  beforeNextPush: (() => void) | null = null;

  seed(trip: Trip, rev = 1): void {
    this.rows.set(trip.id, { id: trip.id, rev, updatedAt: trip.updatedAt, deleted: false, trip: structuredClone(trip) });
  }
  tombstone(id: string): void {
    const row = this.rows.get(id);
    this.rows.set(id, { id, rev: (row?.rev ?? 0) + 1, updatedAt: T3, deleted: true, trip: null });
  }
  async list(): Promise<RemoteTripRecord[]> {
    return structuredClone([...this.rows.values()]);
  }
  async push(input: PushInput): Promise<PushResult> {
    if (this.beforeNextPush) {
      const hook = this.beforeNextPush;
      this.beforeNextPush = null;
      hook();
    }
    this.pushes.push(structuredClone(input));
    const row = this.rows.get(input.id);
    if ((row?.rev ?? null) !== input.expectedRev) return { ok: false, current: row ? structuredClone(row) : null };
    const rev = (row?.rev ?? 0) + 1;
    this.rows.set(input.id, { id: input.id, rev, updatedAt: input.updatedAt, deleted: input.trip === null, trip: input.trip ? structuredClone(input.trip) : null });
    return { ok: true, rev };
  }
}

class FakeLocal implements LocalTrips {
  trips = new Map<string, Trip>();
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
}

class FakeMeta implements SyncMeta {
  data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async set(key: string, value: unknown): Promise<void> {
    this.data.set(key, structuredClone(value));
  }
}

function setup(localTrips: Trip[] = []) {
  const local = new FakeLocal(localTrips);
  const remote = new FakeRemote();
  const meta = new FakeMeta();
  const sync = new CloudSync({ local, remote, meta, userId: 'user-a', now: () => new Date(T3) });
  return { local, remote, meta, sync };
}

/** 양쪽이 같은 상태로 맞춰진 뒤를 만들어요 */
async function syncedPair(trip: Trip) {
  const ctx = setup([trip]);
  await ctx.sync.sync();
  expect(ctx.remote.rows.get(trip.id)?.rev).toBe(1);
  return ctx;
}

describe('reconcileTrip — 여행 단위 결정', () => {
  const trip = makeTrip('a');
  const base = { remoteRev: 1, trip };
  const remoteRow = (t: Trip, rev: number): RemoteTripRecord => ({ id: t.id, rev, updatedAt: t.updatedAt, deleted: false, trip: t });

  it('양쪽 다 그대로면 아무것도 안 해요', () => {
    expect(reconcileTrip(base, trip, remoteRow(trip, 1)).action).toBe('none');
  });

  it('기기만 바뀌면 올려요', () => {
    const changed = edit(trip, T1, () => ({ name: '바뀐 이름' }));
    const decision = reconcileTrip(base, changed, remoteRow(trip, 1));
    expect(decision).toMatchObject({ action: 'push', expectedRev: 1 });
  });

  it('서버만 바뀌면 받아요', () => {
    const changed = edit(trip, T1, () => ({ name: '다른 기기' }));
    expect(reconcileTrip(base, trip, remoteRow(changed, 2))).toMatchObject({ action: 'pull' });
  });

  it('둘 다 바뀌면 합쳐요', () => {
    const mine = edit(trip, T1, () => ({ name: '내 이름' }));
    const theirs = edit(trip, T2, (t) => placeRenamed(t, 'p2', '니시키', T2));
    expect(reconcileTrip(base, mine, remoteRow(theirs, 2))).toMatchObject({ action: 'merge', expectedRev: 2 });
  });

  it('서버에 행이 없으면 삭제로 보지 않고 기기 기록을 다시 올려요 (빈 서버로 덮어쓰지 않아요)', () => {
    expect(reconcileTrip(base, trip, undefined)).toMatchObject({ action: 'push', expectedRev: null });
  });

  it('서버 묘비 + 기기 그대로면 기기에서도 지워요', () => {
    const tomb: RemoteTripRecord = { id: 'a', rev: 2, updatedAt: T2, deleted: true, trip: null };
    expect(reconcileTrip(base, trip, tomb).action).toBe('pull-delete');
  });

  it('서버 묘비 + 기기에서 고쳤으면 기기 기록을 남기고 충돌로 알려요', () => {
    const tomb: RemoteTripRecord = { id: 'a', rev: 2, updatedAt: T2, deleted: true, trip: null };
    const mine = edit(trip, T1, () => ({ name: '고침' }));
    const decision = reconcileTrip(base, mine, tomb);
    expect(decision.action).toBe('push');
    if (decision.action === 'push') {
      expect(decision.expectedRev).toBe(2);
      expect(decision.conflicts).toEqual([expect.objectContaining({ kind: 'deleted', chosen: 'local', remote: null })]);
    }
  });

  it('기기에서 지웠는데 서버가 고쳐졌으면 서버 기록을 되살리고 충돌로 알려요', () => {
    const theirs = edit(trip, T2, () => ({ name: '다른 기기' }));
    const decision = reconcileTrip(base, undefined, remoteRow(theirs, 2));
    expect(decision.action).toBe('pull');
    if (decision.action === 'pull') expect(decision.conflicts[0]).toMatchObject({ kind: 'deleted', chosen: 'remote', local: null });
  });

  it('기기에서만 지웠으면 묘비를 올려요', () => {
    expect(reconcileTrip(base, undefined, remoteRow(trip, 1))).toMatchObject({ action: 'push-delete', expectedRev: 1 });
  });

  it('읽을 수 없는 서버 기록과 샘플 여행은 건드리지 않아요', () => {
    expect(reconcileTrip(base, trip, { id: 'a', rev: 5, updatedAt: T2, deleted: false, trip: null, invalid: true }).action).toBe('none');
    const sample = makeTrip('s', { isSample: true });
    expect(reconcileTrip(undefined, sample, undefined).action).toBe('none');
  });

  it('처음 맞추는 계정(base 없음)에서는 기기 여행을 올리고 서버 여행을 받아요', () => {
    expect(reconcileTrip(undefined, trip, undefined)).toMatchObject({ action: 'push', expectedRev: null });
    expect(reconcileTrip(undefined, undefined, remoteRow(trip, 3))).toMatchObject({ action: 'pull' });
  });
});

describe('mergeWithBase — 항목 단위 3방향 병합', () => {
  const base = makeTrip('a');

  it('서로 다른 항목을 고치면 둘 다 남고 충돌이 없어요', () => {
    const mine = edit(base, T1, (t) => placeRenamed(t, 'p1', '기요미즈', T1));
    const theirs = edit(base, T2, (t) => placeRenamed(t, 'p2', '니시키', T2));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(trip.places.find((p) => p.id === 'p1')?.name).toBe('기요미즈');
    expect(trip.places.find((p) => p.id === 'p2')?.name).toBe('니시키');
  });

  it('한쪽만 고친 항목은 (더 예전 시각이어도) 고친 쪽을 남겨요', () => {
    // 내 기기 시계가 늦어서 updatedAt이 더 이르지만, 다른 쪽은 그 항목을 건드리지 않았어요.
    const mine = edit(base, T2, (t) => placeRenamed(t, 'p1', '내가 고침', '2026-10-01T00:00:00.000Z'));
    const theirs = edit(base, T3, (t) => ({ notes: [...t.notes, { date: '2026-12-02', text: '둘째 날', updatedAt: T3 }] }));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(trip.places.find((p) => p.id === 'p1')?.name).toBe('내가 고침');
    expect(trip.notes).toHaveLength(2);
  });

  it('같은 항목을 양쪽에서 다르게 고치면 충돌로 알리고, 더 나중 것을 먼저 적용해요', () => {
    const mine = edit(base, T1, (t) => placeRenamed(t, 'p1', '내 이름', T1));
    const theirs = edit(base, T2, (t) => placeRenamed(t, 'p1', '다른 기기 이름', T2));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(conflicts).toEqual([expect.objectContaining({ kind: 'place', id: 'p1', chosen: 'remote' })]);
    expect(conflicts[0]?.local).toMatchObject({ name: '내 이름' });
    expect(conflicts[0]?.remote).toMatchObject({ name: '다른 기기 이름' });
    expect(trip.places.find((p) => p.id === 'p1')?.name).toBe('다른 기기 이름');
  });

  it('양쪽에서 똑같이 고치면 충돌이 아니에요', () => {
    const mine = edit(base, T1, (t) => placeRenamed(t, 'p1', '같은 이름', T1));
    const theirs = edit(base, T2, (t) => placeRenamed(t, 'p1', '같은 이름', T1));
    expect(mergeWithBase(base, mine, theirs).conflicts).toEqual([]);
  });

  it('한쪽이 지우고 다른 쪽이 그대로면 지운 대로 따라요 (되살리지 않아요)', () => {
    const mine = edit(base, T1, (t) => ({ notes: t.notes.filter((n) => n.date !== '2026-12-01') }));
    const theirs = edit(base, T2, (t) => placeRenamed(t, 'p2', '니시키', T2));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(trip.notes).toEqual([]);
  });

  it('한쪽이 지우고 다른 쪽이 고쳤으면 고친 기록을 남기고 충돌로 알려요', () => {
    const mine = edit(base, T1, () => ({ notes: [] as Trip['notes'] }));
    const theirs = edit(base, T2, (t) => ({ notes: t.notes.map((n) => ({ ...n, text: '고친 메모', updatedAt: T2 })) }));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(trip.notes[0]?.text).toBe('고친 메모');
    expect(conflicts).toEqual([expect.objectContaining({ kind: 'note', local: null, chosen: 'remote' })]);
  });

  it('양쪽에서 새로 추가한 항목은 모두 남아요', () => {
    const mine = edit(base, T1, (t) => ({ visits: [...t.visits, { id: 'v-mine', date: '2026-12-01', title: '카페', memo: '', updatedAt: T1 }] }));
    const theirs = edit(base, T2, (t) => ({ visits: [...t.visits, { id: 'v-theirs', date: '2026-12-02', title: '시장', memo: '', updatedAt: T2 }] }));
    const { trip } = mergeWithBase(base, mine, theirs);
    expect(trip.visits.map((v) => v.id).sort()).toEqual(['v-mine', 'v-theirs']);
  });

  it('일정이 가리키는 장소를 다른 쪽이 지웠으면 장소를 되살려 일정을 지켜요', () => {
    const mine = edit(base, T1, (t) => ({ schedule: [...t.schedule, { id: 's2', placeId: 'p2', date: '2026-12-02', start: '10:00', end: '11:00', fixed: false, travelMinutes: 0, travelSource: 'estimated' as const, updatedAt: T1 }] }));
    const theirs = edit(base, T2, (t) => ({ places: t.places.filter((p) => p.id !== 'p2') }));
    const { trip } = mergeWithBase(base, mine, theirs);
    expect(trip.schedule.some((s) => s.id === 's2')).toBe(true);
    expect(trip.places.some((p) => p.id === 'p2')).toBe(true);
  });

  it('여행 필드(이름)를 양쪽에서 다르게 고치면 trip 충돌이에요', () => {
    const mine = edit(base, T1, () => ({ name: '가을 교토' }));
    const theirs = edit(base, T2, () => ({ name: '단풍 교토' }));
    const { trip, conflicts } = mergeWithBase(base, mine, theirs);
    expect(trip.name).toBe('단풍 교토');
    expect(conflicts).toEqual([expect.objectContaining({ kind: 'trip', chosen: 'remote' })]);
    // 사용자가 내 것을 고르면 이름만 바뀌고 목록은 그대로예요
    const chosen = applyConflictChoice(trip, conflicts[0]!, 'local');
    expect(chosen.name).toBe('가을 교토');
    expect(chosen.places).toBe(trip.places);
  });

  it('합친 결과는 스키마를 통과하고 rev가 양쪽보다 커요', () => {
    const mine = edit(base, T1, (t) => placeRenamed(t, 'p1', 'A', T1));
    const theirs = edit(edit(base, T2, (t) => placeRenamed(t, 'p2', 'B', T2)), T2, () => ({}));
    const { trip } = mergeWithBase(base, mine, theirs);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.rev).toBeGreaterThan(Math.max(mine.rev, theirs.rev));
  });

  it('키 순서가 다른 서버 JSON도 같은 값으로 봐요', () => {
    expect(stableStringify({ a: 1, b: { c: 2, d: undefined } })).toBe(stableStringify({ b: { c: 2 }, a: 1 }));
  });
});

describe('CloudSync — 가짜 서버와 끝까지', () => {
  it('처음 켜면 기기 여행을 올리고 서버 여행을 받아요. 샘플은 올리지 않아요', async () => {
    const mine = makeTrip('mine');
    const sample = makeTrip('sample', { isSample: true });
    const ctx = setup([mine, sample]);
    ctx.remote.seed(makeTrip('other-device'), 4);
    const report = await ctx.sync.sync();
    expect(report).toMatchObject({ pushed: 1, pulled: 1, conflicts: [] });
    expect(ctx.remote.rows.has('sample')).toBe(false);
    expect(ctx.local.trips.has('other-device')).toBe(true);
    expect(await ctx.sync.pendingCount()).toBe(0);
  });

  it('기기에서 고친 것만 있으면 서버로 올라가고 pending이 0이 돼요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.local.trips.set('a', edit(ctx.local.trips.get('a')!, T1, () => ({ name: '고친 여행' })));
    expect(await ctx.sync.pendingCount()).toBe(1);
    await ctx.sync.sync();
    expect(ctx.remote.rows.get('a')?.trip?.name).toBe('고친 여행');
    expect(await ctx.sync.pendingCount()).toBe(0);
  });

  it('서버에서만 바뀌면 기기에 받아요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.remote.seed(edit(makeTrip('a'), T2, () => ({ name: '다른 기기에서 고침' })), 2);
    const report = await ctx.sync.sync();
    expect(report.pulled).toBe(1);
    expect(ctx.local.trips.get('a')?.name).toBe('다른 기기에서 고침');
  });

  it('둘 다 바뀌면 합쳐서 양쪽에 같은 결과를 두고, 진짜 충돌만 알려요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    const start = ctx.local.trips.get('a')!;
    ctx.local.trips.set('a', edit(start, T1, (t) => ({ ...placeRenamed(t, 'p1', '내 이름', T1), notes: [...t.notes, { date: '2026-12-02', text: '내 메모', updatedAt: T1 }] })));
    ctx.remote.seed(edit(start, T2, (t) => placeRenamed(t, 'p1', '다른 기기 이름', T2)), 2);
    const report = await ctx.sync.sync();
    expect(report.merged).toBe(1);
    expect(report.conflicts).toEqual([expect.objectContaining({ kind: 'place', id: 'p1' })]);
    const local = ctx.local.trips.get('a')!;
    expect(stableStringify(local)).toBe(stableStringify(ctx.remote.rows.get('a')?.trip));
    expect(local.notes.some((n) => n.text === '내 메모')).toBe(true); // 내 기록은 사라지지 않아요
    expect(ctx.remote.rows.get('a')?.rev).toBe(3);
  });

  it('서버가 비어 있어도(행 없음) 기기 기록을 지우지 않고 다시 올려요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.remote.rows.clear();
    await ctx.sync.sync();
    expect(ctx.local.trips.has('a')).toBe(true);
    expect(ctx.remote.rows.get('a')?.trip?.id).toBe('a');
  });

  it('다른 기기에서 지운 여행(묘비)은 기기에서도 지워요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.remote.tombstone('a');
    const report = await ctx.sync.sync();
    expect(report.deleted).toBe(1);
    expect(ctx.local.trips.has('a')).toBe(false);
  });

  it('기기에서 지운 여행은 묘비로 올라가요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.local.trips.delete('a');
    expect(await ctx.sync.pendingCount()).toBe(1);
    await ctx.sync.sync();
    expect(ctx.remote.rows.get('a')).toMatchObject({ deleted: true, trip: null });
  });

  it('올리는 사이 서버가 바뀌면(push 거절) 다시 받아 합쳐요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    const start = ctx.local.trips.get('a')!;
    ctx.local.trips.set('a', edit(start, T1, (t) => placeRenamed(t, 'p1', '내 이름', T1)));
    ctx.remote.beforeNextPush = () => ctx.remote.seed(edit(start, T2, (t) => placeRenamed(t, 'p2', '경합', T2)), 2);
    await ctx.sync.sync();
    const remote = ctx.remote.rows.get('a')!.trip!;
    expect(remote.places.find((p) => p.id === 'p1')?.name).toBe('내 이름');
    expect(remote.places.find((p) => p.id === 'p2')?.name).toBe('경합');
    expect(ctx.local.trips.get('a')?.places.find((p) => p.id === 'p2')?.name).toBe('경합');
  });

  it('검증에 실패한 서버 기록은 기기 기록을 건드리지 않아요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    ctx.remote.rows.set('a', { id: 'a', rev: 9, updatedAt: T2, deleted: false, trip: null, invalid: true });
    const report = await ctx.sync.sync();
    expect(report.skippedInvalid).toBe(1);
    expect(ctx.local.trips.get('a')?.name).toBe('여행 a');
  });

  it('base는 계정별로 따로 기록돼요 (다른 계정의 기준을 섞지 않아요)', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    expect([...ctx.meta.data.keys()].filter((key) => key.startsWith('cloud:base:'))).toEqual(['cloud:base:user-a']);
  });
});

// ───────────── 삭제 표식(tombstone): 다른 기기와 합칠 때 지운 항목이 되살아나지 않아요 ─────────────

/** store.putTrip처럼 저장하면서 지운 항목의 표식을 남겨요 */
function saved(trip: Trip, at: string, change: (trip: Trip) => Partial<Trip>): Trip {
  return { ...recordDeletions(trip, { ...trip, ...change(trip) }, at), rev: trip.rev + 1, updatedAt: at };
}
const withoutPlace = (id: string) => (t: Trip): Partial<Trip> => ({ places: t.places.filter((p) => p.id !== id), schedule: t.schedule.filter((s) => s.placeId !== id) });

describe('reconcileTrip / CloudSync — 삭제 표식', () => {
  const trip = makeTrip('a');
  const remoteRecord = (t: Trip, rev: number): RemoteTripRecord => ({ id: t.id, rev, updatedAt: t.updatedAt, deleted: false, trip: t });

  it('기기에서 지운 장소는 서버가 다른 것을 고쳤어도 합친 결과에 없어요', () => {
    const mine = saved(trip, T1, withoutPlace('p1'));
    const theirs = edit(trip, T2, (t) => placeRenamed(t, 'p2', '니시키', T2));
    const decision = reconcileTrip({ remoteRev: 1, trip }, mine, remoteRecord(theirs, 2));
    expect(decision.action).toBe('merge');
    if (decision.action !== 'merge') return;
    expect(decision.trip.places.map((p) => p.id)).toEqual(['p2']);
    expect(decision.trip.schedule).toEqual([]);
    expect(decision.trip.deleted?.places.p1).toBe(T1);
    expect(decision.conflicts).toEqual([]);
    expect(tripSchema.safeParse(decision.trip).success).toBe(true);
  });

  it('base가 없어도(처음 맞추는 계정·낡은 기준) 표식보다 예전인 서버 항목은 되살리지 않아요', () => {
    const mine = saved(trip, T1, () => ({ notes: [], visits: [] }));
    const theirs = edit(trip, T2, () => ({ name: '다른 기기' }));
    const merged = mergeWithBase(null, mine, theirs).trip;
    expect(merged.notes).toEqual([]);
    expect(merged.deleted?.notes['2026-12-01']).toBe(T1);
  });

  it('지운 뒤 다른 기기가 고쳤으면 고친 쪽, 고친 뒤 지웠으면 지운 쪽 — 어느 쪽이든 충돌로 알려 고를 수 있어요', () => {
    const editLater = edit(trip, T2, (t) => placeRenamed(t, 'p2', '나중에 고침', T2));
    const deleteEarlier = saved(trip, T1, withoutPlace('p2'));
    const keep = mergeWithBase(trip, deleteEarlier, editLater);
    expect(keep.trip.places.find((p) => p.id === 'p2')?.name).toBe('나중에 고침');
    expect(keep.conflicts).toEqual([expect.objectContaining({ kind: 'place', id: 'p2', local: null, chosen: 'remote' })]);

    const editEarlier = edit(trip, T1, (t) => placeRenamed(t, 'p2', '먼저 고침', T1));
    const deleteLater = saved(trip, T2, withoutPlace('p2'));
    const gone = mergeWithBase(trip, deleteLater, editEarlier);
    expect(gone.trip.places.some((p) => p.id === 'p2')).toBe(false);
    expect(gone.conflicts).toEqual([expect.objectContaining({ kind: 'place', id: 'p2', local: null, chosen: 'local' })]);
    // 반대 방향(서버 쪽이 지움)도 같은 답이에요
    expect(mergeWithBase(trip, editEarlier, deleteLater).trip.places.some((p) => p.id === 'p2')).toBe(false);

    // 사용자가 "다른 기기(고친 쪽)"를 고르면 되살아나고, 저장할 때 표식도 지워져요
    const conflict = gone.conflicts[0]!;
    const chosen = recordDeletions(gone.trip, applyConflictChoice(gone.trip, conflict, 'remote'), T3);
    expect(chosen.places.find((p) => p.id === 'p2')?.name).toBe('먼저 고침');
    expect(chosen.deleted?.places.p2).toBeUndefined();
    expect(mergeWithBase(gone.trip, chosen, deleteLater).trip.places.some((p) => p.id === 'p2')).toBe(true);
  });

  it('양쪽에서 같은 항목을 지우면 충돌 없이 지워져요', () => {
    const mine = saved(trip, T1, (t) => ({ notes: t.notes.filter((n) => n.date !== '2026-12-01') }));
    const theirs = saved(trip, T2, () => ({ notes: [] }));
    const { trip: merged, conflicts } = mergeWithBase(trip, mine, theirs);
    expect(merged.notes).toEqual([]);
    expect(conflicts).toEqual([]);
    expect(merged.deleted?.notes['2026-12-01']).toBe(T2);
  });

  it('여행 필드 충돌 비교에 삭제 표식은 들어가지 않아요', () => {
    const mine = saved(trip, T1, (t) => ({ visits: t.visits, notes: [] }));
    const theirs = edit(trip, T2, (t) => placeRenamed(t, 'p1', '이름', T2));
    expect(mergeWithBase(trip, mine, theirs).conflicts.filter((c) => c.kind === 'trip')).toEqual([]);
  });

  it('끝까지: 기기에서 지운 장소가 서버 병합 뒤에도 기기·서버 모두에 없어요', async () => {
    const ctx = await syncedPair(makeTrip('a'));
    const start = ctx.local.trips.get('a')!;
    ctx.local.trips.set('a', saved(start, T1, withoutPlace('p1')));
    ctx.remote.seed(edit(start, T2, (t) => placeRenamed(t, 'p2', '다른 기기', T2)), 2);
    const report = await ctx.sync.sync();
    expect(report.merged).toBe(1);
    for (const result of [ctx.local.trips.get('a'), ctx.remote.rows.get('a')?.trip]) {
      expect(result?.places.map((p) => p.id)).toEqual(['p2']);
      expect(result?.places[0]?.name).toBe('다른 기기');
      expect(result?.deleted?.places.p1).toBe(T1);
    }
    // 다른 기기가 낡은 사본(p1 있음, 표식 없음)을 다시 올려도 p1은 돌아오지 않아요
    const stale = edit(start, T3, () => ({ name: '낡은 사본' }));
    ctx.remote.seed(stale, 5);
    ctx.local.trips.set('a', edit(ctx.local.trips.get('a')!, T3, () => ({})));
    await ctx.sync.sync();
    expect(ctx.local.trips.get('a')?.places.map((p) => p.id)).toEqual(['p2']);
  });
});
