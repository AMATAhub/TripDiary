/**
 * 같이 편집 실시간: 비공개 채널 열기, 신호 모아 받기(debounce), presence, 끊김 → 20초 받기·다시 연결, 정리.
 * (네트워크 없음 — 가짜 채널, 가짜 시계)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type RealtimeChannelLike, type RealtimeClientLike, TripRealtime, parseTripChanged, peersFromPresence, realtimeClientOf } from '@/data/supabase/realtime';
import type { PresencePeer, RealtimeStatus } from '@/data/supabase/collabState';

const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
const REF = { ownerId: OWNER, id: 'trip_1' };

type Status = Parameters<Parameters<RealtimeChannelLike['subscribe']>[0]>[0];

class FakeChannel implements RealtimeChannelLike {
  handlers: { type: string; event: string; callback: (message: { payload?: unknown }) => void }[] = [];
  statusCallback: ((status: Status) => void) | null = null;
  tracked: Record<string, unknown>[] = [];
  state: Record<string, Record<string, unknown>[]> = {};
  constructor(
    public topic: string,
    public options: unknown,
  ) {}
  on(type: string, filter: { event: string }, callback: (message: { payload?: unknown }) => void): RealtimeChannelLike {
    this.handlers.push({ type, event: filter.event, callback });
    return this;
  }
  subscribe(callback: (status: Status) => void): RealtimeChannelLike {
    this.statusCallback = callback;
    return this;
  }
  track(payload: Record<string, unknown>) {
    this.tracked.push(payload);
    return Promise.resolve('ok');
  }
  presenceState() {
    return this.state;
  }
  emit(event: string, payload: unknown) {
    this.handlers.filter((handler) => handler.type === 'broadcast' && handler.event === event).forEach((handler) => handler.callback({ payload }));
  }
  sync(state: Record<string, Record<string, unknown>[]>) {
    this.state = state;
    this.handlers.filter((handler) => handler.type === 'presence').forEach((handler) => handler.callback({}));
  }
  status(status: Status) {
    this.statusCallback?.(status);
  }
}

class FakeClient implements RealtimeClientLike {
  channels: FakeChannel[] = [];
  removed: FakeChannel[] = [];
  channel(topic: string, options: unknown) {
    const channel = new FakeChannel(topic, options);
    this.channels.push(channel);
    return channel;
  }
  removeChannel(channel: RealtimeChannelLike) {
    this.removed.push(channel as FakeChannel);
    return Promise.resolve('ok');
  }
  get last() {
    return this.channels.at(-1)!;
  }
}

function setup() {
  const client = new FakeClient();
  const events = {
    changed: [] as { localId: string; rev: number }[],
    members: [] as { localId: string; userId: string; change: string }[],
    pulls: [] as string[],
    presence: [] as { localId: string; peers: PresencePeer[] }[],
    status: [] as { localId: string; status: RealtimeStatus }[],
  };
  const rt = new TripRealtime({
    client,
    me: ME,
    onTripChanged: (localId, _ref, payload) => events.changed.push({ localId, rev: payload.rev }),
    onMembersChanged: (localId, _ref, payload) => events.members.push({ localId, userId: payload.userId, change: payload.change }),
    onPull: (localId) => events.pulls.push(localId),
    onPresence: (localId, peers) => events.presence.push({ localId, peers }),
    onStatus: (localId, status) => events.status.push({ localId, status }),
  });
  return { client, rt, events };
}

const changed = (rev: number, over: Record<string, unknown> = {}) => ({ owner_id: OWNER, trip_id: 'trip_1', rev, updated_by: OTHER, deleted: false, ...over });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T00:00:00.000Z'));
});
afterEach(() => vi.useRealTimers());

describe('TripRealtime', () => {
  it('비공개 채널 trip:<소유자>:<여행>을 presence key = 내 id로 열어요', () => {
    const { client, rt } = setup();
    rt.open('trip_1', REF);
    rt.open('trip_1', REF); // 두 번 열어도 하나
    expect(client.channels).toHaveLength(1);
    expect(client.last.topic).toBe(`trip:${OWNER}:trip_1`);
    expect(client.last.options).toEqual({ config: { private: true, presence: { key: ME } } });
  });

  it('trip_changed 여러 번은 잠깐 모아서 한 번만, 마지막 값으로 알려요', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.status('SUBSCRIBED');
    client.last.emit('trip_changed', changed(2));
    vi.advanceTimersByTime(300);
    client.last.emit('trip_changed', changed(3));
    client.last.emit('trip_changed', changed(4));
    expect(events.changed).toEqual([]);
    vi.advanceTimersByTime(600);
    expect(events.changed).toEqual([{ localId: 'trip_1', rev: 4 }]);
  });

  it('다른 여행의 신호·모양이 틀린 신호는 무시해요', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.emit('trip_changed', changed(2, { trip_id: 'trip_2' }));
    client.last.emit('trip_changed', changed(2, { owner_id: OTHER }));
    client.last.emit('trip_changed', { owner_id: OWNER, trip_id: 'trip_1', rev: 'x' });
    client.last.emit('members_changed', { owner_id: OWNER, trip_id: 'trip_1', user_id: OTHER, change: 'boom' });
    vi.advanceTimersByTime(5_000);
    expect(events.changed).toEqual([]);
    expect(events.members).toEqual([]);
    expect(parseTripChanged(null)).toBeNull();
  });

  it('members_changed는 바로 알려요', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.emit('members_changed', { owner_id: OWNER, trip_id: 'trip_1', user_id: OTHER.toUpperCase(), change: 'joined' });
    expect(events.members).toEqual([{ localId: 'trip_1', userId: OTHER, change: 'joined' }]);
  });

  it('연결되면 내 편집 칸을 track하고, 칸이 바뀔 때만 다시 보내요', () => {
    const { client, rt } = setup();
    rt.open('trip_1', REF);
    rt.setField('trip_1', 'places.p1.name'); // 연결 전에는 기억만
    expect(client.last.tracked).toEqual([]);
    client.last.status('SUBSCRIBED');
    expect(client.last.tracked).toEqual([{ user_id: ME, field: 'places.p1.name', at: '2026-11-30T00:00:00.000Z' }]);
    rt.setField('trip_1', 'places.p1.name');
    rt.setField('trip_1', null);
    expect(client.last.tracked.map((item) => item.field)).toEqual(['places.p1.name', null]);
  });

  it('presence: 나는 빼고, key와 user_id가 다른(흉내 낸) 값은 버리고, 사람마다 마지막 칸만', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.sync({
      [ME]: [{ user_id: ME, field: 'trip.name', at: '2026-11-30T00:00:00Z' }],
      [OTHER]: [
        { user_id: OTHER, field: 'expenses.e1.amount', at: '2026-11-30T00:00:01Z' },
        { user_id: OTHER, field: 'packing.k1.text', at: '2026-11-30T00:00:05Z' },
      ],
      [OWNER]: [{ user_id: OTHER, field: 'trip.name', at: '2026-11-30T00:00:09Z' }],
    });
    expect(events.presence.at(-1)).toEqual({ localId: 'trip_1', peers: [{ userId: OTHER, field: 'packing.k1.text', at: '2026-11-30T00:00:05Z' }] });
    expect(peersFromPresence({ [OTHER]: [{ user_id: OTHER, field: 'x'.repeat(500), at: 'a' }] }, ME)).toEqual([{ userId: OTHER, field: null, at: 'a' }]);
  });

  it('끊기면 offline으로 알리고 20초마다 받고, 다시 연결되면 한 번 받고 20초 받기를 멈춰요', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    const first = client.last;
    first.status('SUBSCRIBED');
    first.status('CHANNEL_ERROR');
    expect(rt.statusOf('trip_1')).toBe('offline');
    vi.advanceTimersByTime(20_000);
    expect(events.pulls).toEqual(['trip_1']);
    // 2초 뒤 채널을 새로 열어요
    expect(client.channels).toHaveLength(2);
    expect(client.removed).toContain(first);
    client.last.status('SUBSCRIBED');
    expect(rt.statusOf('trip_1')).toBe('live');
    expect(events.pulls).toEqual(['trip_1', 'trip_1']); // 다시 연결된 직후 한 번
    vi.advanceTimersByTime(60_000);
    expect(events.pulls).toHaveLength(2);
    // 버린 채널의 늦은 콜백은 무시해요
    first.status('CLOSED');
    expect(rt.statusOf('trip_1')).toBe('live');
  });

  it('처음 연결될 때는 받기를 따로 하지 않아요 (동기화가 이미 받았어요)', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.status('SUBSCRIBED');
    expect(events.pulls).toEqual([]);
    expect(events.status.map((item) => item.status)).toEqual(['connecting', 'live']);
  });

  it('닫으면 채널을 지우고 표시·대기 중인 신호를 정리해요. closeAll 뒤에는 열지 않아요', () => {
    const { client, rt, events } = setup();
    rt.open('trip_1', REF);
    client.last.emit('trip_changed', changed(2));
    rt.close('trip_1');
    vi.advanceTimersByTime(5_000);
    expect(events.changed).toEqual([]);
    expect(client.removed).toHaveLength(1);
    expect(events.presence.at(-1)).toEqual({ localId: 'trip_1', peers: [] });
    expect(rt.statusOf('trip_1')).toBe('off');
    rt.open('trip_2', { ownerId: OWNER, id: 'trip_2' });
    rt.closeAll();
    expect(client.removed).toHaveLength(2);
    rt.open('trip_3', { ownerId: OWNER, id: 'trip_3' });
    expect(client.channels).toHaveLength(2);
  });

  it('실시간을 쓸 수 없는 클라이언트면 null', () => {
    expect(realtimeClientOf({})).toBeNull();
    expect(realtimeClientOf(null)).toBeNull();
    expect(realtimeClientOf(new FakeClient() as unknown as Record<string, unknown>)).not.toBeNull();
  });
});
