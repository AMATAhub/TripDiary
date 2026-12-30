/**
 * 날짜·시각 순수 함수.
 *
 * 원칙 (PRD 도메인 규칙):
 * - 날짜는 여행지 현지 기준 `YYYY-MM-DD` 문자열(LocalDate)로만 다뤄요.
 * - 시각은 `HH:mm` 문자열(LocalTime) + 여행의 IANA 시간대.
 * - 저장된 날짜를 타임스탬프로 바꿔 계산하지 않아요. 달력 산술은 전부 정수 연산이에요.
 * - "지금"을 현지 날짜로 바꾸는 한 곳(`dateInTimeZone`)만 Intl 시간대 변환을 써요.
 */

export type LocalDate = string; // YYYY-MM-DD
export type LocalTime = string; // HH:mm

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface Ymd {
  y: number;
  m: number; // 1-12
  d: number; // 1-31
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

export function isValidDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function isValidTime(value: unknown): value is LocalTime {
  return typeof value === 'string' && TIME_RE.test(value);
}

export function parseDate(date: LocalDate): Ymd {
  const match = DATE_RE.exec(date);
  if (!match || !isValidDate(date)) throw new Error(`잘못된 날짜예요: ${String(date)}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatDate({ y, m, d }: Ymd): LocalDate {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
}

/** 그레고리력 날짜 → 1970-01-01 기준 일수 (시간대와 무관한 정수 연산) */
export function toEpochDay(date: LocalDate): number {
  const { y, m, d } = parseDate(date);
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromEpochDay(epochDay: number): LocalDate {
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return formatDate({ y, m, d });
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromEpochDay(toEpochDay(date) + days);
}

/** b - a (일) */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return toEpochDay(b) - toEpochDay(a);
}

export function compareDate(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minDate(a: LocalDate, b: LocalDate): LocalDate {
  return a <= b ? a : b;
}

export function maxDate(a: LocalDate, b: LocalDate): LocalDate {
  return a >= b ? a : b;
}

/** 0 = 일요일 … 6 = 토요일 */
export function weekday(date: LocalDate): number {
  return (((toEpochDay(date) + 4) % 7) + 7) % 7;
}

/** 월을 더해요. 말일을 넘으면 그 달 말일로 맞춰요 (1/31 + 1개월 = 2/28 또는 2/29). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const { y, m, d } = parseDate(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return formatDate({ y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) });
}

export function startOfMonth(date: LocalDate): LocalDate {
  const { y, m } = parseDate(date);
  return formatDate({ y, m, d: 1 });
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { y, m } = parseDate(date);
  return formatDate({ y, m, d: daysInMonth(y, m) });
}

/** 시작일~종료일 (양 끝 포함) 날짜 목록. 종료일이 앞서면 빈 배열. */
export function eachDate(start: LocalDate, end: LocalDate): LocalDate[] {
  const from = toEpochDay(start);
  const to = toEpochDay(end);
  const out: LocalDate[] = [];
  for (let day = from; day <= to; day += 1) out.push(fromEpochDay(day));
  return out;
}

/** 양 끝 포함 일수. 2박 3일 → 3 */
export function countDays(start: LocalDate, end: LocalDate): number {
  return Math.max(0, diffDays(start, end) + 1);
}

export function isWithin(date: LocalDate, start: LocalDate, end: LocalDate): boolean {
  return date >= start && date <= end;
}

export function rangesOverlap(aStart: LocalDate, aEnd: LocalDate, bStart: LocalDate, bEnd: LocalDate): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

// ───────────────────────── 시간대 ─────────────────────────

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== 'string' || timeZone.length === 0) return false;
  // 이미 포매터를 만든 시간대는 유효해요. 매번 Intl 객체를 새로 만들지 않아요(첫 화면에서 수백 번 불려요).
  if (formatterCache.has(timeZone)) return true;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export interface ZonedNow {
  date: LocalDate;
  time: LocalTime;
}

/**
 * 어떤 순간(instant)이 주어진 시간대에서 며칠 몇 시인지.
 * 기기 시간대와 무관해요. "오늘이 여행 며칠째인지"를 정할 때만 써요.
 */
export function zonedNow(instant: Date, timeZone: string): ZonedNow {
  const parts = zoneFormatter(isValidTimeZone(timeZone) ? timeZone : 'UTC').formatToParts(instant);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    time: `${pick('hour')}:${pick('minute')}`,
  };
}

export function dateInTimeZone(instant: Date, timeZone: string): LocalDate {
  return zonedNow(instant, timeZone).date;
}

/** 그 순간 시간대의 UTC 차이(분). 예: Asia/Seoul +540, Asia/Manila +480 (서머타임도 그 순간 기준) */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const { date, time } = zonedNow(instant, timeZone);
  const wall = Date.parse(`${date}T${time}:00Z`);
  const exact = Math.floor(instant.getTime() / 60_000) * 60_000;
  return Math.round((wall - exact) / 60_000);
}

/** 자주 쓰는 출발지 시간대의 나라 이름 (모르면 "내 시간") */
const HOME_ZONE_NAME: Record<string, string> = {
  'Asia/Seoul': '한국', 'Asia/Tokyo': '일본', 'Asia/Shanghai': '중국', 'Asia/Taipei': '대만', 'Asia/Hong_Kong': '홍콩', 'Asia/Singapore': '싱가포르',
  'Asia/Bangkok': '태국', 'Asia/Ho_Chi_Minh': '베트남', 'Asia/Manila': '필리핀', 'America/New_York': '미국 동부', 'America/Los_Angeles': '미국 서부', 'Europe/London': '영국', 'Europe/Paris': '프랑스', 'Europe/Berlin': '독일', 'Australia/Sydney': '호주 동부',
};

/**
 * 여행자 시간(home)과 여행지 시간의 차이를 말로: "한국보다 1시간 느려요", "한국과 시차 없어요", "내 시간보다 7시간 30분 빨라요".
 * at(보통 여행 첫날)의 서머타임을 따라요.
 */
export function timeDifferenceText(home: string, destination: string, at: Date): string {
  const name = HOME_ZONE_NAME[home] ?? '내 시간';
  const diff = zoneOffsetMinutes(at, destination) - zoneOffsetMinutes(at, home);
  if (diff === 0) return `${name}과 시차 없어요`;
  const hours = Math.floor(Math.abs(diff) / 60);
  const minutes = Math.abs(diff) % 60;
  const amount = [hours ? `${hours}시간` : '', minutes ? `${minutes}분` : ''].filter(Boolean).join(' ');
  return `${name}보다 ${amount} ${diff > 0 ? '빨라요' : '느려요'}`;
}

let deviceZoneInTask: string | null = null;

export function deviceTimeZone(): string {
  // Intl 객체를 만드는 게 비싸서(첫 화면 렌더에서 수백 번) 지금 작업(task) 안에서만 값을 재사용해요.
  // 마이크로태스크에서 비우니 기기 시간대가 바뀌면 다음 작업부터 바로 반영돼요.
  if (deviceZoneInTask) return deviceZoneInTask;
  let zone: string;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    zone = 'UTC';
  }
  deviceZoneInTask = zone;
  queueMicrotask(() => {
    deviceZoneInTask = null;
  });
  return zone;
}

// ───────────────────────── 시각 ─────────────────────────

export function timeToMinutes(time: LocalTime): number {
  const match = TIME_RE.exec(time);
  if (!match) throw new Error(`잘못된 시각이에요: ${String(time)}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** 0~1439 범위로 자르고 HH:mm으로. 자정을 넘기면 23:59에서 멈춰요 (하루 일정은 날짜를 넘기지 않아요). */
export function minutesToTime(minutes: number): LocalTime {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function addMinutes(time: LocalTime, minutes: number): LocalTime {
  return minutesToTime(timeToMinutes(time) + minutes);
}

// ───────────────────────── 표시 ─────────────────────────

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

export function weekdayKo(date: LocalDate): string {
  return WEEKDAYS_KO[weekday(date)] ?? '';
}

/** "11월 22일" */
export function formatMonthDay(date: LocalDate): string {
  const { m, d } = parseDate(date);
  return `${m}월 ${d}일`;
}

/** "11월 22일 (토)" */
export function formatMonthDayWeek(date: LocalDate): string {
  return `${formatMonthDay(date)} (${weekdayKo(date)})`;
}

/** "2026년 11월 22일" */
export function formatFullDate(date: LocalDate): string {
  const { y, m, d } = parseDate(date);
  return `${y}년 ${m}월 ${d}일`;
}

/**
 * 기간 표시. 같은 달 "11월 22 – 25일", 다른 달 "11월 29일 – 12월 2일",
 * 해가 다르면 "2026년 12월 30일 – 2027년 1월 2일", 하루면 "11월 22일".
 */
export function formatRange(start: LocalDate, end: LocalDate): string {
  const a = parseDate(start);
  const b = parseDate(end);
  if (start === end) return formatMonthDay(start);
  if (a.y !== b.y) return `${formatFullDate(start)} – ${formatFullDate(end)}`;
  if (a.m !== b.m) return `${formatMonthDay(start)} – ${formatMonthDay(end)}`;
  return `${a.m}월 ${a.d} – ${b.d}일`;
}

/** 기간 표시에 연도: 올해가 아니면 "2025년 1월 14 – 17일" (해를 넘기는 기간은 formatRange가 이미 연도를 써요) */
export function formatRangeWithYear(start: LocalDate, end: LocalDate, today: LocalDate): string {
  const range = formatRange(start, end);
  const { y } = parseDate(start);
  return y === parseDate(today).y || y !== parseDate(end).y ? range : `${y}년 ${range}`;
}

/** "22 – 25 11월"처럼 칩에 쓰는 짧은 표기: "11.22 – 11.25" */
export function formatRangeShort(start: LocalDate, end: LocalDate): string {
  const a = parseDate(start);
  const b = parseDate(end);
  const left = `${a.m}.${a.d}`;
  if (start === end) return left;
  return a.m === b.m ? `${left} – ${b.d}` : `${left} – ${b.m}.${b.d}`;
}

/** "3박 4일", 당일이면 "당일" */
export function formatNights(start: LocalDate, end: LocalDate): string {
  const days = countDays(start, end);
  if (days <= 1) return '당일';
  return `${days - 1}박 ${days}일`;
}

/** D-day 문구. 오늘이 시작일이면 "D-DAY", 지났으면 null. */
export function formatDday(today: LocalDate, start: LocalDate): string | null {
  const diff = diffDays(today, start);
  if (diff < 0) return null;
  return diff === 0 ? 'D-DAY' : `D-${diff}`;
}

/** "오전 9:30" */
export function formatTimeKo(time: LocalTime): string {
  const minutes = timeToMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const period = h < 12 ? '오전' : '오후';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${hour12}:${pad2(m)}`;
}

/** 분 → "1시간 20분" */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

/** 일차 표기 (전 화면 공통): 전체 "1일 차", 칩처럼 좁은 곳은 "1일" */
export function formatDayNumber(day: number, compact = false): string {
  return compact ? `${day}일` : `${day}일 차`;
}
