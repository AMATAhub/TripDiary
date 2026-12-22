import { describe, expect, it } from 'vitest';
import { MAX_ESTIMATE_KM, estimateTravelMinutes, haversineKm, hasCoords, travelModeEstimates } from '@/domain/geo';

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

  it('does not invent a time when a coordinate is missing (null = 이동시간 확인 필요, AC-ID3-1)', () => {
    expect(estimateTravelMinutes(undefined, origin)).toBeNull();
    expect(estimateTravelMinutes(origin, undefined)).toBeNull();
    expect(estimateTravelMinutes(undefined, undefined)).toBeNull();
  });

  it('is 0 when both points are essentially the same place', () => {
    expect(estimateTravelMinutes(origin, origin)).toBe(0);
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.03))).toBe(0);
  });

  it('is at least 5 minutes for any real move, rounded up to 5-minute steps', () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.1))).toBe(5);
    expect(estimateTravelMinutes(origin, eastOf(origin, 0.5))).toBe(10); // 0.65km 걷기 ≈ 8.7분
    for (const km of [0.1, 0.5, 0.9, 2, 7, 33, 49]) {
      expect((estimateTravelMinutes(origin, eastOf(origin, km)) ?? -1) % 5).toBe(0);
    }
  });

  it('uses transit for longer hops', () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 5))).toBe(30); // 6.5km → 21.7 + 8 = 29.7 → 30
  });

  it(`does not estimate intercity hops beyond ${MAX_ESTIMATE_KM}km straight-line (train·flight)`, () => {
    expect(estimateTravelMinutes(origin, eastOf(origin, 49))).toBe(225); // 63.7km → 212.3 + 8 = 220.3 → 225
    expect(estimateTravelMinutes(origin, eastOf(origin, 51))).toBeNull();
    expect(estimateTravelMinutes({ lat: 35.68, lng: 139.76 }, { lat: 34.69, lng: 135.5 })).toBeNull(); // 도쿄 ↔ 오사카
    expect(estimateTravelMinutes(origin, eastOf(origin, 5000))).toBeNull();
    expect(estimateTravelMinutes({ lat: 37.5, lng: 127 }, { lat: 40.7, lng: -74 })).toBeNull();
  });

  it('never gets shorter as the distance grows', () => {
    let previous = 0;
    const offenders: string[] = [];
    for (let km = 0; km <= 40; km += 0.01) {
      const minutes = estimateTravelMinutes(origin, eastOf(origin, km)) ?? Infinity;
      if (minutes < previous) offenders.push(`${km.toFixed(2)}km: ${minutes}분 < ${previous}분`);
      previous = Math.max(previous, minutes);
    }
    expect(offenders.slice(0, 3)).toEqual([]);
  });
});

describe('travelModeEstimates', () => {
  const origin = { lat: 0, lng: 0 };

  it('가까우면 걷기, 멀면 대중교통을 고르고 추정 시간과 같은 값을 줘요', () => {
    for (const km of [0.1, 0.5, 0.79, 1, 3, 12, 49]) {
      const to = eastOf(origin, km);
      const result = travelModeEstimates(origin, to);
      const likely = result?.modes.find((entry) => entry.mode === result.likely);
      expect(likely?.minutes).toBe(estimateTravelMinutes(origin, to));
    }
    expect(travelModeEstimates(origin, eastOf(origin, 0.5))?.likely).toBe('walk');
    expect(travelModeEstimates(origin, eastOf(origin, 3))?.likely).toBe('transit');
  });

  it('너무 오래 걷는 거리는 걷기를 빼요', () => {
    expect(travelModeEstimates(origin, eastOf(origin, 3))?.modes.map((entry) => entry.mode)).toEqual(['walk', 'transit', 'drive']);
    expect(travelModeEstimates(origin, eastOf(origin, 12))?.modes.map((entry) => entry.mode)).toEqual(['transit', 'drive']);
  });

  it('추정할 수 없으면 지어내지 않아요: 좌표 없음·50km 초과·바로 옆', () => {
    expect(travelModeEstimates(undefined, origin)).toBeNull();
    expect(travelModeEstimates(origin, eastOf(origin, 51))).toBeNull();
    expect(travelModeEstimates(origin, eastOf(origin, 0.01))).toBeNull();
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
