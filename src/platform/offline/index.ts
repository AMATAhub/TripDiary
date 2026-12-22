/**
 * "인터넷 없이 열기" 화면 쪽: 서비스 워커를 켜고 끄고, 지금 연결됐는지 알려 줘요. 규칙은 ./rules.ts, 워커는 ./worker.ts.
 * 앱 안 WebView에서는 켜지 않아요(앱 껍데기가 자기 오류 화면을 가지고 있고, 앱은 새 빌드 때 따로 해요).
 */
import { useSyncExternalStore } from 'react';
import { inNativeWebView } from '@/platform/native/bridge';
import { CACHE_PREFIX, KEEP_MESSAGE, SHELL_URL, WORKER_URL, keepable } from './rules';

/** 이 배포가 워커를 쓰는지 (VITE_OFFLINE_WORKER=off면 끄는 워커가 나가요 → 새로 켜지 않아요) */
const ENABLED = import.meta.env.PROD && import.meta.env.VITE_OFFLINE_WORKER !== 'off';

export function offlineSupported(enabled: boolean = ENABLED): boolean {
  return enabled && typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window && !inNativeWebView();
}

function ourWorker(registration: ServiceWorkerRegistration | undefined): boolean {
  const worker = registration?.active ?? registration?.waiting ?? registration?.installing;
  return !!worker && new URL(worker.scriptURL).pathname === WORKER_URL;
}

/** 담기가 끝나 켜질 때까지 기다려요. 담다가 실패하면 false (다음에 열 때 브라우저가 다시 해요). */
function whenActive(registration: ServiceWorkerRegistration): Promise<boolean> {
  if (registration.active) return Promise.resolve(true);
  const worker = registration.installing ?? registration.waiting;
  if (!worker) return Promise.resolve(false);
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === 'activated') resolve(true);
      else if (worker.state === 'redundant') resolve(false);
      else return;
      worker.removeEventListener('statechange', check);
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

function savesData(): boolean {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

/** 지금 인터넷이 끊겨도 앱이 열리는지: 워커가 켜져 있고 화면 틀이 담겨 있어요 */
export async function offlineReady(): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    return ourWorker(registration) && !!registration?.active && (await caches.match(SHELL_URL)) !== undefined;
  } catch {
    return false;
  }
}

/** 켜기. 첫 화면을 다 그린 뒤에 불러요. 담기가 끝나면 true. 데이터 절약 모드면 새로 켜지 않아요. */
export async function startOffline(): Promise<boolean> {
  try {
    if (savesData() && !(await navigator.serviceWorker.getRegistration('/'))) return false;
    // 막힌 브라우저는 빈 값을 줄 때가 있어요
    const registration = (await navigator.serviceWorker.register(WORKER_URL, { scope: '/', updateViaCache: 'none' })) as ServiceWorkerRegistration | undefined;
    if (!registration || !(await whenActive(registration))) return false;
    const urls = keepable(
      performance.getEntriesByType('resource').map((entry) => entry.name),
      window.location.origin,
    );
    registration.active?.postMessage({ type: KEEP_MESSAGE, urls });
    return await offlineReady();
  } catch {
    return false; // 저장 공간 부족·사생활 보호 창 등. 앱은 그대로 써요
  }
}

/** 이름에 쓰는 글자 수 한도 (손글씨 서체는 글자 묶음 하나가 6KB쯤이에요) */
const NAME_CHARS_MAX = 60;

/** 여행·도시 이름의 손글씨 글자 조각을 미리 받아요. 안 그러면 오프라인에서 이름 가운데 글자만 다른 서체로 보여요. */
export async function keepNameFont(names: readonly string[]): Promise<void> {
  const text = [...new Set(names.join('').replace(/\s/g, ''))].slice(0, NAME_CHARS_MAX).join('');
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-display').split(',')[0]?.trim();
  if (!text || !family || navigator.onLine === false) return;
  await document.fonts.load(`400 20px ${family}`, text).catch(() => undefined);
}

/** 끄기: 우리 워커와 워커가 담은 것만 지워요. 여행 기록(IndexedDB)과 설정은 그대로예요. */
export async function stopOffline(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (ourWorker(registration)) await registration?.unregister();
    for (const name of await caches.keys()) if (name.startsWith(CACHE_PREFIX)) await caches.delete(name);
  } catch {
    /* 저장소를 막은 브라우저: 켜진 것도 없어요 */
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** 기기가 인터넷에 연결돼 있는지 (와이파이는 잡혔는데 답이 없는 경우는 true예요) */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine !== false,
    () => true,
  );
}
