/**
 * 위치 어댑터 (웹: Geolocation API).
 *
 * - 현재 위치는 길찾기 출발점처럼 "지금 필요할 때" 한 번만, 이유와 함께 물어요. 계속 추적하지 않아요.
 * - 사진의 촬영 위치로 쓰지 않아요 (사진 위치는 EXIF만).
 * - 거절·미지원·실패해도 부르는 쪽은 출발지 직접 입력이나 직전 장소로 계속 쓸 수 있어요.
 * - 네이티브 구현은 setLocationAdapter()로 바꿔 끼워요.
 */
import { type PermissionResult, type PermissionStatusValue, preflightPermission, queryPermission } from './permissions';

export interface Coordinates {
  lat: number;
  lng: number;
  /** 미터 */
  accuracy: number;
}

export type LocationResult =
  | { status: 'granted'; position: Coordinates }
  | { status: 'denied' | 'unsupported' | 'unavailable' | 'timeout'; message: string };

export interface LocationRequestOptions {
  /** 사용자에게 보여 줄 이유 (해요체 한 문장) */
  reason: string;
  timeoutMs?: number;
  /** 이 시간 안에 얻은 위치는 다시 쓰기 (기본 2분) */
  maxAgeMs?: number;
  highAccuracy?: boolean;
}

export interface LocationAdapter {
  isSupported(): boolean;
  status(): Promise<PermissionStatusValue>;
  /** 권한만 받아요 (위치를 읽지는 않아요) */
  request(reason: string): Promise<PermissionResult>;
  getCurrentPosition(options: LocationRequestOptions): Promise<LocationResult>;
}

export const LOCATION_MESSAGES = {
  unsupported: '이 브라우저에서는 현재 위치를 쓸 수 없어요. 출발지를 직접 고르거나 직전 장소를 써요.',
  denied: '위치 권한을 거절했어요. 출발지를 직접 고르거나 직전 장소를 쓸 수 있어요.',
  unavailable: '현재 위치를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  timeout: '위치를 찾는 데 시간이 오래 걸려요. 잠시 뒤 다시 시도해 주세요.',
} as const;

function supported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

function readPosition(options: LocationRequestOptions): Promise<LocationResult> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          status: 'granted',
          position: { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy },
        }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) resolve({ status: 'denied', message: LOCATION_MESSAGES.denied });
        else if (error.code === error.TIMEOUT) resolve({ status: 'timeout', message: LOCATION_MESSAGES.timeout });
        else resolve({ status: 'unavailable', message: LOCATION_MESSAGES.unavailable });
      },
      { enableHighAccuracy: options.highAccuracy ?? false, timeout: options.timeoutMs ?? 10_000, maximumAge: options.maxAgeMs ?? 120_000 },
    );
  });
}

export const webLocation: LocationAdapter = {
  isSupported: supported,
  status: () => queryPermission('location'),
  async request(reason) {
    if (!supported()) return 'unsupported';
    const pre = await preflightPermission({ kind: 'location', reason });
    if (pre !== 'prompt') return pre;
    // 웹에는 "권한만 받기"가 없어서 위치를 한 번 읽어 권한 창을 띄워요.
    const result = await readPosition({ reason, timeoutMs: 15_000 });
    return result.status === 'denied' ? 'denied' : 'granted';
  },
  async getCurrentPosition(options) {
    if (!supported()) return { status: 'unsupported', message: LOCATION_MESSAGES.unsupported };
    const pre = await preflightPermission({ kind: 'location', reason: options.reason });
    if (pre === 'denied') return { status: 'denied', message: LOCATION_MESSAGES.denied };
    if (pre === 'unsupported') return { status: 'unsupported', message: LOCATION_MESSAGES.unsupported };
    return readPosition(options);
  },
};

let adapter: LocationAdapter = webLocation;

export function setLocationAdapter(next: LocationAdapter): void {
  adapter = next;
}

export function getLocation(): LocationAdapter {
  return adapter;
}

/** 예: getCurrentPosition({ reason: '길찾기 출발점을 정하려고 지금 위치를 한 번 확인해요.' }) */
export function getCurrentPosition(options: LocationRequestOptions): Promise<LocationResult> {
  return adapter.getCurrentPosition(options);
}

export function requestLocation(reason: string): Promise<PermissionResult> {
  return adapter.request(reason);
}

export function locationStatus(): Promise<PermissionStatusValue> {
  return adapter.status();
}
