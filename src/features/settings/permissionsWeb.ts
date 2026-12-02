/**
 * 설정 화면용 권한 도우미. 실제 일은 src/platform/permissions.ts 와 location.ts, notifications.ts 어댑터가 해요.
 * 여기서는 어댑터의 값('prompt' 등)을 설정에 기록하는 값(PermissionState)으로 바꿔 줄 뿐이에요.
 * 묻는 일은 사용자가 버튼을 누를 때(requestPermission)만 해요. 위치 좌표는 읽지 않아요.
 */
import type { PermissionState } from '@/domain/types';
import { requestLocation } from '@/platform/location';
import { requestNotifications } from '@/platform/notifications';
import { photoAccessMessage } from '@/platform/photos';
import { type PermissionStatusValue, queryPermission as queryPlatform, watchPermission as watchPlatform } from '@/platform/permissions';

export type PermissionKind = 'location' | 'photos' | 'notifications';

export interface PermissionResult {
  state: PermissionState;
  /** 사용자에게 보여 줄 한 줄 (실패·보류 이유) */
  message?: string;
}

const REASONS = {
  location: '가까운 장소를 찾고 길찾기 출발점을 정하려고 지금 위치를 확인해요.',
  notifications: '출발 전 알림과 오늘의 첫 일정을 기기 알림으로 알려 드리려고 해요.',
} as const;

function toState(value: PermissionStatusValue): PermissionState {
  return value === 'prompt' ? 'unknown' : value;
}

/** 지금 상태. 묻지 않고 읽기만 해요. 웹의 사진은 고를 때마다 선택창이 열려서 '아직 묻지 않음'으로 둬요. */
export async function queryPermission(kind: PermissionKind): Promise<PermissionState> {
  if (kind === 'photos') return 'unknown';
  return toState(await queryPlatform(kind));
}

/** 브라우저 설정에서 바뀌면 알려 줘요. 해제 함수를 돌려줘요. */
export function watchPermission(kind: PermissionKind, onChange: () => void): () => void {
  if (kind === 'photos') return () => undefined;
  return watchPlatform(kind, onChange);
}

/** 사용자가 버튼을 눌렀을 때만 불러요. 이유(reason)를 함께 넘겨 브라우저에 물어요. */
export async function requestPermission(kind: PermissionKind): Promise<PermissionResult> {
  // iOS 앱(사진 연결)은 사진 위치를 읽으려고 사진 보관함 권한을 물어요. 그 밖에는 고를 때마다 선택창이에요.
  if (kind === 'photos') return { state: 'unknown', message: photoAccessMessage() };
  const result = kind === 'location' ? await requestLocation(REASONS.location) : await requestNotifications(REASONS.notifications);
  // 창을 그냥 닫았다면 허용도 거절도 아니에요. 실제 상태를 다시 읽어 확인해요.
  const state = await queryPermission(kind);
  if (result === 'unsupported') return { state: 'unsupported', message: kind === 'location' ? '이 기기의 브라우저는 위치를 지원하지 않아요.' : '이 기기의 브라우저는 알림을 지원하지 않아요. 앱 안 알림 화면에서 확인할 수 있어요.' };
  if (state === 'unknown' && result === 'denied') return { state: 'denied' };
  if (state === 'unknown') return { state, message: '선택하지 않아서 아직 정하지 않았어요.' };
  return { state };
}
