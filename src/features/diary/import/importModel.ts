/**
 * 사진 가져오기 검토 단계의 순수 로직: 결과를 묶고, 사용자의 선택을 사진 메타로 바꿔요.
 */
import type { LocalDate } from '@/domain/date';
import { type MatchCandidate, type MatchThresholds, type PhotoMatch, isTripDate, matchPhoto } from '@/domain/photoMatch';
import type { PhotoMeta, Trip } from '@/domain/types';
import type { AnalysedPhoto, PhotoFailure } from '@/platform/photos';

export type ReviewGroup = 'linked' | 'choose' | 'outside' | 'duplicate' | 'failed';

export const GROUP_LABEL: Record<ReviewGroup, string> = {
  linked: '연결됨',
  choose: '고를 곳이 있어요',
  outside: '여행 기간 밖',
  duplicate: '중복',
  failed: '가져오지 못함',
};

export const GROUP_ORDER: readonly ReviewGroup[] = ['choose', 'linked', 'outside', 'duplicate', 'failed'];

export interface ImportChoice {
  include: boolean;
  date?: LocalDate;
  /** null = 날짜에만 담기 */
  target: MatchCandidate | null;
  linkSource: PhotoMeta['linkSource'];
}

export interface ImportItem {
  id: string;
  fileName: string;
  state: 'waiting' | 'working' | 'done' | 'failed';
  photo?: AnalysedPhoto;
  failure?: PhotoFailure;
  match?: PhotoMatch;
  /** 이미 가져온 사진이면 그 여행 이름 (같은 묶음 안의 중복이면 '이번에 고른 사진') */
  duplicateOf?: string;
  choice: ImportChoice;
}

export function newItem(id: string, fileName: string): ImportItem {
  return { id, fileName, state: 'waiting', choice: { include: false, target: null, linkSource: 'none' } };
}

/** 분석 결과를 받아 매칭하고 기본 선택을 정해요 */
export function resolveItem(item: ImportItem, photo: AnalysedPhoto, trip: Trip, thresholds: MatchThresholds, duplicateOf: string | undefined): ImportItem {
  const match = matchPhoto(photo.facts, trip, thresholds);
  const base = { ...item, state: 'done' as const, photo, match, duplicateOf };
  if (duplicateOf) return { ...base, choice: { include: false, target: null, linkSource: 'none' } };
  switch (match.status) {
    case 'matched':
      return { ...base, choice: { include: true, date: match.moment.date, target: match.target, linkSource: match.by } };
    case 'day-only':
      return { ...base, choice: { include: true, date: match.moment.date, target: null, linkSource: 'none' } };
    case 'suggested':
    case 'ambiguous':
      // 자동으로 붙이지 않아요 (PRD AC-ID3-5): 확인하거나 고르기 전에는 날짜에만 담겨요
      return { ...base, choice: { include: true, date: match.moment.date, target: null, linkSource: 'none' } };
    case 'outside-trip':
      return { ...base, choice: { include: false, target: null, linkSource: 'none' } };
    case 'no-time':
      return { ...base, choice: { include: false, target: null, linkSource: 'none' } };
  }
}

export function groupOf(item: ImportItem): ReviewGroup | null {
  if (item.state === 'failed') return 'failed';
  if (item.state !== 'done' || !item.match) return null;
  if (item.duplicateOf) return 'duplicate';
  switch (item.match.status) {
    case 'matched':
    case 'day-only':
      return 'linked';
    case 'suggested':
    case 'ambiguous':
    case 'no-time':
      return 'choose';
    case 'outside-trip':
      return 'outside';
  }
}

export function groupItems(items: readonly ImportItem[]): Record<ReviewGroup, ImportItem[]> {
  const out: Record<ReviewGroup, ImportItem[]> = { linked: [], choose: [], outside: [], duplicate: [], failed: [] };
  for (const item of items) {
    const group = groupOf(item);
    if (group) out[group].push(item);
  }
  return out;
}

/** 확인을 기다리는 곳 (suggested = 한 곳, ambiguous = 여러 곳). 고르기 전에는 날짜에만 담겨요. */
export function pendingCandidates(item: ImportItem): MatchCandidate[] {
  const match = item.match;
  if (!match || item.duplicateOf) return [];
  if (match.status === 'suggested') return [match.target];
  if (match.status === 'ambiguous') return match.candidates;
  return [];
}

/** 제안(suggested)을 아직 확인하지 않은 항목 — "제안대로 모두 붙이기"에 써요 */
export function unconfirmedSuggestions(items: readonly ImportItem[]): ImportItem[] {
  return items.filter((item) => item.state === 'done' && !item.duplicateOf && item.match?.status === 'suggested' && item.choice.target === null);
}

/** 실제로 저장할 수 있는 항목 */
export function applicable(item: ImportItem, trip: Pick<Trip, 'startDate' | 'endDate'>): boolean {
  return item.state === 'done' && !!item.photo && !item.duplicateOf && item.choice.include && !!item.choice.date && isTripDate(trip, item.choice.date);
}

/** 사용자의 선택 → 저장할 사진 메타 (Blob 제외) */
export function toPhotoMeta(item: ImportItem, tripId: string, ids: { id: string; createdAt: string }, size: { width: number; height: number; bytes: number }): PhotoMeta {
  const photo = item.photo;
  if (!photo || !item.choice.date) throw new Error('적용할 수 없는 항목이에요');
  const target = item.choice.target;
  return {
    id: ids.id,
    tripId,
    fileName: photo.fileName.slice(0, 200),
    takenAt: photo.facts.takenAt,
    offset: photo.facts.offset,
    lat: photo.facts.lat,
    lng: photo.facts.lng,
    date: item.choice.date,
    placeId: target?.placeId,
    visitId: target?.visitId,
    linkSource: target ? item.choice.linkSource : 'none',
    // 자동으로 찾은 연결을 그대로 받았으면 그 근거를 남겨요 (라이트박스에서 "왜 여기?"를 보여 줘요)
    ...(target && (item.choice.linkSource === 'gps' || item.choice.linkSource === 'time') && item.match && 'reason' in item.match ? { evidence: [item.match.reason.slice(0, 200)] } : {}),
    width: size.width,
    height: size.height,
    size: size.bytes,
    hash: photo.hash,
    // 사진 흐름용 EXIF 정보 (있을 때만)
    ...(photo.facts.gpsUtc ? { gpsUtc: photo.facts.gpsUtc } : {}),
    ...(photo.facts.device ? { device: photo.facts.device } : {}),
    createdAt: ids.createdAt,
  };
}
