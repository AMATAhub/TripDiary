import { describe, expect, it } from 'vitest';
import { googleMapsPlaceUrl, googleMapsSearchUrl, hasHangul, isOpenAt } from '@/platform/geocode';

type Hours = google.maps.places.OpeningHours;
const point = (day: number, hour: number, minute = 0) => ({ day, hour, minute }) as google.maps.places.OpeningHoursPoint;
// 구글 형식: 자정을 넘겨 닫으면 close.day가 다음 날(토→일은 6→0)이에요
const daily = (open: number, close: number): Hours =>
  ({ periods: Array.from({ length: 7 }, (_, day) => ({ open: point(day, open), close: point(close <= open ? (day + 1) % 7 : day, close) })), weekdayDescriptions: [] }) as unknown as Hours;
/** 현지(UTC+8) 시각을 UTC Date로 */
const manila = (iso: string) => new Date(new Date(`${iso}Z`).getTime() - 480 * 60_000);

describe('isOpenAt (지금 영업 중)', () => {
  it('현지 시간대로 매일 6~21시 영업을 판단해요', () => {
    expect(isOpenAt(daily(6, 21), 480, manila('2026-12-14T10:00:00'))).toBe(true);
    expect(isOpenAt(daily(6, 21), 480, manila('2026-12-14T05:59:00'))).toBe(false);
    expect(isOpenAt(daily(6, 21), 480, manila('2026-12-14T21:00:00'))).toBe(false);
  });
  it('자정을 넘기는 영업(18시~다음 날 2시)도 맞아요', () => {
    expect(isOpenAt(daily(18, 2), 480, manila('2026-12-15T01:30:00'))).toBe(true);
    expect(isOpenAt(daily(18, 2), 480, manila('2026-12-15T03:00:00'))).toBe(false);
  });
  it('닫는 시각이 없으면 24시간 영업이에요', () => {
    const allDay = { periods: [{ open: point(0, 0), close: null }], weekdayDescriptions: [] } as unknown as Hours;
    expect(isOpenAt(allDay, 480, manila('2026-12-16T03:00:00'))).toBe(true);
  });
  it('영업시간이나 시간대가 없으면 모른다(undefined)고 해요', () => {
    expect(isOpenAt(null, 480, new Date())).toBeUndefined();
    expect(isOpenAt(daily(6, 21), undefined, new Date())).toBeUndefined();
  });
});

describe('보조 함수', () => {
  it('한글이 들어 있는지', () => {
    expect(hasHangul('헤난 리조트')).toBe(true);
    expect(hasHangul('Henann Resort')).toBe(false);
  });
  it('구글 지도 검색 링크는 키 없이 쓰는 공식 주소예요', () => {
    expect(googleMapsSearchUrl('Bohol Bee Farm', '보홀')).toBe('https://www.google.com/maps/search/?api=1&query=Bohol%20Bee%20Farm%20%EB%B3%B4%ED%99%80');
  });
  it('고른 곳의 구글 지도(앱) 링크: 구글에서 찾은 곳은 장소 ID로, 그 밖은 좌표로 열어요', () => {
    expect(googleMapsPlaceUrl({ id: 'google:ChIJ123&x', name: 'Henann Resort Alona Beach', lat: 9.55, lng: 123.77 })).toBe(
      'https://www.google.com/maps/search/?api=1&query=Henann%20Resort%20Alona%20Beach&query_place_id=ChIJ123%26x',
    );
    expect(googleMapsPlaceUrl({ id: 'osm:1', name: '센소지', lat: 35.7148, lng: 139.7967 })).toBe('https://www.google.com/maps/search/?api=1&query=35.714800%2C139.796700');
  });
});
