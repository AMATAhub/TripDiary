/**
 * 날짜 중심 계획 (순수 함수).
 * - 여행 뼈대: 항공편(출발·도착)과 숙소 체크인·체크아웃을 "고정 일정"으로 넣어요. 장소·일정 모양은 그대로예요
 *   (항공편은 providerId `flight:…`, 체크인·체크아웃은 숙소 장소의 고정 일정).
 * - 빈 시간: 보통 활동 시간(08~22시, 여행마다 고정하지 않아요)에서 일정이 없는 구간. 도착 비행편이 있는 날은 도착 + 1시간 뒤부터
 *   (자정 넘어 새벽에 도착하면 쉬고 10시부터), 출발 비행편이 있는 날은 출발 2시간 30분 전까지만 써요.
 * - 추천: 장소가 운영하는 시간(openTime~closeTime, 없으면 "좋은 시간" 문구에서 짐작)과 빈 시간이 머무는 시간만큼 겹칠 때만.
 *   예: 나팔링 스노클링(06:30~10:00)은 오전 빈 시간에만 나와요.
 */
import { addDays } from './date';
import { newId, type Place, type ScheduleItem, type Trip } from './types';

export const FLIGHT_PREFIX = 'flight:';
const ARRIVAL_BUFFER_MIN = 60;
const DEPARTURE_BUFFER_MIN = 150;
const MIN_GAP_MIN = 45;

const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const toTime = (minutes: number) => {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
};

export function isFlightPlace(place: Pick<Place, 'providerId'> | undefined): boolean {
  return !!place?.providerId?.startsWith(FLIGHT_PREFIX);
}

export interface FlightInput {
  /** 편명 (예: 7C2307) */
  number: string;
  from: string;
  to: string;
  depDate: string;
  depTime: string;
  arrDate: string;
  arrTime: string;
}

/** 편명을 모를 때 메모·providerId에 넣는 자리표시 (화면에서는 빈 편명으로 다뤄요) */
const NO_NUMBER = '-';

/** 항공편 → 장소 1개 + 고정 일정(같은 날 도착이면 1개, 날을 넘기면 출발일·도착일 2개). 편명은 몰라도 돼요(직접 적은 시각만으로). */
export function flightEntries(input: FlightInput, stamp: string): { place: Place; items: ScheduleItem[] } {
  const number = input.number.trim().toUpperCase().replace(/\s+/g, '');
  const route = [input.from.trim(), input.to.trim()].filter(Boolean).join(' → ');
  const place: Place = {
    id: newId('pl'),
    name: `✈ ${[number, route].filter(Boolean).join(' ') || '항공편'}`.slice(0, 80),
    city: input.to.trim().slice(0, 40) || '항공',
    category: '기타',
    stayMinutes: 60,
    priority: 1,
    hoursVerified: true,
    note: `항공편 ${number || NO_NUMBER} · 출발 ${input.depDate} ${input.depTime} · 도착 ${input.arrDate} ${input.arrTime}`.slice(0, 1000),
    providerId: `${FLIGHT_PREFIX}${number || NO_NUMBER}:${input.depDate}${number ? '' : `:${input.depTime}`}`,
    source: 'manual',
    updatedAt: stamp,
  };
  const item = (date: string, start: string, end: string): ScheduleItem => ({ id: newId('sc'), placeId: place.id, date, start, end: end > start ? end : toTime(toMin(start) + 30), fixed: true, travelMinutes: 0, travelSource: 'estimated', timeSource: 'user', updatedAt: stamp });
  const items = input.arrDate === input.depDate ? [item(input.depDate, input.depTime, input.arrTime)] : [item(input.depDate, input.depTime, '23:59'), item(input.arrDate, '00:00', input.arrTime)];
  return { place, items };
}

/** 넣어 둔 항공편 장소 → 입력값(왕복 항공편 대화상자에 다시 채울 때). 항공편이 아니거나 메모 모양이 다르면 null */
export function flightInputOf(place: Pick<Place, 'name' | 'note' | 'providerId'>): FlightInput | null {
  if (!isFlightPlace(place)) return null;
  const match = /항공편 (\S+) · 출발 (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · 도착 (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(place.note ?? '');
  if (!match) return null;
  const [, rawNumber = '', depDate = '', depTime = '', arrDate = '', arrTime = ''] = match;
  const number = rawNumber === NO_NUMBER ? '' : rawNumber;
  // 이름은 "✈ 편명 출발 → 도착" (편명을 모르면 "✈ 출발 → 도착")
  const route = place.name.replace(/^✈\s*/, '').slice(number ? number.length : 0).trim();
  const [from = '', to = ''] = route.split(' → ');
  return { number, from, to, depDate, depTime, arrDate, arrTime };
}

/**
 * 항공편을 가는 편·오는 편으로 나눠요. 출발 순서로 첫 편이 가는 편, (둘 이상이면) 마지막 편이 오는 편이고 사이는 그 밖이에요.
 * 한 편만 있으면 마지막 날 출발(여러 날 여행)일 때만 오는 편으로 봐요.
 */
export function flightLegs<P extends Pick<Place, 'name' | 'note' | 'providerId'>>(places: readonly P[], trip: { startDate: string; endDate: string }): { out?: P; back?: P; others: P[] } {
  const flights = places
    .filter((place) => isFlightPlace(place))
    .map((place) => {
      const input = flightInputOf(place);
      return { place, key: input ? input.depDate + input.depTime : '' };
    })
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((entry) => entry.place);
  if (flights.length === 0) return { others: [] };
  if (flights.length === 1) {
    const only = flights[0] as P;
    const dep = flightInputOf(only)?.depDate ?? '';
    return trip.endDate !== trip.startDate && dep >= trip.endDate ? { back: only, others: [] } : { out: only, others: [] };
  }
  return { out: flights[0], back: flights.at(-1), others: flights.slice(1, -1) };
}

/** 숙소 머무는 날짜·시각: 체크인 날짜·시각, 체크아웃 날짜·시각 (여행 중 숙소를 여러 곳 쓸 수 있어요) */
export interface StayDates {
  inDate: string;
  checkIn: string;
  outDate: string;
  checkOut: string;
}

/**
 * 숙소 체크인·체크아웃 고정 일정 (고른 체크인 날·체크아웃 날에 넣어요). 데이터 모양은 그대로예요(숙소 장소의 고정 일정 두 개).
 */
export function stayEntries(placeId: string, stay: StayDates, stamp: string): ScheduleItem[] {
  const item = (date: string, start: string): ScheduleItem => ({ id: newId('sc'), placeId, date, start, end: toTime(Math.min(toMin(start) + 30, 23 * 60 + 59)), fixed: true, travelMinutes: 0, travelSource: 'estimated', timeSource: 'user', updatedAt: stamp });
  const items = [item(stay.inDate, stay.checkIn)];
  if (stay.outDate > stay.inDate || (stay.outDate === stay.inDate && stay.checkOut > stay.checkIn)) items.push(item(stay.outDate, stay.checkOut));
  return items;
}

/** 숙소의 지금 체크인·체크아웃 (고정 일정에서 읽어요: 가장 이른 것이 체크인, 가장 늦은 것이 체크아웃). 없으면 null. */
export function stayDatesOf(trip: Trip, placeId: string): StayDates | null {
  const items = trip.schedule.filter((item) => item.placeId === placeId && item.fixed).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const first = items[0];
  if (!first) return null;
  const last = items.length > 1 ? items[items.length - 1]! : undefined;
  return { inDate: first.date, checkIn: first.start, outDate: last?.date ?? first.date, checkOut: last?.start ?? first.start };
}

/** 숙소 일정이 체크인인지 체크아웃인지 (가장 이른 고정 일정 = 체크인, 가장 늦은 = 체크아웃). 숙소 일정이 아니면 null. */
export function stayRoleOf(trip: Trip, item: Pick<ScheduleItem, 'placeId' | 'date' | 'start'>): '체크인' | '체크아웃' | null {
  if (trip.places.find((place) => place.id === item.placeId)?.category !== '숙소') return null;
  const dates = stayDatesOf(trip, item.placeId);
  if (!dates) return null;
  if (item.date === dates.inDate && item.start === dates.checkIn) return '체크인';
  if (item.date === dates.outDate && item.start === dates.checkOut) return '체크아웃';
  return null;
}

/** 일정 이름: 숙소면 "선사이드 호텔 체크아웃"처럼 체크인·체크아웃을 붙여요 */
export function itemDisplayName(trip: Trip, item: Pick<ScheduleItem, 'placeId' | 'date' | 'start'>, fallback = '일정'): string {
  const name = trip.places.find((place) => place.id === item.placeId)?.name ?? fallback;
  const role = stayRoleOf(trip, item);
  return role ? `${name} ${role}` : name;
}

/** 그날 머무는 숙소 구간 (분): 체크인 날은 체크인부터, 체크아웃 날은 체크아웃까지, 사이 날은 하루 종일 */
export interface StaySpan {
  placeId: string;
  name: string;
  from: number;
  to: number;
  /** 'in' 체크인 날 · 'out' 체크아웃 날 · 'both' 같은 날 · 'stay' 사이 날 */
  part: 'in' | 'out' | 'both' | 'stay';
  dates: StayDates;
}

export function staySpans(trip: Trip, date: string): StaySpan[] {
  const spans: StaySpan[] = [];
  for (const place of trip.places) {
    if (place.category !== '숙소') continue;
    const dates = stayDatesOf(trip, place.id);
    if (!dates || date < dates.inDate || date > dates.outDate) continue;
    const isIn = date === dates.inDate;
    const isOut = date === dates.outDate && dates.outDate !== dates.inDate;
    const from = isIn ? toMin(dates.checkIn) : 0;
    const to = isOut ? toMin(dates.checkOut) : dates.outDate === dates.inDate ? toMin(dates.checkOut) : 24 * 60;
    if (to <= from) continue;
    spans.push({ placeId: place.id, name: place.name, from, to, part: dates.outDate === dates.inDate ? 'both' : isIn ? 'in' : isOut ? 'out' : 'stay', dates });
  }
  return spans.sort((a, b) => a.from - b.from);
}

/** 새 숙소의 기본 날짜: 다른 숙소의 가장 늦은 체크아웃 날(없으면 여행 첫날)부터 1박 (여행 마지막 날을 넘지 않아요) */
export function defaultStayDates(trip: Trip, exceptPlaceId?: string): { inDate: string; outDate: string } {
  const outs = trip.places
    .filter((place) => place.category === '숙소' && place.id !== exceptPlaceId)
    .map((place) => stayDatesOf(trip, place.id)?.outDate)
    .filter((date): date is string => !!date && date >= trip.startDate && date < trip.endDate)
    .sort();
  const inDate = outs.at(-1) ?? trip.startDate;
  const next = addDays(inDate, 1);
  return { inDate, outDate: next > trip.endDate ? trip.endDate : next };
}

/** 머무는 밤이 겹치는 다른 숙소 이름 (체크아웃 날 = 다른 숙소 체크인 날은 겹치지 않아요) */
export function overlappingStays(trip: Trip, inDate: string, outDate: string, exceptPlaceId?: string): string[] {
  return trip.places
    .filter((place) => place.category === '숙소' && place.id !== exceptPlaceId)
    .filter((place) => {
      const dates = stayDatesOf(trip, place.id);
      return !!dates && dates.inDate < outDate && inDate < dates.outDate;
    })
    .map((place) => place.name);
}


export interface Gap {
  from: string;
  to: string;
  /** 오전·오후·저녁 */
  slot: '오전' | '오후' | '저녁';
  /** 하루 시작 전이라도 이른 아침 활동(운영 시간이 정해진 곳)은 이때부터 넣을 수 있어요. 도착일·일정 뒤는 from과 같아요. */
  earlyFrom?: string;
}

const slotOf = (minutes: number): Gap['slot'] => (minutes < 12 * 60 ? '오전' : minutes < 18 * 60 ? '오후' : '저녁');
const EARLY_START = 6 * 60;
/** 빈 시간을 찾는 보통 활동 시간 (여행마다 고정하지 않아요) */
const ACTIVE_FROM = 8 * 60;
const ACTIVE_TO = 22 * 60;
/** 이 시각 전에 도착하면 밤 비행으로 보고, 그날은 REST_AFTER_LATE_ARRIVAL부터 추천해요 */
const LATE_ARRIVAL_UNTIL = 5 * 60;
const REST_AFTER_LATE_ARRIVAL = 10 * 60;
const SLOT_EDGES = [12 * 60, 18 * 60];

/** 그날의 빈 시간 (MIN_GAP_MIN 이상). 긴 빈 시간은 오전(~12시)·오후(~18시)·저녁으로 나눠요. */
export function freeGaps(trip: Trip, date: string): Gap[] {
  const raw = rawGaps(trip, date);
  const out: Gap[] = [];
  for (const gap of raw) {
    let from = toMin(gap.from);
    const to = toMin(gap.to);
    let first = true;
    for (const edge of [...SLOT_EDGES, 24 * 60]) {
      if (from >= to) break;
      if (edge <= from) continue;
      const end = Math.min(edge, to);
      if (end - from >= MIN_GAP_MIN) out.push({ from: toTime(from), to: toTime(end), slot: slotOf(from), ...(first && gap.earlyFrom ? { earlyFrom: gap.earlyFrom } : {}) });
      first = false;
      from = end;
    }
  }
  return out;
}

function rawGaps(trip: Trip, date: string): Gap[] {
  // 하루를 09–21 같은 고정 시간으로 묶지 않아요: 보통 활동하는 08–22시를 기준으로, 항공편이 있으면 그 시각이 하루의 끝을 정해요.
  const { from: dayFrom, to: dayTo, arrival } = dayBounds(trip, date);
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const items = trip.schedule.filter((item) => item.date === date).sort((a, b) => a.start.localeCompare(b.start));
  const busy = items.filter((item) => !isFlightPlace(byId.get(item.placeId))).map((item) => [toMin(item.start) - item.travelMinutes, toMin(item.end)] as const);
  const gaps: Gap[] = [];
  let cursor = dayFrom;
  let first = true;
  for (const [start, end] of busy) {
    if (start - cursor >= MIN_GAP_MIN) gaps.push({ from: toTime(cursor), to: toTime(Math.min(start, dayTo)), slot: slotOf(cursor), ...(first && !arrival && cursor > EARLY_START ? { earlyFrom: toTime(EARLY_START) } : {}) });
    first = false;
    cursor = Math.max(cursor, end);
    if (cursor >= dayTo) break;
  }
  if (dayTo - cursor >= MIN_GAP_MIN) gaps.push({ from: toTime(cursor), to: toTime(dayTo), slot: slotOf(cursor), ...(first && !arrival && cursor > EARLY_START ? { earlyFrom: toTime(EARLY_START) } : {}) });
  return gaps.filter((gap) => toMin(gap.to) - toMin(gap.from) >= MIN_GAP_MIN);
}

// ───────────── 빠른 채우기 (식사·이동·휴식·취침·자유 시간) ─────────────

/** 빠른 채우기 장소는 providerId `block:<종류>`예요. 종류마다 여행에 장소 하나를 두고 여러 번 써요(데이터 모양은 그대로). */
export const BLOCK_PREFIX = 'block:';

export const QUICK_BLOCKS = [
  { kind: 'meal', label: '식사', minutes: 60, category: '맛집' },
  { kind: 'move', label: '이동', minutes: 30, category: '기타' },
  { kind: 'rest', label: '휴식', minutes: 60, category: '기타' },
  { kind: 'sleep', label: '취침', minutes: 8 * 60, category: '기타' },
  { kind: 'free', label: '자유 시간', minutes: 120, category: '기타' },
] as const satisfies readonly { kind: string; label: string; minutes: number; category: Place['category'] }[];
export type BlockKind = (typeof QUICK_BLOCKS)[number]['kind'];

export function blockKindOf(place: Pick<Place, 'providerId'> | undefined): BlockKind | null {
  const id = place?.providerId;
  if (!id?.startsWith(BLOCK_PREFIX)) return null;
  // "block:free"(기본) 또는 "block:free:<id>"(직접 적은 다른 활동)
  const kind = id.slice(BLOCK_PREFIX.length).split(':')[0] ?? '';
  return QUICK_BLOCKS.some((block) => block.kind === kind) ? (kind as BlockKind) : null;
}

/** 일정 뼈대용 장소(항공편·빠른 채우기)인지. "가고 싶은 곳" 목록에서는 빼요. */
export function isFramePlace(place: Pick<Place, 'providerId'> | undefined): boolean {
  return isFlightPlace(place) || blockKindOf(place) !== null;
}

/**
 * 빠른 채우기 장소 (이미 있으면 그걸 다시 써요).
 * title을 주면 직접 적은 "다른 활동"이에요: 같은 이름이 있으면 다시 쓰고, 없으면 providerId `block:<종류>:<id>`로 새로 만들어요.
 */
export function blockPlace(places: readonly Place[], kind: BlockKind, stamp: string, title?: string): Place {
  const name = title?.trim().slice(0, 40);
  if (name) {
    const same = places.find((place) => place.providerId?.startsWith(`${BLOCK_PREFIX}${kind}:`) && place.name === name);
    if (same) return same;
    const spec = QUICK_BLOCKS.find((block) => block.kind === kind) ?? QUICK_BLOCKS[0];
    return { id: newId('pl'), name, city: '', category: spec.category, stayMinutes: 60, priority: 3, hoursVerified: true, note: '', providerId: `${BLOCK_PREFIX}${kind}:${newId('c')}`, source: 'manual', updatedAt: stamp };
  }
  const found = places.find((place) => place.providerId === `${BLOCK_PREFIX}${kind}`);
  if (found) return found;
  const spec = QUICK_BLOCKS.find((block) => block.kind === kind) ?? QUICK_BLOCKS[0];
  return { id: newId('pl'), name: spec.label, city: '', category: spec.category, stayMinutes: spec.minutes, priority: 3, hoursVerified: true, note: '', providerId: `${BLOCK_PREFIX}${kind}`, source: 'manual', updatedAt: stamp };
}

/** 같은 일정 한 번(자정을 넘겨 두 날로 나뉜 빠른 채우기는 두 칸이 한 번)에 속한 일정 id */
function occurrenceIds(trip: Trip, item: ScheduleItem): Set<string> {
  const ids = new Set([item.id]);
  const shift = (date: string, days: number) => {
    const at = new Date(`${date}T00:00:00Z`);
    at.setUTCDate(at.getUTCDate() + days);
    return at.toISOString().slice(0, 10);
  };
  for (const other of trip.schedule) {
    if (other.placeId !== item.placeId || other.id === item.id) continue;
    const continues = item.end === '23:59' && other.start === '00:00' && other.date === shift(item.date, 1);
    const continued = item.start === '00:00' && other.end === '23:59' && other.date === shift(item.date, -1);
    if (continues || continued) ids.add(other.id);
  }
  return ids;
}

/**
 * 일정 이름 바꾸기. 장소(숙소·항공편 포함)면 장소 이름을 바꿔요(그 장소의 다른 일정도 같은 이름이 돼요).
 * 빠른 채우기(식사·이동·직접 적은 활동)는 여러 일정이 한 장소를 같이 쓸 수 있어서, 이 일정(자정을 넘긴 이어진 칸 포함)만
 * 새 이름의 빠른 채우기 장소로 옮겨요. 다른 일정이 그 장소를 쓰지 않으면 장소 이름만 바꿔요.
 */
export function renameScheduleItem(trip: Trip, itemId: string, name: string, stamp: string): Trip {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  const place = item ? trip.places.find((entry) => entry.id === item.placeId) : undefined;
  const next = name.trim().slice(0, 80);
  if (!item || !place || !next || next === place.name) return trip;
  const kind = blockKindOf(place);
  const mine = occurrenceIds(trip, item);
  const shared = trip.schedule.some((entry) => entry.placeId === place.id && !mine.has(entry.id));
  // 기본 빠른 채우기(block:meal 등)는 다른 일정이 나중에 다시 쓰니 이름을 바꾸지 않고 새 장소로 옮겨요
  if (kind && (shared || place.providerId === `${BLOCK_PREFIX}${kind}`)) {
    const target = blockPlace(trip.places, kind, stamp, next);
    const places = trip.places.some((entry) => entry.id === target.id) ? trip.places : [...trip.places, target];
    return { ...trip, places, schedule: trip.schedule.map((entry) => (mine.has(entry.id) ? { ...entry, placeId: target.id, updatedAt: stamp } : entry)) };
  }
  return { ...trip, places: trip.places.map((entry) => (entry.id === place.id ? { ...entry, name: next, updatedAt: stamp } : entry)) };
}

/**
 * 일정의 위치만 정해요: 이름(할 일)과 시각은 그대로 두고, 지도에서 고른 장소(source)의 좌표·주소를 붙여요.
 * - 이 일정만 쓰는 장소면 그 장소에 위치를 적어요(담은 장소면 검색 공급자 연결은 끊어요: 위치가 달라졌으니까요).
 * - 다른 일정과 같이 쓰는 장소, 기본 빠른 채우기면 같은 이름의 새 장소를 만들어 이 일정만 옮겨요(다른 일정 위치가 바뀌지 않게).
 * - dropSource: 위치를 고르려고 방금 담은 장소가 어떤 일정에도 안 쓰이면 담은 장소에서 빼요.
 * 좌표가 없는 장소를 고르면 바꾸지 않아요.
 */
export function setItemLocation(trip: Trip, itemId: string, sourceId: string, stamp: string, dropSource = false): Trip {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  const place = item ? trip.places.find((entry) => entry.id === item.placeId) : undefined;
  const source = trip.places.find((entry) => entry.id === sourceId);
  if (!item || !place || !source || source.id === place.id || source.lat === undefined || source.lng === undefined) return trip;
  const located = { lat: source.lat, lng: source.lng, address: source.address, city: source.city || place.city };
  // 주소가 바뀌니 번역해 둔 주소는 지워요(이름·메모 번역은 그대로)
  const local = place.local ? { ...place.local, address: undefined } : undefined;
  const kind = blockKindOf(place);
  const mine = occurrenceIds(trip, item);
  const shared = trip.schedule.some((entry) => entry.placeId === place.id && !mine.has(entry.id));
  let places = trip.places;
  let schedule = trip.schedule;
  if (!shared && !(kind && place.providerId === `${BLOCK_PREFIX}${kind}`)) {
    const own = kind ? {} : { providerId: undefined, source: 'manual' as const };
    places = places.map((entry) => (entry.id === place.id ? { ...entry, ...located, ...own, local, updatedAt: stamp } : entry));
  } else {
    const copy: Place = { ...place, ...located, local, id: newId('pl'), providerId: kind ? `${BLOCK_PREFIX}${kind}:${newId('c')}` : undefined, source: 'manual', updatedAt: stamp };
    places = [...places, copy];
    schedule = schedule.map((entry) => (mine.has(entry.id) ? { ...entry, placeId: copy.id, updatedAt: stamp } : entry));
  }
  if (dropSource && !schedule.some((entry) => entry.placeId === source.id)) places = places.filter((entry) => entry.id !== source.id);
  return { ...trip, places, schedule };
}

/** 빠른 채우기 일정. 끝이 시작보다 이르면(예: 취침 23:00–07:00) 자정을 넘겨 이튿날 0시부터 이어서 넣어요. */
export function blockItems(placeId: string, date: string, start: string, end: string, stamp: string): ScheduleItem[] {
  const item = (day: string, from: string, to: string): ScheduleItem => ({ id: newId('sc'), placeId, date: day, start: from, end: to, fixed: false, travelMinutes: 0, travelSource: 'estimated', timeSource: 'user', updatedAt: stamp });
  if (end > start) return [item(date, start, end)];
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextDate = next.toISOString().slice(0, 10);
  return end === '00:00' ? [item(date, start, '23:59')] : [item(date, start, '23:59'), item(nextDate, '00:00', end)];
}

/** 빠른 채우기 기본 시각: 빈 시간 시작부터 종류별 길이만큼 (빈 시간 끝을 넘지 않게, 취침은 자정을 넘겨도 돼요) */
export function blockDefaultEnd(kind: BlockKind, from: string, gapTo: string): string {
  const spec = QUICK_BLOCKS.find((block) => block.kind === kind) ?? QUICK_BLOCKS[0];
  const want = toMin(from) + spec.minutes;
  if (kind === 'sleep' && toMin(gapTo) >= 23 * 60 + 59) return toTime(want % (24 * 60));
  return toTime(Math.min(want, toMin(gapTo)));
}

// ───────────── 하루 24시간 목록 ─────────────

export type AgendaEntry =
  | { kind: 'item'; item: ScheduleItem }
  /** 빈 시간. open이면 활동하는 시간이라 추천이 나오고, 아니면 밤·출발 전·도착 후 쉬는 시간이에요. */
  | { kind: 'gap'; from: string; to: string; open: boolean; label: string };

/**
 * 그날 활동하는 시간 (항공편 반영). 첫날 도착편·자정 넘긴 도착은 도착 1시간 뒤부터
 * (자정 넘어 새벽 5시 전 도착이면 쉬고 10시부터, 예: 월 21:05 출발 → 화 00:55 도착), 출발편 날은 공항 가기 전까지.
 */
function dayBounds(trip: Trip, date: string): { from: number; to: number; arrival: boolean } {
  let from = ACTIVE_FROM;
  let to = ACTIVE_TO;
  let arrival = false;
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  for (const item of trip.schedule.filter((entry) => entry.date === date)) {
    if (!isFlightPlace(byId.get(item.placeId))) continue;
    if (date === trip.startDate || item.start === '00:00') {
      const landed = toMin(item.end);
      from = Math.max(from, landed + ARRIVAL_BUFFER_MIN);
      if (landed <= LATE_ARRIVAL_UNTIL) from = Math.max(from, REST_AFTER_LATE_ARRIVAL);
      arrival = true;
    } else to = Math.min(to, toMin(item.start) - DEPARTURE_BUFFER_MIN);
  }
  return { from, to, arrival };
}

/**
 * 하루 0~24시를 한눈에: 일정(항공편·숙소·빠른 채우기 포함)을 시각 순으로, 그 사이 30분 넘는 빈 시간도 줄로 넣어요.
 * 빈 시간 가운데 활동 시간(dayBounds) 안쪽은 open(추천·빠른 채우기), 바깥은 밤·출발 전·쉬는 시간이에요.
 */
export function dayAgenda(trip: Trip, date: string, items: readonly ScheduleItem[]): AgendaEntry[] {
  const bounds = dayBounds(trip, date);
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const departsLater = date === trip.startDate && items.some((item) => isFlightPlace(byId.get(item.placeId)) && item.start !== '00:00');
  const labelFor = (from: number, to: number): string => {
    if (to <= ACTIVE_FROM || from >= ACTIVE_TO) return '밤';
    if (departsLater && to <= bounds.to && from < bounds.from) return '출발 전';
    if (bounds.arrival && to <= bounds.from) return '도착 뒤 쉬는 시간';
    return '쉬는 시간';
  };
  const out: AgendaEntry[] = [];
  const pushFree = (from: number, to: number) => {
    // 활동 시간 안팎으로 잘라요: [from, bounds.from) 밖 · [bounds.from, bounds.to) 안 · [bounds.to, to) 밖
    const cuts = [from, ...[bounds.from, bounds.to].filter((edge) => edge > from && edge < to), to];
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const a = cuts[i] as number;
      const b = cuts[i + 1] as number;
      if (b - a < 30) continue;
      const open = bounds.from < bounds.to && a >= bounds.from && b <= bounds.to;
      out.push({ kind: 'gap', from: toTime(a), to: b >= 24 * 60 ? '24:00' : toTime(b), open, label: open ? '비어 있어요' : labelFor(a, b) });
    }
  };
  let cursor = 0;
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))) {
    const start = toMin(item.start);
    if (start - cursor >= 30) pushFree(cursor, start);
    out.push({ kind: 'item', item });
    cursor = Math.max(cursor, toMin(item.end) >= 23 * 60 + 59 ? 24 * 60 : toMin(item.end));
  }
  if (24 * 60 - cursor >= 30) pushFree(cursor, 24 * 60);
  return out;
}

export interface SuggestCandidate {
  providerId: string;
  name: string;
  stayMinutes: number;
  openTime?: string;
  closeTime?: string;
  bestTime?: string;
  priority?: 1 | 2 | 3;
}

/**
 * 운영·추천 시간대. 운영 시간(openTime~closeTime)이 있으면 그 안에서 끝나야 해요(startOnly: false).
 * 없으면 "좋은 시간" 문구로 짐작하고, 그때는 그 시간대에 시작만 하면 돼요(startOnly: true). 그것도 없으면 하루 종일.
 */
export function windowOf(candidate: SuggestCandidate): { from: string; to: string; startOnly: boolean } {
  if (candidate.openTime && candidate.closeTime && candidate.closeTime > candidate.openTime) return { from: candidate.openTime, to: candidate.closeTime, startOnly: false };
  const text = candidate.bestTime ?? '';
  const hours = /(\d{1,2})\s*[~–-]\s*(\d{1,2})\s*시/.exec(text);
  if (hours) return { from: toTime(Number(hours[1]) * 60), to: toTime(Math.min(24 * 60 - 1, Number(hours[2]) * 60)), startOnly: true };
  if (/저녁|야경|밤/.test(text)) return { from: '17:00', to: '21:00', startOnly: true };
  if (/해 질 녘|일몰/.test(text)) return { from: '15:30', to: '18:30', startOnly: true };
  if (/새벽|이른 아침|오전|개장 직후/.test(text)) return { from: '06:00', to: '11:00', startOnly: true };
  if (/점심/.test(text)) return { from: '11:00', to: '13:30', startOnly: true };
  if (/오후/.test(text)) return { from: '12:00', to: '17:00', startOnly: true };
  return { from: '00:00', to: '23:59', startOnly: true };
}

export interface Suggestion<T extends SuggestCandidate = SuggestCandidate> {
  candidate: T;
  start: string;
  end: string;
  /** 운영 시간이 정해진(좁은) 곳인지 — 오전 전용 액티비티 등 */
  limited: boolean;
}

/**
 * 빈 시간 하나에 들어갈 추천. 운영 시간과 빈 시간이 머무는 시간만큼 겹쳐야 해요.
 * 시간대가 좁은 곳(오전 전용 등)과 우선순위가 높은 곳을 앞에 둬요.
 */
export function suggestForGap<T extends SuggestCandidate>(gap: Gap, candidates: readonly T[], exclude: ReadonlySet<string>, limit = 3): Suggestion<T>[] {
  const out: { suggestion: Suggestion<T>; width: number }[] = [];
  for (const candidate of candidates) {
    if (exclude.has(candidate.providerId)) continue;
    const window = windowOf(candidate);
    // 운영 시간이 정해진 이른 아침 활동(예: 06:30 스노클링)은 하루 시작 전(earlyFrom)부터 넣을 수 있어요
    const gapFrom = !window.startOnly && gap.earlyFrom && toMin(window.from) < toMin(gap.from) ? toMin(gap.earlyFrom) : toMin(gap.from);
    const start = Math.max(gapFrom, toMin(window.from));
    const end = start + candidate.stayMinutes;
    // 빈 시간 안에 끝나야 하고, 운영 시간이면 닫기 전에 끝나야 해요. "좋은 시간"이면 그 시간대 안에 시작하면 돼요.
    if (end > toMin(gap.to)) continue;
    if (window.startOnly ? start > toMin(window.to) : end > toMin(window.to)) continue;
    const width = toMin(window.to) - toMin(window.from);
    out.push({ suggestion: { candidate, start: toTime(start), end: toTime(end), limited: !window.startOnly && width <= 5 * 60 }, width });
  }
  return out
    .sort((a, b) => Number(b.suggestion.limited) - Number(a.suggestion.limited) || (a.suggestion.candidate.priority ?? 2) - (b.suggestion.candidate.priority ?? 2) || a.width - b.width)
    .slice(0, limit)
    .map((entry) => entry.suggestion);
}
