/**
 * 끄는 워커: VITE_OFFLINE_WORKER=off로 배포하면 /sw.js가 이것으로 바뀌어요.
 * 이미 켜진 기기에서 담아 둔 화면 틀을 지우고 스스로 물러나요. 여행 기록(IndexedDB)은 건드리지 않아요.
 */
import { CACHE_PREFIX } from './rules';

const scope = self as unknown as {
  readonly registration: { unregister(): Promise<boolean> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: Event & { waitUntil(work: Promise<unknown>): void }) => void): void;
};

scope.addEventListener('install', (event) => event.waitUntil(scope.skipWaiting()));
scope.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith(CACHE_PREFIX)) await caches.delete(name);
      await scope.registration.unregister();
    })(),
  ),
);
