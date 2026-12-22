/**
 * 사진 동선 직접·자동 그리기: 위치 없는 사진에 담은 장소 좌표로 추정 위치(routePin)를 정해요. EXIF 칸은 그대로예요.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { CITY_PIN, SPOT_PIN, autoRoutePins, photoSpots, pinFor, pinPlaceOptions, routeAnchors, spotOfPin } from '@/domain/photoRoutePin';
import { type PhotoRoutePin, photoMetaSchema } from '@/domain/types';
import { diaryFlow, routeDay } from '@/features/diary/diaryFlow';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const D1 = '2026-11-04';
const trip = makeTrip({
  startDate: D1,
  endDate: '2026-11-06',
  timezone: 'Asia/Tokyo',
  destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.0116, lng: 135.7681 }],
  places: [
    makePlace('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785 }),
    makePlace('nishiki', { name: '니시키 시장', lat: 35.005, lng: 135.7649 }),
    makePlace('nowhere', { name: '좌표 없는 곳' }),
    makePlace('gion', { name: '기온', lat: 35.0037, lng: 135.7788 }),
  ],
  schedule: [makeItem('s1', 'kiyomizu', D1, '09:00', '10:30'), makeItem('s2', 'nishiki', D1, '12:00', '13:00'), makeItem('s3', 'nowhere', D1, '15:00', '16:00')],
});

describe('자동 그리기 제안', () => {
  it('그 날 일정이 시각순 기준점이에요 (좌표 없는 장소도 여행지 도시 좌표로 대신해요)', () => {
    expect(routeAnchors(trip, D1).map((anchor) => anchor.placeId)).toEqual(['kiyomizu', 'nishiki', 'nowhere']);
    expect(pinFor(trip, 'nowhere', 'manual')).toEqual({ lat: 35.0116, lng: 135.7681, placeId: 'nowhere', approx: true, source: 'manual' });
    // 도시 위치도 모르면 담은 장소들의 가운데, 그것도 없으면 좌표 없이 순서만 (0,0을 넣지 않아요)
    expect(pinFor({ ...trip, destinations: [] }, 'nowhere', 'manual')).toEqual({ lat: 35.0037, lng: 135.7788, placeId: 'nowhere', approx: true, source: 'manual' });
    expect(pinFor({ ...trip, destinations: [], places: [makePlace('nowhere')] }, 'nowhere', 'manual')).toEqual({ placeId: 'nowhere', approx: true, source: 'manual' });
  });

  it('촬영 시각이 있는 사진은 시각이 가장 가까운 일정의 장소로 (시각은 넣지 않아요)', () => {
    const photo = makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T12:40:00` });
    const early = makePhoto('b', trip.id, { date: D1, takenAt: `${D1}T10:50:00` });
    const result = autoRoutePins([photo, early], trip, D1);
    expect(result.pins.a).toEqual({ lat: 35.005, lng: 135.7649, placeId: 'nishiki', source: 'auto' });
    expect(result.pins.b?.placeId).toBe('kiyomizu');
  });

  it('촬영 시각이 없는 사진은 가져온 순서대로 일정에 고르게 나누고 그 일정 시작 시각을 넣어요', () => {
    const photos = ['p1', 'p2', 'p3'].map((id, index) => makePhoto(id, trip.id, { date: D1, createdAt: `2026-11-10T00:00:0${index}.000Z` }));
    const result = autoRoutePins(photos, trip, D1);
    expect(['p1', 'p2', 'p3'].map((id) => [result.pins[id]?.placeId, result.pins[id]?.time])).toEqual([
      ['kiyomizu', '09:00'],
      ['nishiki', '12:00'],
      ['nowhere', '15:00'],
    ]);
  });

  it('이미 담은 장소에 연결된 사진은 그 장소가 먼저예요', () => {
    const photo = makePhoto('a', trip.id, { date: D1, takenAt: `${D1}T09:10:00`, placeId: 'gion', linkSource: 'user' });
    const result = autoRoutePins([photo], trip, D1);
    expect(result.pins.a?.placeId).toBe('gion');
  });

  it('위치·시각이 모두 없고 그 날 일정도 없으면 여행지 도시 "어딘가"에 순서대로 고르게 놓아요', () => {
    const photos = ['a', 'b', 'c'].map((id, index) => makePhoto(id, trip.id, { date: D1, createdAt: `2026-11-10T00:00:0${index}.000Z` }));
    const result = autoRoutePins(photos, { ...trip, schedule: [] }, D1);
    expect(Object.values(result.pins).map((pin) => [pin.placeId, pin.approx, pin.time])).toEqual([
      [undefined, true, '09:00'],
      [undefined, true, '15:00'],
      [undefined, true, '21:00'],
    ]);
  });

  it('여행지 위치를 전혀 몰라도 순서는 그려요 (좌표를 지어내지 않아요)', () => {
    const photo = makePhoto('a', trip.id, { date: D1 });
    const none = autoRoutePins([photo], { ...trip, schedule: [], places: [], destinations: [{ city: '어딘가모를마을', country: '', countryCode: '' }] }, D1);
    expect(none.pins.a).toEqual({ approx: true, source: 'auto', time: '12:00' });
    // 나라만 알면 그 나라 도시로 (시간대를 맞추는 데만 써요)
    expect(autoRoutePins([photo], { ...trip, schedule: [], places: [], destinations: [{ city: '어딘가모를마을', country: '일본', countryCode: '392' }] }, D1).pins.a?.approx).toBe(true);
  });

  const GION = { lat: 35.0037, lng: 135.7788 };
  const shot = (id: string, time: string, gps?: { lat: number; lng: number }) => makePhoto(id, trip.id, { date: D1, takenAt: `${D1}T${time}:00`, createdAt: `2026-11-10T${time}:00.000Z`, ...gps });

  it('몇 분 옆에 GPS 사진이 있으면 먼 일정보다 그 사진의 위치를 써요', () => {
    const lost = shot('a', '11:20');
    const gps = shot('g', '11:16', GION);
    expect(autoRoutePins([lost], trip, D1, { dayPhotos: [lost, gps] }).pins.a).toEqual({ ...GION, source: 'auto' });
  });

  it('앞뒤 GPS 사진이 같은 자리면 그 사이 두 시간은 그곳이에요', () => {
    const lost = shot('a', '17:30');
    const dayPhotos = [lost, shot('g1', '16:40', GION), shot('g2', '18:40', GION)];
    expect(autoRoutePins([lost], trip, D1, { dayPhotos }).pins.a).toMatchObject(GION);
  });

  it('가까운 근거가 하나도 없으면 먼 일정에 붙이지 않고 장소 모름이에요', () => {
    const lost = shot('a', '20:30');
    expect(autoRoutePins([lost], trip, D1).pins.a).toMatchObject({ approx: true });
    expect(autoRoutePins([lost], trip, D1).pins.a?.placeId).toBeUndefined();
  });

  it('같은 만큼 떨어져 있으면 계획보다 다녀온 기록을 믿어요', () => {
    const visited = { ...trip, visits: [{ id: 'v', date: D1, title: '기온', time: '11:30', placeId: 'gion', memo: '', updatedAt: `${D1}T00:00:00.000Z` }] };
    expect(autoRoutePins([shot('a', '11:00')], visited, D1).pins.a?.placeId).toBe('gion');
  });

  it('시각 없는 사진은 가져온 순서의 앞뒤 사진 사이 시각에 놓아요', () => {
    const lost = makePhoto('zz', trip.id, { date: D1, createdAt: '2026-11-10T13:30:00.000Z' });
    const dayPhotos = [shot('g1', '13:20', GION), lost, shot('g2', '14:20', GION)];
    expect(autoRoutePins([lost], trip, D1, { dayPhotos }).pins.zz).toEqual({ ...GION, source: 'auto', time: '13:50' });
  });

  it('사진이 일정보다 적어도 마지막 일정까지 고르게 써요', () => {
    const photos = ['a', 'b'].map((id, index) => makePhoto(id, trip.id, { date: D1, createdAt: `2026-11-10T00:00:0${index}.000Z` }));
    const { pins } = autoRoutePins(photos, trip, D1);
    expect([pins.a?.placeId, pins.b?.placeId]).toEqual(['kiyomizu', 'nowhere']);
  });

  it('사진이 일정보다 많으면 그 일정 시간 안에 순서대로 놓아요 (한 곳에 종일 있던 것처럼 늘이지 않아요)', () => {
    const photos = ['z', 'c', 'y', 'a'].map((id, index) => makePhoto(id, trip.id, { date: D1, createdAt: `2026-11-10T00:00:0${index}.000Z` }));
    const timesOf = (schedule: typeof trip.schedule) => {
      const { pins } = autoRoutePins(photos, { ...trip, schedule }, D1);
      return photos.map((photo) => [pins[photo.id]?.placeId, pins[photo.id]?.time as string]);
    };
    const one = timesOf([makeItem('s1', 'kiyomizu', D1, '09:00', '10:30')]);
    expect(one.map(([place]) => place)).toEqual(['kiyomizu', 'kiyomizu', 'kiyomizu', 'kiyomizu']);
    expect(one[0]?.[1]).toBe('09:00');
    expect(new Set(one.map(([, time]) => time)).size).toBe(4);
    for (const [, time] of one) expect(time && time >= '09:00' && time <= '10:30').toBe(true);
    expect(one).toEqual([...one].sort((a, b) => (a[1] as string).localeCompare(b[1] as string)));
    // 두 일정이면 각각의 시간 안에
    const two = timesOf([makeItem('s1', 'kiyomizu', D1, '09:00', '10:30'), makeItem('s2', 'nishiki', D1, '12:00', '13:00')]);
    expect(two).toEqual([['kiyomizu', '09:00'], ['kiyomizu', '09:45'], ['nishiki', '12:00'], ['nishiki', '12:30']]);
  });

  it('직접 그리기 후보: 그 날 일정 장소 먼저, 좌표 없는 곳은 "도시로 추정"', () => {
    expect(pinPlaceOptions(trip, D1).map(({ place, approx }) => [place.id, approx])).toEqual([
      ['kiyomizu', false],
      ['nishiki', false],
      ['nowhere', true],
      ['gion', false],
    ]);
    expect(pinFor(trip, CITY_PIN, 'manual')).toEqual({ lat: 35.0116, lng: 135.7681, approx: true, source: 'manual' });
  });
});

describe('다른 사진과 같은 곳 고르기', () => {
  it('300m 안의 GPS 사진은 한 자리이고, 고르면 그 자리 위치예요', () => {
    const photo = (id: string, time: string, lat: number) => makePhoto(id, trip.id, { date: D1, takenAt: `${D1}T${time}:00`, lat, lng: 135.7788 });
    const spots = photoSpots([photo('b', '10:10', 35.0045), photo('a', '10:00', 35.0037), photo('c', '14:00', 35.02), makePhoto('d', trip.id, { date: D1 })]);
    expect(spots.map((spot) => [spot.id, spot.time])).toEqual([['a', '10:00'], ['c', '14:00']]);
    expect(pinFor(trip, `${SPOT_PIN}c`, 'manual', spots)).toEqual({ lat: 35.02, lng: 135.7788, source: 'manual' });
    expect(spotOfPin({ lat: 35.0201, lng: 135.7788 }, spots)?.id).toBe('c');
    expect(spotOfPin({ lat: 35.0201, lng: 135.7788, approx: true }, spots)).toBeUndefined();
  });
});

describe('routePin 저장 칸', () => {
  it('형식이 틀리면 그 칸만 버리고 사진은 살려요', () => {
    const photo = photoMetaSchema.parse({ ...makePhoto('a', trip.id), routePin: { lat: 999, lng: 1, source: 'manual' } });
    expect(photo.id).toBe('a');
    expect(photo.routePin).toBeUndefined();
    // 좌표는 둘 다 있거나, 위치를 모른다는 표시와 함께 둘 다 없어요
    const pinOf = (routePin: unknown) => photoMetaSchema.parse({ ...makePhoto('c', trip.id), routePin }).routePin;
    expect(pinOf({ approx: true, source: 'auto', time: '10:00' })).toEqual({ approx: true, source: 'auto', time: '10:00' });
    expect(pinOf({ source: 'auto' })).toBeUndefined();
    expect(pinOf({ lat: 1, approx: true, source: 'auto' })).toBeUndefined();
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

  it('위치·시각이 모두 없는 사진도 그리면 동선에 나와요. 좌표 없는 서로 다른 장소는 합쳐지지 않고, 그 사이 이동은 거리를 몰라요', () => {
    const a = makePhoto('a', trip.id, { date: D1, routePin: { ...(pinFor(trip, 'nowhere', 'manual') as PhotoRoutePin), time: '10:00' } });
    const otherTrip = { ...trip, places: [...trip.places, makePlace('market', { name: '좌표 없는 시장', city: '교토' })] };
    const b = makePhoto('b', trip.id, { date: D1, routePin: { ...(pinFor(otherTrip, 'market', 'manual') as PhotoRoutePin), time: '13:00' } });
    const photos = [a, b];
    const day = routeDay(diaryFlow(otherTrip, photos, DEFAULT_MATCH_THRESHOLDS), otherTrip, photos, D1);
    expect(day?.stops.map((item) => [item.name, item.time, item.drawn])).toEqual([
      ['좌표 없는 곳', '10:00', 'manual'],
      ['좌표 없는 시장', '13:00', 'manual'],
    ]);
    expect(day?.stops[1]?.move).toMatchObject({ approx: true, text: '이동 (위치를 추정한 곳이라 거리는 몰라요)' });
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
