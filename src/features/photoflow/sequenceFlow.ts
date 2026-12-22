/**
 * 사진 흐름 화면 ↔ 순서 그리기(photoSequence)의 이음매 (순수 함수).
 * 고른 사진과 이 여행에 먼저 올려 순서로 그려 둔 사진(PhotoMeta)을 순서 그리기 입력으로 바꾸고, 결과를 저장할 모양으로 정리해요.
 */
import { type LocalDate, addDays, diffDays } from '@/domain/date';
import { type FlowPhotoInput, type TripFlow, UNKNOWN_SPOT } from '@/domain/photoFlow';
import type { PhotoLook } from '@/domain/photoLook';
import { timeFromFileName } from '@/domain/photoNameDate';
import { DRAW_STOP, importOrder, lacksGps, needsPinTime, photoClock } from '@/domain/photoRoutePin';
import { type EarlierGroup, type SequencePhoto, type SequenceRequest, type SequenceResult, nightDate, sequencePhotos } from '@/domain/photoSequence';
import type { PhotoMeta, Trip } from '@/domain/types';

/** 파일 이름의 날짜가 촬영 시각을 아는 사진들과 이만큼 넘게 떨어지면 다시 저장한 날짜로 보고 쓰지 않아요 */
const NAME_FAR_DAYS = 30;

export interface NamedInputs {
  inputs: FlowPhotoInput[];
  /** 파일 이름에서 시각을 읽은 사진 (사실이 아니라 추정이에요) */
  named: ReadonlySet<string>;
}

/** 촬영 시각이 없는 사진은 카메라가 붙인 파일 이름(IMG_20190501_101112)의 시각을 빌려요. 여행 기간 밖 날짜는 쓰지 않아요 */
export function borrowNameTimes(inputs: readonly FlowPhotoInput[], fileNames: ReadonlyMap<string, string>, trip: Pick<Trip, 'startDate' | 'endDate'> | null): NamedInputs {
  const dates = inputs.flatMap((input) => (input.takenAt ? [input.takenAt.slice(0, 10)] : [])).sort();
  const range = trip ? { from: trip.startDate, to: addDays(trip.endDate, 1) } : dates[0] ? { from: addDays(dates[0], -NAME_FAR_DAYS), to: addDays(dates.at(-1) as LocalDate, NAME_FAR_DAYS) } : undefined;
  const named = new Set<string>();
  const out = inputs.map((input) => {
    if (input.takenAt || input.gpsUtc) return input;
    const time = timeFromFileName(fileNames.get(input.id) ?? '');
    const date = time?.wall.slice(0, 10);
    if (!time || !date || (range && (date < range.from || date > range.to))) return input;
    named.add(input.id);
    return { ...input, ...(time.utc ? { gpsUtc: `${time.wall}Z` } : { takenAt: time.wall }) };
  });
  return { inputs: out, named };
}

/** 한 번에 저장한 사진들로 보는 간격: 한 장씩 이어 저장해서 사이가 짧아요 */
const SAME_BATCH_MS = 20_000;

/** 한 번에 저장한 묶음마다 나눠요 (가져온 순서) */
function savedBatches(photos: readonly PhotoMeta[]): PhotoMeta[][] {
  const batches: PhotoMeta[][] = [];
  for (const photo of [...photos].sort(importOrder)) {
    const batch = batches.at(-1);
    const last = batch?.at(-1);
    if (batch && last && Date.parse(photo.createdAt) - Date.parse(last.createdAt) <= SAME_BATCH_MS) batch.push(photo);
    else batches.push([photo]);
  }
  return batches;
}

/** 올린 순서로 시각을 정한 사진 (자동 그리기 창·직접 고른 것은 사용자가 정한 자리라 빼요) */
const orderedPhoto = (photo: PhotoMeta) => !!photo.stopId && !photo.stopId.startsWith(DRAW_STOP) && !!photo.date && !!photo.routePin?.time && needsPinTime(photo);
/** 파일 이름의 날짜로 놓은 사진 (순서가 아니라 날짜가 근거예요) */
const namedPhoto = (photo: PhotoMeta) => {
  const wall = timeFromFileName(photo.fileName)?.wall.slice(0, 10);
  return !!wall && !!photo.date && Math.abs(diffDays(wall, photo.date)) <= 1;
};

/**
 * 이 여행에서 올린 순서로 그려 둔 묶음 (날짜·시각순). onlyDate를 주면 그 날 것만.
 * 사용자가 날을 정한 사진(routePin.fixed)은 여행 기간에 나눌 때 끼지 않아요 — 그 날만 다시 그릴 때(onlyDate)는 함께 봐요.
 * 장소를 정했거나, 날짜를 아는 사진과 함께 올려 그 사이에 놓은 묶음은 고정이에요 — 옮기지 않고 새 사진이 그 뒤를 이어요.
 */
export function earlierGroups(photos: readonly PhotoMeta[], looks: ReadonlyMap<string, PhotoLook> = new Map(), onlyDate?: LocalDate): EarlierGroup[] {
  const groups = new Map<string, PhotoMeta[]>();
  const anchored = new Set<string>();
  /** 날짜를 아는 사진과 섞어 올린 묶음의 마지막 사진: 새 사진이 그보다 앞으로 가지 않게 */
  const lastKnown: EarlierGroup[] = [];
  for (const batch of savedBatches(photos)) {
    const ordered = batch.filter((photo) => orderedPhoto(photo) && (onlyDate || !photo.routePin?.fixed));
    if (ordered.length === 0) continue;
    const known = batch.filter((photo) => photo.date && photoClock(photo) && !needsPinTime(photo)).sort((a, b) => `${a.date} ${photoClock(a)}`.localeCompare(`${b.date} ${photoClock(b)}`));
    if (known.length > 0) for (const photo of ordered) anchored.add(photo.id);
    const last = known.at(-1);
    if (last && (!onlyDate || last.date === onlyDate)) lastKnown.push({ stopId: last.stopId ?? last.id, ids: [last.id], date: last.date as LocalDate, time: photoClock(last) as string, fixed: true, fileNames: [last.fileName] });
    for (const photo of ordered) {
      if (onlyDate && photo.date !== onlyDate) continue;
      const key = `${photo.date} ${photo.stopId}`;
      groups.set(key, [...(groups.get(key) ?? []), photo]);
    }
  }
  const fixed = (photo: PhotoMeta) => anchored.has(photo.id) || namedPhoto(photo) || !!photo.placeId || !!photo.visitId || photo.linkSource === 'user' || photo.routePin?.source === 'manual';
  const drawn = [...groups.values()]
    .map((list) => list.sort((a, b) => (a.routePin?.time ?? '').localeCompare(b.routePin?.time ?? '') || importOrder(a, b)))
    .map((list): EarlierGroup => {
      const first = list[0] as PhotoMeta;
      const gps = list.find((photo) => !lacksGps(photo));
      return {
        stopId: first.stopId as string,
        ids: list.map((photo) => photo.id),
        date: first.date as LocalDate,
        time: first.routePin?.time as string,
        ...(list.some(fixed) ? { fixed: true } : {}),
        ...(gps ? { gps: { lat: gps.lat as number, lng: gps.lng as number } } : {}),
        fileNames: list.map((photo) => photo.fileName),
        lastLooks: list.slice(-6).map((photo) => looks.get(photo.id)),
      };
    });
  return [...drawn, ...lastKnown].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/** 비교가 필요한 사진만: 시각 없는 사진, 그 바로 앞뒤 사진, 위치를 하나도 모르는 날의 사진 */
export function lookTargets(inputs: readonly FlowPhotoInput[], base: TripFlow): string[] {
  const local = new Map(base.resolved.map((photo) => [photo.id, photo.local]));
  const withGps = (input: FlowPhotoInput) => input.lat !== undefined && input.lng !== undefined;
  const nightOf = (id: string) => {
    const at = local.get(id);
    return at && nightDate(at.date, at.time);
  };
  const located = new Set(inputs.flatMap((input) => (withGps(input) ? [nightOf(input.id)] : [])));
  const undated = (at: number) => {
    const input = inputs[at];
    return !!input && !local.get(input.id);
  };
  return inputs.flatMap((input, index) => (undated(index) || undated(index - 1) || undated(index + 1) || (!withGps(input) && !located.has(nightOf(input.id))) ? [input.id] : []));
}

export interface FlowSequence extends SequenceResult {
  /** 순서로 시각을 정한 사진 수 (파일 이름·촬영 시각을 아는 사진 제외) */
  ordered: number;
}

export function sequenceFlow({ inputs, named, fileNames, looks, base, ...request }: NamedInputs & Omit<SequenceRequest, 'photos'> & { fileNames: ReadonlyMap<string, string>; looks: ReadonlyMap<string, PhotoLook>; base: TripFlow }): FlowSequence {
  const resolved = new Map(base.resolved.map((photo) => [photo.id, photo]));
  const photos = inputs.map((input): SequencePhoto => {
    const at = resolved.get(input.id);
    const look = looks.get(input.id);
    return {
      input,
      fileName: fileNames.get(input.id) ?? '',
      ...(look ? { look } : {}),
      ...(at?.local && at.instant !== undefined ? { known: { ...at.local, instant: at.instant } } : {}),
    };
  });
  const result = sequencePhotos({ ...request, photos });
  // 파일 이름에서 읽은 시각은 추정이라 순서로 정한 시각처럼 저장해요
  const city = request.point;
  const inStop = new Set(base.days.flatMap((day) => day.stops.flatMap((stop) => stop.photoIds)));
  const changed = new Map<string, FlowPhotoInput>();
  for (const input of result.inputs) {
    const local = resolved.get(input.id)?.local;
    if (!named.has(input.id) || !local) continue;
    const gps = input.lat !== undefined && input.lng !== undefined && !input.approx ? { lat: input.lat, lng: input.lng } : undefined;
    const stopId = result.placed.get(input.id)?.stopId;
    result.placed.set(input.id, { date: local.date, time: local.time, approx: !gps, ...(gps ?? city ?? {}), ...(stopId ? { stopId } : {}) });
    if (!gps && !stopId && inStop.has(input.id)) {
      // 앞뒤 사진이 한 곳이라 엔진이 그곳에 함께 넣어요 (위치만 모르는 사진과 같게)
      changed.set(input.id, { ...input, estimatedTime: true });
      continue;
    }
    changed.set(input.id, {
      id: input.id,
      takenAt: `${local.date}T${local.time}:00`,
      estimatedTime: true,
      ...(gps ?? { ...city, approx: true, spot: UNKNOWN_SPOT }),
      ...(input.order !== undefined ? { order: input.order } : {}),
      ...(stopId ? { saved: { day: local.date, stopId } } : {}),
    });
  }
  return { ...result, inputs: result.inputs.map((input) => changed.get(input.id) ?? input), ordered: [...result.placed].filter(([id, at]) => !at.timed && !named.has(id)).length };
}

/** 사진들이 놓인 날의 범위 (함께 다시 나눈 먼저 올린 사진 안내) */
export function dateSpan(dates: Iterable<LocalDate>): { start: LocalDate; end: LocalDate; days: number } | undefined {
  const sorted = [...dates].sort();
  const start = sorted[0];
  const end = sorted.at(-1);
  return start && end ? { start, end, days: diffDays(start, end) + 1 } : undefined;
}
