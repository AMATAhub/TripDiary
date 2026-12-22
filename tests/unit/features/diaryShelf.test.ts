import { describe, expect, it } from 'vitest';
import { SHELF_SEARCH_MIN, buildDiaryShelf, diaryView, filterShelf, hasDayNote, plannedCount, recordedDates, shelfEntry, shelfSize } from '@/features/diary/model';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-01-01T00:00:00.000Z';
// 2026-11-15 12:00 KST = 같은 날 도쿄
const NOW = new Date('2026-11-15T03:00:00Z');

const visit = (id: string, date: string) => ({ id, date, title: `방문 ${id}`, memo: '', updatedAt: STAMP, source: 'manual' as const });
const note = (date: string, text = '좋았어요') => ({ date, text, updatedAt: STAMP });

describe('diaryView: /diary 를 책장으로 열지 여행으로 열지', () => {
  it('?trip= 이 없고 ?date= 도 없으면 책장', () => {
    expect(diaryView(new URLSearchParams(''))).toBe('shelf');
    expect(diaryView(new URLSearchParams('debug=1'))).toBe('shelf');
  });
  it('?trip= 이 있으면 여행 하루 보기', () => {
    expect(diaryView(new URLSearchParams('trip=t1'))).toBe('trip');
    expect(diaryView(new URLSearchParams('trip=t1&date=2026-11-03'))).toBe('trip');
  });
  it('예전 딥링크 ?date= 만 있어도 여행 하루 보기로 열어요', () => {
    expect(diaryView(new URLSearchParams('date=2026-11-03'))).toBe('trip');
  });
});

describe('shelfEntry: 진행률·사진·감상 수', () => {
  it('감상·방문·사진 중 하나라도 있는 날을 기록한 날로 세요 (같은 날은 한 번)', () => {
    const trip = makeTrip({
      startDate: '2026-11-01',
      endDate: '2026-11-04',
      notes: [note('2026-11-01'), note('2026-11-03', '   ')],
      visits: [visit('v1', '2026-11-01'), visit('v2', '2026-11-02')],
    });
    const photos = [makePhoto('a', 't1', { date: '2026-11-02' }), makePhoto('b', 't1', { date: '2026-11-04' }), makePhoto('c', 'other', { date: '2026-11-03' })];
    const entry = shelfEntry(trip, photos, NOW);
    // 1일(감상·방문) · 2일(방문·사진) · 4일(사진) = 3일. 3일의 빈 감상(공백)은 기록이 아니에요. 다른 여행의 사진은 세지 않아요.
    expect(entry.days).toBe(4);
    expect(entry.recordedDays).toBe(3);
    expect(entry.photoCount).toBe(2);
    expect(entry.noteCount).toBe(1);
  });

  it('여행 기간 밖의 기록은 진행률에 넣지 않아요', () => {
    const trip = makeTrip({ startDate: '2026-11-01', endDate: '2026-11-02', notes: [note('2026-10-30')], visits: [visit('v1', '2026-11-05')] });
    expect(shelfEntry(trip, [], NOW).recordedDays).toBe(0);
  });

  it('오늘은 여행지 기준이에요', () => {
    const trip = makeTrip({ startDate: '2026-11-14', endDate: '2026-11-16', timezone: 'America/New_York' });
    // 2026-11-15T03:00Z = 뉴욕 11-14 22:00
    expect(shelfEntry(trip, [], NOW).today).toBe('2026-11-14');
  });
});

describe('buildDiaryShelf: 칸과 순서', () => {
  const trips = [
    makeTrip({ id: 'up-far', name: '먼 여행', startDate: '2027-03-01', endDate: '2027-03-03' }),
    makeTrip({ id: 'up-near', name: '가까운 여행', startDate: '2026-12-01', endDate: '2026-12-02' }),
    makeTrip({ id: 'now', name: '지금 여행', startDate: '2026-11-14', endDate: '2026-11-17' }),
    makeTrip({ id: 'old-tidy', name: '오래된 정리', startDate: '2025-05-01', endDate: '2025-05-03', notes: [note('2025-05-01')] }),
    makeTrip({ id: 'new-tidy', name: '최근 정리', startDate: '2026-10-01', endDate: '2026-10-02' }),
    makeTrip({ id: 'done', name: '다 쓴 여행', startDate: '2026-09-01', endDate: '2026-09-02', notes: [note('2026-09-01')], visits: [visit('v', '2026-09-02')] }),
    makeTrip({ id: 'done-photo', name: '사진으로 다 쓴 여행', startDate: '2026-08-01', endDate: '2026-08-01' }),
    makeTrip({ id: 'arch', name: '보관', startDate: '2024-01-01', endDate: '2024-01-02', archived: true, notes: [note('2024-01-01'), note('2024-01-02')] }),
    makeTrip({ id: 'arch-plan', name: '보관한 계획', startDate: '2027-01-01', endDate: '2027-01-02', archived: true }),
  ];
  const photos = [makePhoto('p', 'done-photo', { date: '2026-08-01' })];
  const shelf = buildDiaryShelf(trips, photos, NOW);
  const ids = (list: { trip: { id: string } }[]) => list.map((entry) => entry.trip.id);

  it('여행 중 → 정리할 여행 → 완성한 다이어리 → 떠나기 전 → 보관한 여행으로 나눠요', () => {
    expect(ids(shelf.ongoing)).toEqual(['now']);
    expect(ids(shelf.tidy)).toEqual(['new-tidy', 'old-tidy']);
    expect(ids(shelf.complete)).toEqual(['done', 'done-photo']);
    expect(ids(shelf.upcoming)).toEqual(['up-near', 'up-far']);
    // 보관한 지난 여행은 다 기록했어도 보관 칸에만 있어요
    expect(ids(shelf.archived)).toEqual(['arch']);
    // 보관한 예정 여행은 책장에 칸이 없어요 (내 여행 › 보관 분류)
    expect(ids(shelf.archivedPlans)).toEqual(['arch-plan']);
    expect(shelfSize(shelf)).toBe(6);
  });

  it('여행마다 정확히 한 칸에 들어가요', () => {
    const all = [...shelf.ongoing, ...shelf.tidy, ...shelf.complete, ...shelf.upcoming, ...shelf.archived, ...shelf.archivedPlans].map((entry) => entry.trip.id).sort();
    expect(all).toEqual(trips.map((trip) => trip.id).sort());
  });

  it('여행이 없으면 모든 칸이 비어요', () => {
    expect(buildDiaryShelf([], [], NOW)).toEqual({ ongoing: [], tidy: [], complete: [], upcoming: [], archived: [], archivedPlans: [] });
  });

  it('검색: 이름·도시 단어가 모두 들어 있는 표지만 남기고, 빈 검색어는 그대로예요', () => {
    expect(filterShelf(shelf, '  ')).toBe(shelf);
    const found = filterShelf(shelf, '정리');
    expect(ids(found.tidy)).toEqual(['new-tidy', 'old-tidy']);
    expect(found.ongoing).toHaveLength(0);
    expect(ids(filterShelf(shelf, '오래된 정리').tidy)).toEqual(['old-tidy']);
    expect(ids(filterShelf(shelf, '보관').archived)).toEqual(['arch']);
    expect(SHELF_SEARCH_MIN).toBe(7);
  });

  it('검색: 감상·방문·사진 메모·일정에 넣은 곳에서도 찾고, 찾은 자리(hit)와 날짜를 알려요', () => {
    const trip = makeTrip({
      id: 'bohol',
      name: '보홀',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      notes: [note('2026-10-01', `${'가'.repeat(40)} 돌고래를 봤어요 ${'나'.repeat(60)}`)],
      visits: [{ ...visit('v1', '2026-10-02'), title: '초콜릿 힐', memo: '전망대 바람' }],
      places: [makePlace('p1', { name: '알로나 비치' })],
      schedule: [makeItem('s1', 'p1', '2026-10-03', '10:00', '11:00')],
    });
    const own = [{ ...makePhoto('ph', 'bohol', { date: '2026-10-02' }), note: 'Tarsier 원숭이' }, { ...makePhoto('other', 'elsewhere', {}), note: '고양이' }];
    const one = buildDiaryShelf([trip], own, NOW);
    const hit = (query: string) => filterShelf(one, query, own).tidy[0]?.hit;
    expect(hit('돌고래')).toMatchObject({ kind: '감상', date: '2026-10-01' });
    expect(hit('돌고래')?.text).toMatch(/^….*돌고래를 봤어요.*…$/);
    expect(hit('전망대')).toMatchObject({ kind: '방문', date: '2026-10-02', text: '초콜릿 힐 전망대 바람' });
    expect(hit('TARSIER')).toMatchObject({ kind: '사진 메모', date: '2026-10-02' });
    expect(hit('알로나')).toMatchObject({ kind: '계획한 곳', date: '2026-10-03' });
    // 여행 이름과 섞어 찾아도 되고, 이름만으로 맞으면 hit은 없어요
    expect(hit('보홀 돌고래')).toMatchObject({ kind: '감상' });
    expect(filterShelf(one, '보홀', own).tidy).toEqual(one.tidy);
    // 다른 여행의 사진 메모, 한 단어라도 없는 검색어는 맞지 않아요
    expect(filterShelf(one, '고양이', own).tidy).toEqual([]);
    expect(filterShelf(one, '돌고래 고래상어', own).tidy).toEqual([]);
  });
});

describe('plannedCount', () => {
  it('그날 일정 수를 세요', () => {
    const trip = makeTrip({
      places: [makePlace('p1'), makePlace('p2')],
      schedule: [makeItem('s1', 'p1', '2026-11-20', '10:00', '11:00'), makeItem('s2', 'p2', '2026-11-20', '12:00', '13:00'), makeItem('s3', 'p1', '2026-11-21', '10:00', '11:00')],
    });
    expect(plannedCount(trip, '2026-11-20')).toBe(2);
    expect(plannedCount(trip, '2026-11-22')).toBe(0);
  });
});

describe('감상만 저장한 날 (하루 상세와 책장이 같은 기준)', () => {
  it('글이 있는 감상만 기록으로 쳐요 (공백만은 빈 날)', () => {
    const trip = makeTrip({ startDate: '2026-11-01', endDate: '2026-11-02', notes: [note('2026-11-01'), note('2026-11-02', '   ')] });
    expect(hasDayNote(trip, '2026-11-01')).toBe(true);
    expect(hasDayNote(trip, '2026-11-02')).toBe(false);
    expect([...recordedDates(trip, [])]).toEqual(['2026-11-01']);
  });

  it('이틀 모두 글만 남기면 책장에서 이틀 모두 기록한 날이에요', () => {
    const trip = makeTrip({ startDate: '2026-11-01', endDate: '2026-11-02', notes: [note('2026-11-01'), note('2026-11-02')] });
    expect(shelfEntry(trip, [], NOW).recordedDays).toBe(2);
  });
});
