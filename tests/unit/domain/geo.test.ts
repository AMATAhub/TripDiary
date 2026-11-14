import { describe, expect, it } from 'vitest';
import { estimateTravelMinutes, haversineKm, hasCoords } from '@/domain/geo';

const KM_PER_DEGREE_EQUATOR = (2 * Math.PI * 6371) / 360;
/** 적도 위에서 원하는 직선거리(km)만큼 떨어진 점 */
const eastOf = (origin: { lat: number; lng: number }, km: number) => ({ lat: origin.lat, lng: origin.lng + km / KM_PER_DEGREE_EQUATOR });

describe('haversineKm', () => {
  const seoul = { lat: 37.5665, lng: 126.978 };
  const tokyo = { lat: 35.6762, lng: 139.6503 };

  it('is zero for identical points and symmetric', () => {
    expect(haversineKm(seoul, seoul)).toBe(0);
    expect(haversineKm(seoul, tokyo)).toBeCloseTo(haversineKm(tokyo, seoul), 9);
  });

  it('matches known city distances', () => {
    expect(haversineKm(seoul, tokyo)).toBeGreaterThan(1140);
    expect(haversineKm(seoul, tokyo)).toBeLessThan(1160);
    expect(haversineKm({ lat: 48.8566, lng: 2.3522 }, { lat: 51.5074, lng: -0.1278 })).toBeCloseTo(343.5, 0);
  });

  it('handles antipodes, poles and the date line', () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 })).toBeCloseTo(Math.PI * 6371, 3);
    expect(haversineKm({ lat: 90, lng: 0 }, { lat: -90, lng: 0 })).toBeCloseTo(Math.PI * 6371, 3);
    expect(haversineKm({ lat: 90, lng: 10 }, { lat: 90, lng: -170 })).toBeCloseTo(0, 6);
    expect(haversineKm({ lat: 0, lng: 179 }, { lat: 0, lng: -179 })).toBeCloseTo(2 * KM_PER_DEGREE_EQUATOR, 3);
  });

  it('one degree of latitude is about 111.2 km', () => {
    expect(haversineKm({ lat: 10, lng: 20 }, { lat: 11, lng: 20 })).toBeCloseTo(KM_PER_DEGREE_EQUATOR, 3);
  });
});

describe('estimateTravelMinutes', () => {
  const origin = { lat: 0, lng: 0 };

  it('falls back to 20 minutes when a coordinate is missing', () => {
    expect(estimateTravelMinutes(undefined, origin)).toBe(20);
    expect(estimateTravelMinutes(origin, undefined)).toBe(20);
    expect(estimateTravelMinutes(undefined, undefined)).toBe(20);
  });

  it('is 0 when both points are essentially the same place', () => {
    expect(estimateTravelMinutes(origin, origin)).toBe(0);
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.03))).toBe(0);
  });

  it('is at least 5 minutes for any real move, rounded up to 5-minute steps', () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.1))).toBe(5);
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.5))).toBe(10); // 0.65km 걷기 ≈ 8.7분
    for (const km of [0.1, 0.5, 0.9, 2, 7, 33, 120]) {
      expect(estimateTravelMinutes(origin, eastOf(origin, km)) % 5).toBe(0);
    }
  });

  it('uses transit for longer hops', () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 5))).toBe(30); // 6.5km → 21.7 + 8 = 29.7 → 30
  });

  it('caps at 4 hours', () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 5000))).toBe(240);
    expect(estimateTravelMinutes({ lat: 37.5, lng: 127 }, { lat: 40.7, lng: -74 })).toBe(240);
  });

  it('never gets shorter as the distance grows', () => {
    let previous = 0;
    const offenders: string[] = [];
    for (let km = 0; km <= 40; km += 0.01) {
      const minutes = estimateTravelMinutes(origin, eastOf(origin, km));
      if (minutes < previous) offenders.push(`${km.toFixed(2)}km: ${minutes}분 < ${previous}분`);
      previous = Math.max(previous, minutes);
    }
    expect(offenders.slice(0, 3)).toEqual([]);
  });
});

describe('hasCoords', () => {
  it('requires both numbers', () => {
    expect(hasCoords({ lat: 1, lng: 2 })).toBe(true);
    expect(hasCoords({ lat: 0, lng: 0 })).toBe(true);
    expect(hasCoords({ lat: 1 })).toBe(false);
    expect(hasCoords({ lng: 1 })).toBe(false);
    expect(hasCoords(undefined)).toBe(false);
  });
});
