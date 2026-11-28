import { type PhotoMeta, type Place, type ScheduleItem, type Trip, photoMetaSchema, placeSchema, scheduleItemSchema, tripSchema } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';

export const TOKYO = { city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 };
export const PARIS = { city: '파리', country: '프랑스', countryCode: '250', lat: 48.85, lng: 2.35 };
export const KYOTO = { city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 };

export function makePlace(id: string, over: Partial<Place> = {}): Place {
  return placeSchema.parse({ id, name: `장소 ${id}`, updatedAt: STAMP, ...over });
}

export function makeItem(id: string, placeId: string, date: string, start: string, end: string, over: Partial<ScheduleItem> = {}): ScheduleItem {
  return scheduleItemSchema.parse({ id, placeId, date, start, end, updatedAt: STAMP, ...over });
}

export function makeTrip(over: Partial<Trip> & { id?: string } = {}): Trip {
  return tripSchema.parse({
    id: 't1',
    name: '테스트 여행',
    destinations: [TOKYO],
    startDate: '2026-11-20',
    endDate: '2026-11-23',
    timezone: 'Asia/Tokyo',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...over,
  });
}

export function makePhoto(id: string, tripId: string, over: Partial<PhotoMeta> = {}): PhotoMeta {
  return photoMetaSchema.parse({ id, tripId, fileName: `${id}.jpg`, createdAt: STAMP, ...over });
}
