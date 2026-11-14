import { describe, expect, it } from 'vitest';
import { formatDayNumber } from '@/domain/date';
import { firstPhotoCover, tripCoverRef } from '@/domain/trip';
import type { PhotoMeta } from '@/domain/types';
import { makeTrip } from '../helpers/factories';

const photo = (id: string, tripId: string, takenAt: string | undefined, createdAt: string): PhotoMeta =>
  ({ id, tripId, fileName: `${id}.jpg`, takenAt, linkSource: 'none', width: 0, height: 0, size: 0, hash: '', createdAt }) as PhotoMeta;

describe('여행 표지', () => {
  it('고른 표지가 있으면 그대로 써요', () => {
    const trip = makeTrip({ cover: 'asset:/img/kyoto-a.webp' });
    expect(tripCoverRef(trip, [photo('p1', trip.id, undefined, '2026-01-01T00:00:00Z')])).toBe('asset:/img/kyoto-a.webp');
  });
  it('표지가 없으면 가장 이른 사진을, 사진도 없으면 undefined', () => {
    const trip = makeTrip({ cover: undefined });
    const photos = [photo('late', trip.id, '2026-05-02T10:00:00', 'b'), photo('early', trip.id, '2026-05-01T10:00:00', 'a'), photo('other', 'x', '2026-01-01T00:00:00', 'c')];
    expect(tripCoverRef(trip, photos)).toBe('photo:early');
    expect(firstPhotoCover(trip.id, [])).toBeUndefined();
  });
});

describe('일차 표기', () => {
  it('전체는 "1일 차", 칩은 "1일"', () => {
    expect(formatDayNumber(1)).toBe('1일 차');
    expect(formatDayNumber(3, true)).toBe('3일');
  });
});
