/**
 * "이렇게 다니셨어요" 미리보기에서 사용자가 고친 것(나누기·합치기·다른 날로·장소 바꾸기·확인)을 엔진 결과 위에 덧씌우고,
 * 저장할 사진 메타·방문 기록 계획을 만드는 순수 함수예요 (React 없음, 아무것도 저장하지 않아요).
 *
 * 고친 것은 사진 id로 가리켜요: 기기 시계 보정·새벽 사진 답처럼 엔진을 다시 돌려도(머문 곳 id가 바뀌어도) 그대로 다시 적용돼요.
 * 더는 맞지 않는 고침(가리키던 사진이 다른 묶음으로 갔거나 빠짐)은 조용히 건너뛰어요.
 */
import { type LocalDate, addDays } from '@/domain/date';
import { type Confidence, type FlowDay, type FlowMove, type FlowQuestion, type FlowStop, type MoveMode, type TripFlow, moveMode, splitStopId } from '@/domain/photoFlow';
import { haversineKm } from '@/domain/geo';
import type { PhotoMeta, Trip } from '@/domain/types';

export type StopPlace = NonNullable<FlowStop['place']>;

export type FlowOp =
  /** 이 사진부터 새 머문 곳으로 나눠요 */
  | { kind: 'split'; photoId: string }
  /** 이 사진이 있는 머문 곳을 같은 날 바로 앞 머문 곳과 합쳐요 */
  | { kind: 'merge'; photoId: string }
  /** 고른 머문 곳들(각각 사진 하나로 가리켜요)을 날마다 한 곳으로 합쳐요 — 같은 날 순서에서 처음 고른 곳부터 마지막 고른 곳까지 */
  | { kind: 'merge-many'; photoIds: string[] }
  /** 이 사진이 있는 머문 곳을 다른 날로 옮겨요 */
  | { kind: 'move-stop'; photoId: string; date: LocalDate }
  /** 위치 없는 사진을 다른 날로 옮겨요 */
  | { kind: 'move-photos'; photoIds: string[]; date: LocalDate }
  /** 머문 곳의 장소를 바꾸거나(null = 이름 없는 곳으로) 정해요 — 사용자가 고른 것으로 봐요 */
  | { kind: 'place'; photoId: string; place: StopPlace | null }
  /** 엔진이 제안한 장소가 맞다고 확인해요 */
  | { kind: 'confirm'; photoId: string };

export interface EditedFlow {
  flow: TripFlow;
  /** 사용자가 장소를 고르거나 확인한 머문 곳 id */
  userPlaced: Set<string>;
  /** 나누기·합치기·옮기기로 모양을 바꾼 머문 곳 id */
  reshaped: Set<string>;
  /** 사용자가 다른 날로 옮긴 머문 곳 id */
  moved: Set<string>;
  /** 사용자가 직접 나눈 자리 (새 머문 곳의 첫 사진 id) — 같은 곳이었는지 다시 묻지 않아요 */
  splitAt: Set<string>;
}

/** 머문 곳을 가리키는 오래 가는 열쇠: 첫 사진 id */
export const stopKey = (stop: Pick<FlowStop, 'photoIds' | 'id'>): string => stop.photoIds[0] ?? stop.id;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function cloneFlow(flow: TripFlow): TripFlow {
  return {
    ...flow,
    days: flow.days.map((day) => ({ ...day, stops: day.stops.map((stop) => ({ ...stop, photoIds: [...stop.photoIds], reasons: [...stop.reasons] })), moves: [...day.moves], dayOnlyPhotoIds: [...day.dayOnlyPhotoIds], skippedPlaceIds: [...day.skippedPlaceIds] })),
  };
}

function findStop(flow: TripFlow, photoId: string): { day: FlowDay; index: number; stop: FlowStop } | null {
  for (const day of flow.days) {
    const index = day.stops.findIndex((stop) => stop.photoIds.includes(photoId));
    if (index >= 0) return { day, index, stop: day.stops[index] as FlowStop };
  }
  return null;
}

function dayFor(flow: TripFlow, date: LocalDate): FlowDay {
  let day = flow.days.find((item) => item.date === date);
  if (!day) {
    day = { date, stops: [], moves: [], dayOnlyPhotoIds: [], skippedPlaceIds: [] };
    flow.days.push(day);
    flow.days.sort((a, b) => a.date.localeCompare(b.date));
  }
  return day;
}

function lowest(a: Confidence, b: Confidence): Confidence {
  const rank: Record<Confidence, number> = { high: 2, medium: 1, low: 0 };
  return rank[a] <= rank[b] ? a : b;
}

/**
 * 사진들로 머문 곳의 자리를 다시 정해요. 엔진과 같은 규칙: 진짜 GPS → 짐작한 위치 → 자리만 잡은 좌표 순으로 가장 확실한 것만 써요.
 * 위치 있는 사진이 하나도 없으면 원래 자리를 그대로 둬요.
 */
function reshapedTo(flow: TripFlow, stop: FlowStop, photoIds: string[]): FlowStop {
  const ids = new Set(photoIds);
  const photos = flow.resolved.filter((photo) => ids.has(photo.id));
  const located = photos.filter((photo) => photo.lat !== undefined && photo.lng !== undefined);
  const real = located.filter((photo) => !photo.approx && !photo.guess);
  const guessed = located.filter((photo) => photo.guess);
  const points = real.length > 0 ? real : guessed.length > 0 ? guessed : located;
  const next: FlowStop = { ...stop, photoIds };
  delete next.approx;
  delete next.guess;
  if (photos.length > 0 && photos.every((photo) => photo.approx)) next.approx = true;
  else if (real.length === 0 && guessed.length > 0) next.guess = true;
  if (next.approx || next.guess) next.confidence = 'low';
  if (points.length === 0) return next;
  const mean = (key: 'lat' | 'lng') => Number((points.reduce((sum, photo) => sum + (photo[key] as number), 0) / points.length).toFixed(5));
  return { ...next, lat: mean('lat'), lng: mean('lng') };
}

/** 이어진 두 머문 곳을 한 곳으로 (앞 곳의 시작 → 뒤 곳의 끝, 자정을 넘어도 그대로) */
function joinStops(flow: TripFlow, prev: FlowStop, stop: FlowStop): FlowStop {
  const place = prev.place ?? stop.place;
  const merged: FlowStop = {
    ...prev,
    end: stop.end,
    kind: prev.kind === 'lodging' || stop.kind === 'lodging' ? 'lodging' : 'stop',
    // 위치를 모르는 곳은 자리를 보태지 않아요 → 확실한 쪽의 신뢰도를 따라요
    confidence: !!prev.approx === !!stop.approx ? lowest(prev.confidence, stop.confidence) : prev.approx ? stop.confidence : prev.confidence,
    reasons: [...new Set([...prev.reasons, ...stop.reasons])],
    ...(place ? { place } : {}),
  };
  return reshapedTo(flow, merged, [...prev.photoIds, ...stop.photoIds]);
}

function timeOf(flow: TripFlow, photoId: string): string | undefined {
  return flow.resolved.find((item) => item.id === photoId)?.local?.time;
}

function instantOf(flow: TripFlow, photoId: string | undefined): number | undefined {
  return photoId ? flow.resolved.find((item) => item.id === photoId)?.instant : undefined;
}

/** 머문 곳 정렬 열쇠: 시각(분). 자정 넘은 새벽 머문 곳(전날에 붙인 곳)은 하루를 더해 전날 밤 뒤에 와요. */
function stopOrder(flow: TripFlow, stop: FlowStop): number {
  return minutesOf(stop.start) + (nextDay(flow, stop, stop.photoIds[0]) ? 1440 : 0);
}

/** 앞 머문 곳 끝 → 다음 머문 곳 시작 (분). 순간을 알면 그 차이, 아니면 시각 차이(자정을 넘으면 하루를 더해요) */
function gapMinutes(flow: TripFlow, from: FlowStop, to: FlowStop): number {
  const a = instantOf(flow, from.photoIds.at(-1));
  const b = instantOf(flow, to.photoIds[0]);
  if (a !== undefined && b !== undefined) return Math.max(0, Math.round((b - a) / 60_000));
  const diff = minutesOf(to.start) - minutesOf(from.end);
  return diff >= 0 ? diff : diff + 1440;
}

/** 이 사진이 그날(stop.date) 다음 날 새벽(06시 전)에 찍혔는지 — 자정 넘은 새벽 사진을 전날에 붙인 경우.
 *  사용자가 다른 날로 옮긴 머문 곳은 여기에 들지 않아요(그날의 시각으로 봐요). */
function nextDay(flow: TripFlow, stop: FlowStop, photoId: string | undefined): boolean {
  const local = photoId ? flow.resolved.find((item) => item.id === photoId)?.local : undefined;
  return !!local && local.date === addDays(stop.date, 1) && minutesOf(local.time) < 360;
}

/** "10:00–11:00", 자정을 넘으면 "23:40 – 다음 날 01:10", 통째로 새벽이면 "다음 날 00:30" */
export function stopTimeText(stop: FlowStop, flow: TripFlow): string {
  const startNext = nextDay(flow, stop, stop.photoIds[0]);
  const endNext = !startNext && (nextDay(flow, stop, stop.photoIds.at(-1)) || stop.end < stop.start);
  const start = `${startNext ? '다음 날 ' : ''}${stop.start}`;
  if (stop.end === stop.start && !endNext) return start;
  return endNext ? `${start} – 다음 날 ${stop.end}` : `${start}–${stop.end}`;
}

function applyOne(flow: TripFlow, op: FlowOp, edited: EditedFlow): void {
  switch (op.kind) {
    case 'split': {
      const found = findStop(flow, op.photoId);
      if (!found) return;
      const { day, index, stop } = found;
      const at = stop.photoIds.indexOf(op.photoId);
      if (at <= 0) return;
      const before = stop.photoIds.slice(0, at);
      const after = stop.photoIds.slice(at);
      const head = reshapedTo(flow, { ...stop, coverPhotoId: before.includes(stop.coverPhotoId) ? stop.coverPhotoId : (before[0] as string), end: timeOf(flow, before.at(-1) as string) ?? stop.end }, before);
      const tail = reshapedTo(flow, {
        ...stop,
        // 여러 번 나눠도 저장 id 한도(80자) 안 (넘으면 저장할 때 stopId가 버려져요)
        id: splitStopId(stop.id, op.photoId),
        coverPhotoId: after.includes(stop.coverPhotoId) ? stop.coverPhotoId : op.photoId,
        start: timeOf(flow, op.photoId) ?? stop.start,
        kind: stop.kind,
      }, after);
      if (stop.kind === 'lodging') head.kind = 'stop';
      day.stops.splice(index, 1, head, tail);
      edited.reshaped.add(head.id).add(tail.id);
      edited.splitAt.add(op.photoId);
      if (edited.userPlaced.has(stop.id)) edited.userPlaced.add(tail.id);
      return;
    }
    case 'merge': {
      const found = findStop(flow, op.photoId);
      if (!found || found.index === 0) return;
      const { day, index, stop } = found;
      const prev = day.stops[index - 1] as FlowStop;
      const merged = joinStops(flow, prev, stop);
      day.stops.splice(index - 1, 2, merged);
      edited.reshaped.add(merged.id);
      if (edited.userPlaced.has(stop.id) && !prev.place) edited.userPlaced.add(merged.id);
      return;
    }
    case 'merge-many': {
      const picked = new Set(op.photoIds);
      for (const day of flow.days) {
        const at = day.stops.flatMap((stop, index) => (stop.photoIds.some((id) => picked.has(id)) ? [index] : []));
        const first = at[0];
        const last = at.at(-1);
        if (first === undefined || last === undefined || first === last) continue;
        const range = day.stops.slice(first, last + 1);
        // 사용자가 장소를 정한 곳이 있으면 그 장소를 남겨요
        const chosen = range.find((stop) => stop.place && edited.userPlaced.has(stop.id));
        const merged = range.slice(1).reduce((prev, stop) => joinStops(flow, prev, stop), range[0] as FlowStop);
        if (chosen?.place) merged.place = chosen.place;
        day.stops.splice(first, range.length, merged);
        edited.reshaped.add(merged.id);
        if (chosen) edited.userPlaced.add(merged.id);
      }
      return;
    }
    case 'move-stop': {
      const found = findStop(flow, op.photoId);
      if (!found || found.day.date === op.date) return;
      found.day.stops.splice(found.index, 1);
      const target = dayFor(flow, op.date);
      const moved: FlowStop = { ...found.stop, date: op.date };
      target.stops.push(moved);
      target.stops.sort((a, b) => stopOrder(flow, a) - stopOrder(flow, b));
      // 다른 날로 옮긴 곳은 엔진의 장소 맞추기(그날 일정 시각)·근거가 더는 맞지 않아요 → 자동 연결로 저장하지 않아요
      edited.reshaped.add(moved.id);
      edited.moved.add(moved.id);
      return;
    }
    case 'move-photos': {
      const ids = new Set(op.photoIds);
      for (const day of flow.days) day.dayOnlyPhotoIds = day.dayOnlyPhotoIds.filter((id) => !ids.has(id));
      const target = dayFor(flow, op.date);
      target.dayOnlyPhotoIds.push(...op.photoIds.filter((id) => !target.dayOnlyPhotoIds.includes(id)));
      return;
    }
    case 'place': {
      const found = findStop(flow, op.photoId);
      if (!found) return;
      if (op.place) found.stop.place = { ...op.place };
      else delete found.stop.place;
      edited.userPlaced.add(found.stop.id);
      return;
    }
    case 'confirm': {
      const found = findStop(flow, op.photoId);
      if (!found?.stop.place) return;
      edited.userPlaced.add(found.stop.id);
      return;
    }
  }
}

/** 하루의 이동 구간을 다시 맞춰요: 엔진이 준 구간은 그대로, 새로 생겼거나 앞뒤 곳의 모양이 바뀐 구간은 같은 규칙으로 다시 어림해요 */
function relinkMoves(flow: TripFlow, day: FlowDay, original: readonly FlowMove[], reshaped: ReadonlySet<string>): FlowMove[] {
  return day.stops.slice(1).map((stop, index) => {
    const from = day.stops[index] as FlowStop;
    const known = reshaped.has(from.id) || reshaped.has(stop.id) ? undefined : original.find((move) => move.fromStopId === from.id && move.toStopId === stop.id);
    if (known) return known;
    const km = Math.round(haversineKm(from, stop) * 10) / 10;
    const minutes = gapMinutes(flow, from, stop);
    if (from.approx || stop.approx) return { fromStopId: from.id, toStopId: stop.id, km, minutes, mode: 'unknown', approx: true };
    return { fromStopId: from.id, toStopId: stop.id, km, minutes, mode: moveMode(km, minutes, from, stop) };
  });
}

export function applyOps(source: TripFlow, ops: readonly FlowOp[]): EditedFlow {
  const flow = cloneFlow(source);
  const edited: EditedFlow = { flow, userPlaced: new Set(), reshaped: new Set(), moved: new Set(), splitAt: new Set() };
  for (const op of ops) applyOne(flow, op, edited);
  const moves = source.days.flatMap((day) => day.moves);
  flow.days = flow.days.filter((day) => day.stops.length > 0 || day.dayOnlyPhotoIds.length > 0 || day.skippedPlaceIds.length > 0);
  for (const day of flow.days) day.moves = relinkMoves(flow, day, moves, edited.reshaped);
  return edited;
}

// ───────────── 확인할 것 (애매한 것만 모아서) ─────────────

export type ReviewItem =
  | { kind: 'question'; key: string; question: FlowQuestion }
  /** 엔진이 장소를 제안했지만 확실하지 않은 머문 곳: "맞아요 / 아니에요" */
  | { kind: 'place'; key: string; stop: FlowStop }
  /** 가까운 두 머문 곳이 사실 넓은 한 곳인지: "같은 곳이에요 / 다른 곳이에요" */
  | SamePlaceItem;

export interface SamePlaceItem {
  kind: 'same-place';
  key: string;
  before: FlowStop;
  after: FlowStop;
  /** 앞 곳 마지막 사진 → 뒤 곳 첫 사진 */
  meters: number;
  minutes: number;
}

/**
 * 이 안에서 이어진 두 곳은 위치·시각만으로 "넓은 한 곳"인지 "가까운 두 곳"인지 가릴 수 없어서 물어봐요.
 * 가상 여행으로 재 보니 더 멀리까지 물으면 질문만 크게 늘었어요.
 */
export const SAME_PLACE_ASK_M = 300;
export const SAME_PLACE_ASK_MIN = 60;

/** 같은 날 이어진 두 머문 곳 중 같은 곳인지 물어볼 것 (진짜 위치·시각을 아는 곳만) */
export function samePlaceItems({ flow, moved, splitAt }: EditedFlow): SamePlaceItem[] {
  const photos = new Map(flow.resolved.map((photo) => [photo.id, photo]));
  const located = (ids: readonly string[]) => ids.flatMap((id) => {
    const photo = photos.get(id);
    return photo && !photo.approx && !photo.guess && photo.lat !== undefined && photo.lng !== undefined ? [{ lat: photo.lat, lng: photo.lng }] : [];
  });
  const unsure = (stop: FlowStop) => !!stop.approx || !!stop.guess || !!stop.estimatedTime || moved.has(stop.id);
  return flow.days.flatMap((day) => day.stops.slice(1).flatMap((after, index): SamePlaceItem[] => {
    const before = day.stops[index] as FlowStop;
    if (unsure(before) || unsure(after) || splitAt.has(stopKey(after))) return [];
    // 숙소와 그 옆, 서로 다른 장소로 맞은 두 곳은 다른 곳이에요
    if (before.kind !== after.kind || (before.place && after.place && before.place.id !== after.place.id)) return [];
    const from = located(before.photoIds).at(-1);
    const to = located(after.photoIds)[0];
    if (!from || !to) return [];
    const meters = Math.round(haversineKm(from, to) * 1000);
    const minutes = gapMinutes(flow, before, after);
    if (meters > SAME_PLACE_ASK_M || minutes > SAME_PLACE_ASK_MIN) return [];
    return [{ kind: 'same-place', key: `same:${stopKey(after)}`, before, after, meters, minutes }];
  }));
}

export function questionKey(question: FlowQuestion): string {
  switch (question.kind) {
    case 'late-night':
      return `late:${question.date}:${question.photoIds[0] ?? ''}`;
    case 'ambiguous-place':
      return `place:${question.stopId}`;
    case 'device-clock':
      return `clock:${question.device}`;
  }
}

export interface ReviewState {
  /** 답했거나 넘긴 질문 열쇠 */
  answered: ReadonlySet<string>;
  lateNightMode?: 'previous-day' | 'same-day';
  deviceOffsets: Readonly<Record<string, number>>;
}

/** 아직 답하지 않은 것만 (질문 → 같은 곳인지 → 확인할 장소 순) */
export function pendingReview(edited: EditedFlow, state: ReviewState): ReviewItem[] {
  const { flow, userPlaced } = edited;
  const items: ReviewItem[] = [];
  const stopIds = new Set(flow.days.flatMap((day) => day.stops.map((stop) => stop.id)));
  const ambiguousStops = new Set<string>();
  for (const question of flow.questions) {
    const key = questionKey(question);
    if (state.answered.has(key)) continue;
    if (question.kind === 'late-night' && state.lateNightMode) continue;
    if (question.kind === 'device-clock' && state.deviceOffsets[question.device] !== undefined) continue;
    if (question.kind === 'ambiguous-place') {
      if (!stopIds.has(question.stopId) || userPlaced.has(question.stopId)) continue;
      ambiguousStops.add(question.stopId);
    }
    items.push({ kind: 'question', key, question });
  }
  items.push(...samePlaceItems(edited).filter((item) => !state.answered.has(item.key)));
  for (const day of flow.days) {
    for (const stop of day.stops) {
      if (!stop.place || stop.confidence === 'high' || userPlaced.has(stop.id) || ambiguousStops.has(stop.id)) continue;
      const key = `confirm:${stopKey(stop)}`;
      if (state.answered.has(key)) continue;
      items.push({ kind: 'place', key, stop });
    }
  }
  return items;
}

// ───────────── 저장 계획 ─────────────

/** 장소를 자동으로 붙여도 되는지: 확신 높음 + 사용자가 모양을 바꾸지 않음 */
export function autoLinked(stop: FlowStop, edited: EditedFlow): boolean {
  return !!stop.place && stop.confidence === 'high' && !edited.userPlaced.has(stop.id) && !edited.reshaped.has(stop.id);
}

/** 머문 곳이 장소와 이어질지: 자동이거나, 사용자가 고르거나 확인했거나, 직접 나누고 합치며 그 장소를 남겨 둔 곳 */
export function placeLinked(stop: FlowStop, edited: EditedFlow): boolean {
  return !!stop.place && (autoLinked(stop, edited) || edited.userPlaced.has(stop.id) || (edited.reshaped.has(stop.id) && stop.confidence === 'high'));
}

/** "다녀옴으로 남기기" 기본값: 확신 높고 장소 이름이 있는 곳만 켜요 (숙소는 꺼요) */
export function defaultVisit(stop: FlowStop): boolean {
  return stop.confidence === 'high' && !!stop.place && stop.kind !== 'lodging';
}

export interface PlannedPhoto {
  /** 엔진 입력 id */
  id: string;
  date: LocalDate;
  /** 묶인 머문 곳 (위치 없는 사진은 없음) */
  stopId?: string;
  placeId?: string;
  /** 새로 만들 방문 기록(plan.visits의 key) 또는 이미 있는 방문 기록 id */
  visit?: { key: string } | { id: string };
  linkSource: PhotoMeta['linkSource'];
  evidence?: string[];
  /** 사용자가 이 날로 옮긴 곳의 사진 (사진을 더 올려 순서를 다시 나눠도 옮기지 않아요) */
  moved?: boolean;
}

export interface PlannedVisit {
  key: string;
  date: LocalDate;
  title: string;
  time?: string;
  placeId?: string;
}

export interface SavePlan {
  photos: PlannedPhoto[];
  visits: PlannedVisit[];
  /** 담지 않는 사진 수 */
  skipped: { outside: number; noTime: number; otherDays: number };
}

export interface SaveChoices {
  /** stopKey → 다녀옴으로 남기기 */
  visits: Readonly<Record<string, boolean>>;
  /** 시각 없는 사진을 담을 날 (없으면 담지 않아요) */
  noTimeDate?: LocalDate;
  /** 이 날만 담아요 (오늘 사진 정리) */
  onlyDate?: LocalDate;
}

export function buildSavePlan(edited: EditedFlow, trip: Pick<Trip, 'visits'> | null, choices: SaveChoices): SavePlan {
  const photos: PlannedPhoto[] = [];
  const visits: PlannedVisit[] = [];
  let otherDays = 0;
  for (const day of edited.flow.days) {
    if (choices.onlyDate && day.date !== choices.onlyDate) {
      otherDays += day.stops.reduce((sum, stop) => sum + stop.photoIds.length, 0) + day.dayOnlyPhotoIds.length;
      continue;
    }
    for (const stop of day.stops) {
      const key = stopKey(stop);
      const linked = placeLinked(stop, edited);
      const auto = autoLinked(stop, edited);
      const wantsVisit = choices.visits[key] ?? defaultVisit(stop);
      let visit: PlannedPhoto['visit'];
      if (wantsVisit) {
        const placeId = linked ? stop.place?.id : undefined;
        const existing = placeId ? trip?.visits.find((item) => item.date === day.date && item.placeId === placeId) : undefined;
        if (existing) visit = { id: existing.id };
        else {
          visits.push({ key, date: day.date, title: (linked && stop.place?.name) || '이름 없는 곳', time: stop.start, placeId });
          visit = { key };
        }
      }
      const linkSource: PhotoMeta['linkSource'] = auto ? 'gps' : linked || visit ? 'user' : 'none';
      for (const id of stop.photoIds) {
        photos.push({
          id,
          date: day.date,
          stopId: stop.id,
          placeId: linked ? stop.place?.id : undefined,
          visit,
          linkSource,
          ...(edited.moved.has(stop.id) ? { moved: true } : {}),
          ...(auto ? { evidence: stop.reasons.slice(0, 5).map((reason) => reason.slice(0, 200)) } : {}),
        });
      }
    }
    for (const id of day.dayOnlyPhotoIds) photos.push({ id, date: day.date, linkSource: 'none' });
  }
  const noTime = edited.flow.noTimePhotoIds;
  if (choices.noTimeDate) for (const id of noTime) photos.push({ id, date: choices.noTimeDate, linkSource: 'none' });
  return { photos, visits, skipped: { outside: edited.flow.outsidePhotoIds.length, noTime: choices.noTimeDate ? 0 : noTime.length, otherDays } };
}

// ───────────── 보여 주기 도우미 ─────────────

export const MODE_LABEL: Record<MoveMode, string> = { walk: '걸어서', transit: '대중교통', drive: '차', train: '기차', flight: '비행', unknown: '이동' };

export const APPROX_MOVE_TEXT = '이동 (위치를 추정한 곳이라 거리는 몰라요)';

/** "약 1.2 km · 15분 · 걸어서(추정)" */
export function moveText(move: Pick<FlowMove, 'km' | 'minutes' | 'mode' | 'approx'>): string {
  // 위치를 추정한 곳이 끼면 거리·수단을 지어내지 않아요
  if (move.approx) return APPROX_MOVE_TEXT;
  const km = move.km >= 10 ? Math.round(move.km) : Math.round(move.km * 10) / 10;
  const minutes = move.minutes >= 60 ? `${Math.floor(move.minutes / 60)}시간${move.minutes % 60 ? ` ${move.minutes % 60}분` : ''}` : `${move.minutes}분`;
  return `약 ${km} km · ${minutes} · ${MODE_LABEL[move.mode]}(추정)`;
}

/**
 * 신뢰도 표시: 엔진의 신뢰도는 **위치·시각 근거**예요(머문 곳은 늘 GPS가 있는 사진 묶음). 장소가 맞는지는 따로
 * (장소 이름 / "이름 없는 곳" / "장소는 확인 뒤 연결해요") 보여 줘요.
 */
/** 올린 순서·비슷함으로 놓은 곳 (위치·시각 모두 추정) */
export const APPROX_LABEL = '올린 순서로 추정';
/** 촬영 시각은 알지만 위치를 모르는 곳 */
export const NO_PLACE_LABEL = '시각 확실 · 위치 모름';
/** 앞뒤 사진·고른 장소로 위치를 짐작한 곳 */
export const GUESS_LABEL = '가까운 사진으로 위치 추정';

export const CONFIDENCE_LABEL: Record<Confidence, string> = { high: '위치·시각 확실', medium: '위치 확실 · 시각 추정', low: '위치 확실 · 시각 확인 필요' };

/** 머문 곳 하나의 근거 표시 */
export function stopLabel(stop: Pick<FlowStop, 'approx' | 'guess' | 'estimatedTime' | 'confidence'>): string {
  if (stop.approx) return stop.estimatedTime ? APPROX_LABEL : NO_PLACE_LABEL;
  if (stop.guess) return GUESS_LABEL;
  return CONFIDENCE_LABEL[stop.confidence];
}

/** 흐름 안의 사진 수 (머문 곳 + 위치 없는 사진) */
export function flowPhotoCount(flow: TripFlow): number {
  return flow.days.reduce((sum, day) => sum + day.stops.reduce((acc, stop) => acc + stop.photoIds.length, 0) + day.dayOnlyPhotoIds.length, 0);
}

/** 화면 읽기 프로그램에는 진행률을 10% 단위로만 알려요 (사진마다 읽으면 수백 번 읽어요) */
export function progressStep(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.floor((Math.max(0, done) / total) * 10) * 10);
}
