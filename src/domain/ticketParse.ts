/**
 * 항공권·예약 확인 캡처를 기기 안에서 글자 인식(OCR)한 결과에서 편명·공항·날짜·현지 시각을 찾아요 (AC-FLTOCR).
 * 순수 함수예요: 글자만 받고, 사진은 다루지 않아요(판독은 src/platform/ocr.ts).
 *
 * 읽는 방법
 * - 편명(예: 7C2157, KE 703, 두 줄로 꺾인 "KE / 703")마다 다음 편명 앞까지를 그 편의 몫으로 봐요.
 * - 그 안에서 공항 코드(괄호 안 코드를 먼저, 없으면 대문자 세 글자) 앞의 둘 = 출발·도착,
 *   시각 앞의 둘 = 출발·도착, 날짜 앞의 둘 = 출발·도착 날짜예요.
 * - 날짜가 하나뿐이고 도착 시각이 더 이르거나 "+1"이 있으면 도착은 다음 날이에요.
 * - 연도가 없으면 여행 날짜(near)에 가장 가까운 해로 정해요.
 * - 날짜·시각·공항이 하나도 없는 편명 후보(예약번호 조각 등)는 버려요. 편이 셋 이상이면(경유) 채우지 않아요.
 */
import type { LocalDate } from './date';

export interface TicketLeg {
  number: string;
  /** 공항 코드(IATA 3글자). 못 읽으면 '' */
  from: string;
  to: string;
  depDate: string;
  depTime: string;
  arrDate: string;
  arrTime: string;
}

export interface TicketParse {
  legs: TicketLeg[];
  /** 편이 셋 이상(경유)이라 채우지 않았어요 */
  tooMany: boolean;
}

/** 공항 코드처럼 보이지만 공항이 아닌 세 글자 (통화·승객 구분·달·요일·흔한 낱말) */
const NOT_AIRPORT = new Set(
  (
    'KRW USD JPY EUR CNY PHP THB VND TWD HKD SGD MYR IDR AUD GBP CAD ' +
    'ADT CHD INF MRS MSS PNR ETK TKT FLT REF SEQ BAG PCS KGS ECO ' +
    'KST UTC GMT JST ICT PST EST CET ' +
    'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC MON TUE WED THU FRI SAT SUN ' +
    'THE AND FOR NON YES VIA DEP ARR TAX FEE TOT NET VAT OUT'
  ).split(' '),
);

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH = MONTHS.join('|');

/** 편명: 항공사 두 글자(글자 하나 이상) + 숫자 1–4자리. 앞뒤에 글자·숫자가 붙어 있으면(예약번호 조각) 아니에요. */
const FLIGHT = /(?<![A-Za-z0-9])([A-Z][A-Z0-9]|[0-9][A-Z]) ?(\d{1,4})(?![A-Za-z0-9])/g;

const pad = (value: number) => String(value).padStart(2, '0');
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

function addDay(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** 연도가 없는 날짜: 여행 날짜에 가장 가까운 해 */
function nearestYear(month: number, day: number, near: string): number {
  const base = Number(near.slice(0, 4));
  const target = Date.parse(`${near}T00:00:00Z`);
  let best = base;
  let bestGap = Infinity;
  for (const year of [base - 1, base, base + 1]) {
    const gap = Math.abs(Date.parse(`${iso(year, month, day)}T00:00:00Z`) - target);
    if (gap < bestGap) {
      best = year;
      bestGap = gap;
    }
  }
  return best;
}

interface Found {
  at: number;
  end: number;
  value: string;
}

function findDates(text: string, near: string): Found[] {
  const out: Found[] = [];
  const push = (at: number, length: number, year: number | null, month: number, day: number) => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return;
    const end = at + length;
    if (out.some((found) => at < found.end && end > found.at)) return;
    out.push({ at, end, value: iso(year ?? nearestYear(month, day, near), month, day) });
  };
  const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toUpperCase()) + 1;
  // 2026.12.14 · 2026-12-14 · 2026/12/14 · 2026년 12월 14일
  for (const match of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)/g)) push(match.index, match[0].length, Number(match[1]), Number(match[2]), Number(match[3]));
  // 12월 14일
  for (const match of text.matchAll(/(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) push(match.index, match[0].length, null, Number(match[1]), Number(match[2]));
  // 14DEC · 14 Dec · 14DEC26 · 14 Dec 2026
  for (const match of text.matchAll(new RegExp(`(?<![A-Za-z0-9])(\\d{1,2})\\s?(${MONTH})[A-Za-z]*\\.?(?:(\\d{2})(?![\\d:])|\\s(20\\d{2})(?![\\d:]))?`, 'gi'))) {
    const year = match[3] ? 2000 + Number(match[3]) : match[4] ? Number(match[4]) : null;
    push(match.index, match[0].length, year, monthOf(match[2] ?? ''), Number(match[1]));
  }
  // Dec 14, 2026 · Dec 14
  for (const match of text.matchAll(new RegExp(`(?<![A-Za-z])(${MONTH})[A-Za-z]*\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s(20\\d{2}))?`, 'gi'))) {
    push(match.index, match[0].length, match[3] ? Number(match[3]) : null, monthOf(match[1] ?? ''), Number(match[2]));
  }
  // 12.14(월) · 12/14 (화)
  for (const match of text.matchAll(/(?<![\d.\-/])(\d{1,2})[./](\d{1,2})\s?\(/g)) push(match.index, match[0].length, null, Number(match[1]), Number(match[2]));
  return out.sort((a, b) => a.at - b.at);
}

function findTimes(text: string): Found[] {
  const out: Found[] = [];
  for (const match of text.matchAll(/(오전|오후|AM|PM)?\s?(?<![\d.])(\d{1,2})\s?:\s?(\d{2})(?!\d)(?:\s?(AM|PM|am|pm)(?![A-Za-z]))?/g)) {
    let hour = Number(match[2]);
    const minute = Number(match[3]);
    const half = (match[1] ?? match[4] ?? '').toUpperCase();
    if (hour > 23 || minute > 59) continue;
    if ((half === '오후' || half === 'PM') && hour < 12) hour += 12;
    if ((half === '오전' || half === 'AM') && hour === 12) hour = 0;
    out.push({ at: match.index, end: match.index + match[0].length, value: `${pad(hour)}:${pad(minute)}` });
  }
  return out;
}

function findAirports(text: string): string[] {
  const inParens = [...text.matchAll(/\(\s?([A-Z]{3})\s?\)/g)].map((match) => match[1] ?? '').filter((code) => !NOT_AIRPORT.has(code));
  const codes = inParens.length >= 2 ? inParens : [...text.matchAll(/(?<![A-Za-z0-9])([A-Z]{3})(?![A-Za-z0-9])/g)].map((match) => match[1] ?? '').filter((code) => !NOT_AIRPORT.has(code));
  // 같은 공항이 연달아 두 번(예: "PUS 부산 PUS") 나오면 한 번으로
  return codes.filter((code, index) => code !== codes[index - 1]);
}

/** "KE       Seoul …" 다음 줄이 "703 …"처럼 편명이 두 줄로 꺾였으면 이어 붙여요 */
function joinSplitFlights(text: string): string {
  // 판독 결과는 줄 사이에 빈 줄을 넣기도 해요: 빈 줄은 빼고 이어 붙여요
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  for (let index = 0; index < lines.length - 1; index += 1) {
    const head = /^\s*([A-Z][A-Z0-9]|[0-9][A-Z])\s{2,}(.*)$/.exec(lines[index] ?? '');
    const tail = /^\s*(\d{1,4})(?![\dA-Za-z])(.*)$/.exec(lines[index + 1] ?? '');
    if (!head || !tail) continue;
    lines[index] = `${head[1]}${tail[1]} ${head[2]}`;
    lines[index + 1] = tail[2] ?? '';
  }
  return lines.join('\n');
}

function legFrom(number: string, chunk: string, near: string): TicketLeg | null {
  const dates = findDates(chunk, near).map((found) => found.value);
  const times = findTimes(chunk).map((found) => found.value);
  const airports = findAirports(chunk);
  if (dates.length === 0 && times.length === 0 && airports.length === 0) return null;
  const depDate = dates[0] ?? '';
  const depTime = times[0] ?? '';
  const arrTime = times[1] ?? '';
  let arrDate = dates[1] ?? (arrTime && depDate ? depDate : '');
  const plusOne = /\+\s?1(?!\d)/.test(chunk);
  if (arrDate && arrDate === depDate && arrTime && depTime && (arrTime < depTime || plusOne)) arrDate = addDay(arrDate);
  return { number, from: airports[0] ?? '', to: airports[1] ?? '', depDate, depTime, arrDate, arrTime };
}

const filled = (leg: TicketLeg) => Object.values(leg).filter(Boolean).length;

export function parseTicketText(raw: string, context: { near: LocalDate }): TicketParse {
  const text = joinSplitFlights(raw.replace(/：/g, ':').replace(/\r/g, ''));
  const marks = [...text.matchAll(FLIGHT)].map((match) => ({ at: match.index, end: match.index + match[0].length, number: `${match[1]}${match[2]}` }));
  const byNumber = new Map<string, TicketLeg>();
  marks.forEach((mark, index) => {
    const leg = legFrom(mark.number, text.slice(mark.end, marks[index + 1]?.at ?? text.length), context.near);
    if (!leg) return;
    // 같은 편명이 여러 번 나오면 더 많이 읽힌 쪽을 써요
    const seen = byNumber.get(mark.number);
    if (!seen || filled(leg) > filled(seen)) byNumber.set(mark.number, leg);
  });
  const legs = [...byNumber.values()];
  if (legs.length > 2) return { legs: [], tooMany: true };
  // 출발이 빠른 편이 가는 편이에요 (날짜·시각을 모르면 화면 순서 그대로)
  legs.sort((a, b) => (a.depDate && b.depDate ? `${a.depDate} ${a.depTime}`.localeCompare(`${b.depDate} ${b.depTime}`) : 0));
  return { legs, tooMany: false };
}

/** 자주 가는 공항은 한국어 도시 이름을 붙여요. 모르는 공항은 코드만 */
const AIRPORT_KO: Record<string, string> = {
  ICN: '인천', GMP: '김포', PUS: '부산', CJU: '제주', TAE: '대구', CJJ: '청주', KWJ: '광주', MWX: '무안', RSU: '여수', USN: '울산', YNY: '양양',
  NRT: '도쿄 나리타', HND: '도쿄 하네다', KIX: '오사카 간사이', ITM: '오사카 이타미', FUK: '후쿠오카', CTS: '삿포로', OKA: '오키나와', NGO: '나고야', KMJ: '구마모토', KOJ: '가고시마',
  TPE: '타이베이', TSA: '타이베이 쑹산', KHH: '가오슝', HKG: '홍콩', MFM: '마카오', PVG: '상하이 푸둥', SHA: '상하이 훙차오', PEK: '베이징', PKX: '베이징 다싱', TAO: '칭다오',
  BKK: '방콕', DMK: '방콕 돈므앙', HKT: '푸껫', CNX: '치앙마이', SGN: '호찌민', HAN: '하노이', DAD: '다낭', CXR: '나트랑', PQC: '푸꾸옥',
  MNL: '마닐라', CEB: '세부', TAG: '보홀', KLO: '칼리보', MPH: '보라카이', CRK: '클라크',
  SIN: '싱가포르', KUL: '쿠알라룸푸르', BKI: '코타키나발루', DPS: '발리', CGK: '자카르타', ULN: '울란바토르', VVO: '블라디보스토크',
  GUM: '괌', SPN: '사이판', HNL: '호놀룰루', LAX: '로스앤젤레스', SFO: '샌프란시스코', JFK: '뉴욕', SEA: '시애틀', YVR: '밴쿠버',
  CDG: '파리', LHR: '런던', FCO: '로마', BCN: '바르셀로나', FRA: '프랑크푸르트', MUC: '뮌헨', AMS: '암스테르담', IST: '이스탄불', DXB: '두바이',
  SYD: '시드니', MEL: '멜버른', BNE: '브리즈번', AKL: '오클랜드',
};

export function airportLabel(code: string): string {
  if (!code) return '';
  const name = AIRPORT_KO[code];
  return name ? `${name} (${code})` : code;
}
