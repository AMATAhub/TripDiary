/**
 * 구글 지도(Maps JavaScript API) 불러오기.
 * - 키는 `.env.local`의 `VITE_GOOGLE_MAPS_API_KEY`. 없으면 `hasGoogleMaps()`가 false라서 앱은 OpenStreetMap(Leaflet)을 그대로 써요.
 * - 키는 브라우저 번들에 들어가는 공개 키라서, 구글 콘솔에서 HTTP 리퍼러(사이트 주소)와 API 두 개
 *   (Maps JavaScript API · Places API (New))로 꼭 제한해 둬요.
 * - 스크립트는 처음 필요할 때 한 번만 넣어요. 키가 거부되면(gm_authFailure) 실패로 알려서 무료 지도로 돌아가요.
 * - `VITE_GOOGLE_MAPS_MAP_ID`(선택): 구글 콘솔에서 만든 지도 ID. 없으면 개발용 DEMO_MAP_ID를 써요.
 */

const SCRIPT_ORIGIN = 'https://maps.googleapis.com';
const READY_CALLBACK = '__tripdiaryGoogleMapsReady';

function readEnv(key: string): string | undefined {
  const value: unknown = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function googleMapsKey(): string | undefined {
  return readEnv('VITE_GOOGLE_MAPS_API_KEY');
}

export function googleMapId(): string {
  return readEnv('VITE_GOOGLE_MAPS_MAP_ID') ?? 'DEMO_MAP_ID';
}

let authFailed = false;
const authListeners = new Set<() => void>();

/** 키가 있고, 이번 실행에서 키가 거부되지 않았는지 */
export function hasGoogleMaps(): boolean {
  return !!googleMapsKey() && !authFailed;
}

/** 키 거부(잘못된 키·허용되지 않은 주소·결제 미연결)를 알려 줘요 */
export function onGoogleAuthFailure(listener: () => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

let loading: Promise<typeof google.maps> | null = null;

/** 구글 지도 스크립트를 불러와요(한 번만). 키가 없거나 실패하면 reject. */
export function loadGoogleMaps(): Promise<typeof google.maps> {
  if (loading) return loading;
  const key = googleMapsKey();
  if (!key) return Promise.reject(new Error('구글 지도 키가 없어요'));
  loading = new Promise<typeof google.maps>((resolve, reject) => {
    const w = window as unknown as Record<string, unknown>;
    w.gm_authFailure = () => {
      authFailed = true;
      for (const listener of authListeners) listener();
    };
    w[READY_CALLBACK] = () => resolve(google.maps);
    const params = new URLSearchParams({ key, v: 'weekly', loading: 'async', language: 'ko', region: 'KR', callback: READY_CALLBACK });
    const script = document.createElement('script');
    script.src = `${SCRIPT_ORIGIN}/maps/api/js?${params.toString()}`;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error('구글 지도를 불러오지 못했어요'));
    };
    document.head.append(script);
  });
  return loading;
}

/** 필요한 라이브러리(maps·marker·places)를 불러와요 */
export async function googleLibrary<K extends 'maps' | 'marker' | 'places' | 'core'>(name: K) {
  await loadGoogleMaps();
  return google.maps.importLibrary(name) as Promise<
    K extends 'maps' ? google.maps.MapsLibrary : K extends 'marker' ? google.maps.MarkerLibrary : K extends 'places' ? google.maps.PlacesLibrary : google.maps.CoreLibrary
  >;
}
