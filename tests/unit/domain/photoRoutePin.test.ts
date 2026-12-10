/**
 * 사진 동선 직접·자동 그리기: 위치 없는 사진에 담은 장소 좌표로 추정 위치(routePin)를 정해요. EXIF 칸은 그대로예요.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { autoRoutePins, pinPlaceOptions, routeAnchors } from '@/domain/photoRoutePin';
import { photoMetaSchema } from '@/domain/types';
import { diaryFlow, routeDay } from '@/features/diary/diaryFlow';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const D1 = '2026-11-04';
const trip = makeTrip({
  startDate: D1,
  endDate: '2026-11-06',
  timezone: 'Asia/Tokyo',
  places: [
    makePlace('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785 }),
    makePlace('nishiki', { name: '니시키 시장', lat: 35.005, lng: 135.7649 }),
    makePlace('nowhere', { name: '좌표 없는 곳' }),
    makePlace('gion', { name: '기온', lat: 35.0037, lng: 135.7788 }),
  ],
  schedule: [makeItem('s1', 'kiyomizu', D1, '09:00', '10:30'), makeItem('s2', 'nishiki', D1, '12:00', '13:00'), makeItem('s3', 'nowhere', D1, '15:00', '16:00')],
});

describe('자동 그리기 제안', () => {
  it('그 날 일정 중 좌표 있는 곳만 시각순 기준점이에요', () => {
    expect(routeAnchors(trip, D1).map((anchor) => anchor.placeId)).toEqual(['kiyomizu', 'nishiki']);
  });

  it('촬영 시각이 있는 사진은 시각이 가장 가까운 일정의 장소로 (시각은 넣지 않아요)', () => {
    const photo = makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T12:40:00` });
    const early = makePhoto('b', trip.id, { date: D1, takenAt: `${D1}T10:50:00` });
    const result = autoRoutePins([photo, early], trip, D1);
    expect(result.ok && result.pins.a).toEqual({ lat: 35.005, lng: 135.7649, placeId: 'nishiki', source: 'auto' });
    expect(result.ok && result.pins.b?.placeId).toBe('kiyomizu');
  });

  it('촬영 시각이 없는 사진은 가져온 순서대로 일정에 고르게 나누고 그 일정 시작 시각을 넣어요', () => {
    const photos = ['p1', 'p2', 'p3', 'p4'].map((id, index) => makePhoto(id, trip.id, { date: D1, createdAt: `2026-11-10T00:00:0${index}.000Z` }));
    const result = autoRoutePins(photos, trip, D1);
    if (!result.ok) throw new Error(result.reason);
    expect(['p1', 'p2', 'p3', 'p4'].map((id) => [result.pins[id]?.placeId, result.pins[id]?.time])).toEqual([
      ['kiyomizu', '09:00'],
      ['kiyomizu', '09:00'],
      ['nishiki', '12:00'],
      ['nishiki', '12:00'],
    ]);
  });

  it('이미 담은 장소에 연결된 사진은 그 장소가 먼저예요', () => {
    const photo = makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T09:10:00`, placeId: 'gion', linkSource: 'user' });
    const result = autoRoutePins([photo], trip, D1);
    expect(result.ok && result.pins.a?.placeId).toBe('gion');
  });

  it('좌표 있는 장소가 없거나 그 날 일정·방문 기록이 없으면 이유를 알려요', () => {
    const photo = makePhoto('a', trip.id, { date: D1 });
    const none = autoRoutePins([photo], { ...trip, places: [makePlace('x', { name: '좌표 없음' })] }, D1);
    expect(none.ok).toBe(false);
    expect(!none.ok && none.reason).toMatch('좌표가 있는 담은 장소가 없어');
    const noPlan = autoRoutePins([photo], { ...trip, schedule: [] }, D1);
    expect(!noPlan.ok && noPlan.reason).toMatch('이 날 일정·방문 기록에');
  });

  it('직접 그리기 후보: 그 날 일정 장소 먼저, 좌표 없는 곳은 빼요', () => {
    expect(pinPlaceOptions(trip, D1).map((place) => place.id)).toEqual(['kiyomizu', 'nishiki', 'gion']);
  });
});

describe('routePin 저장 칸', () => {
  it('형식이 틀리면 그 칸만 버리고 사진은 살려요', () => {
    const photo = photoMetaSchema.parse({ ...makePhoto('a', trip.id), routePin: { lat: 999, lng: 1, source: 'manual' } });
    expect(photo.id).toBe('a');
    expect(photo.routePin).toBeUndefined();
    expect(photoMetaSchema.parse({ ...makePhoto('b', trip.id), routePin: { lat: 1, lng: 2, time: '09:30', placeId: 'x', source: 'auto' } }).routePin).toEqual({ lat: 1, lng: 2, time: '09:30', placeId: 'x', source: 'auto' });
  });

  it('그린 사진은 동선에 머문 곳으로 나오고 "직접 그림" 표시와 고른 장소 이름이 붙어요. EXIF 칸은 비어 있어요', () => {
    const pinned = makePhoto('a', trip.id, { date: D1, routePin: { lat: 34.9949, lng: 135.785, time: '09:30', placeId: 'kiyomizu', source: 'manual' } });
    const gps = makePhoto('g', trip.id, { date: D1, takenAt: `${D1}T12:10:00`, offset: '+09:00', lat: 35.005, lng: 135.7649 });
    const photos = [pinned, gps];
    const day = routeDay(diaryFlow(trip, photos, DEFAULT_MATCH_THRESHOLDS), trip, photos, D1);
    expect(day?.stops.map((item) => [item.name, item.drawn])).toEqual([
      ['기요미즈데라', 'manual'],
      ['니시키 시장', undefined],
    ]);
    expect(day?.dayOnly).toBe(0);
    expect(pinned.lat).toBeUndefined();
    expect(pinned.takenAt).toBeUndefined();
  });

  it('그리지 않은 위치 없는 사진은 지금처럼 동선에 나오지 않아요', () => {
    const photos = [makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T09:30:00` })];
    expect(routeDay(diaryFlow(trip, photos, DEFAULT_MATCH_THRESHOLDS), trip, photos, D1)).toBeNull();
  });

  it('EXIF 위치가 있으면 핀보다 EXIF가 이겨요', () => {
    const photos = [makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T12:10:00`, offset: '+09:00', lat: 35.005, lng: 135.7649, routePin: { lat: 34.9949, lng: 135.785, placeId: 'kiyomizu', source: 'manual' } })];
    const day = routeDay(diaryFlow(trip, photos, DEFAULT_MATCH_THRESHOLDS), trip, photos, D1);
    expect(day?.stops[0]?.name).toBe('니시키 시장');
    expect(day?.stops[0]?.drawn).toBeUndefined();
  });
});
