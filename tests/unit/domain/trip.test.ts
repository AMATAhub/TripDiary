import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countryStatuses,
  defaultTimelineStart,
  layoutTimeline,
  estimateTextWidth,
  placeById,
  placeCategoryCounts,
  realTrips,
  routePoints,
  scheduleForDate,
  selectHome,
  sortSchedule,
  timelineWindow,
  visibleMonthCount,
  topPlaces,
  traveledDays,
  travelDaysByYear,
  travelStats,
  tripDayNumber,
  tripStatus,
  tripTitlePlace,
  tripToday,
} from '@/domain/trip';
import { dateInTimeZone } from '@/domain/date';
import { KYOTO, PARIS, TOKYO, makeItem, makePlace, makeTrip } from '../helpers/factories';

afterEach(() => vi.useRealTimers());

const d = (iso: string) => new Date(iso);

describe('tripToday / tripStatus', () => {
  const tokyo = makeTrip({ startDate: '2026-11-15', endDate: '2026-11-18', timezone: 'Asia/Tokyo' });

  it('uses the trip time zone, not the device one', () => {
    // 2026-11-14T15:00Z는 도쿄에서 11월 15일 0시, 뉴욕에서는 11월 14일 10시예요.
    expect(tripToday(tokyo, d('2026-11-14T14:59:00Z'))).toBe('2026-11-14');
    expect(tripToday(tokyo, d('2026-11-14T15:00:00Z'))).toBe('2026-11-15');
    expect(tripStatus(tokyo, d('2026-11-14T14:59:00Z'))).toBe('upcoming');
    expect(tripStatus(tokyo, d('2026-11-14T15:00:00Z'))).toBe('ongoing');
  });

  it('flips to past exactly at local midnight after the last day', () => {
    expect(tripStatus(tokyo, d('2026-11-18T14:59:00Z'))).toBe('ongoing');
    expect(tripStatus(tokyo, d('2026-11-18T15:00:00Z'))).toBe('past');
  });

  it('is ongoing on both the first and last day', () => {
    expect(tripStatus(tokyo, d('2026-11-15T03:00:00Z'))).toBe('ongoing');
    expect(tripStatus(tokyo, d('2026-11-18T03:00:00Z'))).toBe('ongoing');
  });

  it('gives different answers for the same instant in different trip zones', () => {
    const ny = makeTrip({ startDate: '2026-11-15', endDate: '2026-11-15', timezone: 'America/New_York' });
    const seoul = makeTrip({ startDate: '2026-11-15', endDate: '2026-11-15', timezone: 'Asia/Seoul' });
    const instant = d('2026-11-14T20:00:00Z'); // 서울 11/15 05:00, 뉴욕 11/14 15:00
    expect(tripStatus(seoul, instant)).toBe('ongoing');
    expect(tripStatus(ny, instant)).toBe('upcoming');
  });

  it('stays correct on DST transition days', () => {
    const ny = makeTrip({ startDate: '2026-03-08', endDate: '2026-03-08', timezone: 'America/New_York' });
    expect(tripStatus(ny, d('2026-03-08T04:59:00Z'))).toBe('upcoming');
    expect(tripStatus(ny, d('2026-03-08T05:00:00Z'))).toBe('ongoing');
    expect(tripStatus(ny, d('2026-03-08T07:00:00Z'))).toBe('ongoing'); // 02:00 → 03:00
    expect(tripStatus(ny, d('2026-03-09T03:59:00Z'))).toBe('ongoing'); // 23:59 EDT
    expect(tripStatus(ny, d('2026-03-09T04:00:00Z'))).toBe('past');
  });

  it('archived wins over dates', () => {
    expect(tripStatus({ ...tokyo, archived: true }, d('2026-11-16T00:00:00Z'))).toBe('archived');
  });

  it('follows the mocked system clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(d('2026-11-14T14:59:59Z'));
    expect(tripStatus(tokyo, new Date())).toBe('upcoming');
    vi.setSystemTime(d('2026-11-14T15:00:00Z'));
    expect(tripStatus(tokyo, new Date())).toBe('ongoing');
  });

  it('tripToday agrees with dateInTimeZone', () => {
    const instant = d('2026-06-30T23:30:00Z');
    expect(tripToday(tokyo, instant)).toBe(dateInTimeZone(instant, 'Asia/Tokyo'));
  });
});

describe('tripDayNumber', () => {
  const trip = makeTrip({ startDate: '2026-12-30', endDate: '2027-01-02' });
  it('counts from 1 across New Year and returns null outside the period', () => {
    expect(tripDayNumber(trip, '2026-12-30')).toBe(1);
    expect(tripDayNumber(trip, '2026-12-31')).toBe(2);
    expect(tripDayNumber(trip, '2027-01-01')).toBe(3);
    expect(tripDayNumber(trip, '2027-01-02')).toBe(4);
    expect(tripDayNumber(trip, '2026-12-29')).toBeNull();
    expect(tripDayNumber(trip, '2027-01-03')).toBeNull();
  });
});

describe('tripTitlePlace', () => {
  it('joins city and country, or just the city when they match or country is empty', () => {
    expect(tripTitlePlace({ destinations: [PARIS] })).toBe('파리, 프랑스');
    expect(tripTitlePlace({ destinations: [{ city: '싱가포르', country: '싱가포르', countryCode: '702' }] })).toBe('싱가포르');
    expect(tripTitlePlace({ destinations: [{ city: '어딘가', country: '', countryCode: '' }] })).toBe('어딘가');
    expect(tripTitlePlace({ destinations: [] })).toBe('');
  });
});

describe('schedule helpers', () => {
  const places = [makePlace('a'), makePlace('b'), makePlace('c')];
  const schedule = [
    makeItem('s3', 'c', '2026-11-21', '09:00', '10:00'),
    makeItem('s2', 'b', '2026-11-20', '13:00', '14:00'),
    makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'),
    makeItem('s4', 'a', '2026-11-20', '09:00', '09:30'),
  ];
  const trip = makeTrip({ places, schedule });

  it('sortSchedule orders by date then start and does not mutate', () => {
    const original = [...schedule];
    const sorted = sortSchedule(schedule);
    expect(sorted.map((i) => i.id).slice(0, 2).sort()).toEqual(['s1', 's4']);
    expect(sorted.map((i) => i.id)[2]).toBe('s2');
    expect(sorted.at(-1)?.id).toBe('s3');
    expect(schedule).toEqual(original);
  });

  it('scheduleForDate filters and sorts', () => {
    expect(scheduleForDate(trip, '2026-11-20').map((i) => i.start)).toEqual(['09:00', '09:00', '13:00']);
    expect(scheduleForDate(trip, '2026-11-22')).toEqual([]);
  });

  it('placeById finds or returns undefined', () => {
    expect(placeById(trip, 'b')?.id).toBe('b');
    expect(placeById(trip, 'zzz')).toBeUndefined();
    expect(placeById(trip, undefined)).toBeUndefined();
  });
});

describe('realTrips', () => {
  it('drops sample trips', () => {
    const trips = [makeTrip({ id: 'a' }), makeTrip({ id: 'b', isSample: true })];
    expect(realTrips(trips).map((t) => t.id)).toEqual(['a']);
  });
});

describe('selectHome', () => {
  const now = d('2026-11-14T03:00:00Z');
  const trips = [
    makeTrip({ id: 'past-old', startDate: '2026-01-01', endDate: '2026-01-05', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'past-new', startDate: '2026-10-01', endDate: '2026-10-05', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'ongoing-late', startDate: '2026-11-13', endDate: '2026-11-20', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'ongoing-early', startDate: '2026-11-10', endDate: '2026-11-16', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'up-far', startDate: '2027-03-01', endDate: '2027-03-03', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'up-near', startDate: '2026-12-01', endDate: '2026-12-03', timezone: 'Asia/Seoul' }),
    makeTrip({ id: 'hidden', startDate: '2026-12-02', endDate: '2026-12-04', timezone: 'Asia/Seoul', archived: true }),
  ];

  it('picks the earliest-started ongoing trip, the nearest upcoming, and past newest first', () => {
    const home = selectHome(trips, now);
    expect(home.ongoing?.id).toBe('ongoing-early');
    expect(home.next?.id).toBe('up-near');
    expect(home.upcoming.map((t) => t.id)).toEqual(['up-near', 'up-far']);
    expect(home.past.map((t) => t.id)).toEqual(['past-new', 'past-old']);
  });

  it('excludes archived trips everywhere', () => {
    const home = selectHome(trips, now);
    const all = [home.ongoing, home.next, ...home.past, ...home.upcoming].filter(Boolean).map((t) => t?.id);
    expect(all).not.toContain('hidden');
  });

  it('is empty-safe', () => {
    expect(selectHome([], now)).toEqual({ ongoing: null, next: null, past: [], upcoming: [] });
  });
});

describe('timeline window and layout', () => {
  it('builds a six-month window with month labels and the exact day count', () => {
    const window = timelineWindow('2026-10-17');
    expect(window.start).toBe('2026-10-01');
    expect(window.end).toBe('2027-03-31');
    expect(window.months.map((m) => m.label)).toEqual(['10월', '11월', '12월', '1월', '2월', '3월']);
    expect(window.months[3]).toMatchObject({ year: 2027, month: 1 });
    expect(window.totalDays).toBe(31 + 30 + 31 + 31 + 28 + 31);
  });

  it('counts the leap day in February windows', () => {
    expect(timelineWindow('2028-01-01').totalDays).toBe(31 + 29 + 31 + 30 + 31 + 30);
  });

  it('builds windows of 2 to 6 months and wraps the year', () => {
    const three = timelineWindow('2026-11-20', 3);
    expect(three.start).toBe('2026-11-01');
    expect(three.end).toBe('2027-01-31');
    expect(three.months).toEqual([
      { year: 2026, month: 11, label: '11월' },
      { year: 2026, month: 12, label: '12월' },
      { year: 2027, month: 1, label: '1월' },
    ]);
    expect(three.totalDays).toBe(30 + 31 + 31);
    const two = timelineWindow('2026-12-05', 2);
    expect(two.end).toBe('2027-01-31');
    expect(two.months.map((m) => m.year)).toEqual([2026, 2027]);
  });

  it('visibleMonthCount keeps month columns at least ~130px wide, clamped to 2..6', () => {
    expect(visibleMonthCount(0)).toBe(2);
    expect(visibleMonthCount(Number.NaN)).toBe(2);
    expect(visibleMonthCount(260)).toBe(2);
    expect(visibleMonthCount(300)).toBe(2);
    expect(visibleMonthCount(389)).toBe(2);
    expect(visibleMonthCount(390)).toBe(3);
    expect(visibleMonthCount(465)).toBe(3);
    expect(visibleMonthCount(520)).toBe(4);
    expect(visibleMonthCount(780)).toBe(6);
    expect(visibleMonthCount(2000)).toBe(6);
    expect(visibleMonthCount(400, 100)).toBe(4);
  });

  it('a short trip keeps its whole name and dates when the window shows 3 months of a 450px track', () => {
    const win = timelineWindow('2026-10-01', visibleMonthCount(450));
    expect(win.months).toHaveLength(3);
    const [chip] = layoutTimeline([makeTrip({ id: 'k', name: '교토', startDate: '2026-10-22', endDate: '2026-10-25' })], win, { width: 450, measure });
    expect(chip!.width).toBe(chip!.natural);
    expect(chip!.showThumb).toBe(true);
    expect(chip!.left + chip!.width).toBeLessThanOrEqual(150 - 6 + 1e-6);
    // 실제 시작일 위치는 칸 안에서 오른쪽으로 치우쳐 있어도 내용 전체가 보이도록 같은 달 칸 안에서 당겨져요
    expect(chip!.left).toBeGreaterThanOrEqual(0);
  });

  it('defaultTimelineStart puts the current month in the second slot', () => {
    expect(defaultTimelineStart('2026-11-14')).toBe('2026-10-01');
    expect(defaultTimelineStart('2026-01-10')).toBe('2025-12-01');
  });

  const window = timelineWindow('2026-10-01');

  const measure = (trip: { name: string }) => ({ name: estimateTextWidth(trip.name, 12, true), date: estimateTextWidth('10.1 – 10.3', 11) });
  const chipsAt = (trips: Parameters<typeof layoutTimeline>[0], width = 600) => layoutTimeline(trips, window, { width, measure });

  it('puts the chip at the real start date inside its month column (columns are equal width)', () => {
    const [first] = chipsAt([makeTrip({ id: 'a', startDate: '2026-11-01', endDate: '2026-11-03' })]);
    expect(first?.left).toBeCloseTo((1 / 6) * 600, 6);
    // 11월 16일 = 11월 칸(100~200px)의 15/30 지점
    const [mid] = chipsAt([makeTrip({ id: 'b', startDate: '2026-11-16', endDate: '2026-12-03' })]);
    expect(mid?.left).toBeCloseTo(100 + (15 / 30) * 100, 6);
  });

  it('a lone chip keeps its natural width while its month columns have room, and shrinks at the right edge', () => {
    const trip = makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-10-01', endDate: '2026-10-03' });
    const wide = chipsAt([trip], 1200)[0]!;
    const narrow = chipsAt([trip], 300)[0]!;
    expect(wide.width).toBe(wide.natural);
    // 300px이면 10월 칸이 50px → 칩은 10월 칸 안(경계 − 간격)에서 끝나요
    expect(narrow.left).toBe(0);
    expect(narrow.left + narrow.width).toBeLessThanOrEqual(50 - 6 + 1e-6);
    const late = makeTrip({ id: 'late', name: '교토 산책 여행', startDate: '2027-03-20', endDate: '2027-03-22' });
    const [edge] = chipsAt([late], 600);
    expect(edge!.left + edge!.width).toBeLessThanOrEqual(600 + 1e-6);
    expect(edge!.width).toBeGreaterThanOrEqual(64);
  });

  it('shrinks the earlier chip toward the next one in the same lane and grows back when wider', () => {
    const trips = [
      makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-10-01', endDate: '2026-10-02' }),
      makeTrip({ id: 'b', name: '둘째', startDate: '2026-11-01', endDate: '2026-11-02' }),
    ];
    const widths = [1400, 1000, 800, 700].map((total) => chipsAt(trips, total)[0]!);
    expect(widths[0]!.width).toBe(widths[0]!.natural);
    for (let i = 1; i < widths.length; i += 1) expect(widths[i]!.width).toBeLessThanOrEqual(widths[i - 1]!.width);
    expect(widths[3]!.width).toBeLessThan(widths[0]!.width);
    const [first, second] = chipsAt(trips, 700);
    expect(first!.lane).toBe(second!.lane);
    expect(first!.left + first!.maxWidth + 6).toBeLessThanOrEqual(second!.left + 1e-6);
  });

  it('drops the thumbnail when the chip gets narrow', () => {
    const trips = [
      makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-10-01', endDate: '2026-10-02' }),
      makeTrip({ id: 'b', name: '둘째', startDate: '2026-11-01', endDate: '2026-11-02' }),
    ];
    expect(chipsAt(trips, 1400)[0]?.showThumb).toBe(true);
    expect(chipsAt(trips, 700)[0]?.showThumb).toBe(false);
  });

  it('anchors a trip that began before the window at the left edge and drops outside/archived trips', () => {
    const result = chipsAt([
      makeTrip({ id: 'began-before', startDate: '2026-09-25', endDate: '2026-10-20' }),
      makeTrip({ id: 'before', startDate: '2026-09-01', endDate: '2026-09-30' }),
      makeTrip({ id: 'after', startDate: '2027-04-01', endDate: '2027-04-02' }),
      makeTrip({ id: 'arch', startDate: '2026-11-01', endDate: '2026-11-02', archived: true }),
    ]);
    expect(result.map((c) => c.trip.id)).toEqual(['began-before']);
    expect(result[0]?.left).toBe(0);
  });

  it('stacks close chips onto lower lanes and never lets same-lane chips overlap', () => {
    const result = chipsAt([
      makeTrip({ id: 'a', name: '첫 여행', startDate: '2026-10-01', endDate: '2026-10-02' }),
      makeTrip({ id: 'b', name: '둘째 여행', startDate: '2026-10-05', endDate: '2026-10-06' }),
      makeTrip({ id: 'c', name: '셋째 여행', startDate: '2027-03-01', endDate: '2027-03-02' }),
    ]);
    expect(result.map((c) => c.lane)).toEqual([0, 1, 0]);
    for (const width of [360, 600, 1200]) {
      const byLane = new Map<number, ReturnType<typeof chipsAt>>();
      for (const chip of chipsAt(result.map((c) => c.trip), width)) byLane.set(chip.lane, [...(byLane.get(chip.lane) ?? []), chip]);
      for (const list of byLane.values()) {
        const sorted = [...list].sort((x, y) => x.left - y.left);
        for (let i = 1; i < sorted.length; i += 1) expect(sorted[i]!.left).toBeGreaterThanOrEqual(sorted[i - 1]!.left + sorted[i - 1]!.width);
      }
    }
  });

  describe('never runs past the month column where the trip ends', () => {
    const columnEnd = (index: number, width: number) => ((index + 1) / 6) * width;
    const sizes = [340, 520, 600, 900];

    it('11.29–12.2: starts at 11.29 and ends inside the December column, not January', () => {
      const trip = makeTrip({ id: 'a', name: '겹치는 여행', startDate: '2026-11-29', endDate: '2026-12-02' });
      for (const width of sizes) {
        const chip = chipsAt([trip], width)[0]!;
        expect(chip.left + chip.width, `@${width}`).toBeLessThanOrEqual(columnEnd(2, width) - 6 + 1e-6);
        expect(chip.left + chip.maxWidth, `@${width}`).toBeLessThanOrEqual(columnEnd(2, width) - 6 + 1e-6);
        expect(chip.limit).toBeCloseTo(columnEnd(2, width) - 6, 6);
        // 11월 칸(시작하는 달) 앞으로는 가지 않아요
        expect(chip.left, `@${width}`).toBeGreaterThanOrEqual(columnEnd(0, width) - 1e-6);
      }
      // 12월 칸에 최소 폭이 남으면 실제 시작일(11.29) 그대로, 폭만 12월 칸 끝까지 줄여요
      const chip = chipsAt([trip], 600)[0]!;
      expect(chip.left).toBeCloseTo(100 + (28 / 30) * 100, 6);
      expect(chip.width).toBeLessThan(chip.natural);
      expect(chip.width).toBeCloseTo(294 - chip.left, 6);
    });

    it('trip ending early in a month may still use that whole month column', () => {
      const trip = makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-11-20', endDate: '2026-12-01' });
      const chip = chipsAt([trip], 600)[0]!;
      expect(chip.left).toBeCloseTo(100 + (19 / 30) * 100, 6);
      expect(chip.limit).toBeCloseTo(300 - 6, 6);
      expect(chip.left + chip.width).toBeLessThanOrEqual(294 + 1e-6);
    });

    it('trip ending late in a month is limited by that month, even if the next column is empty', () => {
      const trip = makeTrip({ id: 'a', name: '아주 긴 이름의 가을 여행', startDate: '2026-10-10', endDate: '2026-10-31' });
      const chip = chipsAt([trip], 600)[0]!;
      expect(chip.left + chip.width).toBeLessThanOrEqual(100 - 6 + 1e-6);
      expect(chip.left).toBeGreaterThanOrEqual(0);
    });

    it('multi-month trip late in a month shifts left only to keep the minimum width, never before the month start', () => {
      const trip = makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-11-27', endDate: '2026-12-01' });
      const chip = chipsAt([trip], 600)[0]!;
      // 12월 칸 끝(294)까지 자리가 충분해서 실제 시작일(186.7px)에 그대로
      expect(chip.left).toBeCloseTo(100 + (26 / 30) * 100, 6);
      expect(chip.left + chip.width).toBeLessThanOrEqual(294 + 1e-6);
    });

    it('single-month trip late in the month shifts left just enough to show its whole content, never before the month start', () => {
      const trip = makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2026-11-27', endDate: '2026-11-30' });
      // 11월 칸 = 150px(@900): 27일 위치는 약 280px, 내용 전체(natural)가 칸 끝(294)에 닿도록 당겨요
      const wide = chipsAt([trip], 900)[0]!;
      expect(wide.width).toBe(wide.natural);
      expect(wide.left).toBeCloseTo(150 + 150 - 6 - wide.natural, 6);
      expect(wide.left).toBeGreaterThanOrEqual(150);
      // 칸이 내용보다 좁으면 달 시작에서 시작해 그 달 안에서 끝나요(다른 달로 넘어가지 않아요)
      const chip = chipsAt([trip], 600)[0]!;
      expect(chip.left).toBeCloseTo(100, 6);
      expect(chip.left + chip.width).toBeLessThanOrEqual(194 + 1e-6);
      expect(chip.width).toBeGreaterThanOrEqual(64);
      const narrow = chipsAt([trip], 300)[0]!;
      expect(narrow.left).toBeCloseTo(50, 6);
      expect(narrow.left + narrow.width).toBeLessThanOrEqual(100 - 6 + 1e-6);
    });

    it('year wrap: 12.30–1.2 ends inside the January column of the next year', () => {
      const trip = makeTrip({ id: 'a', name: '새해 여행', startDate: '2026-12-30', endDate: '2027-01-02' });
      for (const width of sizes) {
        const chip = chipsAt([trip], width)[0]!;
        expect(chip.left, `@${width}`).toBeGreaterThanOrEqual(columnEnd(1, width) - 1e-6);
        expect(chip.left + chip.width, `@${width}`).toBeLessThanOrEqual(columnEnd(3, width) - 6 + 1e-6);
      }
      // 12월에 끝나는 여행은 1월 칸으로 넘어가지 않아요(연도가 바뀌는 경계)
      const december = makeTrip({ id: 'b', name: '연말 여행', startDate: '2026-12-29', endDate: '2026-12-31' });
      const chip = chipsAt([december], 600)[0]!;
      expect(chip.left + chip.width).toBeLessThanOrEqual(300 - 6 + 1e-6);
      expect(chip.left).toBeGreaterThanOrEqual(200);
    });

    it('a trip that runs past the window keeps the old right-edge behaviour (whole width to the card edge)', () => {
      const trip = makeTrip({ id: 'a', name: '교토 산책 여행', startDate: '2027-03-25', endDate: '2027-04-05' });
      const chip = chipsAt([trip], 600)[0]!;
      expect(chip.limit).toBe(600);
      expect(chip.left).toBeGreaterThanOrEqual(500);
      expect(chip.left + chip.width).toBeLessThanOrEqual(600 + 1e-6);
    });

    it('a same-lane earlier chip keeps the tighter of its month limit and the next chip', () => {
      const trips = [
        makeTrip({ id: 'a', name: '아주 긴 이름의 가을 여행', startDate: '2026-10-02', endDate: '2026-10-05' }),
        makeTrip({ id: 'b', name: '둘째', startDate: '2027-01-10', endDate: '2027-01-12' }),
      ];
      const [first, second] = chipsAt(trips, 600);
      expect(first!.lane).toBe(second!.lane);
      expect(first!.left + first!.maxWidth).toBeLessThanOrEqual(94 + 1e-6);
    });
  });

  it('returns chips ordered by start date', () => {
    const chips = chipsAt([makeTrip({ id: 'z', startDate: '2026-12-01', endDate: '2026-12-02' }), makeTrip({ id: 'y', startDate: '2026-10-02', endDate: '2026-10-03' })]);
    expect(chips.map((c) => c.trip.id)).toEqual(['y', 'z']);
  });
});

describe('traveledDays', () => {
  const trip = makeTrip({ startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Asia/Seoul' });
  it('is 0 before, partial during, full after', () => {
    expect(traveledDays(trip, d('2026-11-19T14:59:00Z'))).toBe(0); // 11/19 23:59 서울
    expect(traveledDays(trip, d('2026-11-19T15:00:00Z'))).toBe(1);
    expect(traveledDays(trip, d('2026-11-21T03:00:00Z'))).toBe(2);
    expect(traveledDays(trip, d('2026-11-23T14:59:00Z'))).toBe(4);
    expect(traveledDays(trip, d('2026-12-30T00:00:00Z'))).toBe(4);
  });
});

describe('countryStatuses', () => {
  const now = d('2026-11-14T03:00:00Z');
  const past = (id: string, dest = TOKYO, start = '2026-09-01', end = '2026-09-05') =>
    makeTrip({ id, destinations: [dest], startDate: start, endDate: end, timezone: 'Asia/Seoul' });
  const upcoming = (id: string, dest = PARIS, start = '2026-12-01', end = '2026-12-05') =>
    makeTrip({ id, destinations: [dest], startDate: start, endDate: end, timezone: 'Asia/Seoul' });

  it('marks past trips visited and future trips planned', () => {
    const result = countryStatuses([past('a'), upcoming('b')], now);
    expect(result.find((c) => c.code === '392')).toMatchObject({ status: 'visited', month: '2026-09' });
    expect(result.find((c) => c.code === '250')).toMatchObject({ status: 'planned', month: '2026-12' });
  });

  it('visited wins over planned for the same country, whichever comes first', () => {
    const plannedTokyo = upcoming('b', TOKYO, '2026-12-01', '2026-12-05');
    const result = countryStatuses([plannedTokyo, past('a')], now);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ status: 'visited', month: '2026-09' });
    expect(result[0]?.cities.map((c) => c.name)).toEqual(['도쿄']);
  });

  it('handles an equal-start ordering where planned is seen first', () => {
    // 시작일이 같은 두 여행(시간대가 달라 하나는 이미 시작, 하나는 아직)
    const ny = makeTrip({ id: 'ny', destinations: [TOKYO], startDate: '2026-11-14', endDate: '2026-11-14', timezone: 'Pacific/Kiritimati' });
    const hon = makeTrip({ id: 'hon', destinations: [TOKYO], startDate: '2026-11-14', endDate: '2026-11-14', timezone: 'Pacific/Pago_Pago' });
    // now = 11/14 03:00Z → Kiritimati(+14)는 11/14 17:00(진행 중), Pago_Pago(-11)는 11/13 16:00(예정)
    const result = countryStatuses([hon, ny], now);
    expect(result[0]?.status).toBe('visited');
  });

  it('treats an ongoing trip as visited', () => {
    const ongoing = makeTrip({ id: 'o', destinations: [PARIS], startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'Asia/Seoul' });
    expect(countryStatuses([ongoing], now)[0]?.status).toBe('visited');
  });

  it('excludes sample trips', () => {
    expect(countryStatuses([makeTrip({ id: 's', isSample: true, startDate: '2026-09-01', endDate: '2026-09-02' })], now)).toEqual([]);
  });

  it('merges cities of the same country, once each', () => {
    const result = countryStatuses([past('a', TOKYO), past('b', KYOTO, '2026-10-01', '2026-10-03'), past('c', TOKYO, '2026-10-10', '2026-10-12')], now);
    expect(result).toHaveLength(1);
    expect(result[0]?.cities.map((c) => c.name)).toEqual(['도쿄', '교토']);
    expect(result[0]?.month).toBe('2026-10'); // 가장 최근 방문 달
  });

  it('keeps the latest visited month even if a later trip is listed first', () => {
    const newer = past('new', TOKYO, '2026-10-10', '2026-10-12');
    const older = past('old', TOKYO, '2026-05-01', '2026-05-03');
    expect(countryStatuses([newer, older], now)[0]?.month).toBe('2026-10');
  });

  it('includes archived past trips but not archived upcoming ones', () => {
    const archivedPast = { ...past('ap'), archived: true };
    const archivedUp = { ...upcoming('au'), archived: true };
    const result = countryStatuses([archivedPast, archivedUp], now);
    expect(result.map((c) => c.code)).toEqual(['392']);
  });

  it('groups destinations without a country code by country name and skips ones with neither', () => {
    const a = makeTrip({ id: 'a', destinations: [{ city: '가', country: '어떤나라', countryCode: '' }], startDate: '2026-09-01', endDate: '2026-09-02', timezone: 'Asia/Seoul' });
    const b = makeTrip({ id: 'b', destinations: [{ city: '나', country: '어떤나라', countryCode: '' }], startDate: '2026-09-05', endDate: '2026-09-06', timezone: 'Asia/Seoul' });
    const c = makeTrip({ id: 'c', destinations: [{ city: '다', country: '', countryCode: '' }], startDate: '2026-09-07', endDate: '2026-09-08', timezone: 'Asia/Seoul' });
    const result = countryStatuses([a, b, c], now);
    expect(result).toHaveLength(1);
    expect(result[0]?.cities.map((x) => x.name)).toEqual(['가', '나']);
  });

  it('handles multi-destination trips', () => {
    const multi = makeTrip({ id: 'm', destinations: [TOKYO, PARIS], startDate: '2026-09-01', endDate: '2026-09-09', timezone: 'Asia/Seoul' });
    expect(countryStatuses([multi], now).map((c) => c.code).sort()).toEqual(['250', '392']);
  });

  it('uses the trip zone to decide visited vs planned at the boundary', () => {
    const seoulTrip = makeTrip({ id: 'x', destinations: [PARIS], startDate: '2026-11-15', endDate: '2026-11-16', timezone: 'Asia/Seoul' });
    expect(countryStatuses([seoulTrip], d('2026-11-14T14:59:00Z'))[0]?.status).toBe('planned');
    expect(countryStatuses([seoulTrip], d('2026-11-14T15:00:00Z'))[0]?.status).toBe('visited');
  });
});

describe('travelStats', () => {
  const now = d('2026-11-14T03:00:00Z');
  it('summarises real, unarchived trips only', () => {
    const trips = [
      makeTrip({ id: 'p', startDate: '2026-09-01', endDate: '2026-09-03', timezone: 'Asia/Seoul', places: [makePlace('a'), makePlace('b')] }),
      makeTrip({ id: 'o', destinations: [PARIS], startDate: '2026-11-13', endDate: '2026-11-20', timezone: 'Asia/Seoul', places: [makePlace('c')] }),
      makeTrip({ id: 'u', destinations: [PARIS], startDate: '2026-12-01', endDate: '2026-12-03', timezone: 'Asia/Seoul' }),
      makeTrip({ id: 's', isSample: true, startDate: '2026-09-01', endDate: '2026-09-30', timezone: 'Asia/Seoul', places: [makePlace('z')] }),
      makeTrip({ id: 'x', archived: true, startDate: '2026-08-01', endDate: '2026-08-04', timezone: 'Asia/Seoul', places: [makePlace('y')] }),
    ];
    expect(travelStats(trips, now)).toEqual({
      travelDays: 3 + 2, // 지난 여행 3일 + 진행 중 11/13~11/14
      countriesVisited: 2, // 일본(지난) + 프랑스(진행 중)
      tripsPlanned: 1,
      tripsDone: 1,
      placesSaved: 3,
    });
  });

  it('is all zeros without trips', () => {
    expect(travelStats([], now)).toEqual({ travelDays: 0, countriesVisited: 0, tripsPlanned: 0, tripsDone: 0, placesSaved: 0 });
  });
});

describe('travelDaysByYear', () => {
  const now = d('2027-06-01T03:00:00Z');
  it('splits a trip that crosses New Year by calendar day', () => {
    const trip = makeTrip({ startDate: '2026-12-29', endDate: '2027-01-03', timezone: 'Asia/Seoul' });
    expect(travelDaysByYear([trip], now)).toEqual([
      { year: 2026, days: 3 },
      { year: 2027, days: 3 },
    ]);
  });

  it('handles a trip starting on Dec 31 and one ending on Jan 1', () => {
    expect(travelDaysByYear([makeTrip({ startDate: '2026-12-31', endDate: '2027-01-01', timezone: 'Asia/Seoul' })], now)).toEqual([
      { year: 2026, days: 1 },
      { year: 2027, days: 1 },
    ]);
  });

  it('spans more than two years', () => {
    const trip = makeTrip({ startDate: '2026-12-31', endDate: '2028-01-01', timezone: 'Asia/Seoul' });
    const result = travelDaysByYear([trip], d('2030-01-01T00:00:00Z'));
    expect(result).toEqual([
      { year: 2026, days: 1 },
      { year: 2027, days: 365 },
      { year: 2028, days: 1 },
    ]);
  });

  it('stops counting at today for an ongoing trip, and ignores upcoming/sample/archived', () => {
    const ongoing = makeTrip({ id: 'o', startDate: '2026-12-30', endDate: '2027-01-10', timezone: 'Asia/Seoul' });
    const upcoming = makeTrip({ id: 'u', startDate: '2027-07-01', endDate: '2027-07-05', timezone: 'Asia/Seoul' });
    const sample = makeTrip({ id: 's', isSample: true, startDate: '2026-01-01', endDate: '2026-01-05', timezone: 'Asia/Seoul' });
    const archived = makeTrip({ id: 'a', archived: true, startDate: '2026-02-01', endDate: '2026-02-05', timezone: 'Asia/Seoul' });
    const midway = d('2027-01-02T03:00:00Z'); // 서울 1/2 정오
    expect(travelDaysByYear([ongoing, upcoming, sample, archived], midway)).toEqual([
      { year: 2026, days: 2 },
      { year: 2027, days: 2 },
    ]);
  });

  it('adds trips in the same year and sorts years ascending', () => {
    const a = makeTrip({ id: 'a', startDate: '2027-02-01', endDate: '2027-02-02', timezone: 'Asia/Seoul' });
    const b = makeTrip({ id: 'b', startDate: '2026-03-01', endDate: '2026-03-05', timezone: 'Asia/Seoul' });
    const c = makeTrip({ id: 'c', startDate: '2027-04-01', endDate: '2027-04-01', timezone: 'Asia/Seoul' });
    expect(travelDaysByYear([a, b, c], now)).toEqual([
      { year: 2026, days: 5 },
      { year: 2027, days: 3 },
    ]);
  });

  it('counts a leap year correctly for a year-long trip', () => {
    const trip = makeTrip({ startDate: '2027-12-31', endDate: '2028-12-31', timezone: 'Asia/Seoul' });
    const result = travelDaysByYear([trip], d('2030-01-01T00:00:00Z'));
    expect(result).toEqual([
      { year: 2027, days: 1 },
      { year: 2028, days: 366 },
    ]);
  });

  it('decides "today" in the trip zone', () => {
    const trip = makeTrip({ startDate: '2026-12-31', endDate: '2027-01-02', timezone: 'Asia/Seoul' });
    // 서울은 이미 1월 1일, 뉴욕이라면 아직 12월 31일인 순간
    const instant = d('2026-12-31T20:00:00Z');
    expect(travelDaysByYear([trip], instant)).toEqual([
      { year: 2026, days: 1 },
      { year: 2027, days: 1 },
    ]);
  });
});

describe('placeCategoryCounts / topPlaces / routePoints', () => {
  it('counts categories across real trips, most common first', () => {
    const trips = [
      makeTrip({ id: 'a', places: [makePlace('1', { category: '맛집' }), makePlace('2', { category: '맛집' }), makePlace('3', { category: '문화' })] }),
      makeTrip({ id: 'b', isSample: true, places: [makePlace('4', { category: '문화' }), makePlace('5', { category: '문화' })] }),
    ];
    expect(placeCategoryCounts(trips)).toEqual([
      { category: '맛집', count: 2 },
      { category: '문화', count: 1 },
    ]);
  });

  it('topPlaces skips lodging, orders by priority, and respects the count', () => {
    const trip = makeTrip({
      places: [
        makePlace('a', { priority: 3 }),
        makePlace('b', { priority: 1 }),
        makePlace('h', { priority: 1, category: '숙소' }),
        makePlace('c', { priority: 2 }),
        makePlace('d', { priority: 1 }),
      ],
    });
    expect(topPlaces(trip, 3).map((p) => p.id)).toEqual(['b', 'd', 'c']);
    expect(topPlaces(trip, 1)).toHaveLength(1);
    expect(topPlaces(makeTrip(), 3)).toEqual([]);
  });

  it('routePoints follows the schedule order, dedupes by name, and skips places without coordinates', () => {
    const places = [
      makePlace('a', { name: 'A', lat: 1, lng: 1 }),
      makePlace('b', { name: 'B', lat: 2, lng: 2 }),
      makePlace('n', { name: 'N' }),
    ];
    const trip = makeTrip({
      places,
      schedule: [
        makeItem('s1', 'b', '2026-11-20', '09:00', '10:00'),
        makeItem('s2', 'n', '2026-11-20', '10:30', '11:00'),
        makeItem('s3', 'a', '2026-11-20', '11:30', '12:00'),
        makeItem('s4', 'b', '2026-11-21', '09:00', '10:00'),
      ],
    });
    expect(routePoints(trip).map((p) => p.name)).toEqual(['B', 'A']);
    expect(routePoints(trip, '2026-11-20').map((p) => p.name)).toEqual(['B', 'A']);
    expect(routePoints(trip, '2026-11-21').map((p) => p.name)).toEqual(['B']);
  });

  it('routePoints falls back to saved places when nothing is scheduled', () => {
    const trip = makeTrip({ places: [makePlace('a', { name: 'A', lat: 1, lng: 1 }), makePlace('b', { name: 'B', lat: 2, lng: 2 })] });
    expect(routePoints(trip).map((p) => p.name)).toEqual(['A', 'B']);
  });
});
