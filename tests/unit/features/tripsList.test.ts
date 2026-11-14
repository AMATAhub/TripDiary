import { describe, expect, it } from 'vitest';
import { demoTrips } from '@/data/seed';
import { applyFilter, countByFilter, normalizeText, parseFilter, toEntries } from '@/features/trips/model';

const NOW = new Date('2026-11-14T03:00:00.000Z');
const entries = toEntries(demoTrips('2026-11-14', 4), NOW);

describe('내 여행 목록 로직', () => {
  it('필터 값은 잘못되면 전체', () => {
    expect(parseFilter('past')).toBe('past');
    expect(parseFilter('completed')).toBe('all');
    expect(parseFilter(null)).toBe('all');
  });
  it('전체는 보관을 빼고, 상태별로 걸러요', () => {
    const counts = countByFilter(entries);
    expect(counts.all).toBe(entries.filter((e) => e.status !== 'archived').length);
    expect(applyFilter(entries, 'past', '').every((e) => e.status === 'past')).toBe(true);
  });
  it('이름·도시(영문 포함)로 검색하고 대소문자·전각을 가리지 않아요', () => {
    expect(applyFilter(entries, 'all', '파리').length).toBeGreaterThan(0);
    expect(applyFilter(entries, 'all', 'PARIS').length).toBe(applyFilter(entries, 'all', '파리').length);
    expect(applyFilter(entries, 'all', 'ＰＡＲＩＳ').length).toBeGreaterThan(0);
    expect(applyFilter(entries, 'all', '없는도시zzz')).toHaveLength(0);
    expect(normalizeText('  A  B ')).toBe('a b');
  });
  it('다가오는 여행은 가까운 순, 지난 여행은 최근 순', () => {
    const upcoming = applyFilter(entries, 'upcoming', '').map((e) => e.trip.startDate);
    expect(upcoming).toEqual([...upcoming].sort());
    const past = applyFilter(entries, 'past', '').map((e) => e.trip.endDate);
    expect(past).toEqual([...past].sort().reverse());
  });
});
