/**
 * 원본 앱(스키마 v1, localStorage `ttotteona:v1:*`·백업 `ttotteona.travel-records`)의 기록을
 * 새 스키마(v2, `./types`)로 바꾸는 순수 함수 모음.
 *
 * 원칙
 * - 입력은 전부 믿지 않아요. 필드를 하나씩 골라 읽고(화이트리스트), 모르는 필드는 버려요.
 * - 항목 하나가 이상하다고 여행 전체를 버리지 않아요. 그 항목만 빼고 `skipped`에 이유를 남겨요.
 * - id는 가능하면 그대로 두고(다시 실행해도 같은 결과 → 중복 없이 멱등), 쓸 수 없는 id만
 *   원래 값에서 정해진 방식으로 새로 만들어요.
 * - 결과 여행은 마지막에 `tripSchema`로 한 번 더 검증해요.
 */
import { addMinutes, diffDays, isValidDate, isValidTime, isValidTimeZone } from './date';
import { resolveDestination } from './countries';
import {
  COMPANION_STYLES,
  LIMITS,
  PHOTO_MATCH_LIMITS,
  PLACE_CATEGORIES,
  type DayNote,
  type Destination,
  type PermissionState,
  type PhotoMeta,
  type Place,
  type PlaceCategory,
  type Preferences,
  type ScheduleItem,
  type Trip,
  type Visit,
  photoMetaSchema,
  placeSchema,
  scheduleItemSchema,
  tripSchema,
  visitSchema,
} from './types';

export const LEGACY_SCHEMA_VERSION = 1;
export const LEGACY_BACKUP_FORMAT = 'ttotteona.travel-records';
export const LEGACY_SAMPLE_PREFIX = 'demo-';
const LEGACY_DEFAULT_NICKNAME = '여행자';

export interface SkipReason {
  /** 무엇을 뺐는지 (예: "여행 ‘교토’ · 장소 3번째") */
  what: string;
  /** 왜 뺐는지, 해요체 */
  reason: string;
}

export interface LegacyConvertOptions {
  /** 새로 만드는 항목의 createdAt/updatedAt (ISO). 테스트에서 고정하려고 받아요. */
  now: string;
}

export interface LegacyTripResult {
  trip: Trip | null;
  skipped: SkipReason[];
}

export interface LegacyTripsResult {
  trips: Trip[];
  skipped: SkipReason[];
}

/** 원본 사진 기록 하나를 새 사진 정보로 바꾼 것. 사진 파일(Blob)은 원본 IndexedDB에서 따로 읽어요. */
export interface LegacyPhotoCandidate {
  /** 원본 IndexedDB 키 `photo:{scope}:{legacyId}`를 만들 때 쓰는 원래 id */
  legacyId: string;
  meta: PhotoMeta;
  /** 원본에서 여행 대표 사진이었는지 */
  cover: boolean;
}

export interface LegacyStateResult {
  trips: Trip[];
  photos: LegacyPhotoCandidate[];
  skipped: SkipReason[];
}

// ───────────────────────── 작은 도우미 (믿지 않는 값 읽기) ─────────────────────────

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = finite(value);
  if (n === undefined) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 위도·경도는 둘 다 맞을 때만 써요. Google 축약 장소의 (0,0) 같은 자리표시 값은 버려요. */
function coords(lat: unknown, lng: unknown): { lat?: number; lng?: number } {
  const a = finite(lat);
  const b = finite(lng);
  if (a === undefined || b === undefined) return {};
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return {};
  if (a === 0 && b === 0) return {};
  return { lat: a, lng: b };
}

/** 32비트 FNV-1a → 짧은 16진수. 쓸 수 없는 id를 원래 값에서 항상 같은 값으로 바꿀 때 써요. */
function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const ID_RE = /^[^\s]{1,80}$/;

/** 쓸 수 있는 id면 그대로, 아니면 원래 값에서 정해진 새 id. 없으면 null. */
function safeId(raw: unknown, prefix: string, salt: string): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) raw = String(raw);
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 400) return null;
  if (ID_RE.test(raw)) return raw;
  return `${prefix}_${hashString(`${salt}|${raw}`)}${hashString(raw)}`;
}

function firstIssue(error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }): string {
  const issue = error.issues[0];
  if (!issue) return '형식이 맞지 않아요';
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

// ───────────────────────── 값 대응표 ─────────────────────────

const COMPANION_MAP: Record<string, string> = {
  혼자: '혼자',
  연인: '커플',
  커플: '커플',
  친구: '친구',
  가족: '가족',
  동료: '친구',
};

const CATEGORY_MAP: Record<string, PlaceCategory> = {
  문화: '문화',
  예술: '문화',
  자연: '자연',
  맛집: '맛집',
  음식: '맛집',
  카페: '카페',
  쇼핑: '쇼핑',
  산책: '산책',
  숙소: '숙소',
};

function mapCategory(value: unknown): PlaceCategory {
  const key = str(value, 100);
  const mapped = CATEGORY_MAP[key];
  if (mapped) return mapped;
  return (PLACE_CATEGORIES as readonly string[]).includes(key) ? (key as PlaceCategory) : '기타';
}

/**
 * 우선순위: 원본 1 보통 / 2 높음 / 3 필수 → 새 1 꼭 가요 / 2 가고 싶어요 / 3 시간이 남으면.
 * 원본 "보통"은 직접 추가한 장소의 기본값이라 새 기본값(2)에 맞춰요. 0(원본 검증기가 허용)은 3.
 */
function mapPriority(value: unknown): 1 | 2 | 3 {
  const n = finite(value);
  if (n === undefined) return 2;
  if (n >= 3) return 1;
  if (n <= 0) return 3;
  return 2;
}

function mapCompanion(value: unknown): string {
  const key = str(value, 40);
  const mapped = COMPANION_MAP[key];
  if (mapped) return mapped;
  return (COMPANION_STYLES as readonly string[]).includes(key) ? key : '';
}

/**
 * 원본 이미지 값 → 새 이미지 참조. 외부 URL·data URL은 쓰지 않아요(외부 이미지·base64 금지).
 * 원본 교토 사진(img05/img06, /images/kyoto.jpg)만 앱에 있는 사진으로 바꾸고, 그 밖은 비워서
 * 화면이 자동 생성 그림을 쓰게 해요.
 */
export function mapLegacyImage(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  if (value.startsWith('data:')) return undefined;
  const lower = value.slice(0, 300).toLowerCase();
  if (/^(asset:\/img\/|asset:\/bg\/)[a-z0-9._-]+$/.test(lower)) return value;
  if (lower.includes('img06')) return 'asset:/img/kyoto-b.webp';
  if (lower.includes('img05') || /(^|\/)images\/kyoto\.jpg$/.test(lower)) return 'asset:/img/kyoto-a.webp';
  return undefined;
}

export function isLegacySampleId(id: unknown): boolean {
  return typeof id === 'string' && id.startsWith(LEGACY_SAMPLE_PREFIX);
}

/** "일본·교토", "교토", "Kyoto/Japan" 같은 원본 도시 입력 하나를 목적지로 */
function toDestination(entry: unknown): (Destination & { timezone?: string }) | null {
  const text = str(entry, 120);
  if (!text) return null;
  const parts = text.split(/[·・/>|]/).map((part) => part.trim()).filter(Boolean);
  const city = parts.length > 1 ? (parts[parts.length - 1] ?? text) : text;
  const country = parts.length > 1 ? (parts[0] ?? '') : '';
  const resolved = resolveDestination(city, country);
  const name = resolved.city.slice(0, LIMITS.city);
  if (!name) return null;
  return {
    city: name,
    country: resolved.country.slice(0, LIMITS.city),
    countryCode: resolved.countryCode.slice(0, 3),
    ...coords(resolved.lat, resolved.lng),
    ...(resolved.timezone ? { timezone: resolved.timezone } : {}),
  };
}

/** 요일별 영업시간 → 가장 이른 여는 시각 ~ 가장 늦은 닫는 시각 (요약). 확인 안 된 값으로 둬요. */
function summarizeHours(hours: unknown): { openTime?: string; closeTime?: string } {
  if (!isObj(hours)) return {};
  let open: string | undefined;
  let close: string | undefined;
  for (const key of ['0', '1', '2', '3', '4', '5', '6']) {
    for (const range of arr(hours[key]).slice(0, 20)) {
      if (!isObj(range)) continue;
      const o = range.open;
      const c = range.close === '24:00' ? '23:59' : range.close;
      if (!isValidTime(o) || !isValidTime(c)) continue;
      if (!open || o < open) open = o;
      if (!close || c > close) close = c;
    }
  }
  return open && close ? { openTime: open, closeTime: close } : {};
}

function safeUrl(value: unknown): string | undefined {
  const text = str(value, 500);
  return /^https?:\/\/[^\s"'<>]+$/i.test(text) ? text : undefined;
}

// ───────────────────────── 여행 하나 ─────────────────────────

interface TripContext {
  /** 원본 일정 id → { 새 id, placeId } */
  items: Map<string, { id: string; placeId: string }>;
  /** 원본 방문 id → 새 id */
  visits: Map<string, string>;
}

interface TripDraft {
  draft: Record<string, unknown> & { notes: DayNote[]; name: string; startDate: string; endDate: string };
  ctx: TripContext;
  skipped: SkipReason[];
  label: string;
}

function convertPlace(raw: unknown, now: string): Omit<Place, 'id'> | string {
  if (!isObj(raw)) return '장소 정보가 아니에요';
  const name = str(raw.name, LIMITS.placeName);
  if (!name) return '장소 이름이 없어요';
  const source = raw.provider === 'sample' ? 'sample' : raw.provider === 'google' ? 'provider' : 'manual';
  const noteParts = [str(raw.note, LIMITS.memo)];
  const address = str(raw.address, 200);
  if (address && !noteParts[0]?.includes(address)) noteParts.push(`주소: ${address}`);
  const url = safeUrl(raw.website) ?? safeUrl(raw.sourceUrl);
  const image = mapLegacyImage(raw.image);
  return {
    name,
    city: str(raw.city, LIMITS.city),
    ...coords(raw.lat, raw.lng),
    category: mapCategory(raw.category),
    stayMinutes: clampInt(raw.duration, 10, 720, 60),
    priority: mapPriority(raw.priority),
    ...summarizeHours(raw.hours),
    hoursVerified: false,
    ...(image ? { image } : {}),
    note: noteParts.filter(Boolean).join('\n').slice(0, LIMITS.memo),
    ...(url ? { url } : {}),
    source,
    // 원본 "숙소·집 등 민감한 위치로 표시 (공유 제외)" → 공유에서 빼기
    ...(raw.sensitive === true ? { shareExclude: true } : {}),
    updatedAt: now,
  };
}

function draftTrip(raw: unknown, index: number, options: LegacyConvertOptions): TripDraft | SkipReason {
  const { now } = options;
  if (!isObj(raw)) return { what: `${index + 1}번째 여행`, reason: '여행 정보가 아니에요' };
  const tripId = safeId(raw.id, 'trip', `trip:${index}`);
  const rawName = str(raw.name, 200);
  const label = `여행 ‘${rawName || index + 1}’`;
  if (!tripId) return { what: label, reason: '여행 식별자가 없어요' };

  const rawStart = raw.startDate;
  const rawEnd = raw.endDate;
  if (!isValidDate(rawStart) || !isValidDate(rawEnd)) return { what: label, reason: '여행 날짜를 읽을 수 없어요' };
  // 뒤바뀐 날짜는 버리지 않고 바로잡아요.
  const tripStart: string = rawStart <= rawEnd ? rawStart : rawEnd;
  const tripEnd: string = rawStart <= rawEnd ? rawEnd : rawStart;
  // 원본 한도(730일)를 넘는 기간은 원본도 거부했어요.
  if (diffDays(tripStart, tripEnd) > 730) return { what: label, reason: '여행 기간이 너무 길어요 (730일 초과)' };

  const skipped: SkipReason[] = [];
  const skip = (what: string, reason: string) => skipped.push({ what: `${label} · ${what}`, reason });

  // 목적지
  const destinations: Destination[] = [];
  let zoneFromCity: string | undefined;
  const seenCities = new Set<string>();
  for (const entry of arr(raw.cities).slice(0, 50)) {
    const dest = toDestination(entry);
    if (!dest) continue;
    const key = `${dest.city}|${dest.country}`;
    if (seenCities.has(key)) continue;
    seenCities.add(key);
    const { timezone, ...rest } = dest;
    zoneFromCity ??= timezone;
    if (destinations.length < 12) destinations.push(rest);
    else skip(`도시 ‘${dest.city}’`, '목적지는 12곳까지 담을 수 있어요');
  }

  // 장소
  const places: Place[] = [];
  const placeIds = new Set<string>();
  /** 원본 장소 id → 새 장소 id */
  const placeMap = new Map<string, string>();
  arr(raw.places).forEach((rawPlace, i) => {
    const legacyId = isObj(rawPlace) ? rawPlace.id : undefined;
    const id = safeId(legacyId, 'pl', `${tripId}:place`);
    const what = `장소 ${isObj(rawPlace) && typeof rawPlace.name === 'string' ? `‘${rawPlace.name.slice(0, 40)}’` : `${i + 1}번째`}`;
    if (!id) return skip(what, '장소 식별자가 없어요');
    if (placeIds.has(id)) return skip(what, '같은 식별자의 장소가 이미 있어요');
    if (places.length >= LIMITS.maxPlacesPerTrip) return skip(what, `장소는 여행당 ${LIMITS.maxPlacesPerTrip}개까지 옮길 수 있어요`);
    const converted = convertPlace(rawPlace, now);
    if (typeof converted === 'string') return skip(what, converted);
    const parsed = placeSchema.safeParse({ id, ...converted });
    if (!parsed.success) return skip(what, firstIssue(parsed.error));
    placeIds.add(id);
    if (typeof legacyId === 'string') placeMap.set(legacyId, id);
    places.push(parsed.data);
  });

  if (destinations.length === 0) {
    const fallbackCity = places.find((place) => place.city)?.city;
    const dest = toDestination(fallbackCity ?? '') ?? { city: '여행지 미정', country: '', countryCode: '' };
    const { timezone, ...rest } = dest as Destination & { timezone?: string };
    zoneFromCity ??= timezone;
    destinations.push(rest);
  }

  // 수동 이동 시간 (fromId→toId)
  const manualRoutes = new Map<string, number>();
  for (const route of arr(raw.routes).slice(0, 5000)) {
    if (!isObj(route) || route.source !== 'manual') continue;
    const minutes = finite(route.minutes);
    if (typeof route.fromId !== 'string' || typeof route.toId !== 'string' || minutes === undefined) continue;
    manualRoutes.set(`${route.fromId}→${route.toId}`, Math.min(1440, Math.max(0, Math.round(minutes))));
  }

  // 일정
  const ctx: TripContext = { items: new Map(), visits: new Map() };
  const itemNotes = new Map<string, string[]>();
  const schedule: Array<ScheduleItem & { order: number; legacyPlaceId: string }> = [];
  const scheduleIds = new Set<string>();
  arr(raw.items).forEach((rawItem, i) => {
    const what = `일정 ${i + 1}번째`;
    if (!isObj(rawItem)) return skip(what, '일정 정보가 아니에요');
    const legacyPlaceId = typeof rawItem.placeId === 'string' ? rawItem.placeId : '';
    const resolvedPlaceId = placeMap.get(legacyPlaceId);
    if (!resolvedPlaceId) return skip(what, '연결된 장소를 찾지 못했어요');
    const id = safeId(rawItem.id, 'it', `${tripId}:item:${i}`);
    if (!id) return skip(what, '일정 식별자가 없어요');
    if (scheduleIds.has(id)) return skip(what, '같은 식별자의 일정이 이미 있어요');
    if (!isValidDate(rawItem.date)) return skip(what, '날짜를 읽을 수 없어요');
    if (!isValidTime(rawItem.time)) return skip(what, '시각을 읽을 수 없어요');
    if (schedule.length >= LIMITS.maxScheduleItems) return skip(what, `일정은 여행당 ${LIMITS.maxScheduleItems}개까지 옮길 수 있어요`);
    const place = places.find((item) => item.id === resolvedPlaceId);
    const duration = clampInt(rawItem.duration, 0, 1440, place?.stayMinutes ?? 60);
    const travelSource = rawItem.travelSource === 'manual' ? 'user' : 'estimated';
    const parsed = scheduleItemSchema.safeParse({
      id,
      placeId: resolvedPlaceId,
      date: rawItem.date,
      start: rawItem.time,
      end: addMinutes(rawItem.time, duration),
      fixed: rawItem.locked === true,
      travelMinutes: clampInt(rawItem.travelMinutes, 0, 1440, 0),
      travelSource,
      updatedAt: now,
    });
    if (!parsed.success) return skip(what, firstIssue(parsed.error));
    scheduleIds.add(id);
    schedule.push({ ...parsed.data, order: clampInt(rawItem.order, 0, 100000, i), legacyPlaceId });
    if (typeof rawItem.id === 'string') ctx.items.set(rawItem.id, { id, placeId: resolvedPlaceId });
    const note = str(rawItem.note, 300);
    if (note) {
      const list = itemNotes.get(resolvedPlaceId) ?? [];
      list.push(`일정 메모(${rawItem.date.slice(5)} ${rawItem.time}): ${note}`);
      itemNotes.set(resolvedPlaceId, list);
    }
  });

  // 직접 입력한 이동 시간(routes, source manual) → 같은 날 바로 앞 일정에서 온 구간이면 travelSource 'user'
  const byDate = new Map<string, typeof schedule>();
  for (const item of schedule) {
    const list = byDate.get(item.date) ?? [];
    list.push(item);
    byDate.set(item.date, list);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => (a.start === b.start ? a.order - b.order : a.start < b.start ? -1 : 1));
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const item = list[i];
      if (!prev || !item) continue;
      const minutes = manualRoutes.get(`${prev.legacyPlaceId}→${item.legacyPlaceId}`);
      if (minutes !== undefined) {
        item.travelMinutes = minutes;
        item.travelSource = 'user';
      }
    }
  }

  // 일정 메모는 새 일정에 칸이 없어서 장소 메모 뒤에 붙여요 (지우지 않기 위해)
  const placesWithNotes = places.map((place) => {
    const extra = itemNotes.get(place.id);
    if (!extra) return place;
    return { ...place, note: [place.note, ...extra].filter(Boolean).join('\n').slice(0, LIMITS.memo) };
  });

  // 방문 기록
  const visits: Visit[] = [];
  const visitIds = new Set<string>();
  arr(raw.visits).forEach((rawVisit, i) => {
    const what = `방문 기록 ${i + 1}번째`;
    if (!isObj(rawVisit)) return skip(what, '방문 기록 정보가 아니에요');
    const id = safeId(rawVisit.id, 'vs', `${tripId}:visit:${i}`);
    if (!id) return skip(what, '방문 기록 식별자가 없어요');
    if (visitIds.has(id)) return skip(what, '같은 식별자의 방문 기록이 이미 있어요');
    if (visits.length >= 2000) return skip(what, '방문 기록은 여행당 2000개까지 옮길 수 있어요');
    const linkedItem = typeof rawVisit.itineraryItemId === 'string' ? ctx.items.get(rawVisit.itineraryItemId) : undefined;
    const placeId = (typeof rawVisit.placeId === 'string' ? placeMap.get(rawVisit.placeId) : undefined) ?? linkedItem?.placeId;
    const title = str(rawVisit.name, LIMITS.placeName) || (placeId ? (places.find((place) => place.id === placeId)?.name ?? '') : '');
    const parsed = visitSchema.safeParse({
      id,
      date: rawVisit.date,
      ...(placeId ? { placeId } : {}),
      title,
      ...(isValidTime(rawVisit.time) ? { time: rawVisit.time } : {}),
      memo: str(rawVisit.note, LIMITS.memo),
      updatedAt: now,
    });
    if (!parsed.success) return skip(what, firstIssue(parsed.error));
    visitIds.add(id);
    visits.push(parsed.data);
    if (typeof rawVisit.id === 'string') ctx.visits.set(rawVisit.id, id);
  });

  // 하루 감상 (dayNotes)
  const notes: DayNote[] = [];
  const rawNotes = isObj(raw.dayNotes) ? Object.entries(raw.dayNotes).slice(0, 1000) : [];
  rawNotes.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [date, text] of rawNotes) {
    if (!isValidDate(date) || typeof text !== 'string') {
      skip(`하루 메모 ‘${date.slice(0, 12)}’`, '날짜나 내용을 읽을 수 없어요');
      continue;
    }
    if (!text.trim()) continue;
    if (notes.length >= LIMITS.maxTripDays) {
      skip(`하루 메모 ‘${date}’`, `하루 메모는 여행당 ${LIMITS.maxTripDays}개까지 옮길 수 있어요`);
      continue;
    }
    notes.push({ date, text: text.slice(0, LIMITS.note), updatedAt: now });
  }

  const timezone = isValidTimeZone(raw.timezone) ? raw.timezone : (zoneFromCity ?? 'Asia/Seoul');
  const name = (rawName || destinations[0]?.city || '이전 여행').slice(0, LIMITS.tripName);
  const accommodation = str(raw.accommodation, LIMITS.placeName);
  const author = str(raw.sourceAuthor, 40);
  const cover = mapLegacyImage(raw.cover);

  return {
    label,
    skipped,
    ctx,
    draft: {
      id: tripId,
      name,
      destinations,
      startDate: tripStart,
      endDate: tripEnd,
      timezone,
      ...(cover ? { cover } : {}),
      companionStyle: mapCompanion(raw.companion),
      themes: [],
      companions: [],
      ...(accommodation ? { lodging: { name: accommodation } } : {}),
      dayStart: isValidTime(raw.dayStart) ? raw.dayStart : '09:00',
      dayEnd: isValidTime(raw.dayEnd) ? raw.dayEnd : '21:00',
      archived: raw.status === 'archived',
      isSample: isLegacySampleId(raw.id),
      ...(author ? { origin: { token: str(raw.sourceShareId, 120) || 'legacy', title: name, author } } : {}),
      places: placesWithNotes,
      schedule: schedule.map((item): ScheduleItem => scheduleItemSchema.parse(item)),
      visits,
      notes,
      rev: 0,
      createdAt: now,
      updatedAt: now,
    },
  };
}

function finalize(draft: TripDraft): LegacyTripResult {
  const parsed = tripSchema.safeParse(draft.draft);
  if (!parsed.success) {
    return { trip: null, skipped: [...draft.skipped, { what: draft.label, reason: firstIssue(parsed.error) }] };
  }
  return { trip: parsed.data, skipped: draft.skipped };
}

/** 원본 여행 하나 → 새 여행. 고칠 수 없는 여행이면 trip = null. */
export function convertLegacyTrip(raw: unknown, options: LegacyConvertOptions, index = 0): LegacyTripResult {
  const draft = draftTrip(raw, index, options);
  if ('reason' in draft && !('draft' in draft)) return { trip: null, skipped: [draft] };
  return finalize(draft as TripDraft);
}

/** 원본 여행 목록 → 새 여행 목록. 같은 id가 두 번 나오면 뒤의 것을 빼요. */
export function convertLegacyTrips(raws: unknown, options: LegacyConvertOptions, limit = 2000): LegacyTripsResult {
  const result = convertWithContext(raws, options, limit);
  return { trips: result.trips.map((item) => item.trip), skipped: result.skipped };
}

function convertWithContext(raws: unknown, options: LegacyConvertOptions, limit: number) {
  const trips: Array<{ trip: Trip; ctx: TripContext; legacyId: string }> = [];
  const skipped: SkipReason[] = [];
  const ids = new Set<string>();
  const list = arr(raws);
  list.forEach((raw, index) => {
    if (index >= limit) return;
    const draft = draftTrip(raw, index, options);
    if (!('draft' in draft)) {
      skipped.push(draft);
      return;
    }
    if (ids.has(draft.draft.id as string)) {
      skipped.push({ what: draft.label, reason: '같은 식별자의 여행이 이미 있어요' });
      return;
    }
    const done = finalize(draft);
    skipped.push(...done.skipped);
    if (!done.trip) return;
    ids.add(done.trip.id);
    trips.push({ trip: done.trip, ctx: draft.ctx, legacyId: isObj(raw) && typeof raw.id === 'string' ? raw.id : done.trip.id });
  });
  if (list.length > limit) skipped.push({ what: `여행 ${list.length - limit}개`, reason: `여행은 한 번에 ${limit}개까지 옮길 수 있어요` });
  return { trips, skipped };
}

// ───────────────────────── 앱 상태 전체 (localStorage 봉투) ─────────────────────────

export type LegacyEnvelopeResult =
  | { ok: true; state: Obj; revision: number }
  | { ok: false; reason: string };

/**
 * `ttotteona:v1:{scope}` 값(문자열)을 읽어요. 원본처럼 `{state}`가 없으면 값 자체를 상태로 봐요.
 * 원본 검증기(B15: NaN 설정 하나로 전체를 못 읽던 문제)와 달리 상태의 모양만 확인하고
 * 세부 값은 항목별로 걸러요.
 */
export function readLegacyEnvelope(raw: string | null | undefined, maxChars = 16 * 1024 * 1024): LegacyEnvelopeResult {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: '저장된 값이 없어요' };
  if (raw.length > maxChars) return { ok: false, reason: '저장된 값이 너무 커요' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'JSON을 읽지 못했어요' };
  }
  if (!isObj(value)) return { ok: false, reason: '앱 상태가 아니에요' };
  const state = 'state' in value ? value.state : value;
  if (!isObj(state) || !Array.isArray(state.trips)) return { ok: false, reason: '앱 상태가 아니에요' };
  const revision = clampInt(value.revision, 0, Number.MAX_SAFE_INTEGER, 0);
  return { ok: true, state, revision };
}

/**
 * 원본 앱 상태(AppState v1) → 새 여행 + 사진 후보.
 * - 사진 메모는 사진 정보의 `note`로 옮겨요. 300자를 넘으면 앞 300자를 넣고, 잃지 않도록 전문을
 *   그날의 하루 메모 뒤에도 붙여요.
 * - 원본의 연결 근거(metadata.evidence)는 `evidence`로 옮겨요.
 * - 사진의 일정 연결(itemId)은 그 일정의 장소 연결로 바꿔요.
 */
export function convertLegacyState(state: unknown, options: LegacyConvertOptions): LegacyStateResult {
  if (!isObj(state)) return { trips: [], photos: [], skipped: [{ what: '앱 상태', reason: '앱 상태가 아니에요' }] };
  const converted = convertWithContext(state.trips, options, 2000);
  const skipped = [...converted.skipped];
  const byLegacyId = new Map(converted.trips.map((item) => [item.legacyId, item] as const));
  const photos: LegacyPhotoCandidate[] = [];
  const photoIds = new Set<string>();
  const notesToAdd = new Map<string, Map<string, string[]>>();
  const coverTaken = new Set<string>();

  arr(state.photos).slice(0, 100_000).forEach((raw, i) => {
    const what = `사진 ${isObj(raw) && typeof raw.name === 'string' ? `‘${raw.name.slice(0, 60)}’` : `${i + 1}번째`}`;
    if (!isObj(raw) || typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 200) {
      skipped.push({ what, reason: '사진 식별자가 없어요' });
      return;
    }
    const owner = typeof raw.tripId === 'string' ? byLegacyId.get(raw.tripId) : undefined;
    if (!owner) {
      skipped.push({ what, reason: '사진이 속한 여행을 옮기지 못했어요' });
      return;
    }
    const id = safeId(raw.id, 'ph', 'photo');
    if (!id || photoIds.has(id)) {
      skipped.push({ what, reason: '같은 식별자의 사진이 이미 있어요' });
      return;
    }
    const meta = isObj(raw.metadata) ? raw.metadata : {};
    const item = typeof raw.itemId === 'string' ? owner.ctx.items.get(raw.itemId) : undefined;
    const visitId = typeof raw.visitId === 'string' ? owner.ctx.visits.get(raw.visitId) : undefined;
    const takenAt = typeof meta.originalLocalTime === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(meta.originalLocalTime) ? meta.originalLocalTime : undefined;
    const offset = typeof meta.offset === 'string' && /^[+-]\d{2}:\d{2}$/.test(meta.offset) ? meta.offset : undefined;
    const note = str(raw.note, 1000);
    const evidence = arr(meta.evidence)
      .map((line) => str(line, 200))
      .filter(Boolean)
      .slice(0, 5);
    const parsed = photoMetaSchema.safeParse({
      id,
      tripId: owner.trip.id,
      fileName: str(raw.name, 200) || `${id}.jpg`,
      ...(takenAt ? { takenAt } : {}),
      ...(offset ? { offset } : {}),
      ...coords(meta.lat, meta.lng),
      ...(isValidDate(raw.date) ? { date: raw.date } : {}),
      ...(item ? { placeId: item.placeId } : {}),
      ...(visitId ? { visitId } : {}),
      linkSource: item || visitId ? 'user' : 'none',
      size: clampInt(raw.size, 0, Number.MAX_SAFE_INTEGER, 0),
      hash: str(raw.hash, 80),
      ...(note ? { note: note.slice(0, LIMITS.photoNote) } : {}),
      ...(evidence.length > 0 ? { evidence } : {}),
      createdAt: options.now,
    });
    if (!parsed.success) {
      skipped.push({ what, reason: firstIssue(parsed.error) });
      return;
    }
    photoIds.add(id);
    const isCover = raw.cover === true && !coverTaken.has(owner.trip.id);
    if (isCover) coverTaken.add(owner.trip.id);
    photos.push({ legacyId: raw.id, meta: parsed.data, cover: isCover });
    if (note.length > LIMITS.photoNote && parsed.data.date) {
      const perTrip = notesToAdd.get(owner.trip.id) ?? new Map<string, string[]>();
      const list = perTrip.get(parsed.data.date) ?? [];
      list.push(`사진 메모 전문 · ${parsed.data.fileName}: ${note}`);
      perTrip.set(parsed.data.date, list);
      notesToAdd.set(owner.trip.id, perTrip);
    }
  });

  const trips = converted.trips.map(({ trip }) => {
    const extra = notesToAdd.get(trip.id);
    if (!extra) return trip;
    const notes = [...trip.notes];
    for (const [date, lines] of extra) {
      const index = notes.findIndex((note) => note.date === date);
      const existing = index >= 0 ? notes[index] : undefined;
      if (existing) {
        notes[index] = { ...existing, text: [existing.text, ...lines].join('\n').slice(0, LIMITS.note) };
      } else if (notes.length < LIMITS.maxTripDays) {
        notes.push({ date, text: lines.join('\n').slice(0, LIMITS.note), updatedAt: options.now });
      }
    }
    notes.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const parsed = tripSchema.safeParse({ ...trip, notes });
    return parsed.success ? parsed.data : trip;
  });

  return { trips, photos, skipped };
}

// ───────────────────────── 설정 · 권한 기록 ─────────────────────────

const PERMISSION_MAP: Record<string, PermissionState | undefined> = {
  granted: 'granted',
  limited: 'granted',
  denied: 'denied',
  revoked: 'denied',
  prompt: undefined,
};

/**
 * 원본 설정·차단 목록·권한 기록을 새 설정에 얹어요. 새 앱에서 이미 정한 값은 덮어쓰지 않아요
 * (이름이 비어 있을 때만 닉네임, 권한이 unknown일 때만 권한 기록).
 * 사진 연결 기준(matchDistance·matchMinutes)은 새 앱에서 아직 기본값일 때만, 유한한 숫자일 때만 옮겨요
 * (NaN/null은 무시해요 — B15).
 */
export function mergeLegacyPreferences(
  current: Preferences,
  legacy: { preferences?: unknown; blockedAuthors?: unknown; permissionHistory?: unknown },
): Preferences {
  const prefs = isObj(legacy.preferences) ? legacy.preferences : {};
  const next: Preferences = structuredClone(current);
  const nickname = str(prefs.nickname, 20);
  if (!next.name && nickname && nickname !== LEGACY_DEFAULT_NICKNAME) next.name = nickname;
  if (typeof prefs.notifications === 'boolean' && !current.notifications.enabled) next.notifications.enabled = prefs.notifications;
  if (isValidTime(prefs.quietStart)) next.notifications.quietStart = prefs.quietStart;
  if (isValidTime(prefs.quietEnd)) next.notifications.quietEnd = prefs.quietEnd;
  const atDefault = current.photoMatch.distanceM === PHOTO_MATCH_LIMITS.distanceM.default && current.photoMatch.minutes === PHOTO_MATCH_LIMITS.minutes.default;
  if (atDefault) {
    const clamp = (value: unknown, limits: { min: number; max: number }) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(limits.max, Math.max(limits.min, Math.round(value))) : undefined;
    const distanceM = clamp(prefs.matchDistance, PHOTO_MATCH_LIMITS.distanceM);
    const minutes = clamp(prefs.matchMinutes, PHOTO_MATCH_LIMITS.minutes);
    if (distanceM !== undefined) next.photoMatch.distanceM = distanceM;
    if (minutes !== undefined) next.photoMatch.minutes = minutes;
  }

  const history = isObj(legacy.permissionHistory) ? legacy.permissionHistory : {};
  for (const key of ['photos', 'location', 'notifications'] as const) {
    const value = history[key];
    const mapped = typeof value === 'string' ? PERMISSION_MAP[value] : undefined;
    if (mapped && next.permissions[key] === 'unknown') next.permissions[key] = mapped;
  }

  const blocked = [...next.blockedAuthors];
  const known = new Set(blocked.map((item) => item.id));
  for (const entry of arr(legacy.blockedAuthors).slice(0, 500)) {
    const id = str(entry, 80);
    if (!id || known.has(id) || blocked.length >= 500) continue;
    known.add(id);
    blocked.push({ id, name: /^[a-f0-9-]{36}$/.test(id) ? '차단한 여행자' : id.slice(0, 40) });
  }
  next.blockedAuthors = blocked;
  return next;
}
