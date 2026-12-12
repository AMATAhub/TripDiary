/**
 * 촬영 시각·위치가 없는 사진: 올린 순서 + 사진끼리 비슷한지로 머문 곳을 묶고 여행 기간에 나눠 그려요.
 */
import { describe, expect, it } from 'vitest';
import { buildPhotoFlow } from '@/domain/photoFlow';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { type PhotoFeature, featureDistance, featureFromPixels, groupBySimilarity, sequenceInputs, spreadGroupsOverDays } from '@/domain/photoSequence';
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

describe('사진 비슷함', () => {
  it('비슷한 장면은 가깝고 다른 장면은 멀어요', () => {
    expect(featureDistance(SEA, SEA2)).toBeLessThan(0.15);
    expect(featureDistance(SEA, TEMPLE)).toBeGreaterThan(0.42);
    expect(featureFromPixels(new Uint8ClampedArray(10))).toBeNull();
  });

  it('올린 순서대로 보면서 비슷한 사진끼리 묶어요 (같은 장면이 나중에 다시 나오면 새 곳)', () => {
    const features = new Map<string, PhotoFeature>([
      ['a', SEA],
      ['b', SEA2],
      ['c', TEMPLE],
      ['d', TEMPLE],
      ['e', NIGHT],
      ['f', SEA],
    ]);
    expect(groupBySimilarity(['a', 'b', 'c', 'd', 'e', 'f'], features)).toEqual([['a', 'b'], ['c', 'd'], ['e'], ['f']]);
  });

  it('특징을 못 읽은 사진은 순서대로 몇 장씩 묶어요', () => {
    const ids = Array.from({ length: 13 }, (_, index) => `p${index}`);
    expect(groupBySimilarity(ids, new Map()).map((group) => group.length)).toEqual([6, 6, 1]);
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
  const features = new Map<string, PhotoFeature>([
    ['a', SEA],
    ['b', SEA2],
    ['c', TEMPLE],
    ['d', TEMPLE],
    ['e', NIGHT],
    ['f', NIGHT],
  ]);

  it('위치·시각이 없는 사진도 머문 곳이 되고, 장소를 맞추거나 거리를 지어내지 않아요', () => {
    const { inputs, placed } = sequenceInputs(
      ids.map((id) => ({ id })),
      features,
      ['2019-05-01', '2019-05-02'],
      { lat: 35.0116, lng: 135.7681 },
    );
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
    expect(placed.get('a')).toMatchObject({ date: '2019-05-01', time: '12:00', approx: true, group: 'a' });
    expect(placed.get('b')?.time).toBe('12:01');
    expect(placed.get('c')).toMatchObject({ date: '2019-05-02', time: '09:00' });
    expect(placed.get('e')?.time).toBe('21:00');
    // 순서로 그린 곳은 여행 제안(기간·여행지)에 쓰지 않아요
    expect(buildPhotoFlow(inputs, null).suggestedTrip).toBeUndefined();
  });

  it('저장한 모습(추정 위치 routePin + 묶음 stopId)으로 다이어리 사진 동선이 같은 곳을 그려요', () => {
    const { placed } = sequenceInputs(
      ids.map((id) => ({ id })),
      features,
      ['2019-05-01', '2019-05-02'],
      { lat: 35.0116, lng: 135.7681 },
    );
    const metas = ids.map((id) => {
      const at = placed.get(id)!;
      return makePhoto(id, trip.id, { date: at.date, stopId: `stop-${at.group}`, routePin: { lat: at.lat, lng: at.lng, time: at.time, approx: true, source: 'auto' } });
    });
    const day2 = routeDay(diaryFlow(trip, metas, DEFAULT_MATCH_THRESHOLDS), trip, metas, '2019-05-02');
    expect(day2?.stops.map((item) => [item.stop.photoIds, item.name, item.time, item.drawn])).toEqual([
      [['c', 'd'], '이름 없는 곳', '09:00–09:01', 'auto'],
      [['e', 'f'], '이름 없는 곳', '21:00–21:01', 'auto'],
    ]);
    expect(day2?.stops[1]?.move?.text).toBe(APPROX_MOVE_TEXT);
  });
});
