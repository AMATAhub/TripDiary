/**
 * 촬영 시각·위치가 없는 사진: 올린 순서 + 사진끼리 비슷한지로 머문 곳을 묶고 여행 기간에 나눠 그려요.
 */
import { describe, expect, it } from 'vitest';
import { buildPhotoFlow } from '@/domain/photoFlow';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { type LookItem, type PhotoFeature, type PhotoLook, continuesGroup, featureDistance, featureFromPixels, groupByLook, sameSpotEvidence } from '@/domain/photoLook';
import { type SequencePhoto, type SequenceRequest, sequencePhotos, spreadGroupsOverDays, uploadDirection } from '@/domain/photoSequence';
import { diaryFlow, routeDay } from '@/features/diary/diaryFlow';
import { APPROX_MOVE_TEXT } from '@/features/photoflow/flowEdit';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

/** 16×16 단색 사진 (위쪽 절반 color, 아래쪽 절반 lower) */
function pixels(color: [number, number, number], lower: [number, number, number] = color): Uint8ClampedArray {
  const out = new Uint8ClampedArray(16 * 16 * 4);
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const [r, g, b] = y < 8 ? color : lower;
      out.set([r, g, b, 255], (y * 16 + x) * 4);
    }
  }
  return out;
}
const feature = (color: [number, number, number], lower?: [number, number, number]) => featureFromPixels(pixels(color, lower)) as PhotoFeature;
const SEA = feature([40, 120, 200], [30, 90, 160]);
const SEA2 = feature([45, 125, 205], [32, 92, 158]);
const TEMPLE = feature([180, 60, 40], [90, 70, 50]);
const NIGHT = feature([10, 10, 30], [200, 180, 60]);
const L = { sea: { color: SEA }, sea2: { color: SEA2 }, temple: { color: TEMPLE }, night: { color: NIGHT } } satisfies Record<string, PhotoLook>;
/** 길이 1로 맞춘 2차원 장면 벡터 */
const scene = (x: number, y: number): PhotoLook => {
  const length = Math.hypot(x, y);
  return { scene: Float32Array.of(x / length, y / length) };
};

describe('사진 비슷함', () => {
  it('비슷한 장면은 가깝고 다른 장면은 멀어요', () => {
    expect(featureDistance(SEA, SEA2)).toBeLessThan(0.15);
    expect(featureDistance(SEA, TEMPLE)).toBeGreaterThan(0.42);
    expect(featureFromPixels(new Uint8ClampedArray(10))).toBeNull();
  });

  const items = (...looks: (PhotoLook | undefined)[]): LookItem[] => looks.map((look, index) => ({ id: `p${index}`, look }));
  const sizes = (groups: string[][]) => groups.map((group) => group.length);

  it('올린 순서대로 보면서 비슷한 사진끼리 묶어요 (같은 장면이 나중에 다시 나오면 새 곳)', () => {
    expect(sizes(groupByLook(items(L.sea, L.sea2, L.temple, L.temple, L.night, L.night, L.sea, L.sea2)))).toEqual([2, 2, 2, 2]);
  });

  it('한 장만 다르게 보인다고 앞뒤로 쪼개지 않아요', () => {
    // 장면 벡터: 같은 곳 사이는 0.5쯤, 가운데 한 장만 0.1쯤 비슷해요
    const same = scene(1, 0.3);
    const odd = scene(-0.3, 1);
    expect(sameSpotEvidence(same, odd)).toBeLessThan(0);
    expect(sizes(groupByLook(items(same, same, same, odd, same, same)))).toEqual([6]);
    expect(sizes(groupByLook(items(scene(1, 0), scene(1, 0), scene(-1, 0), scene(-1, 0))))).toEqual([2, 2]);
  });

  it('GPS가 1km 넘게 떨어졌거나 시각이 90분 넘게 떨어지면 똑같이 보여도 나눠요', () => {
    const far = items(L.sea, L.sea, L.sea, L.sea);
    far[1]!.gps = { lat: 35, lng: 135 };
    far[2]!.gps = { lat: 35.02, lng: 135 };
    expect(sizes(groupByLook(far))).toEqual([2, 2]);
    const late = items(L.sea, L.sea, L.sea, L.sea);
    late[0]!.minute = 0;
    late[3]!.minute = 200;
    expect(sizes(groupByLook(late)).reduce((a, b) => a + b, 0)).toBe(4);
    expect(groupByLook(late).length).toBe(2);
  });

  it('특징을 못 읽은 사진은 순서대로 여섯 장까지만 묶고, 한 곳은 서른 장까지예요', () => {
    const blind = sizes(groupByLook(items(...Array.from({ length: 13 }, () => undefined))));
    expect(blind).toHaveLength(3);
    expect(Math.max(...blind)).toBeLessThanOrEqual(6);
    expect(Math.min(...blind)).toBeGreaterThan(1);
    expect(sizes(groupByLook(items(...Array.from({ length: 45 }, () => L.sea)))).every((size) => size <= 30)).toBe(true);
  });

  it('묶는 정도를 넓게 하면 더 적은 곳으로, 촘촘히 하면 더 많은 곳으로 나눠요', () => {
    // 서로 조금씩만 비슷한 열두 장 (내적 0.11)
    const list = items(...Array.from({ length: 12 }, (_, index) => ({ scene: Float32Array.from({ length: 13 }, (__, at) => (at === index ? 0.944 : at === 12 ? 0.33 : 0)) })));
    const count = (tightness: 'fine' | 'normal' | 'wide') => groupByLook(list, tightness).length;
    expect(count('fine')).toBeGreaterThan(count('normal'));
    expect(count('normal')).toBeGreaterThanOrEqual(count('wide'));
  });

  it('먼저 올린 묶음의 마지막 사진들과 비슷하면 이어진 곳이에요', () => {
    expect(continuesGroup([L.sea, L.sea2], [L.sea])).toBe(true);
    expect(continuesGroup([L.sea, L.sea2], [L.temple, L.temple])).toBe(false);
    expect(continuesGroup([undefined], [L.sea])).toBe(false);
  });

  it('묶음을 사진 수 비율로 여행 기간에 순서대로 나눠요', () => {
    expect(spreadGroupsOverDays([['a', 'b'], ['c'], ['d', 'e', 'f'], ['g', 'h']], ['2019-05-01', '2019-05-02'])).toEqual(['2019-05-01', '2019-05-01', '2019-05-02', '2019-05-02']);
  });
});

describe('순서로 그린 흐름', () => {
  const trip = makeTrip({
    startDate: '2019-05-01',
    endDate: '2019-05-02',
    timezone: 'Asia/Tokyo',
    destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.0116, lng: 135.7681 }],
    places: [makePlace('center', { name: '교토역', lat: 35.0116, lng: 135.7681 })],
  });
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const looks: Record<string, PhotoLook> = { a: L.sea, b: L.sea2, c: L.temple, d: L.temple, e: L.night, f: L.night };
  const plain = (): SequenceRequest => ({ photos: ids.map((id) => ({ input: { id }, look: looks[id] })), days: ['2019-05-01', '2019-05-02'], point: { lat: 35.0116, lng: 135.7681 } });

  it('위치·시각이 없는 사진도 머문 곳이 되고, 장소를 맞추거나 거리를 지어내지 않아요', () => {
    const { inputs, placed } = sequencePhotos(plain());
    const flow = buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
    expect(flow.noTimePhotoIds).toEqual([]);
    expect(flow.days.map((day) => [day.date, day.stops.map((stop) => stop.photoIds)])).toEqual([
      ['2019-05-01', [['a', 'b']]],
      ['2019-05-02', [['c', 'd'], ['e', 'f']]],
    ]);
    const stops = flow.days.flatMap((day) => day.stops);
    // 도시 중심 좌표에 교토역이 있어도 맞추지 않아요
    expect(stops.every((stop) => stop.approx && !stop.place && stop.confidence === 'low')).toBe(true);
    expect(flow.days.flatMap((day) => day.moves).every((move) => move.approx && move.mode === 'unknown')).toBe(true);
    expect(placed.get('a')).toMatchObject({ date: '2019-05-01', time: '12:00', approx: true, stopId: 'seq~a' });
    expect(placed.get('b')?.time).toBe('12:01');
    expect(placed.get('c')).toMatchObject({ date: '2019-05-02', time: '09:00' });
    expect(placed.get('e')?.time).toBe('21:00');
    // 순서로 그린 곳은 여행 제안(기간·여행지)에 쓰지 않아요
    expect(buildPhotoFlow(inputs, null).suggestedTrip).toBeUndefined();
  });

  it('저장한 모습(추정 위치 routePin + 묶음 stopId)으로 다이어리 사진 동선이 같은 곳을 그려요', () => {
    const { placed } = sequencePhotos(plain());
    const metas = ids.map((id) => {
      const at = placed.get(id)!;
      return makePhoto(id, trip.id, { date: at.date, stopId: at.stopId, routePin: { lat: at.lat, lng: at.lng, time: at.time, approx: true, source: 'auto' } });
    });
    const day2 = routeDay(diaryFlow(trip, metas, DEFAULT_MATCH_THRESHOLDS), trip, metas, '2019-05-02');
    expect(day2?.stops.map((item) => [item.stop.photoIds, item.name, item.time, item.drawn])).toEqual([
      [['c', 'd'], '이름 없는 곳', '09:00–09:01', 'auto'],
      [['e', 'f'], '이름 없는 곳', '21:00–21:01', 'auto'],
    ]);
    expect(day2?.stops[1]?.move?.text).toBe(APPROX_MOVE_TEXT);
  });
});

describe('시각을 아는 사진과 함께 올리기', () => {
  const days = ['2019-05-01', '2019-05-02', '2019-05-03'];
  const KIYOMIZU = { lat: 34.9949, lng: 135.785 };
  const known = (id: string, date: string, time: string, look: PhotoLook, gps?: { lat: number; lng: number }): SequencePhoto => ({
    input: { id, takenAt: `${date}T${time}:00`, ...gps },
    look,
    known: { date, time, instant: Date.parse(`${date}T${time}:00Z`) },
  });
  const lost = (id: string, look: PhotoLook, fileName?: string): SequencePhoto => ({ input: { id }, look, ...(fileName ? { fileName } : {}) });
  const run = (photos: SequencePhoto[], extra: Partial<SequenceRequest> = {}) => sequencePhotos({ photos, days, ...extra });
  const when = (result: ReturnType<typeof run>, id: string) => `${result.placed.get(id)?.date.slice(8)} ${result.placed.get(id)?.time}`;

  it('앞뒤 사진 시각 사이에 놓아요', () => {
    const result = run([known('t1', '2019-05-02', '10:00', L.sea, KIYOMIZU), lost('u1', L.temple), lost('u2', L.temple), known('t2', '2019-05-02', '16:00', L.night, { lat: 35.03, lng: 135.77 })]);
    expect(when(result, 'u1')).toBe('02 13:00');
    expect(when(result, 'u2')).toBe('02 13:01');
    expect(result.placed.has('t1')).toBe(false);
  });

  it('바로 옆의 비슷한 사진은 그 사진의 시각·위치로 붙여요 (짐작 표시)', () => {
    const result = run([known('t1', '2019-05-02', '10:00', L.sea, KIYOMIZU), lost('u1', L.sea2), lost('u2', L.temple), lost('u3', L.temple)]);
    expect(result.placed.get('u1')).toMatchObject({ date: '2019-05-02', time: '10:01', guess: true, approx: false, ...KIYOMIZU });
    expect(result.placed.get('u2')).toMatchObject({ date: '2019-05-02', time: '11:30', approx: true });
    const flow = buildPhotoFlow(result.inputs, null);
    expect(flow.days[0]?.stops.map((stop) => stop.photoIds)).toEqual([['t1', 'u1'], ['u2', 'u3']]);
  });

  it('여러 날에 걸친 기준점 사이는 활동 시간에만 놓아요', () => {
    const result = run([known('t1', '2019-05-01', '20:00', L.sea), lost('u1', L.temple), lost('u2', L.temple), lost('v1', L.night), lost('v2', L.night), known('t2', '2019-05-03', '10:00', L.sea)]);
    for (const id of ['u1', 'v1']) expect(result.placed.get(id)?.date).toBe('2019-05-02');
    expect(when(result, 'u1') < when(result, 'v1')).toBe(true);
  });

  it('최신순으로 올린 사진은 뒤집어서 봐요: 시각 → 파일 번호 순으로 알아채고, 사용자가 다시 뒤집을 수 있어요', () => {
    const photos = [known('t2', '2019-05-03', '18:00', L.sea), lost('b', L.night), lost('a', L.temple), known('t1', '2019-05-01', '09:00', L.sea)];
    const result = run(photos);
    expect(result.reversed).toBe(true);
    expect(when(result, 'a') < when(result, 'b')).toBe(true);
    const names = [9, 8, 7, 6, 5].map((n) => lost(`p${n}`, n > 6 ? L.sea : L.temple, `IMG_100${n}.JPG`));
    expect(uploadDirection(names)).toBe('reverse');
    expect(when(run(names), 'p5') < when(run(names), 'p9')).toBe(true);
    expect(when(run(names, { flip: true }), 'p9') < when(run(names, { flip: true }), 'p5')).toBe(true);
  });

  it('뒤섞어 올렸으면 시각을 아는 사진을 기준으로 쓰지 않아요', () => {
    const mixed = [known('t1', '2019-05-02', '10:00', L.sea), known('t2', '2019-05-01', '10:00', L.sea), lost('u', L.temple), known('t3', '2019-05-03', '10:00', L.sea)];
    expect(uploadDirection(mixed)).toBe('mixed');
    expect(run(mixed).placed.get('u')?.date).toBe('2019-05-02');
  });

  it('시각은 알고 위치만 모르는 날은 시각 그대로 머문 곳이 돼요 (위치를 아는 날은 건드리지 않아요)', () => {
    const result = run([known('a', '2019-05-01', '10:00', L.sea), known('b', '2019-05-01', '10:05', L.sea2), known('c', '2019-05-01', '14:00', L.sea), known('d', '2019-05-02', '10:00', L.sea), known('e', '2019-05-02', '11:00', L.sea, KIYOMIZU)]);
    expect([...result.placed.keys()].sort()).toEqual(['a', 'b', 'c']);
    const flow = buildPhotoFlow(result.inputs, null);
    expect(flow.days[0]?.stops.map((stop) => [stop.photoIds, stop.start, stop.approx, stop.estimatedTime])).toEqual([[['a', 'b'], '10:00', true, undefined], [['c'], '14:00', true, undefined]]);
    expect(flow.days[1]?.stops.map((stop) => stop.photoIds)).toEqual([['e']]);
    // 시각 없는 사진을 담지 않기로 해도 그대로예요
    expect(run([known('a', '2019-05-01', '10:00', L.sea), lost('u', L.sea)], { days: [] }).placed.has('a')).toBe(true);
  });
});

describe('일정에 맞추기', () => {
  const days = ['2019-05-01'];
  const schedule = () => [
    { placeId: 'p1', start: '09:30' },
    { placeId: 'p2', start: '12:00' },
    { placeId: 'p3', start: '15:00', point: { lat: 35, lng: 135 } },
    { placeId: 'p4', start: '19:00' },
  ];
  const lost = (id: string, look: PhotoLook, gps?: { lat: number; lng: number }): SequencePhoto => ({ input: { id, ...gps }, look });
  it('묶음이 일정보다 적으면 처음과 끝을 포함해 고르게 맞추고, 장소는 후보로만 둬요', () => {
    const result = sequencePhotos({ photos: [lost('a', L.sea), lost('b', L.temple)], days, schedule, tightness: 'fine' });
    expect(result.inputs.map((input) => [input.hintPlaceId, input.takenAt?.slice(11, 16)])).toEqual([['p1', '09:30'], ['p4', '19:00']]);
  });
  it('묶음이 더 많으면 일정마다 사진이 많은 묶음 하나만 후보이고, GPS가 있는 묶음은 가까운 일정에 맞춰요', () => {
    const photos = [lost('a', L.sea), lost('b1', L.temple), lost('b2', L.temple), lost('c', L.night, { lat: 35.0001, lng: 135 }), lost('d', L.sea), lost('e', L.temple), lost('f', L.sea)];
    const result = sequencePhotos({ photos, days, schedule, tightness: 'fine' });
    const hint = Object.fromEntries(result.inputs.map((input) => [input.id, input.hintPlaceId]));
    expect(result.placed.get('c')?.time).toBe('15:00');
    expect(hint.c).toBeUndefined();
    expect(Object.values(hint).filter((id) => id === 'p4')).toHaveLength(1);
    const times = photos.map((photo) => result.placed.get(photo.input.id)?.time ?? '');
    expect([...times].sort()).toEqual(times);
  });
});

describe('여러 번 나눠 올리기', () => {
  const days = ['2019-05-01', '2019-05-02', '2019-05-03', '2019-05-04'];
  const palette: PhotoLook[] = [L.sea, L.temple, L.night];
  const batch = (from: number): SequencePhoto[] => Array.from({ length: 30 }, (_, index) => ({ input: { id: `p${String(from + index).padStart(2, '0')}` }, look: palette[Math.floor((from + index) / 5) % 3], fileName: `IMG_${1000 + from + index}.JPG` }));
  const groupsOf = (result: ReturnType<typeof sequencePhotos>, looks: Map<string, PhotoLook | undefined>, names: Map<string, string>) => {
    const byStop = new Map<string, string[]>();
    for (const [id, at] of [...result.placed].sort((a, b) => a[0].localeCompare(b[0]))) byStop.set(at.stopId as string, [...(byStop.get(at.stopId as string) ?? []), id]);
    return [...byStop].map(([stopId, ids]) => {
      const at = result.placed.get(ids[0] as string) as { date: string; time: string };
      return { stopId, ids, date: at.date, time: at.time, fileNames: ids.map((id) => names.get(id) as string), lastLooks: ids.slice(-6).map((id) => looks.get(id)) };
    });
  };
  const first = batch(0);
  const second = batch(30);
  const looks = new Map([...first, ...second].map((photo) => [photo.input.id, photo.look]));
  const names = new Map([...first, ...second].map((photo) => [photo.input.id, photo.fileName as string]));

  it('두 번에 나눠 올려도 한 번에 올린 것처럼 차례로 이어져요', () => {
    const once = sequencePhotos({ photos: first, days });
    const twice = sequencePhotos({ photos: second, days, earlier: groupsOf(once, looks, names) });
    const when = (id: string) => {
      const at = twice.moved.get(id) ?? twice.placed.get(id);
      return `${at?.date} ${at?.time}`;
    };
    const order = [...first, ...second].map((photo) => when(photo.input.id));
    expect([...order].sort()).toEqual(order);
    expect(order[0]?.slice(0, 10)).toBe('2019-05-01');
    expect(order.at(-1)?.slice(0, 10)).toBe('2019-05-04');
    expect(when('p29').slice(0, 10) <= '2019-05-02').toBe(true);
  });

  it('먼저 찍은 번호의 사진을 나중에 올리면 앞에 놓고, 고정한 묶음은 옮기지 않아요', () => {
    const later = sequencePhotos({ photos: second, days });
    const before = sequencePhotos({ photos: first, days, earlier: groupsOf(later, looks, names) });
    expect((before.placed.get('p00') as { date: string }).date).toBe('2019-05-01');
    expect((before.moved.get('p59') as { date: string }).date).toBe('2019-05-04');
    expect((before.placed.get('p29')?.date ?? '') <= (before.moved.get('p30')?.date ?? '')).toBe(true);
    const fixed = groupsOf(sequencePhotos({ photos: first, days }), looks, names).map((group) => ({ ...group, date: '2019-05-02', time: '10:00', fixed: true }));
    const after = sequencePhotos({ photos: second, days, earlier: fixed.slice(0, 1) });
    expect(after.moved.size).toBe(0);
    expect([...after.placed.values()].every((at) => at.date >= '2019-05-02')).toBe(true);
  });

  it('두 번째 사진이 첫 번째의 마지막 장면과 이어지면 같은 머문 곳이에요', () => {
    const cut = [...first, ...second];
    const a = sequencePhotos({ photos: cut.slice(0, 28), days });
    const b = sequencePhotos({ photos: cut.slice(28, 40), days, earlier: groupsOf(a, looks, names) });
    expect(b.placed.get('p28')?.stopId).toBe(a.placed.get('p27')?.stopId);
    expect(b.placed.get('p30')?.stopId).not.toBe(b.placed.get('p28')?.stopId);
  });
});

describe('시각을 아는 사진·고정한 묶음과 섞일 때', () => {
  const days = ['2019-05-01', '2019-05-02', '2019-05-03', '2019-05-04'];
  const known = (id: string, date: string, time: string): SequencePhoto => ({ input: { id, takenAt: `${date}T${time}:00` }, known: { date, time, instant: Date.parse(`${date}T${time}:00Z`) } });
  const mixed = [known('t1', '2019-05-01', '10:00'), { input: { id: 'u' } }, known('t2', '2019-05-01', '12:00')];
  const group = (id: string, date: string, time: string, fixed = false) => ({ stopId: `stop-${id}`, ids: [id], date, time, ...(fixed ? { fixed } : {}) });

  it('두 번째로 올린 사진에 시각을 아는 사진이 있으면 먼저 올린 묶음을 그 앞으로 몰지 않고 제자리에 둬요', () => {
    const earlier = [group('a', '2019-05-01', '09:00'), group('b', '2019-05-02', '12:00'), group('c', '2019-05-04', '20:00')];
    const { placed, moved } = sequencePhotos({ photos: mixed, days, earlier });
    expect(moved.size).toBe(0);
    expect(placed.get('u')).toMatchObject({ date: '2019-05-01', time: '11:00' });
  });

  it('고정한 먼저 올린 묶음이 뒤에 있어도 새 사진의 기준점을 버리지 않아요', () => {
    const { placed } = sequencePhotos({ photos: mixed, days, earlier: [group('b', '2019-05-02', '12:00', true), group('c', '2019-05-03', '20:00', true)] });
    expect(placed.get('u')).toMatchObject({ date: '2019-05-01', time: '11:00' });
  });

  it('여행 날짜를 고쳐 기간 밖이 된 고정 묶음은 기준점으로 쓰지 않아요', () => {
    const photos: SequencePhoto[] = ['x', 'y', 'z'].map((id) => ({ input: { id } }));
    for (const date of ['2019-05-09', '2019-04-20']) {
      const { placed, moved } = sequencePhotos({ photos, days, earlier: [group('a', date, '10:00', true), group('b', '2019-05-02', '12:00')] });
      for (const at of [...placed.values(), ...moved.values()]) {
        expect(days).toContain(at.date);
        expect(at.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      }
      expect(moved.has('a')).toBe(false);
    }
  });

  it('이른 아침·늦은 밤 기준점 옆에 일정이 있어도 기준점을 넘지 않아요', () => {
    const known = (id: string, time: string): SequencePhoto => ({ input: { id, takenAt: `2019-05-01T${time}:00` }, known: { date: '2019-05-01', time, instant: Date.parse(`2019-05-01T${time}:00Z`) }, look: L.night });
    const far: SequencePhoto = { input: { id: 'g', lat: 35, lng: 135 }, look: L.sea };
    const place = { point: { lat: 35.04, lng: 135 } };
    const early = sequencePhotos({ photos: [far, { input: { id: 'u' }, look: L.temple }, known('k', '07:51')], days: ['2019-05-01'], hintEvery: true, schedule: () => [{ placeId: 'a', start: '06:23', end: '07:09' }, { placeId: 'b', start: '07:26', end: '09:23', ...place }] });
    for (const id of ['g', 'u']) expect((early.placed.get(id)?.time as string) <= '07:51').toBe(true);
    const late = sequencePhotos({ photos: [known('k', '22:10'), { input: { id: 'u' }, look: L.temple }, far], days: ['2019-05-01'], hintEvery: true, schedule: () => [{ placeId: 'a', start: '22:20', end: '22:50' }] });
    for (const id of ['g', 'u']) expect((late.placed.get(id)?.time as string) >= '22:10').toBe(true);
    expect((late.placed.get('u')?.time as string) <= (late.placed.get('g')?.time as string)).toBe(true);
  });

  it('시각을 아는 사진 바로 앞뒤에 끼워도 올린 순서가 뒤바뀌지 않아요', () => {
    const at = (id: string, time?: string, look?: PhotoLook): SequencePhoto => ({ input: { id, ...(time ? { takenAt: `2019-05-01T${time}:00` } : {}) }, ...(time ? { known: { date: '2019-05-01', time, instant: Date.parse(`2019-05-01T${time}:00Z`) } } : {}), ...(look ? { look } : {}) });
    const timesOf = (photos: SequencePhoto[], earlier: SequenceRequest['earlier'] = []) => {
      const { placed } = sequencePhotos({ photos, days: ['2019-05-01'], earlier });
      return photos.map((photo) => photo.known?.time ?? (placed.get(photo.input.id)?.time as string));
    };
    // 활동 시간이 막 시작한 때의 기준점: 앞에 놓은 다른 곳보다 이르게 가지 않아요
    const early = timesOf([at('a', undefined, L.sea), at('b', undefined, L.temple), at('c', undefined, L.temple), at('d', '09:01', L.temple), at('e', undefined, L.temple)]);
    expect(early).toEqual([...early].sort());
    // 하루 끝에 붙은 두 기준점 사이: 앞 기준점 옆에 놓은 사진보다 이르게 가지 않아요
    const tight = timesOf([at('a', '23:57', L.temple), at('b', undefined, L.temple), at('c', undefined, L.temple), at('d', undefined, L.sea), at('e', undefined, L.sea), at('f', '23:59', L.sea)]);
    expect(tight).toEqual([...tight].sort());
    // 한 곳에 머문 사이에 먼저 올린 묶음의 시각이 끼어 있어도 마지막 사진 뒤에 와요
    const inside = timesOf([at('a', '18:55', L.temple), at('b', '20:10', L.temple), at('c', undefined, L.temple)], [{ stopId: 'e', ids: ['e1', 'e2'], date: '2019-05-01', time: '19:19' }]);
    expect(inside).toEqual([...inside].sort());
  });

  it('위치 없는 새벽 사진도 전날 밤으로 묶고 확인을 물어요', () => {
    const inputs = [['a', '2019-05-01T22:00:00'], ['b', '2019-05-01T23:50:00'], ['c', '2019-05-02T00:30:00']].map(([id, takenAt]) => ({ id: id as string, takenAt }));
    const trip = makeTrip({ startDate: '2019-05-01', endDate: '2019-05-04', timezone: 'Asia/Tokyo' });
    const base = buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
    const photos = inputs.map((input) => {
      const at = base.resolved.find((photo) => photo.id === input.id);
      return { input, known: { date: at?.local?.date as string, time: at?.local?.time as string, instant: at?.instant as number }, look: L.night };
    });
    const flow = buildPhotoFlow(sequencePhotos({ photos, days: [] }).inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
    expect(flow.questions.map((question) => question.kind)).toContain('late-night');
    expect(flow.days.map((day) => day.date)).toEqual(['2019-05-01']);
    expect(flow.days[0]?.stops.at(-1)?.photoIds).toEqual(['b', 'c']);
  });
});
