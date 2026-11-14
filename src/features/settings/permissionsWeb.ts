/**
 * 브라우저 API로 권한 상태를 읽고 요청하는 작은 도우미.
 * src/platform/permissions.ts 가 준비되면 이 파일의 두 함수를 어댑터 호출로 바꾸면 돼요.
 * 위치 좌표는 읽자마자 버리고 어디에도 저장하지 않아요.
 */
import type { PermissionState } from '@/domain/types';

export type PermissionKind = 'location' | 'photos' | 'notifications';

export interface PermissionResult {
  state: PermissionState;
  /** 사용자에게 보여 줄 한 줄 (실패·보류 이유) */
  message?: string;
}

function fromPermissionName(name: PermissionState | 'prompt'): PermissionState {
  return name === 'prompt' ? 'unknown' : name;
}

/** 지금 상태. 묻지 않고 읽기만 해요. */
export async function queryPermission(kind: PermissionKind): Promise<PermissionState> {
  if (kind === 'photos') return 'unknown'; // 웹은 사진을 고를 때마다 파일 선택창이 열려요. 별도 허용이 없어요.
  if (kind === 'notifications') {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission === 'default' ? 'unknown' : Notification.permission;
  }
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return 'unsupported';
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' });
    return status ? fromPermissionName(status.state as PermissionState | 'prompt') : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** 상태가 바뀌면 알려 줘요 (브라우저 설정에서 바꿨을 때). 해제 함수를 돌려줘요. */
export function watchPermission(kind: PermissionKind, onChange: () => void): () => void {
  if (kind !== 'location' && kind !== 'notifications') return () => undefined;
  let status: PermissionStatus | undefined;
  let alive = true;
  const name = (kind === 'location' ? 'geolocation' : 'notifications') as PermissionName;
  navigator.permissions
    ?.query({ name })
    .then((result) => {
      if (!alive) return;
      status = result;
      result.addEventListener('change', onChange);
    })
    .catch(() => undefined);
  return () => {
    alive = false;
    status?.removeEventListener('change', onChange);
  };
}

/** 사용자가 버튼을 눌렀을 때만 불러요. 브라우저가 허용 창을 띄워요. */
export async function requestPermission(kind: PermissionKind): Promise<PermissionResult> {
  if (kind === 'photos') return { state: 'unknown', message: '사진은 고를 때마다 선택창이 열려요. 따로 허용할 필요가 없어요.' };

  if (kind === 'notifications') {
    if (typeof Notification === 'undefined') return { state: 'unsupported', message: '이 기기의 브라우저는 알림을 지원하지 않아요. 알림함에서 확인할 수 있어요.' };
    try {
      const result = await Notification.requestPermission();
      return { state: result === 'default' ? 'unknown' : result, message: result === 'default' ? '선택하지 않아서 아직 정하지 않았어요.' : undefined };
    } catch {
      return { state: await queryPermission(kind), message: '알림 권한을 확인하지 못했어요.' };
    }
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return { state: 'unsupported', message: '이 기기의 브라우저는 위치를 지원하지 않아요.' };
  return new Promise<PermissionResult>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve({ state: 'granted' }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) resolve({ state: 'denied' });
        else void queryPermission('location').then((state) => resolve({ state, message: '지금은 위치를 확인하지 못했어요. 잠시 뒤 다시 해 보세요.' }));
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}
