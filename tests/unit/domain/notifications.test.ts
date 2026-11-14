import { describe, expect, it } from 'vitest';
import { type NotificationSettings, computeReminders, daysBeforeLabel, isQuietNow, isQuietTime } from '@/domain/notifications';
import { type Trip, tripSchema } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';
const settings: NotificationSettings = { enabled: true, daysBefore: [7, 1], dailyBriefing: true, quietStart: '22:00', quietEnd: '08:00' };

function trip(patch: Partial<Trip> & { id: string }): Trip {
  return tripSchema.parse({
    name: '교토 여행',
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    startDate: '2026-11-20',
    endDate: '2026-11-23',
    timezone: 'Asia/Tokyo',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...patch,
  });
}
const at = (iso: string) => new Date(iso);

describe('computeReminders', () => {
  it('꺼져 있으면 아무것도 없어요', () => {
    expect(computeReminders([trip({ id: 'a' })], { ...settings, enabled: false }, at('2026-11-13T00:00:00Z'))).toEqual([]);
  });

  it('출발 7일 전과 1일 전에 알려요', () => {
    const t = trip({ id: 'a' });
    expect(computeReminders([t], settings, at('2026-11-13T03:00:00Z'))[0]?.title).toContain('7일 전');
    expect(computeReminders([t], settings, at('2026-11-19T03:00:00Z'))[0]?.title).toContain('1일 전');
  });

  it('기준 사이의 날에는 가장 가까운 지난 기준이 남아 있어요', () => {
    const list = computeReminders([trip({ id: 'a' })], settings, at('2026-11-16T03:00:00Z'));
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe('departure:a:7');
    expect(list[0]?.title).toContain('4일 전');
  });

  it('기준보다 먼 날에는 알리지 않아요', () => {
    expect(computeReminders([trip({ id: 'a' })], settings, at('2026-11-01T03:00:00Z'))).toEqual([]);
  });

  it('날짜는 여행지 현지 기준이에요 (UTC로는 아직 전날)', () => {
    // 도쿄 11-20 08:00 = UTC 11-19 23:00 → 여행 첫날
    const list = computeReminders([trip({ id: 'a' })], settings, at('2026-11-19T23:00:00Z'));
    expect(list[0]?.kind).toBe('today');
  });

  it('여행 중에는 오늘 첫 일정을 알려요', () => {
    const t = trip({
      id: 'a',
      places: [{ id: 'p1', name: '기요미즈데라', updatedAt: STAMP } as never],
      schedule: [{ id: 's1', placeId: 'p1', date: '2026-11-21', start: '09:30', end: '11:00', updatedAt: STAMP } as never],
    });
    const list = computeReminders([t], settings, at('2026-11-21T01:00:00Z'));
    expect(list[0]?.kind).toBe('today');
    expect(list[0]?.title).toContain('기요미즈데라');
  });

  it('하루 요약을 끄면 오늘 알림이 없어요', () => {
    expect(computeReminders([trip({ id: 'a' })], { ...settings, dailyBriefing: false }, at('2026-11-21T01:00:00Z'))).toEqual([]);
  });

  it('여행이 끝난 뒤 기록을 권하고, 기록이 있으면 권하지 않아요', () => {
    const t = trip({ id: 'a' });
    expect(computeReminders([t], settings, at('2026-11-25T01:00:00Z'))[0]?.kind).toBe('record');
    expect(computeReminders([t], settings, at('2026-12-10T01:00:00Z'))).toEqual([]);
    const written = trip({ id: 'b', notes: [{ date: '2026-11-21', text: '좋았다', updatedAt: STAMP }] });
    expect(computeReminders([written], settings, at('2026-11-25T01:00:00Z'))).toEqual([]);
  });

  it('샘플과 보관한 여행은 빼요', () => {
    const list = computeReminders([trip({ id: 'a', isSample: true }), trip({ id: 'b', archived: true })], settings, at('2026-11-13T03:00:00Z'));
    expect(list).toEqual([]);
  });

  it('곧 떠나는 순서로 정렬해요', () => {
    const list = computeReminders([trip({ id: 'far', startDate: '2026-11-20', endDate: '2026-11-22' }), trip({ id: 'near', startDate: '2026-11-15', endDate: '2026-11-17' })], settings, at('2026-11-13T03:00:00Z'));
    expect(list.map((r) => r.tripId)).toEqual(['near', 'far']);
  });
});

describe('방해 금지', () => {
  it('자정을 넘기는 구간', () => {
    expect(isQuietTime('23:30', '22:00', '08:00')).toBe(true);
    expect(isQuietTime('03:00', '22:00', '08:00')).toBe(true);
    expect(isQuietTime('08:00', '22:00', '08:00')).toBe(false);
    expect(isQuietTime('12:00', '22:00', '08:00')).toBe(false);
  });
  it('같은 날 구간과 같은 시각', () => {
    expect(isQuietTime('13:00', '12:00', '14:00')).toBe(true);
    expect(isQuietTime('15:00', '12:00', '14:00')).toBe(false);
    expect(isQuietTime('10:00', '10:00', '10:00')).toBe(false);
  });
  it('여행지 현지 시각 기준', () => {
    // UTC 14:00 = 도쿄 23:00
    expect(isQuietNow(at('2026-11-13T14:00:00Z'), 'Asia/Tokyo', settings)).toBe(true);
    expect(isQuietNow(at('2026-11-13T14:00:00Z'), 'Europe/Paris', settings)).toBe(false);
  });
});

describe('daysBeforeLabel', () => {
  it('라벨', () => {
    expect(daysBeforeLabel(0)).toBe('출발 당일');
    expect(daysBeforeLabel(7)).toBe('7일 전');
  });
});
