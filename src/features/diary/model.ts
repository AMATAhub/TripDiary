/**
 * 다이어리 화면 계산 (React 없는 순수 함수).
 * - 여행·날짜 고르기
 * - "계획과 기록이 한 타임라인": 그날 계획(연두)과 방문·사진(분홍)을 같은 줄에 맞춰 놓기
 */
import { type LocalDate, eachDate, isValidDate } from '@/domain/date';
import { photoLocalMoment } from '@/domain/photoMatch';
import { selectHome, tripStatus, tripToday } from '@/domain/trip';
import type { PhotoMeta, Place, ScheduleItem, Trip, TripStatus, Visit } from '@/domain/types';
import { haystackOf, matchesWords, normalizeText, queryWords, tripTiming } from '@/features/trips/model';

/** ?trip 이 없을 때: 여행 중 → 가장 최근에 다녀온 여행 → 다음 여행 (보관 제외, 없으면 아무 여행) */
export function defaultDiaryTrip(trips: readonly Trip[], now: Date): Trip | undefined {
  const { ongoing, next, past } = selectHome(trips, now);
  return ongoing ?? past[0] ?? next ?? trips[0];
}

export function resolveDiaryDate(trip: Trip, now: Date, requested: string | null, remembered: string | null): LocalDate {
  const inRange = (value: string | null): value is string => !!value && isValidDate(value) && value >= trip.startDate && value <= trip.endDate;
  if (inRange(requested)) return requested;
  if (inRange(remembered)) return remembered;
  const today = tripToday(trip, now);
  if (today >= trip.startDate && today <= trip.endDate) return today;
  return trip.startDate;
}

/**
 * /diary 주소를 어떻게 열지: ?trip= 이 있거나 예전 형식 딥링크(?date= 만 있음)면 여행 하루 보기, 아무것도 없으면 내 다이어리(책장).
 * 예전 링크(`/diary?date=…`)는 여행 중 → 최근 다녀온 여행 → 다음 여행 순으로 고른 여행의 그날로 열어요.
 */
export function diaryView(params: URLSearchParams): 'shelf' | 'trip' {
  return params.get('trip') || params.get('date') ? 'trip' : 'shelf';
}

// ───────────── 내 다이어리 (책장) ─────────────

export interface ShelfEntry {
  trip: Trip;
  status: TripStatus;
  /** 여행 일수 */
  days: number;
  /** 감상·방문·사진 중 하나라도 있는 여행 기간 안의 날 수 */
  recordedDays: number;
  photoCount: number;
  noteCount: number;
  /** 여행지 기준 오늘 (여행 중이면 "오늘 기록하기"가 여는 날) */
  today: LocalDate;
  /** 검색 중: 이름·도시가 아니라 기록 안에서 찾았을 때 찾은 자리 */
  hit?: DiaryHit;
}

/** 다이어리 안에서 찾은 기록 한 줄. 카드에 보여 주고, 누르면 그날로 열어요 */
export interface DiaryHit {
  kind: '감상' | '방문' | '사진 메모' | '계획한 곳';
  date?: LocalDate;
  /** 찾은 단어 앞뒤만 짧게 자른 글 */
  text: string;
}

export interface DiaryShelf {
  /** 여행 중 (맨 위, "오늘 기록하기") */
  ongoing: ShelfEntry[];
  /** 다녀왔는데 아직 기록하지 않은 날이 있는 여행 (최근 것부터) */
  tidy: ShelfEntry[];
  /** 모든 날을 기록한 여행 (최근 것부터) */
  complete: ShelfEntry[];
  /** 떠나기 전 (가까운 것부터). 책장에는 칸이 없고, 예정 여행만 있을 때 안내 문구에만 써요 */
  upcoming: ShelfEntry[];
  /** 보관한 지난 여행 (최근 것부터) */
  archived: ShelfEntry[];
  /** 보관한 예정·여행 중 여행: 책장에는 칸이 없어요(내 여행 › 보관 분류에서 다뤄요) */
  archivedPlans: ShelfEntry[];
}

export function shelfEntry(trip: Trip, photos: readonly PhotoMeta[], now: Date): ShelfEntry {
  const own = photos.filter((photo) => photo.tripId === trip.id);
  const dates = tripDates(trip);
  const recorded = recordedDates(trip, own);
  return {
    trip,
    status: tripStatus(trip, now),
    days: dates.length,
    recordedDays: dates.filter((date) => recorded.has(date)).length,
    photoCount: own.length,
    noteCount: trip.notes.filter((note) => note.text.trim()).length,
    today: tripToday(trip, now),
  };
}

/**
 * 여행마다 표지 한 장: 여행 중 → 정리할(tidy)·다 채운(complete) 지난 여행 → 보관한 여행 (떠나기 전은 따로 모아 둬요).
 * 화면은 tidy·complete를 "다녀온 여행" 한 칸으로 합쳐 보여요(기록을 며칠 했는지로 나누지 않아요).
 * 보관 규칙: 지난 여행을 보관하면 책장의 '보관한 여행', 예정·여행 중 여행을 보관하면 내 여행의 '보관' 분류.
 */
export function buildDiaryShelf(trips: readonly Trip[], photos: readonly PhotoMeta[], now: Date): DiaryShelf {
  const shelf: DiaryShelf = { ongoing: [], tidy: [], complete: [], upcoming: [], archived: [], archivedPlans: [] };
  for (const trip of trips) {
    const entry = shelfEntry(trip, photos, now);
    if (entry.status === 'ongoing') shelf.ongoing.push(entry);
    else if (entry.status === 'upcoming') shelf.upcoming.push(entry);
    else if (entry.status === 'archived') (tripTiming(trip, now) === 'past' ? shelf.archived : shelf.archivedPlans).push(entry);
    else if (entry.days > 0 && entry.recordedDays >= entry.days) shelf.complete.push(entry);
    else shelf.tidy.push(entry);
  }
  const recent = (a: ShelfEntry, b: ShelfEntry) => b.trip.endDate.localeCompare(a.trip.endDate) || a.trip.name.localeCompare(b.trip.name);
  const soon = (a: ShelfEntry, b: ShelfEntry) => a.trip.startDate.localeCompare(b.trip.startDate) || a.trip.name.localeCompare(b.trip.name);
  shelf.ongoing.sort(soon);
  shelf.upcoming.sort(soon);
  shelf.tidy.sort(recent);
  shelf.complete.sort(recent);
  shelf.archived.sort(recent);
  shelf.archivedPlans.sort(soon);
  return shelf;
}

/** 옛 디자인의 검색창은 책장의 표지가 이만큼 있을 때만 보여요 (새 디자인은 한 권만 있어도) */
export const SHELF_SEARCH_MIN = 7;

/** 책장에 표지가 있는 여행 수 (여행 중 + 정리할 + 완성 + 보관한 지난 여행) */
export function shelfSize(shelf: DiaryShelf): number {
  return shelf.ongoing.length + shelf.tidy.length + shelf.complete.length + shelf.archived.length;
}

/** 찾은 글 앞에 남기는 글자 수 · 전체 길이 */
const SNIPPET_LEAD = 12;
const SNIPPET_MAX = 48;

/** 긴 감상에서 찾은 단어 둘레만 잘라요 */
function snippet(raw: string, words: readonly string[]): string {
  const text = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const lower = text.toLocaleLowerCase('ko-KR');
  const at = Math.min(...words.map((word) => lower.indexOf(word)).filter((index) => index >= 0));
  const from = Number.isFinite(at) && at > SNIPPET_LEAD ? at - SNIPPET_LEAD : 0;
  // 낱말 중간에서 자르지 않게 다음 띄어쓰기부터 보여요 (찾은 단어 앞에 띄어쓰기가 있을 때만)
  const space = from > 0 ? text.indexOf(' ', from) : -1;
  const start = space >= 0 && space < at ? space + 1 : from;
  const end = start + SNIPPET_MAX;
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

/** 다이어리 안의 글: 감상 → 방문(이름·메모) → 사진 메모 → 일정에 넣은 곳 */
function diaryTexts(trip: Trip, photos: readonly PhotoMeta[]): DiaryHit[] {
  const names = new Map(trip.places.map((place) => [place.id, place.name]));
  return [
    ...trip.notes.map((note): DiaryHit => ({ kind: '감상', date: note.date, text: note.text })),
    ...trip.visits.map((visit): DiaryHit => ({ kind: '방문', date: visit.date, text: `${visit.title} ${visit.memo}` })),
    ...photos.map((photo): DiaryHit => ({ kind: '사진 메모', date: photo.date, text: photo.note ?? '' })),
    ...trip.schedule.map((item): DiaryHit => ({ kind: '계획한 곳', date: item.date, text: names.get(item.placeId) ?? '' })),
  ].filter((line) => line.text.trim() !== '');
}

/**
 * 책장을 여행 이름·도시와 다이어리 안의 글(감상·방문·사진 메모·일정에 넣은 곳)로 걸러요.
 * 공백으로 나눈 단어가 모두 들어 있어야 해요. 이름·도시만으로 맞지 않으면 찾은 기록 한 줄(hit)을 붙여요.
 */
export function filterShelf(shelf: DiaryShelf, query: string, photos: readonly PhotoMeta[] = []): DiaryShelf {
  const words = queryWords(query);
  if (words.length === 0) return shelf;
  const photosOf = new Map<string, PhotoMeta[]>();
  for (const photo of photos) {
    if (!photo.note) continue;
    const own = photosOf.get(photo.tripId);
    if (own) own.push(photo);
    else photosOf.set(photo.tripId, [photo]);
  }
  const match = (entry: ShelfEntry): ShelfEntry[] => {
    const head = haystackOf(entry.trip);
    if (matchesWords(head, words)) return [entry];
    // 이름·도시에 없는 단어는 기록에서 찾아요 ("파리 크루아상" = 파리 여행의 크루아상 감상)
    const rest = words.filter((word) => !head.includes(word));
    const lines = diaryTexts(entry.trip, photosOf.get(entry.trip.id) ?? []).map((line) => ({ line, key: normalizeText(line.text) }));
    if (!rest.every((word) => lines.some(({ key }) => key.includes(word)))) return [];
    const best = lines.find(({ key }) => matchesWords(key, rest)) ?? lines.find(({ key }) => rest.some((word) => key.includes(word)));
    return best ? [{ ...entry, hit: { ...best.line, text: snippet(best.line.text, rest) } }] : [];
  };
  const keep = (list: ShelfEntry[]) => list.flatMap(match);
  return { ongoing: keep(shelf.ongoing), tidy: keep(shelf.tidy), complete: keep(shelf.complete), upcoming: shelf.upcoming, archived: keep(shelf.archived), archivedPlans: shelf.archivedPlans };
}

/** 그날 계획한 곳 수 */
export function plannedCount(trip: Trip, date: LocalDate): number {
  return trip.schedule.filter((item) => item.date === date).length;
}

/** 사진의 여행지 현지 시각 (없으면 undefined) */
export function photoTime(photo: PhotoMeta, timeZone: string): string | undefined {
  return photoLocalMoment(photo, timeZone)?.time;
}

/** 그날 저장한 감상이 있는지 (빈칸·공백만은 없는 것으로). 책장의 기록 판정(recordedDates)과 같은 기준이에요 */
export function hasDayNote(trip: Pick<Trip, 'notes'>, date: LocalDate): boolean {
  return trip.notes.some((note) => note.date === date && note.text.trim() !== '');
}

/** 기록(감상·방문·사진)이 있는 날짜 */
export function recordedDates(trip: Trip, photos: readonly PhotoMeta[]): Set<LocalDate> {
  const out = new Set<LocalDate>();
  trip.notes.forEach((note) => note.text.trim() && out.add(note.date));
  trip.visits.forEach((visit) => out.add(visit.date));
  photos.forEach((photo) => photo.date && out.add(photo.date));
  return out;
}

export interface TimelineRow {
  key: string;
  /** 줄 정렬·표시 시각 */
  time?: string;
  place?: Place;
  plan?: ScheduleItem;
  visits: Visit[];
  photos: PhotoMeta[];
}

/**
 * 줄의 상태 칩 (PRD AC-ID1-1): 계획만 = "계획"(연두), 방문 기록이나 사진이 붙은 계획 = "다녀옴"(분홍),
 * 계획에 없던 방문·사진 = "계획 밖"(분홍).
 */
export type RowStatus = 'planned' | 'visited' | 'off-plan';

export const ROW_STATUS_LABEL: Record<RowStatus, string> = { planned: '계획', visited: '다녀옴', 'off-plan': '계획 밖' };

export function timelineRowStatus(row: Pick<TimelineRow, 'plan' | 'visits' | 'photos'>): RowStatus {
  if (!row.plan) return 'off-plan';
  return row.visits.length > 0 || row.photos.length > 0 ? 'visited' : 'planned';
}

export interface DayTimeline {
  rows: TimelineRow[];
  /** 일정·방문에 묶이지 않은 그날 사진 */
  loose: PhotoMeta[];
  plannedCount: number;
}

/**
 * 그날의 계획·방문·사진을 한 줄씩 맞춰요.
 * 같은 장소의 계획과 방문 기록은 같은 줄에 놓여서 "가려던 곳"과 "다녀온 곳"이 나란히 보여요.
 */
export function buildDayTimeline(trip: Trip, date: LocalDate, photos: readonly PhotoMeta[]): DayTimeline {
  const rows: TimelineRow[] = [];
  const byPlace = new Map<string, TimelineRow>();
  const byVisit = new Map<string, TimelineRow>();
  const byPlan = new Map<string, TimelineRow>();
  const placeOf = (id: string | undefined) => (id ? trip.places.find((place) => place.id === id) : undefined);

  const plans = trip.schedule.filter((item) => item.date === date).sort((a, b) => a.start.localeCompare(b.start));
  for (const plan of plans) {
    const row: TimelineRow = { key: `plan:${plan.id}`, time: plan.start, place: placeOf(plan.placeId), plan, visits: [], photos: [] };
    rows.push(row);
    byPlan.set(plan.id, row);
    if (!byPlace.has(plan.placeId)) byPlace.set(plan.placeId, row);
  }

  const visits = trip.visits.filter((visit) => visit.date === date).sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
  for (const visit of visits) {
    // "다녀왔어요"로 남긴 기록은 그 계획 줄에 (같은 장소를 하루에 두 번 가도 맞는 줄에) 붙어요
    let row = (visit.scheduleItemId ? byPlan.get(visit.scheduleItemId) : undefined) ?? (visit.placeId ? byPlace.get(visit.placeId) : undefined);
    if (!row) {
      row = { key: `visit:${visit.id}`, time: visit.time, place: placeOf(visit.placeId), visits: [], photos: [] };
      rows.push(row);
      if (visit.placeId) byPlace.set(visit.placeId, row);
    }
    row.visits.push(visit);
    byVisit.set(visit.id, row);
  }

  const loose: PhotoMeta[] = [];
  const dayPhotos = photos
    .filter((photo) => photo.date === date)
    .map((photo) => ({ photo, time: photoTime(photo, trip.timezone) }))
    .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.photo.createdAt.localeCompare(b.photo.createdAt));
  for (const { photo, time } of dayPhotos) {
    let row = (photo.visitId ? byVisit.get(photo.visitId) : undefined) ?? (photo.placeId ? byPlace.get(photo.placeId) : undefined);
    if (!row && photo.placeId) {
      const place = placeOf(photo.placeId);
      if (place) {
        row = { key: `place:${place.id}`, time, place, visits: [], photos: [] };
        rows.push(row);
        byPlace.set(place.id, row);
      }
    }
    if (row) row.photos.push(photo);
    else loose.push(photo);
  }

  rows.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
  return { rows, loose, plannedCount: plans.length };
}

export interface DaySummary {
  /** 계획한 곳 */
  planned: number;
  /** 계획한 곳 중 다녀온 곳 (방문 기록이나 연결된 사진이 있는 계획 줄) */
  plannedVisited: number;
  /** 계획에 없던 다녀온 곳 */
  extraVisited: number;
  /** 다녀온 곳 전체 = plannedVisited + extraVisited ("다녀옴" 숫자) */
  visited: number;
  photos: number;
}

/** "이 날 한눈에" 숫자와 문장이 모두 이 한 곳에서 나와요 (같은 타임라인 기준) */
export function summarizeDay(trip: Trip, date: LocalDate, photos: readonly PhotoMeta[]): DaySummary {
  const { rows, plannedCount } = buildDayTimeline(trip, date, photos);
  const visitedRows = rows.filter((row) => row.visits.length > 0 || (row.photos.length > 0 && (row.plan || row.place)));
  const plannedVisited = visitedRows.filter((row) => row.plan).length;
  const extraVisited = visitedRows.length - plannedVisited;
  return {
    planned: plannedCount,
    plannedVisited,
    extraVisited,
    visited: visitedRows.length,
    photos: photos.filter((photo) => photo.date === date).length,
  };
}

export function tripDates(trip: Trip): LocalDate[] {
  return eachDate(trip.startDate, trip.endDate);
}

/** 감상 노트 넣기·고치기·지우기 (빈 글이면 지워요) */
export function upsertNote(trip: Trip, date: LocalDate, text: string, stamp: string): Trip {
  const others = trip.notes.filter((note) => note.date !== date);
  const notes = text.trim() ? [...others, { date, text, updatedAt: stamp }].sort((a, b) => a.date.localeCompare(b.date)) : others;
  return { ...trip, notes, updatedAt: stamp };
}

/** 사진 연결 상태를 사람이 읽는 말로 */
export function photoLinkLabel(trip: Trip, photo: PhotoMeta): string {
  const visit = photo.visitId ? trip.visits.find((item) => item.id === photo.visitId) : undefined;
  if (visit) return visit.title;
  const place = photo.placeId ? trip.places.find((item) => item.id === photo.placeId) : undefined;
  if (place) return place.name;
  return '날짜에만 담김';
}

// ───────────── 연결 대상 고르기 (가져오기 검토·라이트박스 공용) ─────────────

export interface LinkOption {
  value: string;
  label: string;
}

/** 그날 붙일 수 있는 곳: 날짜에만 → 그날 방문 기록 → 그날 계획 장소 → 나머지 담은 장소 */
export function linkOptions(trip: Trip, date: LocalDate | undefined): LinkOption[] {
  const out: LinkOption[] = [{ value: 'none', label: '날짜에만 담기' }];
  if (!date) return out;
  const seen = new Set<string>();
  trip.visits
    .filter((visit) => visit.date === date)
    .forEach((visit) => out.push({ value: `visit:${visit.id}`, label: `${visit.time ? `${visit.time} ` : ''}${visit.title} · 방문 기록` }));
  trip.schedule
    .filter((item) => item.date === date)
    .sort((a, b) => a.start.localeCompare(b.start))
    .forEach((item) => {
      if (seen.has(item.placeId)) return;
      seen.add(item.placeId);
      const place = trip.places.find((p) => p.id === item.placeId);
      if (place) out.push({ value: `place:${place.id}`, label: `${item.start} ${place.name} · 계획` });
    });
  trip.places
    .filter((place) => !seen.has(place.id) && place.category !== '숙소')
    .forEach((place) => out.push({ value: `place:${place.id}`, label: `${place.name} · 담은 장소` }));
  return out;
}

export interface LinkTarget {
  placeId?: string;
  visitId?: string;
  label: string;
}

/** 'place:<id>' | 'visit:<id>' | 'none' → 연결 대상 */
export function targetFromValue(trip: Trip, date: LocalDate | undefined, value: string): LinkTarget | null {
  if (value.startsWith('visit:')) {
    const visit = trip.visits.find((item) => item.id === value.slice(6));
    return visit ? { visitId: visit.id, placeId: visit.placeId, label: visit.title } : null;
  }
  if (value.startsWith('place:')) {
    const place = trip.places.find((item) => item.id === value.slice(6));
    if (!place) return null;
    const visits = date ? trip.visits.filter((visit) => visit.date === date && visit.placeId === place.id) : [];
    return { placeId: place.id, visitId: visits.length === 1 ? visits[0]?.id : undefined, label: place.name };
  }
  return null;
}

export function valueFromLink(link: { placeId?: string; visitId?: string } | null | undefined): string {
  if (!link) return 'none';
  if (link.visitId) return `visit:${link.visitId}`;
  if (link.placeId) return `place:${link.placeId}`;
  return 'none';
}
