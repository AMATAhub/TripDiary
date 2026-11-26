/**
 * 공유 일정의 작성자 판단·링크·결과 모양 (React·네트워크 없음).
 * 로컬 훅(api.ts)과 클라우드 연결(cloud.ts)이 함께 써요.
 */
import type { SharedItinerary } from '@/domain/types';

/** 이 기기 사용자를 공유 일정의 작성자로 부를 때 쓰는 id (로그인·서버 없이 만든 공유) */
export const LOCAL_AUTHOR_ID = 'local';

/**
 * 내 공유 일정인지. 이 기기에서만 만든 공유(local)는 언제나 내 것이고,
 * 서버 공유는 작성자 id(owner_id)가 로그인한 계정 id와 같을 때만 내 것이에요.
 */
export function isMine(shared: Pick<SharedItinerary, 'author'>, userId: string | null = null): boolean {
  return shared.author.id === LOCAL_AUTHOR_ID || (userId !== null && shared.author.id === userId);
}

/** 이 여행으로 이미 공유한 내 공유본 (같은 여행을 다시 공유하면 이것을 고쳐요) */
export function findPublished(list: readonly SharedItinerary[], tripId: string, userId: string | null = null): SharedItinerary | undefined {
  return list.find((shared) => shared.tripId === tripId && isMine(shared, userId));
}

export function sharedLink(token: string): string {
  return new URL(`/shared/${encodeURIComponent(token)}`, window.location.origin).href;
}

export type PublishOutcome =
  | { ok: true; shared: SharedItinerary; link: string }
  | { ok: false; reason: 'sample' | 'empty' }
  /** 클라우드: 로그인이 필요하거나(auth) 서버에 올리지 못했어요(error). message는 화면에 그대로 쓰는 해요체 문장이에요. */
  | { ok: false; reason: 'auth' | 'error'; message: string };

// ───────────── 다시 불러오기 신호 ─────────────
// 공유하기·멈추기·차단 같은 동작 뒤에 다른 화면의 서버 목록·조회가 새로 받도록 알려요.

let version = 0;
const listeners = new Set<() => void>();

export function invalidateShared(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeShared(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSharedVersion(): number {
  return version;
}
