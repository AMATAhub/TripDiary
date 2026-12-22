/**
 * 사진 흐름 화면 ↔ 순서 그리기 이음매 (src/features/photoflow/sequenceFlow.ts):
 * 파일 이름 날짜, 먼저 올려 순서로 그린 묶음 찾기, 비교할 사진 고르기, 나눠 올린 사진 이어 그리기.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { eachDate } from '@/domain/date';
import { type FlowPhotoInput, buildPhotoFlow } from '@/domain/photoFlow';
import type { PhotoLook } from '@/domain/photoLook';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import type { PhotoMeta } from '@/domain/types';
import { diaryFlow } from '@/features/diary/diaryFlow';
import { applyOps, buildSavePlan } from '@/features/photoflow/flowEdit';
import { saveFlow } from '@/features/photoflow/saveFlow';
import { borrowNameTimes, dateSpan, earlierGroups, lookTargets, sequenceFlow } from '@/features/photoflow/sequenceFlow';
import type { FlowItem } from '@/features/photoflow/useFlowSession';
import { makePhoto, makeTrip } from '../helpers/factories';

vi.mock('@/platform/photos', () => ({
  photoPlatform: { render: async () => ({ full: new Blob(['full']), thumb: new Blob(['t']), width: 40, height: 30 }) },
  yieldToUi: async () => undefined,
}));

const START = '2019-05-01';
const END = '2019-05-04';
const trip = makeTrip({ startDate: START, endDate: END, timezone: 'Asia/Tokyo', places: [], schedule: [] });
const base = (inputs: FlowPhotoInput[]) => buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix}${String(index + 1).padStart(2, '0')}`);

describe('borrowNameTimes — 파일 이름의 날짜', () => {
  it('시각이 없는 사진만, 여행 기간 안의 날짜만 빌려요', () => {
    const inputs: FlowPhotoInput[] = [{ id: 'a' }, { id: 'b' }, { id: 'c', takenAt: '2019-05-02T08:00:00' }, { id: 'd' }];
    const names = new Map([['a', 'IMG_20190502_101112.jpg'], ['b', 'IMG_20230101_101112.jpg'], ['c', 'IMG_20190503_101112.jpg'], ['d', 'IMG_0012.jpg']]);
    const { inputs: out, named } = borrowNameTimes(inputs, names, trip);
    expect([...named]).toEqual(['a']);
    expect(out[0]?.takenAt).toBe('2019-05-02T10:11:12');
    expect(out.slice(1)).toEqual(inputs.slice(1));
  });
});

/** 한 번에 저장한 사진: 100ms 간격 (batch마다 1분 뒤) */
const savedAt = (batch: number, index: number) => new Date(Date.UTC(2026, 11, 1, 0, batch, 0, index * 100)).toISOString();

describe('earlierGroups — 먼저 올려 순서로 그린 묶음', () => {
  const pin = (time: string, over = {}) => ({ approx: true, time, source: 'auto' as const, ...over });
  const drawn = (id: string, batch: number, date: string, time: string, over: Partial<PhotoMeta> = {}) => makePhoto(id, trip.id, { fileName: `${id}.jpg`, date, stopId: `stop-${id.slice(0, 1)}`, routePin: pin(time), createdAt: savedAt(batch, 0), ...over });

  it('순서로 그린 묶음만 날짜·시각순으로, 장소를 정한 묶음은 고정이에요', () => {
    const photos = [
      drawn('b1', 0, '2019-05-02', '09:00'),
      drawn('a1', 0, START, '10:00'),
      drawn('a2', 0, START, '10:05'),
      drawn('c1', 0, '2019-05-03', '09:00', { placeId: 'x' }),
      drawn('d1', 0, '2019-05-03', '12:00', { stopId: 'draw~d1' }),
      drawn('n1', 0, '2019-05-03', '14:00', { fileName: 'IMG_20190503_140000.jpg' }),
    ];
    const groups = earlierGroups(photos);
    expect(groups.map((group) => [group.stopId, group.ids, !!group.fixed])).toEqual([['stop-a', ['a1', 'a2'], false], ['stop-b', ['b1'], false], ['stop-c', ['c1'], true], ['stop-n', ['n1'], true]]);
    expect(earlierGroups(photos, new Map(), START).map((group) => group.stopId)).toEqual(['stop-a']);
  });

  it('촬영 시각을 아는 사진과 섞어 올린 묶음은 그 사이에 놓은 자리라 고정이고, 새 사진은 마지막 사진 뒤로 가요', () => {
    const photos = [drawn('u1', 0, '2019-05-02', '11:00'), makePhoto('t', trip.id, { fileName: 't.jpg', date: '2019-05-03', takenAt: '2019-05-03T18:00:00', instant: 1, timeSource: 'exif-offset', stopId: 'stop-t', createdAt: savedAt(0, 1) }), drawn('v1', 1, '2019-05-01', '09:00')];
    expect(earlierGroups(photos).map((group) => [group.ids[0], group.date, !!group.fixed])).toEqual([['v1', START, false], ['u1', '2019-05-02', true], ['t', '2019-05-03', true]]);
  });
});

describe('사용자가 정한 날', () => {
  it('날을 정해 둔 사진은 여행 기간에 다시 나눌 때 끼지 않고, 그 날만 다시 그릴 때는 함께 봐요', () => {
    const photo = makePhoto('p', trip.id, { date: END, stopId: 'stop-p', routePin: { approx: true, time: '09:00', source: 'auto', fixed: true } });
    expect(earlierGroups([photo])).toEqual([]);
    expect(earlierGroups([photo], new Map(), END).map((group) => [group.ids, !!group.fixed])).toEqual([[['p'], false]]);
  });
});

describe('lookTargets — 비교할 사진', () => {
  it('시각 없는 사진과 바로 앞뒤, 위치를 하나도 모르는 날의 사진만 봐요', () => {
    const inputs: FlowPhotoInput[] = [
      { id: 'g1', takenAt: `${START}T09:00:00`, lat: 35, lng: 139 },
      { id: 'g2', takenAt: `${START}T10:00:00`, lat: 35, lng: 139 },
      { id: 'u' },
      { id: 'g3', takenAt: `${START}T12:00:00`, lat: 35, lng: 139 },
      { id: 'g4', takenAt: `${START}T13:00:00`, lat: 35, lng: 139 },
      { id: 't', takenAt: '2019-05-03T09:00:00' },
    ];
    expect(lookTargets(inputs, base(inputs))).toEqual(['g2', 'u', 'g3', 't']);
  });
});

describe('sequenceFlow — 나눠 올린 사진', () => {
  const look = (tone: number): PhotoLook => ({ scene: Float32Array.from([Math.cos(tone), Math.sin(tone)]) });
  /** 화면과 같은 길로 저장까지: 순서 그리기 → 흐름 → 저장 계획 → 저장 */
  async function upload(store: AppStore, batch: number, list: { id: string; look?: PhotoLook }[], known: PhotoMeta[]) {
    const inputs = list.map((item): FlowPhotoInput => ({ id: item.id }));
    const looks = new Map(list.flatMap((item) => (item.look ? [[item.id, item.look] as const] : [])));
    for (const photo of known) looks.set(photo.id, look(photo.id < 'a2' ? 0 : 2));
    const result = sequenceFlow({ inputs, named: new Set(), fileNames: new Map(list.map((item) => [item.id, `${item.id}.jpg`])), looks, base: base(inputs), days: eachDate(START, END), earlier: earlierGroups(known, looks) });
    const edited = applyOps(buildPhotoFlow(result.inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS }), []);
    vi.setSystemTime(Date.UTC(2026, 11, 1, 0, batch));
    const saved = await saveFlow({
      store,
      trip,
      plan: buildSavePlan(edited, trip, { visits: {} }),
      items: list.map(({ id }) => ({ id, fileName: `${id}.jpg`, state: 'done', photo: { file: new File(['x'], `${id}.jpg`), fileName: `${id}.jpg`, size: 1, format: 'jpeg', hash: id, facts: {}, preview: new Blob(['p']), width: 4, height: 3 } }) as FlowItem),
      resolved: edited.flow.resolved,
      sequenced: result.placed,
      moved: result.moved,
      onProgress: () => undefined,
    });
    return { result, saved };
  }
  const when = (photo: PhotoMeta) => `${photo.date} ${photo.routePin?.time}`;

  let store: AppStore;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    store = new AppStore(new MemoryRepository());
    await store.init();
    store.putTrip(trip);
  });
  afterEach(() => vi.useRealTimers());

  it('30장씩 두 번 올려도 뒤에 올린 사진이 첫날로 돌아가지 않고 앞 사진 다음으로 이어져요', async () => {
    await upload(store, 0, ids('a', 30).map((id) => ({ id })), []);
    const before = store.getState().photos;
    const { result, saved } = await upload(store, 5, ids('b', 30).map((id) => ({ id })), before);
    const byId = new Map(store.getState().photos.map((photo) => [photo.id, photo]));
    const order = [...ids('a', 30), ...ids('b', 30)].map((id) => when(byId.get(id) as PhotoMeta));
    expect(order).toEqual([...order].sort());
    expect(result.ordered).toBe(30);
    // 두 번 올린 사진이 여행 기간 전체에 걸쳐요
    expect(dateSpan(order.map((text) => text.slice(0, 10)))).toEqual({ start: START, end: END, days: 4 });
    // 되돌리면 새 사진은 빠지고 먼저 올린 사진은 원래 자리로
    saved.undo();
    expect(store.getState().photos).toEqual(before);
  });

  it('앞서 올린 마지막 곳과 비슷한 사진은 그곳에 이어져 다이어리에서 한 곳으로 보여요', async () => {
    await upload(store, 0, [{ id: 'a0', look: look(0) }, { id: 'a1', look: look(0) }, { id: 'a2', look: look(2) }, { id: 'a3', look: look(2) }], []);
    await upload(store, 5, [{ id: 'b0', look: look(2) }, { id: 'b1', look: look(2) }, { id: 'b2', look: look(4) }, { id: 'b3', look: look(4) }], store.getState().photos);
    const photos = store.getState().photos;
    const flow = diaryFlow(trip, photos, DEFAULT_MATCH_THRESHOLDS);
    expect(flow.days.flatMap((day) => day.stops.map((stop) => stop.photoIds))).toEqual([['a0', 'a1'], ['a2', 'a3', 'b0', 'b1'], ['b2', 'b3']]);
  });

  it('같은 곳 GPS 사진 사이의 파일 이름 시각 사진은 그곳에 함께 묶이고, 저장은 추정으로 해요', () => {
    const names = new Map([['g1', 'a.jpg'], ['n', 'IMG_20190501_101000.jpg'], ['g2', 'b.jpg']]);
    const gps = { lat: 35.0116, lng: 135.7681 };
    const prepared = borrowNameTimes([{ id: 'g1', takenAt: `${START}T10:00:00`, ...gps }, { id: 'n' }, { id: 'g2', takenAt: `${START}T10:20:00`, ...gps }], names, trip);
    const result = sequenceFlow({ ...prepared, fileNames: names, looks: new Map(), base: base(prepared.inputs), days: [] });
    expect(base(result.inputs).days[0]?.stops.map((stop) => stop.photoIds)).toEqual([['g1', 'n', 'g2']]);
    expect(result.placed.get('n')).toMatchObject({ date: START, time: '10:10', approx: true });
  });

  it('파일 이름에서 읽은 시각은 추정으로 남겨요 (사실처럼 저장하지 않아요)', () => {
    const names = new Map([['a', 'IMG_20190502_101112.jpg']]);
    const prepared = borrowNameTimes([{ id: 'a' }], names, trip);
    const result = sequenceFlow({ ...prepared, fileNames: names, looks: new Map(), base: base(prepared.inputs), days: [] });
    expect(result.placed.get('a')).toMatchObject({ date: '2019-05-02', time: '10:11', approx: true });
    expect(result.placed.get('a')?.timed).toBeUndefined();
    expect(result.inputs[0]).toMatchObject({ estimatedTime: true, approx: true });
    expect(result.ordered).toBe(0);
  });
});
