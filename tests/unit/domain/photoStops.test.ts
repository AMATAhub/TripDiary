import { describe, expect, it } from 'vitest';
import { photoStops } from '@/domain/photoStops';
import { photoMetaSchema, tripSchema, type PhotoMeta } from '@/domain/types';

const STAMP = '2026-11-27T00:00:00.000Z';
const trip = tripSchema.parse({
  id: 'tr1',
  name: '교토',
  destinations: [{ city: '교토', country: '일본' }],
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  timezone: 'Asia/Tokyo',
  places: [{ id: 'pl1', name: '기요미즈데라', city: '교토', lat: 34.9949, lng: 135.785, category: '문화', stayMinutes: 90, priority: 1, hoursVerified: false, source: 'sample', updatedAt: STAMP }],
  visits: [],
  createdAt: STAMP,
  updatedAt: STAMP,
});
let n = 0;
const photo = (time: string, lat?: number, lng?: number): PhotoMeta =>
  photoMetaSchema.parse({ id: `ph${++n}`, tripId: 'tr1', fileName: 'a.jpg', takenAt: `2026-12-10T${time}:00`, offset: '+09:00', lat, lng, date: '2026-12-10', createdAt: STAMP });

describe('사진 동선', () => {
  it('가까운 위치·시각은 한 곳, 멀리 가면 새 곳으로 묶고 담은 장소 이름을 붙여요', () => {
    const photos = [photo('10:00', 34.995, 135.7851), photo('10:20', 34.9951, 135.7849), photo('10:40'), photo('13:00', 35.017, 135.6715)];
    const stops = photoStops(trip, '2026-12-10', photos);
    expect(stops).toHaveLength(2);
    expect(stops[0]).toMatchObject({ start: '10:00', end: '10:40', place: { id: 'pl1', name: '기요미즈데라' }, recorded: false });
    expect(stops[0]?.photoIds).toHaveLength(3);
    expect(stops[1]?.place).toBeUndefined();
    expect(stops[1]?.fromPrevKm).toBeGreaterThan(5);
  });
  it('이미 방문 기록이 있는 장소는 기록됨으로 표시해요', () => {
    const withVisit = { ...trip, visits: [{ id: 'v1', date: '2026-12-10', title: '기요미즈데라', placeId: 'pl1', memo: '', updatedAt: STAMP }] };
    expect(photoStops(withVisit, '2026-12-10', [photo('09:00', 34.995, 135.785)])[0]?.recorded).toBe(true);
  });
  it('위치 없는 사진만 있으면 동선을 만들지 않아요', () => {
    expect(photoStops(trip, '2026-12-10', [photo('09:00'), photo('09:10')])).toEqual([]);
  });
});
