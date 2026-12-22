/**
 * 촬영 시각이 없는 사진을 "올린 순서 + 사진끼리 비슷한지"로 동선에 놓기 (순수 함수, 입출력 없음).
 * 오래전 여행 사진처럼 위치·시각 정보가 지워진 사진도 흐름(buildPhotoFlow)에 들어가게, 엔진 입력을 만들어 줘요.
 *
 * 1. 방향: 시각을 아는 사진(없으면 파일 이름 번호)이 거꾸로 이어지면 최신순으로 올린 것이라 순서를 뒤집어요.
 * 2. 묶기: 같은 곳처럼 보이는 이웃 사진끼리 묶어요(photoLook.groupByLook). GPS가 1km 넘게 떨어졌거나 시각이 90분 넘게 떨어지면 나눠요.
 * 3. 기준점: 시각을 아는 사진은 움직이지 않아요. 같은 묶음의 시각 없는 사진은 그 사진 옆 시각에, 위치를 알면 그 위치로 짐작해 붙여요(guess).
 * 4. 나머지 묶음은 앞뒤 기준점 사이에, 기준점이 없으면 고른 날들에 사진 수 비율로 나눠요(한 묶음은 한 날에).
 * 5. 일정이 있는 날은 일정 순서에 맞춰 시각을 잡고 장소를 후보로 둬요(hintPlaceId — 확인하기 전에는 연결하지 않아요).
 * 6. 먼저 올려 순서로 그린 묶음(earlier)이 있으면 그 뒤에 이어서 함께 다시 나눠요 — 여러 번 나눠 올려도 섞이지 않아요.
 * 7. 시각은 알지만 위치를 모르는 사진: 그 날 위치를 아는 사진이 하나도 없으면 시각 그대로 머문 곳으로 묶어요(자리만 잡은 곳).
 * 결과는 추정이에요 — 화면이 추정이라고 알리고, 저장할 때도 확인한 사실(instant)로 남기지 않아요.
 */
import { type LocalDate, addDays, fromEpochDay, toEpochDay } from './date';
import { type LatLng, haversineKm } from './geo';
import { type FlowPhotoInput, LATE_NIGHT_END_MIN } from './photoFlow';
import { type PhotoLook, type Tightness, continuesGroup, groupByLook } from './photoLook';
import { namesComeBefore, risingShare } from './photoNameDate';

/** 시각 없는 묶음이 기준점 하나에만 기댈 때, 묶음 사이를 이보다 벌리지 않아요 (하루에 적어도 3곳) */
const OPEN_STEP_MIN = 240;
/** 기준점 바로 다음(앞) 묶음은 이보다 멀리 두지 않아요 */
const OPEN_FIRST_MIN = 90;
/** 앞뒤 기준점이 같은 곳(300m)이고 이 안에 이어지면 그 사이 사진도 그곳으로 봐요 */
const SAME_VISIT_MIN = 90;
const SAME_VISIT_M = 300;
/** 하루 활동 시간 */
const DAY_START = 9 * 60;
const DAY_END = 21 * 60;
const DAY = 1440;
/** 하루에 놓을 사진이 이보다 적으면 한 곳에서 몇 장 안 찍은 여행이라 촘촘히 나눠요 */
const SPARSE_PER_DAY = 3;

/** 시각을 모르는 것 n개 중 i번째: 09:00~21:00에 고르게 */
export function spreadTime(index: number, count: number): string {
  return clock(DAY_START + (count <= 1 ? 3 * 60 : Math.round((index * 12 * 60) / (count - 1))));
}

/** 묶음 → 날짜: 사진 수 비율로 고른 날들에 순서대로 나눠요 (한 묶음은 한 날) */
export function spreadGroupsOverDays(groups: readonly (readonly string[])[], days: readonly LocalDate[]): LocalDate[] {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  let before = 0;
  return groups.map((group) => {
    // 묶음의 가운데 사진이 놓일 자리로 날을 정해요
    const middle = before + group.length / 2;
    before += group.length;
    const index = total > 0 ? Math.min(days.length - 1, Math.floor((middle / total) * days.length)) : 0;
    return days[Math.max(0, index)] as LocalDate;
  });
}

export interface SequencePhoto {
  /** 엔진 입력 (촬영 시각이 있으면 그대로 써요) */
  input: FlowPhotoInput;
  fileName?: string;
  look?: PhotoLook;
  /** 촬영 시각을 아는 사진의 현지 날짜·시각과 순간 (흐름 엔진이 정한 값) */
  known?: { date: LocalDate; time: string; instant: number };
}

/** 먼저 올려서 순서로 그려 둔 묶음 (저장한 사진) */
export interface EarlierGroup {
  stopId: string;
  ids: readonly string[];
  date: LocalDate;
  /** 첫 사진의 시각 HH:mm */
  time: string;
  /** 장소·방문 기록을 이었거나 사용자가 자리를 정한 묶음: 옮기지 않고 기준점으로 써요 */
  fixed?: boolean;
  fileNames?: readonly string[];
  /** 묶음 안 사진의 GPS (있으면) */
  gps?: LatLng;
  /** 마지막 사진들의 모습 (새 사진이 이어지는지 봐요) */
  lastLooks?: readonly (PhotoLook | undefined)[];
}

export interface ScheduledPlace {
  placeId: string;
  start: string;
  /** 끝나는 시각 (한 일정에 묶음이 여럿이면 이 안에 놓아요, 없으면 한 시간) */
  end?: string;
  /** 장소 좌표 (GPS가 있는 묶음을 맞춰요) */
  point?: LatLng;
}

export interface SequenceRequest {
  /** 고른 사진 전부, 올린 순서 그대로 (촬영 시각을 아는 사진도 함께) */
  photos: readonly SequencePhoto[];
  /** 사진을 놓을 날들 (이어진 날). 비면 아무것도 하지 않아요 */
  days: readonly LocalDate[];
  /** 위치를 모를 때 자리 잡을 여행지 도시 (모르면 좌표 없이 둬요) */
  point?: LatLng;
  /** 그 날 일정·방문 기록 (시각순) */
  schedule?: (date: LocalDate) => readonly ScheduledPlace[];
  /** 묶는 정도. 정하지 않으면 사진 수에 맞춰요 */
  tightness?: Tightness;
  /** 묶음이 일정보다 많을 때 한 일정에 이어지는 묶음 모두를 그 장소 후보로 봐요 (한꺼번에 확인하는 자동 그리기 창) */
  hintEvery?: boolean;
  /** 사용자가 올린 순서를 뒤집었어요 */
  flip?: boolean;
  /** 이 여행에 먼저 순서로 그려 둔 묶음 (날짜·시각순) */
  earlier?: readonly EarlierGroup[];
}

export interface SequencedPhoto {
  /** 정한 날짜·시각 (HH:mm) */
  date: LocalDate;
  time: string;
  /** 위치를 몰라 자리만 잡았어요 */
  approx: boolean;
  /** 가까운 사진의 위치로 짐작했어요 */
  guess?: boolean;
  /** 촬영 시각은 사진에 있던 그대로예요 (위치만 몰라요) */
  timed?: boolean;
  lat?: number;
  lng?: number;
  /** 같은 묶음 표시 (엔진 stopId, 다른 사진 옆에 붙인 사진은 없음) */
  stopId?: string;
  /** stopId가 먼저 올린 묶음이에요 (그 묶음과 한 곳으로 저장해요) */
  joins?: true;
  /** 일정 순서로 짐작한 장소 후보 */
  hintPlaceId?: string;
}

export interface SequenceResult {
  /** 받은 순서 그대로의 엔진 입력 (놓은 사진만 바뀌어요) */
  inputs: FlowPhotoInput[];
  placed: Map<string, SequencedPhoto>;
  /** 함께 다시 나눈 먼저 올린 사진의 새 자리 (자리가 그대로인 사진은 없어요) */
  moved: Map<string, { date: LocalDate; time: string }>;
  /** 올린 순서를 거꾸로 봤는지 */
  reversed: boolean;
}

const pad = (value: number) => String(value).padStart(2, '0');
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(Math.floor(minutes % 60))}`;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const gpsOf = (input: FlowPhotoInput): LatLng | undefined => (input.lat !== undefined && input.lng !== undefined && !input.approx ? { lat: input.lat, lng: input.lng } : undefined);

/** 올린 순서의 방향: 시각을 아는 사진 → 파일 이름 번호. 뒤섞였으면 mixed (시각을 아는 사진을 기준점으로 쓰지 않아요) */
export function uploadDirection(photos: readonly Pick<SequencePhoto, 'known' | 'fileName'>[]): 'forward' | 'reverse' | 'mixed' {
  const instants = photos.flatMap((photo) => (photo.known ? [photo.known.instant] : []));
  let up = 0;
  let down = 0;
  for (let i = 1; i < instants.length; i += 1) {
    const step = (instants[i] as number) - (instants[i - 1] as number);
    if (step > 0) up += 1;
    else if (step < 0) down += 1;
  }
  if (up + down > 0) {
    const share = up / (up + down);
    if (share >= 0.8) return 'forward';
    if (share <= 0.2) return 'reverse';
    return 'mixed';
  }
  const rising = risingShare(photos.filter((photo) => !photo.known).map((photo) => photo.fileName ?? ''));
  return rising !== undefined && rising <= 0.1 ? 'reverse' : 'forward';
}

/** 가장 긴 (줄지 않는) 부분 — 순서와 어긋나는 몇 장은 기준점에서 빼요 */
function longestRising(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((values[tails[middle] as number] as number) <= value) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? (tails[low - 1] as number) : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let at = tails.at(-1) ?? -1; at >= 0; at = previous[at] as number) kept.add(at);
  return kept;
}

/** 시간 축(첫 날 0시부터 분) 위의 한 덩어리 */
interface Block {
  ids: string[];
  /** 기준점이면 시작·끝 시각 */
  from?: number;
  to?: number;
  /** 기준점 처음·끝의 GPS */
  firstGps?: LatLng;
  lastGps?: LatLng;
  /** 시각 없는 묶음의 GPS (있으면) */
  gps?: LatLng;
  stopId?: string;
  earlier?: EarlierGroup;
  /** 정한 시작 시각 */
  at?: number;
  /** 앞뒤 기준점 위치로 짐작 */
  guess?: LatLng;
  hint?: string;
}

/** 두 시각 사이의 활동 시간 창들 (기준점이 없는 쪽은 여행 처음·끝까지) */
function windowsBetween(dayAxis: readonly number[], from: number | undefined, to: number | undefined): [number, number][] {
  const sameDay = from !== undefined && to !== undefined && Math.floor(from / DAY) === Math.floor(to / DAY);
  if (sameDay) return [[from, Math.max(from, to)]];
  const out: [number, number][] = [];
  for (const start of dayAxis) {
    const low = Math.max(start + DAY_START, from ?? -Infinity);
    const high = Math.min(start + DAY_END, to ?? Infinity);
    if (high - low >= 1) out.push([low, high]);
  }
  if (out.length > 0) return out;
  // 활동 시간이 하나도 안 남았으면 기준점 바로 옆에
  if (from !== undefined) return [[from, Math.min(from + 60, to ?? Infinity, (Math.floor(from / DAY) + 1) * DAY - 1)]];
  return [[Math.max(to as number - 60, Math.floor((to as number) / DAY) * DAY), to as number]];
}

/** 창들을 이어 붙인 길이에서 offset 자리의 시각 */
function atOffset(windows: readonly [number, number][], offset: number): number {
  let left = offset;
  for (const [low, high] of windows) {
    if (left <= high - low) return low + left;
    left -= high - low;
  }
  return (windows.at(-1) as [number, number])[1];
}

/** 기준점 사이(또는 한쪽만 있는) 묶음들의 시각 */
function placeRun(run: Block[], windows: readonly [number, number][], open: 'none' | 'after' | 'before'): void {
  const total = windows.reduce((sum, [low, high]) => sum + high - low, 0);
  const photos = run.reduce((sum, block) => sum + block.ids.length, 0);
  // 한쪽만 기준점이면 가까이에서부터: 묶음이 많을 때만 멀리까지 펼쳐요
  const span = open === 'none' ? total : Math.min(total, 2 * OPEN_FIRST_MIN + (run.length - 1) * OPEN_STEP_MIN);
  const base = open === 'before' ? total - span : 0;
  let before = 0;
  for (const block of run) {
    const middle = (before + block.ids.length / 2) / photos;
    before += block.ids.length;
    block.at = atOffset(windows, base + middle * span);
  }
}

/**
 * 하루 안에서 이어진 묶음들을 일정에 맞춰요: GPS가 있는 묶음은 가까운 일정에, 나머지는 순서대로.
 * 묶음이 일정보다 적으면 처음과 끝을 포함해 고르게, 많으면 일정마다 사진이 가장 많은 묶음 하나만 그 장소 후보가 돼요.
 */
function alignToSchedule(run: Block[], scheduled: readonly (ScheduledPlace & { at: number; until: number })[], low: number, high: number, hintEvery: boolean): void {
  if (run.length === 0 || scheduled.length === 0) return;
  const times = new Array<number | undefined>(run.length).fill(undefined);
  const align = (from: number, to: number, first: number, last: number) => {
    const k = to - from;
    const m = last - first;
    if (k <= 0 || m <= 0) return;
    for (let i = from; i < to; i += 1) {
      const gps = run[i]?.gps;
      if (!gps) continue;
      for (let s = first; s < last; s += 1) {
        const point = scheduled[s]?.point;
        if (!point || haversineKm(gps, point) * 1000 > SAME_VISIT_M) continue;
        times[i] = (scheduled[s] as { at: number }).at;
        align(from, i, first, s);
        align(i + 1, to, s + 1, last);
        return;
      }
    }
    const take = (index: number, slot: number) => {
      const block = run[index] as Block;
      // GPS가 있는데 어느 일정과도 멀면 일정에 없는 곳이에요
      if (block.gps) return;
      times[index] = (scheduled[slot] as { at: number }).at;
      block.hint = (scheduled[slot] as ScheduledPlace).placeId;
    };
    if (k <= m) {
      for (let i = 0; i < k; i += 1) take(from + i, first + (k === 1 ? Math.round((m - 1) / 2) : Math.round((i * (m - 1)) / (k - 1))));
      return;
    }
    for (let slot = 0; slot < m; slot += 1) {
      const start = Math.ceil((slot * k) / m);
      const end = Math.ceil(((slot + 1) * k) / m);
      let best = start;
      for (let i = start; i < end; i += 1) {
        const block = run[from + i] as Block;
        const top = run[from + best] as Block;
        if (!block.gps && (top.gps || block.ids.length > top.ids.length)) best = i;
      }
      if (!hintEvery) {
        take(from + best, first + slot);
        continue;
      }
      // 모두 그 일정 시간 안에 순서대로 (한 곳에 종일 있던 것처럼 늘이지 않아요)
      const { at, until } = scheduled[first + slot] as { at: number; until: number };
      const inside = Array.from({ length: end - start }, (_, i) => from + start + i).filter((index) => !run[index]?.gps);
      const stay = Math.max(0, Math.min(until, (scheduled[first + slot + 1]?.at ?? Infinity) - 1, high) - at);
      inside.forEach((index, order) => {
        take(index, first + slot);
        times[index] = at + (stay * order) / inside.length;
      });
    }
  };
  align(0, run.length, 0, scheduled.length);
  if (times.every((time) => time === undefined)) return;
  // 일정에 맞춘 묶음 사이는 고르게
  for (let i = 0; i < run.length; ) {
    if (times[i] !== undefined) {
      (run[i] as Block).at = times[i];
      i += 1;
      continue;
    }
    let end = i;
    while (end < run.length && times[end] === undefined) end += 1;
    const left = i > 0 ? (times[i - 1] as number) : low;
    const right = end < run.length ? (times[end] as number) : Math.max(high, left);
    for (let j = i; j < end; j += 1) (run[j] as Block).at = left + ((right - left) * (j - i + 1)) / (end - i + 1);
    i = end;
  }
}

/** 새벽(04시 전) 사진은 전날 밤으로 봐요 (흐름 엔진의 새벽 규칙과 같은 시각) */
export function nightDate(date: LocalDate, time: string): LocalDate {
  return minutesOf(time) < LATE_NIGHT_END_MIN ? addDays(date, -1) : date;
}

/** 시각은 알지만 위치를 모르는 사진: 그 날 위치를 아는 사진이 없으면 시각순으로 머문 곳을 묶어요 (id → stopId) */
function groupTimedOnly(photos: readonly SequencePhoto[], tightness: Tightness): Map<string, string> {
  const nightOf = (photo: SequencePhoto) => photo.known && nightDate(photo.known.date, photo.known.time);
  const located = new Set(photos.flatMap((photo) => (gpsOf(photo.input) ? [nightOf(photo)] : [])));
  const byDay = new Map<LocalDate, SequencePhoto[]>();
  for (const photo of photos) {
    const night = nightOf(photo);
    if (!night || gpsOf(photo.input) || located.has(night)) continue;
    byDay.set(night, [...(byDay.get(night) ?? []), photo]);
  }
  const out = new Map<string, string>();
  for (const list of byDay.values()) {
    const sorted = list.map((photo, index) => ({ photo, index })).sort((a, b) => (a.photo.known?.instant ?? 0) - (b.photo.known?.instant ?? 0) || a.index - b.index);
    const groups = groupByLook(
      sorted.map(({ photo }) => ({ id: photo.input.id, look: photo.look, minute: (photo.known?.instant ?? 0) / 60_000 })),
      tightness,
    );
    for (const group of groups) for (const id of group) out.set(id, `seq~${group[0]}`);
  }
  return out;
}

/** 시각을 아는 기준점이 든 새 덩어리들 사이에 먼저 올린 묶음을 시각순으로 끼워요 (첫 기준점보다 이르면 새 사진들 앞에) */
function mergeByTime(blocks: readonly Block[], past: readonly Block[], newFirst: boolean): Block[] {
  const waiting = [...past].sort((a, b) => (a.from as number) - (b.from as number));
  const first = blocks.find((block) => block.from !== undefined);
  const before = (at: number) => {
    const next = waiting.findIndex((block) => (block.from as number) >= at);
    return waiting.splice(0, next < 0 ? waiting.length : next);
  };
  const out: Block[] = newFirst || !first ? [] : before(first.from as number);
  for (const block of blocks) {
    if (block.from !== undefined) out.push(...before(block.from));
    out.push(block);
  }
  return [...out, ...waiting];
}

/** 고른 사진을 엔진 입력으로. 시각 없는 사진에 날짜·시각을, 위치 없는 사진에 자리를 정해요 */
export function sequencePhotos(request: SequenceRequest): SequenceResult {
  const { photos, days, point, schedule, flip = false, earlier = [] } = request;
  const placed = new Map<string, SequencedPhoto>();
  const moved: SequenceResult['moved'] = new Map();
  const unchanged = photos.map((photo) => photo.input);
  if (photos.length === 0) return { inputs: unchanged, placed, moved, reversed: false };
  // 놓을 날이 없으면(시각 없는 사진을 담지 않기) 시각을 아는 사진만 봐요
  const firstDay = days.length > 0 ? toEpochDay(days[0] as LocalDate) : 0;
  const axisOf = (date: LocalDate, time: string) => (toEpochDay(date) - firstDay) * DAY + minutesOf(time);
  const dayAxis = days.map((date) => (toEpochDay(date) - firstDay) * DAY);
  const allowedDays = new Set(days);
  const undated = days.length > 0 ? photos.filter((photo) => !photo.known) : [];
  const tightness = request.tightness ?? (undated.length > 0 && (undated.length + earlier.reduce((sum, group) => sum + group.ids.length, 0)) / days.length < SPARSE_PER_DAY ? 'fine' : 'normal');

  const direction = uploadDirection(photos);
  const reversed = (direction === 'reverse') !== flip;
  const list = reversed ? [...photos].reverse() : [...photos];
  const timedStops = groupTimedOnly(photos, tightness);
  const byId = new Map(photos.map((photo) => [photo.input.id, photo]));

  // ── 기준점: 순서와 맞는, 고른 날 안의 시각을 아는 사진 ──
  const timed = direction === 'mixed' ? [] : list.filter((photo) => photo.known && allowedDays.has(photo.known.date));
  const rising = longestRising(timed.map((photo) => photo.known?.instant ?? 0));
  const anchors = new Set(timed.filter((_, index) => rising.has(index)).map((photo) => photo.input.id));
  const axis = (photo: SequencePhoto) => axisOf((photo.known as { date: LocalDate }).date, (photo.known as { time: string }).time);

  const walk = undated.length === 0 ? [] : list.filter((photo) => !photo.known || anchors.has(photo.input.id));
  const groups = groupByLook(
    walk.map((photo) => ({ id: photo.input.id, look: photo.look, gps: gpsOf(photo.input), minute: photo.known ? axis(photo) : undefined })),
    tightness,
  );

  const timeAt = (id: string, value: number, extra: Omit<SequencedPhoto, 'date' | 'time'>) => {
    const minute = Math.max(0, Math.floor(value));
    placed.set(id, { date: fromEpochDay(firstDay + Math.floor(minute / DAY)), time: clock(minute % DAY), ...extra });
  };

  // ── 묶음 → 덩어리: 시각을 아는 사진이 든 묶음은 기준점, 나머지는 놓을 자리를 찾아요 ──
  const blocks: Block[] = [];
  for (const ids of groups) {
    const known = ids.filter((id) => anchors.has(id));
    if (known.length === 0) {
      blocks.push({ ids, gps: ids.map((id) => gpsOf((byId.get(id) as SequencePhoto).input)).find((gps) => !!gps), stopId: `seq~${ids[0]}` });
      continue;
    }
    const first = byId.get(known[0] as string) as SequencePhoto;
    const last = byId.get(known.at(-1) as string) as SequencePhoto;
    blocks.push({ ids, from: axis(first), to: axis(last), firstGps: gpsOf(first.input), lastGps: gpsOf(last.input) });
  }

  // ── 먼저 올린 묶음을 앞에 (파일 번호가 더 앞이면 새 사진을 앞에) ──
  // 새 사진에 시각을 아는 사진이 있으면 그 시각이 기준이라 먼저 올린 묶음을 옮기지 않아요
  const newAnchors = blocks.filter((block) => block.from !== undefined);
  const past: Block[] = (undated.length > 0 ? earlier : []).flatMap((group) => {
    const stays = group.fixed || newAnchors.length > 0;
    // 여행 날짜를 고쳐 기간 밖이 된 묶음은 기준점이 될 수 없어요
    if (stays && !allowedDays.has(group.date)) return [];
    const at = axisOf(group.date, group.time);
    return [{ ids: [...group.ids], stopId: group.stopId, gps: group.gps, earlier: group, ...(stays ? { from: at, to: at + group.ids.length - 1 } : {}) }];
  });
  const newFirst = past.length > 0 && namesComeBefore(undated.map((photo) => photo.fileName ?? ''), earlier.flatMap((group) => group.fileNames ?? ['']));
  const line = newAnchors.length > 0 ? mergeByTime(blocks, past, newFirst) : newFirst ? [...blocks, ...past] : [...past, ...blocks];
  const joinPast = past.at(-1);
  const joinNew = blocks[0];
  if (!newFirst && newAnchors.length === 0 && joinPast?.earlier && joinNew && !joinNew.gps && joinPast.ids.length + joinNew.ids.length <= 30) {
    if (continuesGroup(joinPast.earlier.lastLooks ?? [], joinNew.ids.map((id) => byId.get(id)?.look), tightness)) {
      joinPast.ids.push(...joinNew.ids);
      line.splice(line.indexOf(joinNew), 1);
    }
  }
  // 고정한 묶음과 기준점의 순서가 어긋나면 순서에 맞는 것만 기준점으로 써요
  const fixed = line.filter((block) => block.from !== undefined);
  const inOrder = longestRising(fixed.map((block) => block.from as number));
  const boundary = new Set(fixed.filter((_, index) => inOrder.has(index)));

  // ── 놓을 묶음들을 기준점 사이 구간마다 ──
  const free = line.filter((block) => block.from === undefined);
  if (boundary.size === 0) {
    const groupDays = spreadGroupsOverDays(free.map((block) => block.ids), days);
    free.forEach((block, index) => {
      const day = groupDays[index] as LocalDate;
      const siblings = groupDays.filter((item) => item === day).length;
      block.at = axisOf(day, spreadTime(index - groupDays.indexOf(day), siblings));
    });
  }
  let previous: Block | undefined;
  let run: Block[] = [];
  const closeRun = (next: Block | undefined) => {
    if (run.length > 0) {
      const from = previous?.to;
      const to = next?.from;
      if (previous || next) placeRun(run, windowsBetween(dayAxis, from, to), previous && next ? 'none' : previous ? 'after' : 'before');
      const sameVisit = previous?.lastGps && next?.firstGps && (to as number) - (from as number) <= SAME_VISIT_MIN && haversineKm(previous.lastGps, next.firstGps) * 1000 <= SAME_VISIT_M;
      if (sameVisit) for (const block of run) if (!block.gps && !block.earlier) block.guess = previous?.lastGps;
      // 날마다 일정에 맞춰요
      for (const day of days) {
        const start = (toEpochDay(day) - firstDay) * DAY;
        const today = run.filter((block) => !block.guess && Math.floor((block.at as number) / DAY) * DAY === start);
        if (today.length === 0) continue;
        let low = Math.max(from ?? -Infinity, start + DAY_START);
        let high = Math.min(to ?? Infinity, start + DAY_END);
        // 기준점이 활동 시간 밖이면(이른 아침 앞, 늦은 밤 뒤) 방금 놓은 자리 안에서만
        if (low > high) {
          low = Math.min(...today.map((block) => block.at as number));
          high = Math.max(...today.map((block) => block.at as number));
        }
        const scheduled = (schedule?.(day) ?? []).map((item) => ({ ...item, at: start + minutesOf(item.start), until: start + (item.end && item.end > item.start ? minutesOf(item.end) : minutesOf(item.start) + 60) })).filter((item) => item.at > (from ?? -Infinity) && item.at < (to ?? Infinity));
        alignToSchedule(today, scheduled, low, high, request.hintEvery ?? false);
      }
    }
    run = [];
  };
  for (const block of line) {
    if (block.from === undefined) run.push(block);
    else if (boundary.has(block)) {
      closeRun(block);
      previous = block;
    }
  }
  closeRun(undefined);

  // 일정에 맞춘 뒤에도 순서는 거꾸로 가지 않아요
  let latest = -Infinity;
  for (const block of line) {
    if (block.from !== undefined) latest = boundary.has(block) ? (block.to as number) : latest;
    else latest = block.at = Math.max(latest, block.at as number);
  }

  // ── 정한 자리를 사진마다 ──
  const cityOf = (): { lat?: number; lng?: number } => (point ? { lat: point.lat, lng: point.lng } : {});
  /** 놓은 묶음(기준점 옆에 놓은 사진도)의 마지막 사진 시각 */
  const endOf = new Map<Block, number>();
  free.forEach((block) => {
    const start = Math.floor(block.at as number);
    // 다음 묶음·기준점과 겹치지 않게 1분보다 촘촘해질 수 있어요 (같은 분이면 올린 순서로 이어져요)
    const after = line.slice(line.indexOf(block) + 1).find((item) => item.from === undefined || boundary.has(item));
    const limit = Math.min((Math.floor(start / DAY) + 1) * DAY - 1, after ? Math.floor((after.from ?? after.at) as number) : Infinity);
    const step = Math.max(0, Math.min(1, (limit - start) / block.ids.length));
    endOf.set(block, Math.floor(start + (block.ids.length - 1) * step));
    block.ids.forEach((id, at) => {
      const value = start + at * step;
      const photo = byId.get(id);
      if (!photo) {
        moved.set(id, { date: fromEpochDay(firstDay + Math.floor(value / DAY)), time: clock(Math.floor(value) % DAY) });
        return;
      }
      const gps = gpsOf(photo.input);
      const joins = block.earlier ? { joins: true as const } : {};
      if (gps) timeAt(id, value, { approx: false, ...gps, stopId: block.stopId, ...joins });
      else if (block.guess) timeAt(id, value, { approx: false, guess: true, ...block.guess });
      else if (block.gps) timeAt(id, value, { approx: false, guess: true, ...block.gps, stopId: block.stopId, ...joins });
      else timeAt(id, value, { approx: true, ...cityOf(), stopId: block.stopId, ...joins });
    });
  });
  // 고정한 먼저 올린 묶음에 이어진 새 사진
  for (const block of line) {
    if (!block.earlier || block.from === undefined) continue;
    block.ids.forEach((id, at) => {
      if (byId.has(id)) timeAt(id, Math.min((block.from as number) + at, (Math.floor((block.from as number) / DAY) + 1) * DAY - 1), { approx: true, ...cityOf(), stopId: block.stopId, joins: true });
    });
  }
  // 시각을 아는 사진과 한 묶음인 시각 없는 사진: 가장 가까운 그 사진 옆에
  for (const block of blocks) {
    if (block.from === undefined) continue;
    // 앞뒤로 이어지는 묶음(기준점이거나 방금 놓은 묶음)을 넘지 않아요
    const at = line.indexOf(block);
    const follows = (item: Block) => item.from === undefined || boundary.has(item);
    const before = line.slice(0, at).reverse().find(follows);
    const next = line.slice(at + 1).find(follows);
    const floor = Math.max(before?.to ?? -Infinity, (before && endOf.get(before)) ?? -Infinity);
    const ceiling = next?.from ?? next?.at ?? Infinity;
    const known = block.ids.flatMap((id, index) => (anchors.has(id) ? [index] : []));
    block.ids.forEach((id, index) => {
      if (anchors.has(id)) return;
      const photo = byId.get(id) as SequencePhoto;
      const left = known.filter((at) => at < index).at(-1);
      const right = known.find((at) => at > index);
      const time = (at: number) => axis(byId.get(block.ids[at] as string) as SequencePhoto);
      let value: number;
      if (left !== undefined && right !== undefined) value = time(left) + ((time(right) - time(left)) * (index - left)) / (right - left);
      else if (left !== undefined) value = Math.min(time(left) + index - left, Math.max(ceiling, time(left)), (Math.floor(time(left) / DAY) + 1) * DAY - 1);
      else value = Math.max(time(right as number) - ((right as number) - index), Math.min(floor, time(right as number)), Math.floor(time(right as number) / DAY) * DAY);
      const nearest = left === undefined || (right !== undefined && right - index < index - left) ? (right as number) : left;
      endOf.set(block, Math.max(endOf.get(block) ?? -Infinity, Math.floor(value)));
      const anchorId = block.ids[nearest] as string;
      const anchorGps = gpsOf((byId.get(anchorId) as SequencePhoto).input) ?? block.lastGps ?? block.firstGps;
      const gps = gpsOf(photo.input);
      if (gps) timeAt(id, value, { approx: false, ...gps });
      else if (anchorGps) timeAt(id, value, { approx: false, guess: true, ...anchorGps });
      else timeAt(id, value, { approx: true, ...cityOf(), stopId: timedStops.get(anchorId) ?? `seq~${block.ids.find((item) => !anchors.has(item))}` });
    });
  }
  // 위치만 모르는 사진: 시각은 그대로 두고 자리만
  for (const [id, stopId] of timedStops) {
    const { known } = byId.get(id) as SequencePhoto;
    if (known) placed.set(id, { date: known.date, time: known.time, approx: true, timed: true, ...cityOf(), stopId });
  }

  for (const block of free) {
    if (!block.hint) continue;
    for (const id of block.ids) {
      const at = placed.get(id);
      if (at) at.hintPlaceId = block.hint;
    }
  }
  const orderOf = new Map(list.map((photo, index) => [photo.input.id, index]));
  // 자리가 그대로인 먼저 올린 사진은 옮긴 것으로 세지 않아요
  for (const group of earlier) if (group.fixed) for (const id of group.ids) moved.delete(id);
  const inputs = photos.map(({ input }): FlowPhotoInput => {
    const at = placed.get(input.id);
    const order = orderOf.get(input.id) as number;
    if (!at) return { ...input, order };
    const spot = {
      ...(at.lat !== undefined && at.lng !== undefined ? { lat: at.lat, lng: at.lng } : {}),
      ...(at.approx ? { approx: true } : {}),
      ...(at.guess ? { guess: true } : {}),
      ...(at.hintPlaceId ? { hintPlaceId: at.hintPlaceId } : {}),
      order,
    };
    // 찍은 시각을 아는 사진의 날은 엔진이 정해요 (새벽 사진을 전날 밤으로 묶고 확인을 물어요)
    if (at.timed) return { ...input, ...spot, ...(at.stopId ? { saved: { ...input.saved, stopId: at.stopId } } : {}) };
    // 기기·시간대 칸은 빼요: 정한 시각이 기기 시계 보정으로 밀리지 않게
    return { id: input.id, takenAt: `${at.date}T${at.time}:00`, estimatedTime: true, ...spot, ...(at.stopId ? { saved: { day: at.date, stopId: at.stopId } } : {}) };
  });
  return { inputs, placed, moved, reversed };
}
