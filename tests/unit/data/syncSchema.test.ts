/**
 * 클라우드 동기화가 지금의 Trip 스키마를 그대로 오가는지 (네트워크 없음).
 * 서버는 JSONB처럼 동작하는 가짜예요: JSON으로만 저장하고(undefined·키 순서가 사라져요) 읽을 때 rowToRecord로 검증해요.
 * 실제 어댑터(SupabaseRemoteTrips)도 가짜 클라이언트로 돌려 push_trip 인자와 trips 행 읽기를 확인해요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { type Trip, tripSchema } from '@/domain/types';
import { CloudSync, type LocalTrips, type SyncMeta } from '@/data/supabase/sync';
import { type PushInput, type PushResult, type RemoteTripRecord, type RemoteTrips, SupabaseRemoteTrips, rowToRecord } from '@/data/supabase/remoteTrips';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';

/** 지금 스키마의 선택 필드를 거의 다 채운 여행 */
function fullTrip(id = 'trip-full'): Trip {
  return tripSchema.parse({
    id,
    name: '교토 가을',
    destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 }],
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    timezone: 'Asia/Tokyo',
    cover: 'art:kyoto',
    companionStyle: '친구',
    themes: ['단풍', '절'],
    companions: [{ name: '민지' }],
    budget: 800000,
    lodging: { name: '교토역 호텔', image: 'asset:/img/hotel.webp' },
    dayStart: '08:30',
    dayEnd: '22:00',
    origin: { token: 'sh_abcdef', title: '원본 교토', author: '여행자' },
    places: [
      {
        id: 'p1',
        name: '기요미즈데라',
        city: '교토',
        lat: 34.9949,
        lng: 135.785,
        category: '문화',
        stayMinutes: 90,
        priority: 1,
        openTime: '06:00',
        closeTime: '18:00',
        hoursVerified: true,
        reservedDate: '2026-12-01',
        reservedTime: '10:00',
        image: 'photo:ph1',
        note: '아침 일찍',
        url: 'https://example.com/kiyomizu',
        source: 'provider',
        providerId: 'kyoto-kiyomizu',
        shareExclude: true,
        address: '교토시 히가시야마구 기요미즈 1-294',
        local: { lang: 'ja', name: '清水寺', address: '京都市東山区清水1丁目294', note: '朝早く', source: 'machine', at: T0 },
        updatedAt: T0,
      },
      { id: 'p2', name: '니시키 시장', address: '교토시 나카교구', updatedAt: T0 },
    ],
    schedule: [{ id: 's1', placeId: 'p1', date: '2026-12-01', start: '09:30', end: '11:00', fixed: true, travelMinutes: 15, travelSource: 'user', timeSource: 'user', updatedAt: T0 }],
    visits: [{ id: 'v1', date: '2026-12-01', placeId: 'p1', title: '기요미즈데라', time: '10:10', memo: '사람 많음', scheduleItemId: 's1', updatedAt: T0 }],
    notes: [{ date: '2026-12-01', text: '첫날', updatedAt: T0 }],
    deleted: { places: { gone: T0 }, schedule: {}, visits: {}, notes: {} },
    archived: false,
    rev: 3,
    createdAt: T0,
    updatedAt: T0,
  });
}

/** JSONB 흉내: 키를 거꾸로 정렬해 저장하고 undefined를 버려요 */
function jsonb(value: unknown): unknown {
  const text = JSON.stringify(value);
  const reorder = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(reorder);
    if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).reverse().map(([key, item]) => [key, reorder(item)]));
    return input;
  };
  return reorder(JSON.parse(text));
}

interface Row {
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  payload: unknown;
}

/** 여러 기기가 함께 쓰는 서버 (trips 행) */
class JsonbServer {
  rows = new Map<string, Row>();
  remoteFor(): RemoteTrips {
    return {
      list: async (): Promise<RemoteTripRecord[]> => [...this.rows.values()].map((row) => rowToRecord(structuredClone(row))),
      push: async (input: PushInput): Promise<PushResult> => {
        const row = this.rows.get(input.id);
        if ((row?.rev ?? null) !== input.expectedRev) return { ok: false, current: row ? rowToRecord(structuredClone(row)) : null };
        const rev = (row?.rev ?? 0) + 1;
        this.rows.set(input.id, { id: input.id, rev, updated_at: input.updatedAt, deleted_at: input.trip ? null : input.updatedAt, payload: input.trip ? jsonb(input.trip) : null });
        return { ok: true, rev };
      },
    };
  }
}

class MemoryLocal implements LocalTrips {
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
    if (trip) this.trips.set(id, updater(trip));
  }
  restore(trip: Trip): void {
    this.trips.set(trip.id, trip);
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

function device(server: JsonbServer, trips: Trip[] = []) {
  const local = new MemoryLocal(trips);
  const sync = new CloudSync({ local, remote: server.remoteFor(), meta: new MemoryMeta(), userId: 'user-a', now: () => new Date(T2) });
  return { local, sync };
}

function withLocal(trip: Trip, placeId: string, name: string, at: string): Trip {
  return {
    ...trip,
    places: trip.places.map((place) => (place.id === placeId ? { ...place, local: { lang: 'ja', name, source: 'user', at }, updatedAt: at } : place)),
    rev: trip.rev + 1,
    updatedAt: at,
  };
}

describe('동기화 — 지금의 Trip 스키마 왕복', () => {
  it('한 기기에서 올린 여행을 다른 기기가 그대로 받아요 (Place.local·address·선택 필드 모두)', async () => {
    const server = new JsonbServer();
    const original = fullTrip();
    const a = device(server, [original]);
    expect(await a.sync.sync()).toMatchObject({ pushed: 1, skippedInvalid: 0 });

    const stored = server.rows.get(original.id)?.payload as Trip;
    expect(stored.places[0]?.local).toEqual(original.places[0]?.local);
    expect(stored.places[0]?.address).toBe('교토시 히가시야마구 기요미즈 1-294');

    const b = device(server);
    expect(await b.sync.sync()).toMatchObject({ pulled: 1, skippedInvalid: 0 });
    expect(b.local.trips.get(original.id)).toEqual(original);
    // 받은 뒤에는 올릴 것이 없어요 (rev·updatedAt이 그대로라 다시 올리지 않아요)
    expect(await b.sync.pendingCount()).toBe(0);
    expect(await a.sync.sync()).toMatchObject({ pushed: 0, pulled: 0, merged: 0 });
  });

  it('두 기기가 다른 장소의 번역(local)을 고치면 둘 다 남아요', async () => {
    const server = new JsonbServer();
    const a = device(server, [fullTrip()]);
    await a.sync.sync();
    const b = device(server);
    await b.sync.sync();

    a.local.trips.set('trip-full', withLocal(a.local.trips.get('trip-full')!, 'p1', '清水寺 (A)', T1));
    b.local.trips.set('trip-full', withLocal(b.local.trips.get('trip-full')!, 'p2', '錦市場', T2));
    await a.sync.sync();
    const report = await b.sync.sync();
    expect(report.merged).toBe(1);
    expect(report.conflicts).toEqual([]);
    await a.sync.sync();

    for (const trip of [a.local.trips.get('trip-full'), b.local.trips.get('trip-full')]) {
      expect(trip?.places.find((place) => place.id === 'p1')?.local?.name).toBe('清水寺 (A)');
      expect(trip?.places.find((place) => place.id === 'p2')?.local?.name).toBe('錦市場');
      expect(trip?.places.find((place) => place.id === 'p2')?.address).toBe('교토시 나카교구');
      expect(tripSchema.safeParse(trip).success).toBe(true);
    }
  });

  it('같은 장소의 번역을 양쪽에서 다르게 고치면 장소 충돌로 알려요', async () => {
    const server = new JsonbServer();
    const a = device(server, [fullTrip()]);
    await a.sync.sync();
    const b = device(server);
    await b.sync.sync();

    a.local.trips.set('trip-full', withLocal(a.local.trips.get('trip-full')!, 'p1', 'A 번역', T1));
    b.local.trips.set('trip-full', withLocal(b.local.trips.get('trip-full')!, 'p1', 'B 번역', T2));
    await a.sync.sync();
    const report = await b.sync.sync();
    expect(report.conflicts.map((conflict) => [conflict.kind, conflict.id, conflict.chosen])).toEqual([['place', 'p1', 'local']]);
    expect(b.local.trips.get('trip-full')?.places.find((place) => place.id === 'p1')?.local?.name).toBe('B 번역');
  });

  it('홈 배치·서체·테마 같은 설정(preferences)은 여행 payload에 들어가지 않아요', async () => {
    const server = new JsonbServer();
    await device(server, [fullTrip()]).sync.sync();
    const payload = JSON.stringify(server.rows.get('trip-full')?.payload);
    for (const key of ['homeLayout', 'displayFont', 'theme', 'cloudSync', 'preferences']) expect(payload).not.toContain(`"${key}"`);
  });
});

describe('SupabaseRemoteTrips — 실제 어댑터 (가짜 클라이언트)', () => {
  function fakeClient(rows: Row[]) {
    const calls: { fn: string; args: unknown }[] = [];
    const query = {
      filters: [] as unknown[],
      select(columns: string) {
        calls.push({ fn: 'select', args: columns });
        return query;
      },
      eq(column: string, value: unknown) {
        calls.push({ fn: 'eq', args: [column, value] });
        return query;
      },
      order(column: string) {
        calls.push({ fn: 'order', args: column });
        return query;
      },
      range(from: number, to: number) {
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
      },
    };
    const client = {
      from: (table: string) => {
        calls.push({ fn: 'from', args: table });
        return query;
      },
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn: `rpc:${fn}`, args: jsonb(args) });
        // list_trips_v2는 행 목록(.range로 나눠 받기), push_trip_v2는 결과 하나
        if (fn === 'list_trips_v2') return { range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }) };
        return Promise.resolve({ data: { ok: true, rev: 7 }, error: null });
      },
    };
    return { client: client as unknown as SupabaseClient, calls };
  }

  it('push_trip_v2에 지금 스키마의 여행 전체를 보내요 (내 여행은 p_owner_id = null)', async () => {
    const { client, calls } = fakeClient([]);
    const trip = fullTrip();
    const result = await new SupabaseRemoteTrips(client, 'user-a').push({ id: trip.id, trip, expectedRev: null, updatedAt: trip.updatedAt });
    expect(result).toEqual({ ok: true, rev: 7 });
    const sent = calls.find((call) => call.fn === 'rpc:push_trip_v2')?.args as { p_owner_id: string | null; p_id: string; p_payload: Trip; p_expected_rev: number | null; p_deleted: boolean };
    expect(calls.some((call) => call.fn === 'rpc:push_trip')).toBe(false); // 옛 push_trip은 멤버가 있는 여행을 거절해요(TD001)
    expect(sent.p_owner_id).toBeNull();
    expect(sent.p_id).toBe(trip.id);
    expect(sent.p_expected_rev).toBeNull();
    expect(sent.p_deleted).toBe(false);
    expect(tripSchema.parse(sent.p_payload)).toEqual(trip);
  });

  it('list_trips_v2로 행을 읽어 검증하고, 고장 난 payload는 invalid로 표시해요', async () => {
    const trip = fullTrip();
    const { client, calls } = fakeClient([
      { id: trip.id, rev: 2, updated_at: T1, deleted_at: null, payload: jsonb(trip) },
      { id: 'broken', rev: 1, updated_at: T1, deleted_at: null, payload: { id: 'broken', name: '' } },
      { id: 'gone', rev: 4, updated_at: T1, deleted_at: T1, payload: null },
    ]);
    const records = await new SupabaseRemoteTrips(client, 'user-a').list();
    // 내 여행 + 내가 멤버인 여행을 서버(RLS)가 골라요. owner_id가 없는 행은 내 것으로 봐요.
    expect(calls).toContainEqual({ fn: 'rpc:list_trips_v2', args: { p_since: null } });
    expect(records[0]).toMatchObject({ id: trip.id, ownerId: 'user-a', rev: 2, deleted: false, invalid: false });
    expect(records[0]?.trip).toEqual(trip);
    expect(records[1]).toMatchObject({ id: 'broken', trip: null, invalid: true });
    expect(records[2]).toMatchObject({ id: 'gone', deleted: true, trip: null });
  });
});
