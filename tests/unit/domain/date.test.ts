import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  timeDifferenceText,
  zoneOffsetMinutes,
  addDays,
  addMinutes,
  addMonths,
  compareDate,
  countDays,
  dateInTimeZone,
  daysInMonth,
  deviceTimeZone,
  diffDays,
  eachDate,
  endOfMonth,
  formatDate,
  formatDday,
  formatDuration,
  formatFullDate,
  formatMonthDay,
  formatMonthDayWeek,
  formatNights,
  formatRange,
  formatRangeShort,
  formatRangeWithYear,
  formatTimeKo,
  fromEpochDay,
  isLeapYear,
  isValidDate,
  isValidTime,
  isValidTimeZone,
  isWithin,
  maxDate,
  minDate,
  minutesToTime,
  parseDate,
  rangesOverlap,
  startOfMonth,
  timeToMinutes,
  toEpochDay,
  weekday,
  weekdayKo,
  zonedNow,
} from '@/domain/date';

afterEach(() => {
  vi.useRealTimers();
});

describe('isLeapYear / daysInMonth', () => {
  it.each([
    [2000, true],
    [1900, false],
    [2100, false],
    [2024, true],
    [2023, false],
    [2400, true],
    [1600, true],
    [1, false],
  ])('isLeapYear(%i) = %s', (year, expected) => {
    expect(isLeapYear(year)).toBe(expected);
  });

  it('knows every month length, with February following leap years', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2023, m))).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
  });
});

describe('validation', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(isValidDate('2024-02-29')).toBe(true);
    expect(isValidDate('2023-02-29')).toBe(false);
    expect(isValidDate('1900-02-29')).toBe(false);
    expect(isValidDate('2026-04-31')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-00-10')).toBe(false);
    expect(isValidDate('2026-01-00')).toBe(false);
    expect(isValidDate('2026-1-5')).toBe(false);
    expect(isValidDate('2026-01-05T00:00')).toBe(false);
    expect(isValidDate(20260105)).toBe(false);
    expect(isValidDate(null)).toBe(false);
  });

  it('accepts HH:mm only', () => {
    for (const ok of ['00:00', '09:05', '23:59']) expect(isValidTime(ok)).toBe(true);
    for (const bad of ['24:00', '9:05', '12:60', '12:5', '12:00:00', '', 1200, undefined]) expect(isValidTime(bad)).toBe(false);
  });

  it('validates IANA time zones', () => {
    expect(isValidTimeZone('Asia/Seoul')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(9)).toBe(false);
  });

  it('parseDate throws on garbage and parses parts', () => {
    expect(parseDate('2026-11-14')).toEqual({ y: 2026, m: 11, d: 14 });
    expect(() => parseDate('2026-02-30')).toThrow();
    expect(() => parseDate('nope')).toThrow();
  });

  it('formatDate pads and round-trips parseDate', () => {
    expect(formatDate({ y: 5, m: 3, d: 9 })).toBe('0005-03-09');
    expect(formatDate(parseDate('2026-11-14'))).toBe('2026-11-14');
  });
});

describe('epoch day arithmetic', () => {
  it('has the right anchors', () => {
    expect(toEpochDay('1970-01-01')).toBe(0);
    expect(toEpochDay('1969-12-31')).toBe(-1);
    expect(toEpochDay('2000-03-01')).toBe(11017);
    expect(toEpochDay('0001-01-01')).toBe(-719162);
    expect(fromEpochDay(0)).toBe('1970-01-01');
    expect(fromEpochDay(-719162)).toBe('0001-01-01');
  });

  it('agrees with Date.UTC for every day between 1600 and 2400', () => {
    let day = Date.UTC(1600, 0, 1) / 86_400_000;
    const end = Date.UTC(2400, 11, 31) / 86_400_000;
    let mismatches = 0;
    for (; day <= end; day += 1) {
      const d = new Date(day * 86_400_000);
      const iso = d.toISOString().slice(0, 10);
      if (fromEpochDay(day) !== iso || toEpochDay(iso) !== day) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });

  it('round-trips across centuries and the 0001..9999 range', () => {
    for (let year = 1; year <= 9999; year += 37) {
      for (const md of ['01-01', '02-28', '03-01', '12-31']) {
        const date = `${String(year).padStart(4, '0')}-${md}`;
        expect(fromEpochDay(toEpochDay(date))).toBe(date);
      }
    }
    for (const leapDay of ['1600-02-29', '2000-02-29', '2400-02-29', '2096-02-29', '2104-02-29']) {
      expect(fromEpochDay(toEpochDay(leapDay))).toBe(leapDay);
    }
  });

  it('skips Feb 29 in century non-leap years', () => {
    expect(addDays('1900-02-28', 1)).toBe('1900-03-01');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29');
    expect(addDays('2000-02-28', 2)).toBe('2000-03-01');
  });
});

describe('addDays / diffDays / counting', () => {
  it('crosses month and year ends in both directions', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2024-02-29', 365)).toBe('2025-02-28');
    expect(addDays('2024-02-29', 366)).toBe('2025-03-01');
    expect(addDays('2026-11-14', 0)).toBe('2026-11-14');
    expect(addDays('2026-11-14', 10_000)).toBe('2054-04-01');
  });

  it('diffDays is b - a and antisymmetric', () => {
    expect(diffDays('2026-11-14', '2026-11-22')).toBe(8);
    expect(diffDays('2026-11-22', '2026-11-14')).toBe(-8);
    expect(diffDays('2023-12-31', '2024-03-01')).toBe(61);
    expect(diffDays('2026-05-05', '2026-05-05')).toBe(0);
  });

  it('countDays is inclusive and never negative', () => {
    expect(countDays('2026-11-22', '2026-11-25')).toBe(4);
    expect(countDays('2026-11-22', '2026-11-22')).toBe(1);
    expect(countDays('2026-11-25', '2026-11-22')).toBe(0);
    expect(countDays('2026-12-30', '2027-01-02')).toBe(4);
  });

  it('eachDate lists both ends, crosses a leap day, and is empty when reversed', () => {
    expect(eachDate('2024-02-28', '2024-03-01')).toEqual(['2024-02-28', '2024-02-29', '2024-03-01']);
    expect(eachDate('2026-12-31', '2027-01-01')).toEqual(['2026-12-31', '2027-01-01']);
    expect(eachDate('2026-01-01', '2026-01-01')).toEqual(['2026-01-01']);
    expect(eachDate('2026-01-02', '2026-01-01')).toEqual([]);
  });

  it('compare, min and max follow calendar order', () => {
    expect(compareDate('2026-01-01', '2026-01-02')).toBe(-1);
    expect(compareDate('2026-01-02', '2026-01-01')).toBe(1);
    expect(compareDate('2026-01-02', '2026-01-02')).toBe(0);
    expect(minDate('2026-01-02', '2025-12-31')).toBe('2025-12-31');
    expect(maxDate('2026-01-02', '2025-12-31')).toBe('2026-01-02');
  });

  it('isWithin and rangesOverlap are inclusive', () => {
    expect(isWithin('2026-11-22', '2026-11-22', '2026-11-25')).toBe(true);
    expect(isWithin('2026-11-25', '2026-11-22', '2026-11-25')).toBe(true);
    expect(isWithin('2026-11-26', '2026-11-22', '2026-11-25')).toBe(false);
    expect(rangesOverlap('2026-11-01', '2026-11-05', '2026-11-05', '2026-11-09')).toBe(true);
    expect(rangesOverlap('2026-11-01', '2026-11-04', '2026-11-05', '2026-11-09')).toBe(false);
    expect(rangesOverlap('2026-11-01', '2026-11-30', '2026-11-10', '2026-11-12')).toBe(true);
  });
});

describe('weekday', () => {
  it('matches known days', () => {
    expect(weekday('1970-01-01')).toBe(4); // 목
    expect(weekday('2026-11-14')).toBe(6); // 토
    expect(weekday('2000-02-29')).toBe(2); // 화
    expect(weekdayKo('2026-11-15')).toBe('일');
  });

  it('matches Date#getUTCDay for dates before 1970 too', () => {
    for (const date of ['1969-12-31', '1900-01-01', '1600-03-01', '2100-12-31', '1850-07-04']) {
      const [y, m, d] = date.split('-').map(Number) as [number, number, number];
      expect(weekday(date)).toBe(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
    }
  });
});

describe('month arithmetic', () => {
  it('clamps to the last day of the target month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(addMonths('2024-02-29', 48)).toBe('2028-02-29');
  });

  it('rolls years in both directions', () => {
    expect(addMonths('2026-11-15', 2)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-01-15', -13)).toBe('2024-12-15');
    expect(addMonths('2026-06-10', 0)).toBe('2026-06-10');
    expect(addMonths('2026-06-10', 120)).toBe('2036-06-10');
  });

  it('start/end of month', () => {
    expect(startOfMonth('2026-11-14')).toBe('2026-11-01');
    expect(endOfMonth('2026-11-14')).toBe('2026-11-30');
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
    expect(endOfMonth('2023-02-10')).toBe('2023-02-28');
    expect(endOfMonth('2026-12-01')).toBe('2026-12-31');
  });
});

describe('zonedNow', () => {
  const at = (iso: string) => new Date(iso);

  it('converts the same instant per zone, independent of device TZ', () => {
    const instant = at('2026-11-14T15:30:00Z');
    expect(zonedNow(instant, 'Asia/Seoul')).toEqual({ date: '2026-11-15', time: '00:30' });
    expect(zonedNow(instant, 'America/New_York')).toEqual({ date: '2026-11-14', time: '10:30' });
    expect(zonedNow(instant, 'Europe/Paris')).toEqual({ date: '2026-11-14', time: '16:30' });
    expect(zonedNow(instant, 'UTC')).toEqual({ date: '2026-11-14', time: '15:30' });
  });

  it('flips the date exactly at local midnight (Seoul, New York, Kathmandu, Kiritimati, Honolulu)', () => {
    expect(zonedNow(at('2026-11-14T14:59:00Z'), 'Asia/Seoul')).toEqual({ date: '2026-11-14', time: '23:59' });
    expect(zonedNow(at('2026-11-14T15:00:00Z'), 'Asia/Seoul')).toEqual({ date: '2026-11-15', time: '00:00' });
    expect(zonedNow(at('2026-11-15T04:59:00Z'), 'America/New_York')).toEqual({ date: '2026-11-14', time: '23:59' });
    expect(zonedNow(at('2026-11-15T05:00:00Z'), 'America/New_York')).toEqual({ date: '2026-11-15', time: '00:00' });
    expect(zonedNow(at('2026-01-01T18:14:00Z'), 'Asia/Kathmandu')).toEqual({ date: '2026-01-01', time: '23:59' });
    expect(zonedNow(at('2026-01-01T18:15:00Z'), 'Asia/Kathmandu')).toEqual({ date: '2026-01-02', time: '00:00' });
    expect(zonedNow(at('2026-01-01T10:00:00Z'), 'Pacific/Kiritimati')).toEqual({ date: '2026-01-02', time: '00:00' });
    expect(zonedNow(at('2026-01-01T09:59:00Z'), 'Pacific/Kiritimati')).toEqual({ date: '2026-01-01', time: '23:59' });
    expect(zonedNow(at('2026-01-01T09:59:00Z'), 'Pacific/Honolulu')).toEqual({ date: '2025-12-31', time: '23:59' });
  });

  it('never prints 24:00 at midnight', () => {
    expect(zonedNow(at('2026-06-30T22:00:00Z'), 'Europe/Paris').time).toBe('00:00');
  });

  it('handles the New York spring-forward day (2026-03-08, 02:00 does not exist)', () => {
    expect(zonedNow(at('2026-03-08T06:59:00Z'), 'America/New_York')).toEqual({ date: '2026-03-08', time: '01:59' });
    expect(zonedNow(at('2026-03-08T07:00:00Z'), 'America/New_York')).toEqual({ date: '2026-03-08', time: '03:00' });
    // 자정 직전(EST)과 직후(여전히 EST)는 날짜가 정상으로 바뀌어요
    expect(zonedNow(at('2026-03-08T04:59:00Z'), 'America/New_York')).toEqual({ date: '2026-03-07', time: '23:59' });
    expect(zonedNow(at('2026-03-08T05:00:00Z'), 'America/New_York')).toEqual({ date: '2026-03-08', time: '00:00' });
  });

  it('handles the New York fall-back day (2026-11-01, 01:00 happens twice)', () => {
    expect(zonedNow(at('2026-11-01T05:30:00Z'), 'America/New_York')).toEqual({ date: '2026-11-01', time: '01:30' });
    expect(zonedNow(at('2026-11-01T06:30:00Z'), 'America/New_York')).toEqual({ date: '2026-11-01', time: '01:30' });
    expect(zonedNow(at('2026-11-02T04:59:00Z'), 'America/New_York')).toEqual({ date: '2026-11-01', time: '23:59' });
    expect(zonedNow(at('2026-11-02T05:00:00Z'), 'America/New_York')).toEqual({ date: '2026-11-02', time: '00:00' });
  });

  it('handles Sydney (southern hemisphere) DST start on 2026-10-04', () => {
    expect(zonedNow(at('2026-10-03T15:59:00Z'), 'Australia/Sydney')).toEqual({ date: '2026-10-04', time: '01:59' });
    expect(zonedNow(at('2026-10-03T16:00:00Z'), 'Australia/Sydney')).toEqual({ date: '2026-10-04', time: '03:00' });
  });

  it('handles the Paris DST end (2026-10-25) and the Seoul day with no DST', () => {
    expect(zonedNow(at('2026-10-24T22:00:00Z'), 'Europe/Paris')).toEqual({ date: '2026-10-25', time: '00:00' });
    expect(zonedNow(at('2026-10-25T00:59:00Z'), 'Europe/Paris')).toEqual({ date: '2026-10-25', time: '02:59' });
    expect(zonedNow(at('2026-10-25T01:00:00Z'), 'Europe/Paris')).toEqual({ date: '2026-10-25', time: '02:00' });
  });

  it('handles leap day boundaries', () => {
    expect(zonedNow(at('2024-02-28T15:00:00Z'), 'Asia/Seoul').date).toBe('2024-02-29');
    expect(zonedNow(at('2024-02-29T15:00:00Z'), 'Asia/Seoul').date).toBe('2024-03-01');
    expect(zonedNow(at('2023-02-28T15:00:00Z'), 'Asia/Seoul').date).toBe('2023-03-01');
  });

  it('crosses New Year differently in different zones', () => {
    const instant = at('2026-12-31T20:00:00Z');
    expect(dateInTimeZone(instant, 'Asia/Seoul')).toBe('2027-01-01');
    expect(dateInTimeZone(instant, 'America/New_York')).toBe('2026-12-31');
    expect(dateInTimeZone(instant, 'Asia/Tokyo')).toBe('2027-01-01');
    expect(dateInTimeZone(instant, 'Pacific/Auckland')).toBe('2027-01-01');
  });

  it('falls back to UTC for an unknown zone instead of throwing', () => {
    expect(zonedNow(at('2026-11-14T15:30:00Z'), 'Not/AZone')).toEqual({ date: '2026-11-14', time: '15:30' });
  });

  it('follows the mocked system clock when callers pass new Date()', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-14T14:59:30Z'));
    expect(dateInTimeZone(new Date(), 'Asia/Seoul')).toBe('2026-11-14');
    vi.setSystemTime(new Date('2026-11-14T15:00:30Z'));
    expect(dateInTimeZone(new Date(), 'Asia/Seoul')).toBe('2026-11-15');
  });

  it('deviceTimeZone returns a valid zone', () => {
    expect(isValidTimeZone(deviceTimeZone())).toBe(true);
    expect(deviceTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});

describe('time of day', () => {
  it('converts HH:mm to minutes and back', () => {
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('23:59')).toBe(1439);
    expect(minutesToTime(570)).toBe('09:30');
    expect(() => timeToMinutes('24:00')).toThrow();
    expect(() => timeToMinutes('9:30')).toThrow();
  });

  it('clamps to the same day rather than wrapping past midnight', () => {
    expect(minutesToTime(1500)).toBe('23:59');
    expect(minutesToTime(-30)).toBe('00:00');
    expect(minutesToTime(59.6)).toBe('01:00');
    expect(addMinutes('23:30', 60)).toBe('23:59');
    expect(addMinutes('00:10', -20)).toBe('00:00');
    expect(addMinutes('09:00', 90)).toBe('10:30');
  });
});

describe('formatting', () => {
  it('formats single dates', () => {
    expect(formatMonthDay('2026-11-22')).toBe('11월 22일');
    expect(formatMonthDay('2026-01-05')).toBe('1월 5일');
    expect(formatMonthDayWeek('2026-11-22')).toBe('11월 22일 (일)');
    expect(formatFullDate('2026-11-22')).toBe('2026년 11월 22일');
  });

  it('formatRange: single day, same month, cross month, cross year', () => {
    expect(formatRange('2026-11-22', '2026-11-22')).toBe('11월 22일');
    expect(formatRange('2026-11-22', '2026-11-25')).toBe('11월 22 – 25일');
    expect(formatRange('2026-11-29', '2026-12-02')).toBe('11월 29일 – 12월 2일');
    expect(formatRange('2026-12-30', '2027-01-02')).toBe('2026년 12월 30일 – 2027년 1월 2일');
    expect(formatRange('2027-01-01', '2027-01-01')).toBe('1월 1일');
  });

  it('formatRangeWithYear: 올해가 아니면 연도를 붙이고, 해를 넘기는 기간은 두 번 붙이지 않아요', () => {
    expect(formatRangeWithYear('2025-01-14', '2025-01-17', '2026-12-30')).toBe('2025년 1월 14 – 17일');
    expect(formatRangeWithYear('2026-01-14', '2026-01-17', '2026-12-30')).toBe('1월 14 – 17일');
    expect(formatRangeWithYear('2024-12-30', '2025-01-02', '2026-12-30')).toBe('2024년 12월 30일 – 2025년 1월 2일');
    expect(formatRangeWithYear('2026-12-30', '2027-01-02', '2026-12-30')).toBe('2026년 12월 30일 – 2027년 1월 2일');
  });

  it('formatRangeShort', () => {
    expect(formatRangeShort('2026-11-22', '2026-11-22')).toBe('11.22');
    expect(formatRangeShort('2026-11-22', '2026-11-25')).toBe('11.22 – 25');
    expect(formatRangeShort('2026-11-29', '2026-12-02')).toBe('11.29 – 12.2');
  });

  it('formatNights', () => {
    expect(formatNights('2026-11-22', '2026-11-22')).toBe('당일');
    expect(formatNights('2026-11-22', '2026-11-23')).toBe('1박 2일');
    expect(formatNights('2026-11-22', '2026-11-25')).toBe('3박 4일');
    expect(formatNights('2026-11-25', '2026-11-22')).toBe('당일');
  });

  it('formatDday', () => {
    expect(formatDday('2026-11-14', '2026-11-14')).toBe('D-DAY');
    expect(formatDday('2026-11-14', '2026-11-15')).toBe('D-1');
    expect(formatDday('2026-11-14', '2027-01-01')).toBe('D-48');
    expect(formatDday('2026-11-15', '2026-11-14')).toBeNull();
  });

  it('formatTimeKo handles midnight and noon', () => {
    expect(formatTimeKo('00:00')).toBe('오전 12:00');
    expect(formatTimeKo('00:05')).toBe('오전 12:05');
    expect(formatTimeKo('09:30')).toBe('오전 9:30');
    expect(formatTimeKo('11:59')).toBe('오전 11:59');
    expect(formatTimeKo('12:00')).toBe('오후 12:00');
    expect(formatTimeKo('13:05')).toBe('오후 1:05');
    expect(formatTimeKo('23:59')).toBe('오후 11:59');
  });

  it('formatDuration', () => {
    expect(formatDuration(0)).toBe('0분');
    expect(formatDuration(45)).toBe('45분');
    expect(formatDuration(60)).toBe('1시간');
    expect(formatDuration(80)).toBe('1시간 20분');
    expect(formatDuration(125)).toBe('2시간 5분');
    expect(formatDuration(-10)).toBe('0분');
    expect(formatDuration(59.6)).toBe('1시간');
  });
});

describe('시차 (여행자 시간 ↔ 여행지 시간)', () => {
  const winter = new Date('2026-12-14T12:00:00Z');
  const summer = new Date('2026-07-14T12:00:00Z');
  it('UTC 차이(분)', () => {
    expect(zoneOffsetMinutes(winter, 'Asia/Seoul')).toBe(540);
    expect(zoneOffsetMinutes(winter, 'Asia/Kolkata')).toBe(330);
    expect(zoneOffsetMinutes(winter, 'America/New_York')).toBe(-300);
  });
  it('말로: 느려요·빨라요·분 단위·시차 없음, 서머타임은 그 날짜 기준', () => {
    expect(timeDifferenceText('Asia/Seoul', 'Asia/Manila', winter)).toBe('한국보다 1시간 느려요');
    expect(timeDifferenceText('Asia/Seoul', 'Asia/Tokyo', winter)).toBe('한국과 시차 없어요');
    expect(timeDifferenceText('Asia/Seoul', 'Asia/Kolkata', winter)).toBe('한국보다 3시간 30분 느려요');
    expect(timeDifferenceText('Asia/Seoul', 'Europe/Paris', winter)).toBe('한국보다 8시간 느려요');
    expect(timeDifferenceText('Asia/Seoul', 'Europe/Paris', summer)).toBe('한국보다 7시간 느려요');
    expect(timeDifferenceText('Asia/Seoul', 'Pacific/Auckland', winter)).toBe('한국보다 4시간 빨라요');
    expect(timeDifferenceText('Etc/GMT-3', 'Asia/Seoul', winter)).toBe('내 시간보다 6시간 빨라요');
  });
});