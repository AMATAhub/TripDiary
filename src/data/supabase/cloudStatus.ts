/**
 * 클라우드 동기화 상태 저장소 (UI용). 동기화 코드(./sync.ts)는 첫 화면에 필요 없어서 따로 불러오지만,
 * 상단 바의 저장 상태 표시도 이 값을 읽어서 상태만 이 작은 모듈에 뒀어요. 클라우드가 없는 빌드에서는 늘 처음 값이에요.
 */
import { useSyncExternalStore } from 'react';
import type { SyncConflict } from './sync';

export type CloudState = 'idle' | 'syncing' | 'offline' | 'error';
export type CloudIssue = 'account-switch' | 'auth' | 'server' | 'invalid-remote' | null;

export interface CloudStatus {
  /** 클라우드 설정됨 + 로그인 + 사용자가 동기화를 켬 */
  enabled: boolean;
  state: CloudState;
  lastSyncedAt: string | null;
  /** 아직 올리지 않은 기기 변경 수 */
  pending: number;
  /** 사용자가 고를 수 있는 같은 항목 충돌 */
  conflicts: SyncConflict[];
  issue: CloudIssue;
  /** 화면에 보여 줄 한 줄 (해요체) */
  message: string | null;
}

export const INITIAL_STATUS: CloudStatus = { enabled: false, state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], issue: null, message: null };
let status: CloudStatus = INITIAL_STATUS;
const statusListeners = new Set<() => void>();

export function setCloudStatus(patch: Partial<CloudStatus>): void {
  status = { ...status, ...patch };
  statusListeners.forEach((listener) => listener());
}

export function getCloudStatus(): CloudStatus {
  return status;
}

export function subscribeCloudStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(subscribeCloudStatus, getCloudStatus, getCloudStatus);
}
