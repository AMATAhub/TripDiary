import { describe, expect, it } from 'vitest';
import { demoTrips } from '@/data/seed';
import { applyFilter, countByFilter, legacyTripsRedirect, normalizeText, parseFilter, toEntries, tripTiming } from '@/features/trips/model';

const NOW = new Date('2026-11-14T03:00:00.000Z');
const trips = demoTrips('2026-11-14', 4);
const entries = toEntries(trips, NOW);

describe('내 여행 목록 로직 (예정·여행 중만, 지난 여행은 다이어리)', () => {
  it('필터 값은 잘못되거나 예전 값(past)이면 전체', () => {
    expect(parseFilter('upcoming')).toBe('upcoming');
    expect(parseFilter('archived')).toBe('archived');
    expect(parseFilter('past')).toBe('all');
    expect(parseFilter('completed')).toBe('all');
    expect(parseFilter(null)).toBe('all');
  });
  it('지난 여행은 어떤 분류에도 없고, 수는 past로 따로 세요', () => {
    const counts = countByFilter(entries);
    const past = entries.filter((e) => e.timing === 'past').length;
    expect(past).toBe(3);
    expect(counts.past).toBe(past);
    expect(counts.all).toBe(entries.filter((e) => e.status !== 'archived' && e.timing !== 'past').length);
    for (const filter of ['all', 'upcoming', 'ongoing', 'archived'] as const) expect(applyFilter(entries, filter, '').every((e) => e.timing !== 'past')).toBe(true);
    expect(applyFilter(entries, 'all', '교토')).toHaveLength(0);
  });
  it('보관 규칙: 지난 여행 보관은 다이어리(past)로, 예정 여행 보관은 내 여행 보관 분류로', () => {
    const archived = toEntries(trips.map((trip) => (trip.id === 'demo-kyoto' || trip.id === 'demo-paris' ? { ...trip, archived: true } : trip)), NOW);
    const counts = countByFilter(archived);
    expect(counts.archived).toBe(1);
    expect(counts.past).toBe(3);
    expect(applyFilter(archived, 'archived', '').map((e) => e.trip.id)).toEqual(['demo-paris']);
    expect(tripTiming({ ...trips.find((t) => t.id === 'demo-kyoto')!, archived: true }, NOW)).toBe('past');
  });
  it('이름·도시(영문 포함)로 검색하고 대소문자·전각을 가리지 않아요', () => {
    expect(applyFilter(entries, 'all', '파리').length).toBeGreaterThan(0);
    expect(applyFilter(entries, 'all', 'PARIS').length).toBe(applyFilter(entries, 'all', '파리').length);
    expect(applyFilter(entries, 'all', 'ＰＡＲＩＳ').length).toBeGreaterThan(0);
    expect(applyFilter(entries, 'all', '없는도시zzz')).toHaveLength(0);
    expect(normalizeText('  A  B ')).toBe('a b');
  });
  it('다가오는 여행은 가까운 순', () => {
    const upcoming = applyFilter(entries, 'upcoming', '').map((e) => e.trip.startDate);
    expect(upcoming).toEqual([...upcoming].sort());
  });
});

describe('예전 주소 → 다이어리', () => {
  const at = (query: string, list: typeof trips | null = trips) => legacyTripsRedirect(new URLSearchParams(query), list, NOW);
  it('?filter=past 는 기록을 기다리지 않고 /diary 로 (다른 쿼리는 그대로)', () => {
    expect(at('filter=past', null)).toBe('/diary');
    expect(at('filter=past&debug=1&q=로마', null)).toBe(`/diary?debug=1&q=${encodeURIComponent('로마')}`);
  });
  it('?trip=<지난 여행> → /diary?trip=<id>, 예정 여행은 그대로', () => {
    expect(at('trip=demo-kyoto')).toBe('/diary?trip=demo-kyoto');
    expect(at('trip=demo-kyoto', null)).toBeNull();
    expect(at('trip=demo-paris')).toBeNull();
    expect(at('filter=upcoming')).toBeNull();
    expect(at('')).toBeNull();
  });
  it('?filter=archived 는 보관한 여행이 모두 지난 여행일 때만 /diary', () => {
    const pastArchived = trips.map((trip) => (trip.id === 'demo-kyoto' ? { ...trip, archived: true } : trip));
    expect(at('filter=archived', pastArchived)).toBe('/diary');
    const planArchived = pastArchived.map((trip) => (trip.id === 'demo-paris' ? { ...trip, archived: true } : trip));
    expect(at('filter=archived', planArchived)).toBeNull();
    expect(at('filter=archived', trips)).toBeNull();
  });
});
