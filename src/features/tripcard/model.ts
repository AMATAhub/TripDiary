/**
 * 여행 카드(이미지 한 장)에 들어갈 내용 고르기 (순수 함수, React·캔버스 없음).
 *
 * 숨기는 규칙은 공유 일정(src/domain/share.ts)과 같아요: 숙소 분류 장소와 "공유에서 빼기"를 켠 장소는 넣지 않아요.
 * 카드는 사진까지 나가니 더 넓게 빼요: 숙소로 추정한 곳(밤 마지막·아침 첫 곳)과 그 장소, 숨긴 곳에 연결한 사진, 숨긴 곳 가까이의 이름 없는 곳과
 * 거기서 찍은 사진(낮에 들른 것도)도 이름·점·사진·개수 어디에도 남기지 않아요. 좌표·시각·메모는 내용에 아예 담지 않아요.
 */
import { formatNights, formatRange } from '@/domain/date';
import { haversineKm } from '@/domain/geo';
import type { TripFlow } from '@/domain/photoFlow';
import { isShareExcluded } from '@/domain/share';
import type { PhotoMeta, Trip } from '@/domain/types';
import { type RouteStop, routeDay } from '@/features/diary/diaryFlow';

export type CardStyle = 'route' | 'photo' | 'number';

export interface CardOptions {
  style: CardStyle;
  /** 장소·도시 이름 보이기 (끄면 번호만) */
  names: boolean;
  /** 날짜 보이기 (기본은 끔: 집을 비운 때가 드러나지 않게) */
  dates: boolean;
}

export interface CardStop {
  /** 카드에 적는 번호 (1부터) */
  no: number;
  /** 이름을 끄거나 이름 없는 곳이면 없음 */
  name?: string;
  /** 대표 사진부터 (파일이 없으면 다음 것을 써요) */
  photoIds: string[];
}

export interface TripCardContent {
  title: string;
  /** "3박 4일" */
  nights: string;
  dates?: string;
  /** "파리 · 니스" (이름을 켰을 때만) */
  cities?: string;
  cityCount: number;
  placeCount: number;
  photoCount: number;
  /** 동선 모양에 놓을 곳 (최대 CARD_STOPS_MAX) */
  stops: CardStop[];
  /** 자리가 없어 카드에 놓지 못한 곳 수 */
  moreStops: number;
  /** 사진 모양에 쓸 사진: 표지 사진 → 여행 전체에서 고르게 → 나머지 */
  photoIds: string[];
}

/** 동선 모양에 놓는 폴라로이드 수 */
export const CARD_STOPS_MAX = 6;
/** 숨긴 장소에서 이만큼 가까운 곳은 같은 곳으로 보고 빼요 */
export const HIDDEN_RADIUS_M = 150;
/** 이름 없는 곳은 이만큼 가까우면 한 곳으로 세요 */
const SAME_SPOT_M = 200;

interface Spot {
  lat: number;
  lng: number;
}

/** 여러 개 중 처음과 끝을 지키며 고르게 n개 */
export function pickEvenly<T>(items: readonly T[], count: number): T[] {
  if (count <= 0) return [];
  if (items.length <= count) return [...items];
  if (count === 1) return [items[0] as T];
  return Array.from({ length: count }, (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))] as T);
}

const gpsOf = (item: { lat?: number; lng?: number }): Spot[] => (item.lat !== undefined && item.lng !== undefined ? [{ lat: item.lat, lng: item.lng }] : []);

/**
 * 카드에 넣지 않을 것을 가려내요.
 * 숨긴 장소에 좌표가 없어도(사진 동선에서 이름만 붙인 곳) 연결한 사진의 위치를 기준으로 삼고, 숙소로 추정한 곳은 그곳에서 낮에 찍은 사진까지 빼요.
 */
function hiddenRules(trip: Trip, photos: readonly PhotoMeta[], stops: readonly RouteStop[]): { stop: (item: RouteStop) => boolean; photo: (photo: PhotoMeta, stop?: RouteStop) => boolean; place: (id: string | undefined) => boolean } {
  const lodging = stops.filter((item) => item.lodging);
  const ids = new Set(trip.places.filter(isShareExcluded).map((place) => place.id));
  const placeSpots = new Map(trip.places.map((item) => [item.id, gpsOf(item)[0]]));
  // 숙소로 추정한 곳에 붙은 장소도 숙소예요. 담은 숙소와 맞아서 숙소인 곳에 옆 장소 이름이 붙은 것은 아니에요
  for (const item of lodging) {
    if (!item.placeId || (item.stop.place && ids.has(item.stop.place.id))) continue;
    const spot = placeSpots.get(item.placeId);
    if (!spot || haversineKm(spot, item.stop) * 1000 <= HIDDEN_RADIUS_M) ids.add(item.placeId);
  }
  const place = (id: string | undefined) => id !== undefined && ids.has(id);
  const visitIds = new Set(trip.visits.filter((visit) => place(visit.placeId)).map((visit) => visit.id));
  const linked = (photo: PhotoMeta) => place(photo.placeId) || place(photo.routePin?.placeId) || (photo.visitId !== undefined && visitIds.has(photo.visitId));
  const linkedIds = new Set(photos.filter(linked).map((photo) => photo.id));
  const spots: Spot[] = [
    ...trip.places.filter((item) => ids.has(item.id)).flatMap(gpsOf),
    ...photos.filter((photo) => linkedIds.has(photo.id)).flatMap(gpsOf),
    ...lodging.filter((item) => !item.stop.approx).map((item) => item.stop),
  ];
  /** 가장 가까운 숨긴 곳까지 (m). 멀면 Infinity */
  const hiddenM = (spot: Spot) => {
    const nearest = Math.min(Infinity, ...spots.map((item) => haversineKm(item, spot) * 1000));
    return nearest <= HIDDEN_RADIUS_M ? nearest : Infinity;
  };
  return {
    place,
    // 이름 있는 다른 장소(숙소 옆 명소 등)는 숨긴 곳과 가까워도 보여요. 가까운데 어디인지 모르는 곳만 같은 곳으로 봐요
    stop: (item) => item.lodging || place(item.placeId) || item.stop.photoIds.some((id) => linkedIds.has(id)) || (!item.placeId && !item.stop.approx && hiddenM(item.stop) < Infinity),
    // 한 묶음에 섞여도 한 장씩 봐요: 숨긴 곳 가까이에서 찍었고, 그 사진의 장소보다 숨긴 곳이 더 가까우면 빼요. 직접 고른 장소는 믿어요
    photo: (photo, stop) => {
      if (linkedIds.has(photo.id)) return true;
      if (photo.linkSource === 'user' && photo.placeId) return false;
      const spot = gpsOf(photo)[0];
      const away = spot ? hiddenM(spot) : Infinity;
      if (!spot || away === Infinity) return false;
      const own = placeSpots.get(photo.placeId ?? stop?.placeId ?? '');
      return !own || haversineKm(own, spot) * 1000 > away;
    },
  };
}

interface Seen {
  /** 같은 곳을 두 번 세지 않는 열쇠 */
  key: string;
  name?: string;
  photoIds: string[];
}

function uniqueByKey(list: readonly Seen[]): Seen[] {
  const seen = new Map<string, Seen>();
  for (const item of list) {
    const before = seen.get(item.key);
    if (before) before.photoIds.push(...item.photoIds);
    else seen.set(item.key, { ...item, photoIds: [...item.photoIds] });
  }
  return [...seen.values()];
}

/** 여행 → 카드 내용. flow는 다이어리 "사진 동선"과 같은 흐름(diaryFlow)이에요. */
export function tripCardContent(trip: Trip, photos: readonly PhotoMeta[], flow: TripFlow, options: Pick<CardOptions, 'names' | 'dates'>): TripCardContent {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const routeStops: RouteStop[] = flow.days.flatMap((day) => routeDay(flow, trip, photos, day.date)?.stops ?? []);
  const hidden = hiddenRules(trip, photos, routeStops);
  const hiddenPhotos = new Set<string>();
  const stopOf = new Map(routeStops.flatMap((item) => item.stop.photoIds.map((id) => [id, item] as const)));
  for (const photo of photos) {
    const item = stopOf.get(photo.id);
    if (hidden.photo(photo, item) || (item && hidden.stop(item))) hiddenPhotos.add(photo.id);
  }
  // 보일 사진이 하나도 남지 않은 머문 곳은 번호도 매기지 않아요
  const openStops = routeStops.filter((item) => !hidden.stop(item) && item.stop.photoIds.some((id) => !hiddenPhotos.has(id)));

  // 사진으로 안 곳
  const spots: { key: string; at: Spot }[] = [];
  const fromPhotos = openStops.map((item): Seen => {
    const photoIds = [item.stop.coverPhotoId, ...item.stop.photoIds.filter((id) => id !== item.stop.coverPhotoId)].filter((id) => !hiddenPhotos.has(id));
    if (item.placeId) return { key: `place:${item.placeId}`, name: item.name, photoIds };
    if (item.stop.approx) return { key: `stop:${item.stop.id}`, photoIds };
    const near = spots.find((spot) => haversineKm(spot.at, item.stop) * 1000 <= SAME_SPOT_M);
    if (near) return { key: near.key, photoIds };
    spots.push({ key: `stop:${item.stop.id}`, at: item.stop });
    return { key: `stop:${item.stop.id}`, photoIds };
  });

  // 방문 기록으로 안 곳 (사진이 없어도 다녀온 곳이에요). 사진의 머문 곳과 같은 기록은 한 번만 세요
  const shownVisits = new Set(routeStops.map((item) => item.visitId).filter((id): id is string => id !== undefined));
  const fromVisits = [...trip.visits]
    .filter((visit) => !hidden.place(visit.placeId))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
    .flatMap((visit): Seen[] => {
      if (visit.placeId) return [{ key: `place:${visit.placeId}`, name: trip.places.find((place) => place.id === visit.placeId)?.name ?? visit.title, photoIds: [] }];
      return shownVisits.has(visit.id) ? [] : [{ key: `visit:${visit.title.trim() || visit.id}`, ...(visit.title.trim() ? { name: visit.title.trim() } : {}), photoIds: [] }];
    });

  const places = uniqueByKey([...fromPhotos, ...fromVisits]);
  // 카드에 놓는 순서: 사진으로 안 동선(시간순). 사진이 없으면 방문 기록 순서
  const route = uniqueByKey(fromPhotos.length > 0 ? fromPhotos : fromVisits);
  const named = route.filter((item) => item.name !== undefined);
  // 자리보다 많으면 이름 있는 곳을 먼저, 여행 전체에서 고르게 골라요 (순서는 시간순 그대로)
  let chosen = route;
  if (route.length > CARD_STOPS_MAX) {
    if (named.length >= CARD_STOPS_MAX) chosen = pickEvenly(named, CARD_STOPS_MAX);
    else {
      const extra = new Set(pickEvenly(route.filter((item) => item.name === undefined), CARD_STOPS_MAX - named.length));
      chosen = route.filter((item) => item.name !== undefined || extra.has(item));
    }
  }

  const openPhotos = photos
    .filter((photo) => !hiddenPhotos.has(photo.id))
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.takenAt ?? '').localeCompare(b.takenAt ?? '') || a.id.localeCompare(b.id));
  // 파일 없이 정보만 온 사진(JSON 백업)은 세기만 하고 카드에 놓지 않아요
  const usable = openPhotos.filter((photo) => !photo.fileMissing).map((photo) => photo.id);
  const coverId = trip.cover?.startsWith('photo:') ? trip.cover.slice(6) : undefined;
  const ordered = [...(coverId && usable.includes(coverId) ? [coverId] : []), ...pickEvenly(usable, 8), ...usable];
  const sameYear = trip.startDate.slice(0, 4) === trip.endDate.slice(0, 4);
  const cityNames = [...new Set(trip.destinations.map((destination) => destination.city.trim()).filter(Boolean))];

  return {
    title: trip.name.trim() || '우리 여행',
    nights: formatNights(trip.startDate, trip.endDate),
    ...(options.dates ? { dates: `${sameYear ? `${trip.startDate.slice(0, 4)}년 ` : ''}${formatRange(trip.startDate, trip.endDate)}` } : {}),
    ...(options.names && cityNames.length > 0 ? { cities: cityNames.join(' · ') } : {}),
    cityCount: cityNames.length,
    placeCount: places.length,
    photoCount: openPhotos.length,
    stops: chosen.map((item, index) => ({ no: index + 1, ...(options.names && item.name ? { name: item.name } : {}), photoIds: item.photoIds.filter((id) => byId.get(id)?.fileMissing !== true) })),
    moreStops: route.length - chosen.length,
    photoIds: [...new Set(ordered)],
  };
}

/** 처음 모양: 머문 곳이 있으면 동선, 없으면 숫자 */
export function defaultCardStyle(content: Pick<TripCardContent, 'stops'>): CardStyle {
  return content.stops.length > 0 ? 'route' : 'number';
}

/** 저장할 파일 이름. 날짜는 넣지 않아요(날짜를 껐는데 파일 이름에 남지 않게). */
export function cardFileName(title: string): string {
  const safe = title
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  return `${safe || 'TripDiary 여행'} 카드.jpg`;
}
