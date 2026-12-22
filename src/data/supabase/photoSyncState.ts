/** 사진 동기화 상태 (화면이 읽어요. Supabase SDK와 동기화 코드는 불러오지 않아요) */
import { useSyncExternalStore } from 'react';

export interface PhotoSyncStatus {
  /** 로그인해서 이 기기 사진을 계정과 맞추는 중인지 */
  active: boolean;
  /** 전에 이 기기에만 넣어 둬서, 계정에 저장할지 물어볼 사진 수 */
  waiting: number;
  /** 지금 올리는 중이고 남은 사진 수 */
  uploading: number;
  /** 마지막 시도가 실패했는지 (다음에 저절로 다시 해요) */
  failed: boolean;
}

const INITIAL: PhotoSyncStatus = { active: false, waiting: 0, uploading: 0, failed: false };
let status = INITIAL;
const listeners = new Set<() => void>();

export function setPhotoSyncStatus(patch: Partial<PhotoSyncStatus> | null): void {
  const next = patch ? { ...status, ...patch } : INITIAL;
  if ((Object.keys(next) as (keyof PhotoSyncStatus)[]).every((key) => next[key] === status[key])) return;
  status = next;
  listeners.forEach((listener) => listener());
}

export const getPhotoSyncStatus = (): PhotoSyncStatus => status;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePhotoSyncStatus(): PhotoSyncStatus {
  return useSyncExternalStore(subscribe, getPhotoSyncStatus, getPhotoSyncStatus);
}
