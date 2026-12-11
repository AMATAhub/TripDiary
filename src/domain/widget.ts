/**
 * 홈 화면 위젯이 보여 줄 내용(시간표)을 정해요. 전부 순수 함수예요(시각·난수는 인자로 받아요).
 *
 * 웹이 이 시간표를 만들어 WebView↔앱 연결(`widget.snapshot_v1`)로 앱에 넘기고, 앱이 위젯 공유 저장소(App Group)에 써요.
 * 위젯은 기기 데이터(IndexedDB)를 직접 못 읽어서, 시간이 지나며 바뀌는 화면을 미리 항목(entry)으로 만들어 둬요.
 * iOS는 항목의 시각마다 시스템이 앱 없이 위젯을 바꿔요.
 *
 * 무엇을 보여 줄지 (위에서부터 먼저):
 * 1. 여행 중인 여행(둘 이상이면 먼저 시작한 것)의 오늘 일정: 지금 일정·다음 일정.
 *    "지금"은 오늘 일정 카드(TodayPlanCard)와 같은 규칙이에요(planNowIndex): 뼈대 일정(항공편·식사 등)과 다녀온 일정은 빼고,
 *    아직 안 끝난(end >= 현지 지금) 첫 일정. 일정이 시작하거나 끝날 때마다, 그리고 여행지 자정마다 항목이 바뀌어요.
 * 2. 떠날 여행이 있으면 가장 가까운 여행의 D-day (여행지 자정마다 바뀌어요)
 * 3. 다녀온 여행만 있으면 사진이 있는 가장 최근 여행의 사진 다이어리: 사진 동선의 사진(없으면 그 여행의 아무 사진)을
 *    섞어 3시간마다 한 장. 사진 메모 → 그 방문 메모 → 그날 메모 순으로 글이 있으면 같이, 없으면 사진만.
 *    어느 지난 여행에도 사진이 없으면 가장 최근 여행의 이름·날짜와 메모 한 줄.
 * 4. 여행이 없으면 빈 안내 (공유 일정 둘러보기 자리)
 * 샘플(체험) 여행과 보관한 여행은 언제나 빼요(샘플만 있으면 4번이에요 — 홈 화면과 일부러 달라요).
 * 시간표 끝(기간·개수 상한)에는 시각에 기대지 않는 항목을 하나 더 둬서, 앱을 오래 안 열어도 틀린 D-n이 남지 않아요.
 *
 * 개인정보: 위젯은 홈 화면·StandBy에 보여요. 시간표에는 허용한 글자(여행 이름·도시·날짜·일정 시각·장소 이름·사진 설명)와
 * 사진 id만 넣어요. 좌표·EXIF·기기·동행·경비는 넣지 않고, 공유에서 뺀 장소(shareExclude)의 사진·메모도 빼요.
 * showPrivate가 false면 사진과 사진 설명을 넣지 않아요(설정 "위젯에 사진·메모 보이기").
 */
import {
  type LocalDate,
  type LocalTime,
  addDays,
  addMinutes,
  formatDayNumber,
  formatDday,
  formatMonthDay,
  formatMonthDayWeek,
  formatRange,
  zoneOffsetMinutes,
  zonedNow,
} from './date';
import { isFramePlace } from './dayPlan';
import { placeById, scheduleForDate, selectHome, tripDayNumber, tripTitlePlace, visitedScheduleItems } from './trip';
import type { PhotoMeta, ScheduleItem, Trip } from './types';

export const WIDGET_SNAPSHOT_VERSION = 1;

export const WIDGET_LIMITS = {
  /** 시간표를 미리 만드는 길이. 그 뒤로는 시각에 기대지 않는 마지막 항목이 보이고, 앱이 열리면 다시 만들어요 */
  horizonMs: 14 * 24 * 60 * 60 * 1000,
  /** 항목 수 상한 (위젯 저장소를 작게) */
  maxEntries: 100,
  /** 사진 다이어리에 쓰는 사진 수 상한 (웹이 이만큼만 작은 사진으로 앱에 보내요) */
  maxPhotos: 6,
  /** 사진 다이어리에서 사진을 바꾸는 간격 */
  memoryRotateMs: 3 * 60 * 60 * 1000,
  /** 글 길이 상한 (위젯에 다 들어가지 않아요) */
  captionChars: 80,
  nameChars: 40,
} as const;

export type WidgetKind = 'trip' | 'countdown' | 'memory' | 'empty';

export interface WidgetSlot {
  /** "10:00 – 12:00", "13:30", "내일 9:00", "첫날 9:00" */
  time: string;
  name: string;
}

export interface WidgetEntry {
  /** 이 항목을 보여 주기 시작하는 순간 (epoch ms) */
  at: number;
  kind: WidgetKind;
  /** 누르면 열 웹 경로 (`/plan?…`, `/diary?…`, `/explore?tab=shared`). 앱이 허용 경로인지 다시 봐요 */
  path: string;
  /** 큰 글씨: "D-12", "2일 차", "다녀온 여행", "둘러보기" */
  badge: string;
  /** 여행 이름 (빈 안내는 안내 제목) */
  title: string;
  /** "도쿄, 일본" */
  place: string;
  /** "12월 24일 (수)", "12월 24 – 28일" */
  dateLabel: string;
  /** 여행 중: 지금 하는 일정 */
  now?: WidgetSlot;
  /** 여행 중: 다음 일정, D-day: 첫날 첫 일정 */
  next?: WidgetSlot;
  /** 일정이 없을 때·하루를 마쳤을 때·빈 안내의 한 줄 */
  message?: string;
  /** 사진 다이어리: 보여 줄 사진 id (앱 공유 폴더의 `<id>.jpg`) */
  photoId?: string;
  /** 사진 다이어리: 사진을 찍은 날·장소 "12월 3일 · 기요미즈데라" */
  photoLabel?: string;
  /** 사진 다이어리: 사진 메모·방문 메모·그날 메모 */
  caption?: string;
}

export interface WidgetSnapshot {
  v: typeof WIDGET_SNAPSHOT_VERSION;
  generatedAt: number;
  /** 시각 순서. 첫 항목의 at은 generatedAt이에요 */
  entries: WidgetEntry[];
  /** 항목들이 쓰는 사진 id (웹이 이 사진들만 작게 보내고, 앱은 나머지를 지워요) */
  photoIds: string[];
}

export interface WidgetInput {
  trips: readonly Trip[];
  photos: readonly PhotoMeta[];
  now: Date;
  /** 사진 섞기용 [0, 1) 난수. 테스트에서 고정해요 */
  random?: () => number;
  /** 사진·사진 설명을 넣을지 (기본 true) */
  showPrivate?: boolean;
  horizonMs?: number;
  maxEntries?: number;
}

// ───────────────────────── 시각 계산 ─────────────────────────

const MINUTE = 60_000;

/** 여행지 벽시계(날짜·시각)를 실제 순간(epoch ms)으로. 서머타임으로 없는 시각은 그 근처 순간으로 가요. */
export function zonedInstant(date: LocalDate, time: LocalTime, timeZone: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  let at = wall - zoneOffsetMinutes(new Date(wall), timeZone) * MINUTE;
  at = wall - zoneOffsetMinutes(new Date(at), timeZone) * MINUTE;
  return at;
}

/** 그 시간대의 다음 자정 (지금 날짜 + 1일 00:00) */
function nextMidnight(instant: number, timeZone: string): number {
  const today = zonedNow(new Date(instant), timeZone).date;
  return zonedInstant(addDays(today, 1), '00:00', timeZone);
}

/** "9:00" — 위젯이 좁아서 오전·오후 없이 24시간 표기예요 */
function shortTime(time: LocalTime): string {
  const [h, m] = time.split(':');
  return `${Number(h)}:${m ?? '00'}`;
}

/**
 * 위젯 글에서 고치는 글자 (앱 mobile/src/widgetBridge.ts의 text()와 같은 규칙이에요 — 앱이 거절하지 않게).
 * 제어 문자·줄 나눔 글자는 공백으로, 보이지 않는 글자·글 방향 바꾸기 글자는 지워요. 이모지를 잇는 U+200D는 둬요.
 */
// eslint-disable-next-line no-control-regex
export const WIDGET_CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
export const WIDGET_INVISIBLE_CHARS = /[\u00ad\u061c\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

/** 글을 한 줄로 정리하고 max 글자로 자르기. 남는 글이 없으면 '' */
function clip(text: string, max: number): string {
  const flat = text.replace(WIDGET_CONTROL_CHARS, ' ').replace(WIDGET_INVISIBLE_CHARS, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat;
}

// ───────────────────────── 오늘 일정의 "지금" ─────────────────────────

/**
 * 오늘 일정(시작 시각 순) 중 "지금" 일정의 번호. 오늘 일정 카드(TodayPlanCard)와 같은 규칙이에요:
 * 뼈대 일정(항공편·식사 등)과 다녀온 일정은 빼고, 아직 안 끝난(end >= 현지 지금) 첫 일정. 없으면 -1.
 */
export function planNowIndex(trip: Trip, items: readonly ScheduleItem[], nowTime: LocalTime, visited: ReadonlySet<string>): number {
  return items.findIndex((item) => !isFramePlace(placeById(trip, item.placeId)) && item.end >= nowTime && !visited.has(item.id));
}

// ───────────────────────── 사진 다이어리 ─────────────────────────

/** 공유에서 뺀 장소(민감한 위치)인지 */
function excludedPlace(trip: Trip, placeId: string | undefined): boolean {
  return placeById(trip, placeId)?.shareExclude === true;
}

/** 앱이 공유 폴더 파일 이름(`<id>.jpg`)으로 쓸 수 있는 사진 id. 아닌 사진은 위젯에 넣지 않아요 */
export const WIDGET_PHOTO_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** 위젯에 써도 되는 그 여행 사진: 파일이 있고, 민감한 위치(장소 또는 그 방문의 장소)가 아닌 사진 */
function eligiblePhotos(trip: Trip, photos: readonly PhotoMeta[]): PhotoMeta[] {
  const visitPlace = new Map(trip.visits.map((visit) => [visit.id, visit.placeId]));
  return photos.filter((photo) => {
    if (photo.tripId !== trip.id || photo.fileMissing || !WIDGET_PHOTO_ID.test(photo.id)) return false;
    if (excludedPlace(trip, photo.placeId)) return false;
    return !excludedPlace(trip, photo.visitId ? visitPlace.get(photo.visitId) : undefined);
  });
}

/** 사진 다이어리에 쓸 사진: 사진 동선(위치가 있거나 그린 사진)을 먼저, 없으면 그 여행 사진 전부. 섞어서 limit장 */
export function memoryPhotos(trip: Trip, photos: readonly PhotoMeta[], random: () => number, limit: number = WIDGET_LIMITS.maxPhotos): PhotoMeta[] {
  const own = eligiblePhotos(trip, photos);
  const routed = own.filter((photo) => (photo.lat !== undefined && photo.lng !== undefined) || photo.routePin !== undefined);
  const pool = [...(routed.length > 0 ? routed : own)].sort((a, b) => a.id.localeCompare(b.id));
  // Fisher–Yates (같은 난수면 같은 순서가 나오게 id 순서에서 시작해요)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, Math.max(0, limit));
}

/** 사진에 붙일 글: 사진 메모 → 그 방문 메모 → 그날 메모. 없으면 undefined */
export function memoryCaption(trip: Trip, photo: PhotoMeta): string | undefined {
  const visit = photo.visitId ? trip.visits.find((item) => item.id === photo.visitId) : undefined;
  const dayNote = photo.date ? trip.notes.find((note) => note.date === photo.date) : undefined;
  for (const text of [photo.note, visit?.memo, dayNote?.text]) {
    const caption = text ? clip(text, WIDGET_LIMITS.captionChars) : '';
    if (caption) return caption;
  }
  return undefined;
}

// ───────────────────────── 무엇을 보여 줄지 ─────────────────────────

export type WidgetFocus =
  | { kind: 'trip'; trip: Trip }
  | { kind: 'countdown'; trip: Trip }
  | { kind: 'memory'; trip: Trip }
  | { kind: 'empty' };

/** 그 순간 위젯이 볼 여행. 샘플·보관 여행은 빼요(여행이 샘플뿐이면 빈 안내예요). */
export function widgetFocus(
  trips: readonly Trip[],
  photos: readonly PhotoMeta[],
  now: Date,
  photoCount: (trip: Trip) => number = (trip) => eligiblePhotos(trip, photos).length,
): WidgetFocus {
  const real = trips.filter((trip) => !trip.isSample && !trip.archived);
  const home = selectHome(real, now);
  if (home.ongoing) return { kind: 'trip', trip: home.ongoing };
  if (home.next) return { kind: 'countdown', trip: home.next };
  const withPhotos = home.past.find((trip) => photoCount(trip) > 0);
  const last = withPhotos ?? home.past[0];
  if (last) return { kind: 'memory', trip: last };
  return { kind: 'empty' };
}

const enc = encodeURIComponent;

function slotName(trip: Trip, item: ScheduleItem): string {
  return clip(placeById(trip, item.placeId)?.name ?? '', WIDGET_LIMITS.nameChars) || '일정';
}

function base(trip: Trip): Pick<WidgetEntry, 'title' | 'place'> {
  return { title: clip(trip.name, WIDGET_LIMITS.nameChars) || '여행', place: clip(tripTitlePlace(trip), WIDGET_LIMITS.nameChars) };
}

type Built = { entry: WidgetEntry; changeAt: number };

/** 여행 중 화면과, 다음에 바뀌는 순간 */
function tripEntry(trip: Trip, visitedOn: (date: LocalDate) => ReadonlySet<string>, at: number): Built {
  const local = zonedNow(new Date(at), trip.timezone);
  const items = scheduleForDate(trip, local.date);
  const visited = visitedOn(local.date);
  const day = tripDayNumber(trip, local.date);
  const entry: WidgetEntry = {
    at,
    kind: 'trip',
    path: `/plan?trip=${enc(trip.id)}&date=${local.date}`,
    ...base(trip),
    badge: day ? formatDayNumber(day) : '여행 중',
    dateLabel: formatMonthDayWeek(local.date),
  };

  const counted = (item: ScheduleItem) => !isFramePlace(placeById(trip, item.placeId)) && !visited.has(item.id);
  const index = planNowIndex(trip, items, local.time, visited);
  const current = index >= 0 ? items[index] : undefined;
  if (current && current.start <= local.time) {
    entry.now = { time: `${shortTime(current.start)} – ${shortTime(current.end)}`, name: slotName(trip, current) };
    const following = items.slice(index + 1).find(counted);
    if (following) entry.next = { time: shortTime(following.start), name: slotName(trip, following) };
  } else if (current) {
    entry.next = { time: shortTime(current.start), name: slotName(trip, current) };
  }
  if (!current) {
    entry.message = items.some((item) => !isFramePlace(placeById(trip, item.placeId))) ? '오늘 일정을 모두 마쳤어요' : '오늘은 자유 일정이에요';
  }
  if (!entry.next) {
    const tomorrow = addDays(local.date, 1);
    const first = tomorrow <= trip.endDate ? scheduleForDate(trip, tomorrow).find((item) => !isFramePlace(placeById(trip, item.placeId))) : undefined;
    if (first) entry.next = { time: `내일 ${shortTime(first.start)}`, name: slotName(trip, first) };
  }

  // 다음에 바뀌는 순간: 오늘 일정이 시작하는 때와 끝난 1분 뒤(end >= 지금이 거짓이 되는 때), 아니면 자정
  let changeAt = nextMidnight(at, trip.timezone);
  for (const item of items) {
    if (!counted(item)) continue;
    const afterEnd = addMinutes(item.end, 1);
    for (const edge of [item.start, afterEnd > item.end ? afterEnd : null]) {
      if (!edge || edge <= local.time) continue;
      const instant = zonedInstant(local.date, edge, trip.timezone);
      if (instant > at && instant < changeAt) changeAt = instant;
    }
  }
  return { entry, changeAt };
}

function countdownEntry(trip: Trip, at: number): Built {
  const today = zonedNow(new Date(at), trip.timezone).date;
  const entry: WidgetEntry = {
    at,
    kind: 'countdown',
    path: `/plan?trip=${enc(trip.id)}`,
    ...base(trip),
    badge: formatDday(today, trip.startDate) ?? 'D-DAY',
    dateLabel: formatRange(trip.startDate, trip.endDate),
  };
  const first = scheduleForDate(trip, trip.startDate).find((item) => !isFramePlace(placeById(trip, item.placeId))) ?? scheduleForDate(trip, trip.startDate)[0];
  if (first) entry.next = { time: `첫날 ${shortTime(first.start)}`, name: slotName(trip, first) };
  else entry.message = `${formatMonthDayWeek(trip.startDate)}에 떠나요`;
  return { entry, changeAt: nextMidnight(at, trip.timezone) };
}

function memoryEntry(trip: Trip, at: number, chosen: readonly PhotoMeta[], slot: number, showPrivate: boolean, photoCount: number): WidgetEntry {
  const entry: WidgetEntry = {
    at,
    kind: 'memory',
    path: `/diary?trip=${enc(trip.id)}`,
    ...base(trip),
    badge: '다녀온 여행',
    dateLabel: formatRange(trip.startDate, trip.endDate),
  };
  if (!showPrivate) {
    if (photoCount > 0) entry.message = `사진 ${photoCount}장`;
    return entry;
  }
  const photo = chosen.length > 0 ? chosen[slot % chosen.length] : undefined;
  if (!photo) {
    const note = trip.notes.map((item) => clip(item.text, WIDGET_LIMITS.captionChars)).find(Boolean);
    if (note) entry.caption = note;
    else entry.message = '사진을 넣으면 여기서 그때를 다시 보여 줘요';
    return entry;
  }
  entry.photoId = photo.id;
  if (photo.date) entry.path = `/diary?trip=${enc(trip.id)}&date=${photo.date}`;
  const place = placeById(trip, photo.placeId)?.name;
  const label = [photo.date ? formatMonthDay(photo.date) : '', place ? clip(place, WIDGET_LIMITS.nameChars) : ''].filter(Boolean).join(' · ');
  if (label) entry.photoLabel = label;
  const caption = memoryCaption(trip, photo);
  if (caption) entry.caption = caption;
  return entry;
}

function emptyEntry(at: number): WidgetEntry {
  return {
    at,
    kind: 'empty',
    path: '/explore?tab=shared',
    badge: '둘러보기',
    title: '아직 여행이 없어요',
    place: '',
    dateLabel: '',
    message: '곧 다른 사람들이 공유한 일정을 여기서 볼 수 있어요',
  };
}

/** 시간표 끝에 두는, 시각에 기대지 않는 항목 (앱을 오래 안 열었을 때 틀린 D-n·지금 일정이 남지 않게) */
function tailEntry(focus: WidgetFocus, at: number): WidgetEntry | null {
  if (focus.kind === 'countdown') {
    const { trip } = focus;
    return {
      at,
      kind: 'countdown',
      path: `/plan?trip=${enc(trip.id)}`,
      ...base(trip),
      badge: formatMonthDay(trip.startDate),
      dateLabel: formatRange(trip.startDate, trip.endDate),
      message: '이날 떠나요',
    };
  }
  if (focus.kind === 'trip') {
    const { trip } = focus;
    return {
      at,
      kind: 'trip',
      path: `/plan?trip=${enc(trip.id)}`,
      ...base(trip),
      badge: '여행 중',
      dateLabel: formatRange(trip.startDate, trip.endDate),
      message: '앱을 열면 오늘 일정을 다시 맞춰요',
    };
  }
  return null;
}

function sameContent(a: WidgetEntry, b: WidgetEntry): boolean {
  return JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });
}

/**
 * 지금부터 horizonMs 동안의 위젯 시간표를 만들어요.
 * 여행이 바뀌는 순간(여행 시작·끝 자정)도 따라가요: D-day → 여행 중 → 사진 다이어리.
 */
export function buildWidgetSnapshot(input: WidgetInput): WidgetSnapshot {
  const start = input.now.getTime();
  const horizon = start + Math.max(0, input.horizonMs ?? WIDGET_LIMITS.horizonMs);
  // 마지막 한 자리는 시간표 끝 항목 몫이에요
  const maxEntries = Math.max(2, input.maxEntries ?? WIDGET_LIMITS.maxEntries);
  const random = input.random ?? Math.random;
  const showPrivate = input.showPrivate ?? true;
  const entries: WidgetEntry[] = [];
  /** 여행마다 한 번만 섞어요(시간표 안에서 같은 순서로 돌아요) */
  const shuffled = new Map<string, PhotoMeta[]>();
  // 반복마다 사진 전체를 다시 훑지 않게 여행별로 한 번만 나눠 두고 결과를 기억해요(사진이 많아도 가볍게)
  const byTrip = new Map<string, PhotoMeta[]>();
  for (const photo of input.photos) {
    const list = byTrip.get(photo.tripId);
    if (list) list.push(photo);
    else byTrip.set(photo.tripId, [photo]);
  }
  const photosOf = (trip: Trip): readonly PhotoMeta[] => byTrip.get(trip.id) ?? [];
  const eligible = new Map<string, PhotoMeta[]>();
  const eligibleOf = (trip: Trip): PhotoMeta[] => {
    let list = eligible.get(trip.id);
    if (!list) {
      list = eligiblePhotos(trip, photosOf(trip));
      eligible.set(trip.id, list);
    }
    return list;
  };
  const visitedCache = new Map<string, ReadonlySet<string>>();
  const visitedOf = (trip: Trip) => (date: LocalDate): ReadonlySet<string> => {
    const key = `${trip.id}|${date}`;
    let set = visitedCache.get(key);
    if (!set) {
      set = visitedScheduleItems(trip, date, photosOf(trip));
      visitedCache.set(key, set);
    }
    return set;
  };
  const focusAt = (instant: number) => widgetFocus(input.trips, input.photos, new Date(instant), (trip) => eligibleOf(trip).length);
  let at = start;
  let open = false;

  while (at < horizon && entries.length < maxEntries - 1) {
    const focus = focusAt(at);
    let built: Built;
    if (focus.kind === 'trip') {
      built = tripEntry(focus.trip, visitedOf(focus.trip), at);
    } else if (focus.kind === 'countdown') {
      built = countdownEntry(focus.trip, at);
    } else if (focus.kind === 'memory') {
      const trip = focus.trip;
      let chosen = shuffled.get(trip.id);
      if (!chosen) {
        chosen = memoryPhotos(trip, photosOf(trip), random);
        shuffled.set(trip.id, chosen);
      }
      // 사진은 고정된 3시간 칸마다 바꿔요(시간표를 다시 만들어도 같은 시각엔 같은 사진이에요)
      const slot = Math.floor(at / WIDGET_LIMITS.memoryRotateMs);
      const entry = memoryEntry(trip, at, chosen, slot, showPrivate, eligibleOf(trip).length);
      // 사진이 두 장 이상일 때만 바꿔요. 지난 여행은 시간이 지나도 다른 상태로 바뀌지 않아요.
      built = { entry, changeAt: showPrivate && chosen.length > 1 ? (slot + 1) * WIDGET_LIMITS.memoryRotateMs : Number.POSITIVE_INFINITY };
    } else {
      built = { entry: emptyEntry(at), changeAt: Number.POSITIVE_INFINITY };
    }
    const previous = entries[entries.length - 1];
    if (!previous || !sameContent(previous, built.entry)) entries.push(built.entry);
    open = Number.isFinite(built.changeAt);
    // 시간은 반드시 앞으로 가요 (같은 순간을 다시 보지 않게)
    at = open ? Math.max(built.changeAt, at + MINUTE) : Number.POSITIVE_INFINITY;
  }

  // 시간표가 끝난 순간부터 보일 항목: 시각에 기대는 상태(D-day·여행 중)만 시각 없는 문구로 바꿔 둬요
  if (open && Number.isFinite(at)) {
    const tail = tailEntry(focusAt(at), at);
    if (tail) entries.push(tail);
  }

  const photoIds = [...new Set(entries.flatMap((entry) => (entry.photoId ? [entry.photoId] : [])))];
  return { v: WIDGET_SNAPSHOT_VERSION, generatedAt: start, entries, photoIds };
}

/** 그 순간 보여 줄 항목 (at이 지난 것 중 마지막). 첫 항목보다 이르면 첫 항목이에요. */
export function widgetEntryAt(snapshot: Pick<WidgetSnapshot, 'entries'>, instant: number): WidgetEntry | undefined {
  let found = snapshot.entries[0];
  for (const entry of snapshot.entries) {
    if (entry.at <= instant) found = entry;
    else break;
  }
  return found;
}
