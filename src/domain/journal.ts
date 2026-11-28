/**
 * "아직 저장 안 된 변경" 기록(journal)을 다음 실행 때 저장소에 넣을지 정하는 규칙. 순수 함수만.
 * 기록을 남기고 읽는 쪽은 src/data/journal.ts, 실제로 넣는 쪽은 store.init()이에요.
 *
 * 규칙 (어떤 경우에도 저장소의 더 새로운 기록을 덮지 않아요)
 * - 여행 저장(put):
 *   - 저장소에 없음: 이 탭이 처음 만든 여행(기록 당시 저장소에 없었음, baseRev = null)이면 넣어요.
 *     기록 당시 저장소에 있던 여행이면 그 사이 다른 탭이 지운 것이라 넣지 않아요(삭제 존중).
 *   - 저장소에 있음: 탭 동기화와 같은 mergeTrips로 항목 단위로 합쳐요. 항목마다 updatedAt이 나중인 쪽,
 *     삭제 표식(tombstone)은 양쪽 합집합이라 다른 탭이 나중에 고친 항목·지운 항목이 그대로 지켜져요.
 *     합친 결과가 저장소와 같으면(이미 저장됐거나 더 새로운 쪽이 다 담고 있음) 아무것도 하지 않아요.
 * - 여행 삭제(delete): 저장소의 여행이 지운 시각보다 나중에 고쳐졌으면(다른 탭) 지우지 않아요.
 * - 설정(put): 통째로 바꾸는 값이라 updatedAt이 저장소보다 나중일 때만 넣어요.
 * - 사진 정보(put, 사진 메모 등): 시각이 없어서 "기록 당시 저장소 모습(base)"과 지금 저장소가 같을 때만 넣어요
 *   (compare-and-set). 사진이 저장소에 없으면(지워졌거나 파일과 함께 들어가기 전) 넣지 않아요 — 파일 없는 사진 정보를 만들지 않아요.
 * - 기록이 오래됐으면(삭제 표식 보관 기간 90일 초과) 버려요. 표식이 정리된 뒤라 지운 항목을 되살릴 수 있어요.
 */
import { mergeTrips, sameTripContent, stableStringify } from './merge';
import { TOMBSTONE_TTL_DAYS } from './tombstones';
import type { PhotoMeta, Preferences, Trip } from './types';

export type ReplaySkipReason = 'committed' | 'newer-stored' | 'deleted-elsewhere' | 'changed-elsewhere' | 'missing' | 'expired';

export type ReplayDecision<T> = { action: 'put'; value: T } | { action: 'delete' } | { action: 'skip'; reason: ReplaySkipReason };

const DAY_MS = 86_400_000;

/** 기록이 너무 오래됐는지 (기록 시각을 읽을 수 없어도 오래된 것으로 봐요) */
export function isJournalExpired(at: string, nowIso: string, ttlDays = TOMBSTONE_TTL_DAYS): boolean {
  const atMs = Date.parse(at);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs)) return true;
  return nowMs - atMs > ttlDays * DAY_MS;
}

export type TripJournalOp = { op: 'put'; value: Trip; baseRev: number | null } | { op: 'delete'; at: string };

export function decideTripReplay(entry: TripJournalOp, stored: Trip | undefined): ReplayDecision<Trip> {
  if (entry.op === 'delete') {
    if (!stored) return { action: 'skip', reason: 'committed' };
    if (stored.updatedAt > entry.at) return { action: 'skip', reason: 'newer-stored' };
    return { action: 'delete' };
  }
  const mine = entry.value;
  if (!stored) return entry.baseRev === null ? { action: 'put', value: mine } : { action: 'skip', reason: 'deleted-elsewhere' };
  if (stored.rev === mine.rev && stored.updatedAt === mine.updatedAt && sameTripContent(stored, mine)) return { action: 'skip', reason: 'committed' };
  const merged = mergeTrips(mine, stored).trip;
  if (sameTripContent(merged, stored)) return { action: 'skip', reason: stored.updatedAt >= mine.updatedAt ? 'newer-stored' : 'committed' };
  return { action: 'put', value: merged };
}

export function decidePreferencesReplay(value: Preferences, stored: Preferences | undefined): ReplayDecision<Preferences> {
  if (!stored) return { action: 'put', value };
  if (stored.updatedAt === value.updatedAt) return { action: 'skip', reason: 'committed' };
  if (stored.updatedAt > value.updatedAt) return { action: 'skip', reason: 'newer-stored' };
  return { action: 'put', value };
}

export function decidePhotoReplay(value: PhotoMeta, base: PhotoMeta | null, stored: PhotoMeta | undefined): ReplayDecision<PhotoMeta> {
  if (!stored) return { action: 'skip', reason: 'missing' };
  const now = stableStringify(stored);
  if (now === stableStringify(value)) return { action: 'skip', reason: 'committed' };
  if (base && now === stableStringify(base)) return { action: 'put', value };
  return { action: 'skip', reason: 'changed-elsewhere' };
}
