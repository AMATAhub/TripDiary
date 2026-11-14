/**
 * 권한 어댑터 (웹: Permissions API).
 *
 * 원칙
 *   - 필요한 순간에만 물어요. 앱 시작 때 한꺼번에 묻지 않아요.
 *   - 부르는 쪽이 "왜 필요한지"(reason)를 넘겨요. 브라우저 창을 띄우기 전에 앱이 먼저 이유를 보여 줄 수 있게
 *     설명 함수(explainer)를 등록할 수 있어요. 사용자가 거기서 "나중에"를 고르면 브라우저 창을 띄우지 않아서
 *     영구 거절로 남지 않아요.
 *   - 결과는 'granted' | 'denied' | 'unsupported' 셋 중 하나예요. 거절·미지원이어도 앱은 수동 입력으로 계속 쓸 수 있어요.
 *   - 네이티브 구현은 setPermissionsAdapter()로 바꿔 끼우면 돼요. 부르는 쪽 코드는 그대로예요.
 */

export type PermissionKind = 'location' | 'notifications' | 'photos';
/** 요청 결과 */
export type PermissionResult = 'granted' | 'denied' | 'unsupported';
/** 조회 결과 (아직 묻지 않았으면 prompt) */
export type PermissionStatusValue = PermissionResult | 'prompt';

export interface PermissionRequest {
  kind: PermissionKind;
  /** 사용자에게 보여 줄 이유 (해요체 한 문장). 예: "길찾기 출발점을 정하려고 지금 위치를 한 번 확인해요." */
  reason: string;
}

/** 브라우저 권한 창 전에 앱 화면에서 이유를 보여 주는 함수. true면 계속, false면 묻지 않고 멈춰요. */
export type PermissionExplainer = (request: PermissionRequest) => Promise<boolean>;

export interface PermissionsAdapter {
  query(kind: PermissionKind): Promise<PermissionStatusValue>;
  /** 상태가 바뀌면(주소창 설정에서 바꾼 경우 등) 알려 줘요. 지원하지 않으면 아무 일도 안 해요. */
  watch(kind: PermissionKind, listener: (status: PermissionStatusValue) => void): () => void;
}

const PERMISSION_NAMES: Record<PermissionKind, PermissionName | null> = {
  location: 'geolocation',
  notifications: 'notifications',
  // 웹에는 사진 권한이 없어요. 파일 선택창이 매번 사용자의 선택을 받아요(선택한 사진만).
  photos: null,
};

function mapState(state: PermissionState): PermissionStatusValue {
  return state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'prompt';
}

function fallbackQuery(kind: PermissionKind): PermissionStatusValue {
  if (typeof window === 'undefined') return 'unsupported';
  if (kind === 'notifications') {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  }
  if (kind === 'location') return 'geolocation' in navigator ? 'prompt' : 'unsupported';
  return 'granted'; // photos: 파일 선택은 권한 없이 돼요
}

export const webPermissions: PermissionsAdapter = {
  async query(kind) {
    const name = PERMISSION_NAMES[kind];
    if (!name) return fallbackQuery(kind);
    if (kind === 'location' && (typeof navigator === 'undefined' || !('geolocation' in navigator))) return 'unsupported';
    if (kind === 'notifications' && (typeof window === 'undefined' || !('Notification' in window))) return 'unsupported';
    try {
      if (!navigator.permissions?.query) return fallbackQuery(kind);
      const status = await navigator.permissions.query({ name });
      return mapState(status.state);
    } catch {
      // Safari 등 일부 이름을 모르는 브라우저
      return fallbackQuery(kind);
    }
  },
  watch(kind, listener) {
    const name = PERMISSION_NAMES[kind];
    if (!name || typeof navigator === 'undefined' || !navigator.permissions?.query) return () => undefined;
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const onChange = () => {
      if (status) listener(mapState(status.state));
    };
    navigator.permissions.query({ name }).then(
      (result) => {
        if (cancelled) return;
        status = result;
        status.addEventListener('change', onChange);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      status?.removeEventListener('change', onChange);
    };
  },
};

let adapter: PermissionsAdapter = webPermissions;
let explainer: PermissionExplainer | null = null;

/** 네이티브 구현으로 바꿔 끼울 때 써요. */
export function setPermissionsAdapter(next: PermissionsAdapter): void {
  adapter = next;
}

export function queryPermission(kind: PermissionKind): Promise<PermissionStatusValue> {
  return adapter.query(kind);
}

export function watchPermission(kind: PermissionKind, listener: (status: PermissionStatusValue) => void): () => void {
  return adapter.watch(kind, listener);
}

/** 앱이 이유를 먼저 보여 줄 화면(대화상자)을 등록해요. null이면 바로 브라우저에 물어요. */
export function setPermissionExplainer(next: PermissionExplainer | null): void {
  explainer = next;
}

/**
 * 브라우저 창을 띄우기 전 단계. 이미 허용·거절·미지원이면 묻지 않고 그 값을 돌려줘요.
 * 'prompt'이면 등록된 설명을 보여 주고, 사용자가 계속하면 'prompt'를 돌려줘요(이제 브라우저에 물어도 돼요).
 */
export async function preflightPermission(request: PermissionRequest): Promise<PermissionStatusValue> {
  const status = await queryPermission(request.kind);
  if (status !== 'prompt') return status;
  if (!explainer) return 'prompt';
  try {
    return (await explainer(request)) ? 'prompt' : 'denied';
  } catch {
    return 'denied';
  }
}

/** 권한별 안내 문구 (설정 화면 등에서 써요) */
export const PERMISSION_HELP: Record<PermissionKind, string> = {
  photos: '선택한 사진만 기기에서 분석해요. 웹에서는 사진을 고를 때마다 직접 선택해요.',
  location: '현재 위치는 길찾기 출발점에만 써요. 거절하면 출발지나 직전 장소를 써요. 주소창의 사이트 설정에서 바꿀 수 있어요.',
  notifications: '앱 알림함은 권한 없이 쓸 수 있어요. 기기 알림은 브라우저 권한이 필요하고, 주소창의 사이트 설정에서 바꿀 수 있어요.',
};
