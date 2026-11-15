import type { PhotoMeta, Trip } from '@/domain/types';
import { placeById } from '@/domain/trip';

/** 사진 슬라이드 한 장에 필요한 것 (사진 파일은 화면에서 photo:<id>로 불러요) */
export interface ReelSlide {
  photoId: string;
  tripId: string;
  tripName: string;
  /** 여행지 현지 날짜 (없으면 날짜 없이) */
  date?: string;
  placeName?: string;
}

export const ALL_TRIPS = 'all';

/**
 * 홈 사진 카드의 사진 목록: 다이어리에 넣은 사진만(프로필 배경·파일 없는 사진·여행이 없는 사진·보관한 여행 제외).
 * 최근 여행부터, 한 여행 안에서는 찍은 차례대로. tripId를 주면 그 여행만.
 * (얼굴 인식이나 기기 사진첩 접근 없이, 사용자가 다이어리에 직접 넣은 사진만 써요.)
 */
export function reelSlides(trips: readonly Trip[], photos: readonly PhotoMeta[], tripId: string = ALL_TRIPS): ReelSlide[] {
  const byTrip = new Map<string, PhotoMeta[]>();
  for (const photo of photos) {
    if (photo.fileMissing) continue;
    const list = byTrip.get(photo.tripId);
    if (list) list.push(photo);
    else byTrip.set(photo.tripId, [photo]);
  }
  const ordered = trips
    .filter((trip) => !trip.archived && byTrip.has(trip.id) && (tripId === ALL_TRIPS || trip.id === tripId))
    .sort((a, b) => (a.startDate === b.startDate ? a.name.localeCompare(b.name, 'ko') : a.startDate < b.startDate ? 1 : -1));
  const slides: ReelSlide[] = [];
  for (const trip of ordered) {
    const list = [...(byTrip.get(trip.id) ?? [])].sort((a, b) => shotKey(a).localeCompare(shotKey(b)));
    for (const photo of list) {
      const placeName = placeById(trip, photo.placeId)?.name;
      slides.push({ photoId: photo.id, tripId: trip.id, tripName: trip.name, ...(photo.date ? { date: photo.date } : {}), ...(placeName ? { placeName } : {}) });
    }
  }
  return slides;
}

/** 같은 여행 안의 차례: 현지 날짜 → 촬영 벽시계 → 넣은 시각 → id */
function shotKey(photo: PhotoMeta): string {
  return `${photo.date ?? '9999-99-99'}|${photo.takenAt ?? '~'}|${photo.createdAt}|${photo.id}`;
}

/** 여행 고르기 목록: 사진이 있는 여행만, 최근 여행부터 */
export interface ReelTripOption {
  value: string;
  label: string;
  count: number;
}

export function reelTripOptions(trips: readonly Trip[], photos: readonly PhotoMeta[]): ReelTripOption[] {
  const counts = new Map<string, number>();
  for (const slide of reelSlides(trips, photos)) counts.set(slide.tripId, (counts.get(slide.tripId) ?? 0) + 1);
  return trips
    .filter((trip) => counts.has(trip.id))
    .sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0))
    .map((trip) => {
      const count = counts.get(trip.id) ?? 0;
      return { value: trip.id, label: `${trip.name} · ${count}장`, count };
    });
}

/** 다이어리에서 그날 열기 */
export function slideDiaryLink(slide: Pick<ReelSlide, 'tripId' | 'date'>): string {
  return slide.date ? `/diary?trip=${encodeURIComponent(slide.tripId)}&date=${slide.date}` : `/diary?trip=${encodeURIComponent(slide.tripId)}`;
}

// ───────────── 기기에 기억하는 보기 설정 ─────────────

export type ReelSpeed = 'slow' | 'normal' | 'fast';
export type ReelFit = 'cover' | 'contain';

export interface ReelSettings {
  speed: ReelSpeed;
  autoplay: boolean;
  fit: ReelFit;
  /** 'all' 또는 여행 id */
  trip: string;
}

/** 사진 한 장을 보여 주는 시간(ms). 보통 = 7초 (브리프: 사진당 약 6~8초) */
export const REEL_INTERVAL_MS: Readonly<Record<ReelSpeed, number>> = { slow: 10_000, normal: 7_000, fast: 5_000 };

export const DEFAULT_REEL_SETTINGS: ReelSettings = { speed: 'normal', autoplay: true, fit: 'cover', trip: ALL_TRIPS };

export const REEL_SETTINGS_KEY = 'ttotteona:home-photos:v1';

/** 기기에 남긴 보기 설정을 믿지 않고 읽어요(형식이 틀린 칸은 기본값). */
export function parseReelSettings(raw: string | null | undefined): ReelSettings {
  if (!raw) return { ...DEFAULT_REEL_SETTINGS };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_REEL_SETTINGS };
  }
  if (!value || typeof value !== 'object') return { ...DEFAULT_REEL_SETTINGS };
  const record = value as Record<string, unknown>;
  return {
    speed: record.speed === 'slow' || record.speed === 'fast' || record.speed === 'normal' ? record.speed : DEFAULT_REEL_SETTINGS.speed,
    autoplay: typeof record.autoplay === 'boolean' ? record.autoplay : DEFAULT_REEL_SETTINGS.autoplay,
    fit: record.fit === 'contain' || record.fit === 'cover' ? record.fit : DEFAULT_REEL_SETTINGS.fit,
    trip: typeof record.trip === 'string' && record.trip.length > 0 && record.trip.length <= 80 ? record.trip : ALL_TRIPS,
  };
}

export function readReelSettings(): ReelSettings {
  try {
    return parseReelSettings(globalThis.localStorage?.getItem(REEL_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_REEL_SETTINGS };
  }
}

export function saveReelSettings(settings: ReelSettings): void {
  try {
    globalThis.localStorage?.setItem(REEL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* 저장할 수 없어도 이번 방문 동안은 그대로 동작해요 */
  }
}

/** 0 … count-1 안으로 감아요 (마지막 다음은 처음) */
export function wrapIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}
