/**
 * 사진 흐름 저장 (src/features/photoflow/saveFlow.ts) — store.addPhoto는 실패해도 던지지 않고 조용히 되돌려요.
 * 저장소에 정말 남았는지 확인해 실패를 세고, 사진이 한 장이라도 남은 머문 곳만 방문 기록을 만들어요.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ResolvedPhoto } from '@/domain/photoFlow';
import type { PhotoMeta, Trip } from '@/domain/types';
import type { SavePlan } from '@/features/photoflow/flowEdit';
import { saveFlow, saveMessages } from '@/features/photoflow/saveFlow';
import type { FlowItem } from '@/features/photoflow/useFlowSession';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

vi.mock('@/platform/photos', () => ({
  photoPlatform: { render: async () => ({ full: new Blob(['full']), thumb: new Blob(['t']), width: 40, height: 30 }) },
  yieldToUi: async () => undefined,
}));

/** 저장소 흉내: drop에 든 사진은 addPhoto가 (진짜 저장소처럼) 던지지 않고 되돌려요 */
function fakeStore(initial: Trip[], drop: ReadonlySet<string> = new Set()) {
  const state = { trips: [...initial], photos: [] as PhotoMeta[] };
  const store = {
    getState: () => state,
    putTrip: (trip: Trip) => {
      state.trips = [...state.trips.filter((item) => item.id !== trip.id), trip];
      return trip;
    },
    updateTrip: (id: string, fn: (trip: Trip) => Trip) => {
      const current = state.trips.find((item) => item.id === id);
      if (!current) return undefined;
      const next = fn(current);
      state.trips = state.trips.map((item) => (item.id === id ? next : item));
      return next;
    },
    addPhoto: async (meta: PhotoMeta) => {
      state.photos = [...state.photos, meta];
      await Promise.resolve();
      if (drop.has(meta.id)) state.photos = state.photos.filter((item) => item.id !== meta.id);
    },
    updatePhoto: (id: string, patch: Partial<PhotoMeta>) => {
      state.photos = state.photos.map((item) => (item.id === id ? { ...item, ...patch } : item));
    },
    removePhotos: (ids: string[]) => {
      state.photos = state.photos.filter((item) => !ids.includes(item.id));
      return () => undefined;
    },
    removeTrip: (id: string) => {
      state.trips = state.trips.filter((item) => item.id !== id);
      return () => undefined;
    },
  };
  return { state, store: store as unknown as Parameters<typeof saveFlow>[0]['store'] };
}

const item = (id: string, device?: string): FlowItem => ({
  id,
  fileName: `${id}.jpg`,
  state: 'done',
  photo: {
    file: new File(['x'], `${id}.jpg`, { type: 'image/jpeg' }),
    fileName: `${id}.jpg`,
    size: 1,
    format: 'jpeg',
    hash: `hash-${id}`,
    facts: { takenAt: '2026-11-04T10:00:00', offset: '+09:00', lat: 35, lng: 135.7, ...(device ? { device } : {}) },
    preview: new Blob(['p']),
    width: 40,
    height: 30,
  } as FlowItem['photo'],
});

const IDS = ['a1', 'a2', 'b1', 'c1', 'd1'];
const plan: SavePlan = {
  photos: [
    { id: 'a1', date: '2026-11-04', stopId: 'stop-a1', visit: { key: 'a1' }, linkSource: 'user' },
    { id: 'a2', date: '2026-11-04', stopId: 'stop-a1', visit: { key: 'a1' }, linkSource: 'user' },
    { id: 'b1', date: '2026-11-04', stopId: 'stop-b1', visit: { key: 'b1' }, linkSource: 'user' },
    { id: 'c1', date: '2026-11-05', stopId: 'stop-c1', visit: { id: 'v-old' }, linkSource: 'user' },
    { id: 'd1', date: '2026-11-05', linkSource: 'none' },
  ],
  visits: [
    { key: 'a1', date: '2026-11-04', title: '기요미즈데라', time: '10:00' },
    { key: 'b1', date: '2026-11-04', title: '이름 없는 곳', time: '12:00' },
  ],
  skipped: { outside: 0, noTime: 0, otherDays: 0 },
};
/** a1·a2는 순간을 정했고, 나머지는 시각 근거가 없어요 */
const resolved: ResolvedPhoto[] = [
  { id: 'a1', timeSource: 'exif-offset', instant: Date.parse('2026-11-04T01:00:00Z'), local: { date: '2026-11-04', time: '10:00', timezone: 'Asia/Tokyo' } },
  { id: 'a2', timeSource: 'exif-offset', instant: Date.parse('2026-11-04T01:10:00Z'), local: { date: '2026-11-04', time: '10:10', timezone: 'Asia/Tokyo' } },
];
const baseTrip = () => makeTrip({ startDate: '2026-11-04', endDate: '2026-11-06', visits: [{ id: 'v-old', date: '2026-11-05', title: '예전 방문', memo: '', updatedAt: '2026-11-01T00:00:00.000Z' }] });

describe('saveFlow — 조용히 되돌린 사진을 실패로 세요', () => {
  it('저장소에 남지 않은 사진은 실패로 세고, 사진이 모두 실패한 머문 곳은 방문 기록을 만들지 않아요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip], new Set(['a1', 'b1']));
    const progress: number[] = [];
    const result = await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id, 'Apple iPhone 15')), resolved, onProgress: (done) => progress.push(done) });
    expect(result.failed).toBe(2);
    expect(result.photoIds).toEqual(['a2', 'c1', 'd1']);
    expect(progress).toEqual([1, 2, 3, 4, 5]);
    // a1은 실패했지만 a2가 남아서 기요미즈데라 기록은 만들고, b1뿐인 곳은 만들지 않아요
    expect(result.visitIds).toHaveLength(1);
    const visits = state.trips[0]?.visits ?? [];
    expect(visits.map((visit) => visit.title)).toEqual(['예전 방문', '기요미즈데라']);
    expect(state.photos.find((photo) => photo.id === 'a2')?.visitId).toBe(result.visitIds[0]);
    expect(state.photos.find((photo) => photo.id === 'c1')?.visitId).toBe('v-old');
    expect(saveMessages(result)).toEqual({ undo: '사진 3장으로 흐름을 채웠어요. 방문 기록 1개를 남겼어요. 예정 시간은 바꾸지 않았어요.', error: '사진 2장은 저장하지 못했어요. 나머지 사진은 저장했어요.' });
    // 되돌리면 이번에 넣은 것만 빠져요 (예전 방문 기록은 그대로)
    result.undo();
    expect(state.photos).toEqual([]);
    expect(state.trips[0]?.visits.map((visit) => visit.id)).toEqual(['v-old']);
  });

  it('순간을 정한 사진에는 기기 이름을 남기지 않아요 (시각을 다시 정할 때만 필요해요)', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip]);
    await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id, 'Apple iPhone 15')), resolved, onProgress: () => undefined });
    expect(state.photos.find((photo) => photo.id === 'a1')).toMatchObject({ instant: Date.parse('2026-11-04T01:00:00Z'), timeSource: 'exif-offset' });
    expect(state.photos.find((photo) => photo.id === 'a1')?.device).toBeUndefined();
    expect(state.photos.find((photo) => photo.id === 'd1')?.device).toBe('Apple iPhone 15');
  });

  it('올린 순서로 그린 사진은 정한 시각을 사실(instant)로 남기지 않고 추정 위치(routePin)로 남겨요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip]);
    const sequenced = new Map([['a1', { date: '2026-11-04', time: '12:00', approx: true, lat: 35.01, lng: 135.77 }]]);
    await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id)), resolved, sequenced, onProgress: () => undefined });
    const saved = state.photos.find((photo) => photo.id === 'a1');
    expect(saved?.routePin).toEqual({ lat: 35.01, lng: 135.77, time: '12:00', approx: true, source: 'auto' });
    expect(saved?.instant).toBeUndefined();
    expect(saved?.timeSource).toBeUndefined();
    expect(saved?.stopId).toBe('stop-a1');
    // 순서로 그리지 않은 사진은 그대로
    expect(state.photos.find((photo) => photo.id === 'a2')?.routePin).toBeUndefined();
  });

  it('추정한 사진에 장소를 확인했으면 그 장소의 좌표로, 다른 날로 옮겼으면 고정으로 남겨요', async () => {
    const trip = { ...baseTrip(), places: [makePlace('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785 })] };
    const { state, store } = fakeStore([trip]);
    const only: SavePlan = { ...plan, visits: [], photos: [{ id: 'a1', date: '2026-11-05', stopId: 'seq~a1', placeId: 'kiyomizu', linkSource: 'user', moved: true }] };
    const sequenced = new Map([['a1', { date: '2026-11-04', time: '12:00', approx: true, lat: 35.01, lng: 135.77 }]]);
    await saveFlow({ store, trip, plan: only, items: [item('a1')], resolved, sequenced, onProgress: () => undefined });
    expect(state.photos[0]?.routePin).toEqual({ lat: 34.9949, lng: 135.785, placeId: 'kiyomizu', time: '12:00', source: 'auto', fixed: true });
  });

  it('도시 위치도 모르면 좌표 없이 순서만 남기고, 위치만 모르는 사진은 찍은 순간을 그대로 지켜요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip]);
    const sequenced = new Map([
      ['b1', { date: '2026-11-04', time: '12:00', approx: true }],
      ['a1', { date: '2026-11-04', time: '10:00', approx: false, guess: true, timed: true, lat: 35.01, lng: 135.77 }],
    ]);
    await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id)), resolved, sequenced, onProgress: () => undefined });
    expect(state.photos.find((photo) => photo.id === 'b1')?.routePin).toEqual({ approx: true, time: '12:00', source: 'auto' });
    expect(state.photos.find((photo) => photo.id === 'a1')).toMatchObject({ instant: Date.parse('2026-11-04T01:00:00Z'), routePin: { lat: 35.01, lng: 135.77, source: 'auto' } });
    expect(state.photos.find((photo) => photo.id === 'a1')?.routePin?.time).toBeUndefined();
  });

  it('함께 다시 나눈 먼저 올린 사진은 새 날짜·시각으로 옮기고, 되돌리면 원래 자리로 돌아와요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip]);
    const old = makePhoto('old', trip.id, { date: '2026-11-04', stopId: 'seq~old', routePin: { approx: true, time: '15:00', source: 'auto' } });
    state.photos = [old];
    const moved = new Map([['old', { date: '2026-11-05', time: '09:30' }]]);
    const result = await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id)), resolved, moved, onProgress: () => undefined });
    expect(state.photos.find((photo) => photo.id === 'old')).toMatchObject({ date: '2026-11-05', stopId: 'seq~old', routePin: { approx: true, time: '09:30', source: 'auto' } });
    result.undo();
    expect(state.photos).toEqual([old]);
  });

  it('오늘 사진만 담을 때는 먼저 올린 사진을 옮기지 않고, 날을 골라 그린 사진은 그 날에 고정해요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip]);
    const old = makePhoto('old', trip.id, { date: '2026-11-04', stopId: 'stop-old', routePin: { approx: true, time: '15:00', source: 'auto' } });
    state.photos = [old];
    const sequenced = new Map([['a1', { date: '2026-11-04', time: '12:00', approx: true }]]);
    await saveFlow({ store, trip, plan: { ...plan, skipped: { ...plan.skipped, otherDays: 2 } }, items: IDS.map((id) => item(id)), resolved, sequenced, chosenDay: true, moved: new Map([['old', { date: '2026-11-05', time: '09:30' }]]), onProgress: () => undefined });
    expect(state.photos.find((photo) => photo.id === 'old')).toEqual(old);
    expect(state.photos.find((photo) => photo.id === 'a1')?.routePin?.fixed).toBe(true);
  });

  it('새 사진이 하나도 저장되지 않으면 먼저 올린 사진도 옮기지 않아요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip], new Set(IDS));
    const old = makePhoto('old', trip.id, { date: '2026-11-04', stopId: 'seq~old', routePin: { approx: true, time: '15:00', source: 'auto' } });
    state.photos = [old];
    await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id)), resolved, moved: new Map([['old', { date: '2026-11-05', time: '09:30' }]]), onProgress: () => undefined });
    expect(state.photos).toEqual([old]);
  });

  it('모두 실패하면 되돌리기 없이 실패만 알리고, 방문 기록도 남기지 않아요', async () => {
    const trip = baseTrip();
    const { state, store } = fakeStore([trip], new Set(IDS));
    const result = await saveFlow({ store, trip, plan, items: IDS.map((id) => item(id)), resolved, onProgress: () => undefined });
    expect(result).toMatchObject({ photoIds: [], visitIds: [], failed: 5, createdTrip: false });
    expect(state.trips[0]?.visits.map((visit) => visit.id)).toEqual(['v-old']);
    expect(saveMessages(result)).toEqual({ error: '사진 5장을 저장하지 못했어요. 이전 기록은 그대로예요.' });
  });

  it('새 여행은 사진이 모두 실패해도 만든 것이라 되돌리기를 보여 주고, 되돌리면 여행이 지워져요', async () => {
    const newTrip = makeTrip({ id: 'tr-new', startDate: '2026-11-04', endDate: '2026-11-06' });
    const { state, store } = fakeStore([], new Set(IDS));
    const result = await saveFlow({ store, trip: null, newTrip, plan, items: IDS.map((id) => item(id)), resolved, onProgress: () => undefined });
    expect(result).toMatchObject({ tripId: 'tr-new', createdTrip: true, photoIds: [], visitIds: [], failed: 5 });
    expect(state.trips.map((trip) => trip.id)).toEqual(['tr-new']);
    expect(state.trips[0]?.visits).toEqual([]);
    expect(saveMessages(result)).toEqual({ undo: '여행을 만들었어요.', error: '사진 5장을 저장하지 못했어요. 이전 기록은 그대로예요.' });
    result.undo();
    expect(state.trips).toEqual([]);
  });

  it('새 여행에 사진이 남으면 그 머문 곳 방문 기록도 새 여행에 들어가요', async () => {
    const newTrip = makeTrip({ id: 'tr-new', startDate: '2026-11-04', endDate: '2026-11-06' });
    const { state, store } = fakeStore([], new Set(['b1']));
    const result = await saveFlow({ store, trip: null, newTrip, plan: { ...plan, photos: plan.photos.filter((photo) => photo.id !== 'c1') }, items: IDS.map((id) => item(id)), resolved, onProgress: () => undefined });
    expect(result.photoIds).toEqual(['a1', 'a2', 'd1']);
    expect(state.trips[0]?.visits.map((visit) => visit.title)).toEqual(['기요미즈데라']);
    expect(saveMessages(result).undo).toBe('여행을 만들고 사진 3장으로 흐름을 채웠어요. 방문 기록 1개를 남겼어요.');
  });
});
