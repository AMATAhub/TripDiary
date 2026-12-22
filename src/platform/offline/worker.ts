/**
 * 서비스 워커: 한 번 연 뒤에는 인터넷 없이도 앱이 열리게 해요. 규칙은 ./rules.ts, 설명은 docs/design/offline.md.
 * vite.config.ts의 offlineWorker()가 혼자 도는 파일 /sw.js 로 묶고, 맨 앞에 OFFLINE_BUILD(빌드 id·파일 목록)를 적어요.
 *
 * - HTML과 코드(/assets)는 배포 한 벌을 통째로 담아요. 하나라도 못 받으면 담지 않고 다음에 다시 해요(섞인 화면이 열리지 않게).
 * - 화면은 늘 인터넷이 먼저예요. 그래서 새 배포는 연결된 첫 새로고침에 바로 보여요.
 */
import { BUILD_CACHE_PREFIX, KEEP_MESSAGE, PAGE_TIMEOUT_MS, SHELL_URL, STATIC_CACHE, STATIC_MAX_ENTRIES, keepable, requestKind, staleBuildCaches } from './rules';

/** entry는 이 배포의 앱 코드 파일이에요. 받은 HTML이 같은 배포의 것인지 이걸로 확인해요 */
declare const OFFLINE_BUILD: { id: string; entry: string; files: string[] };

interface WaitEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface WorkerFetchEvent extends WaitEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface WorkerMessageEvent extends WaitEvent {
  readonly data: unknown;
}
interface NotificationClickEvent extends WaitEvent {
  readonly notification: Notification;
}
interface WindowClientLike {
  focus(): Promise<unknown>;
}
interface WorkerScope {
  readonly location: Location;
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: WaitEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: WorkerFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: WorkerMessageEvent) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: NotificationClickEvent) => void): void;
}

const scope = self as unknown as WorkerScope;
const origin = scope.location.origin;
const CURRENT = `${BUILD_CACHE_PREFIX}${OFFLINE_BUILD.id}`;
const MATCH: CacheQueryOptions = { ignoreVary: true, ignoreSearch: true };
/** 한꺼번에 받지 않아요: 지금 보는 화면의 요청이 먼저예요 */
const INSTALL_LANES = 4;

const isHtml = (response: Response) => (response.headers.get('content-type') ?? '').includes('text/html');
/** 담아도 되는 응답: 우리 주소에서 온 온전한 파일 (없는 파일 대신 온 HTML·로그인 화면으로 돌린 것은 아니에요) */
const isFile = (response: Response) => response.status === 200 && response.type === 'basic' && !response.redirected && !isHtml(response);

async function buildCaches(): Promise<string[]> {
  return (await caches.keys()).filter((name) => name.startsWith(BUILD_CACHE_PREFIX));
}

// ───────────── 담기 ─────────────

async function saveShell(cache: Cache): Promise<void> {
  const response = await fetch(SHELL_URL, { cache: 'no-cache' });
  if (response.status !== 200 || response.redirected || !isHtml(response)) throw new Error('shell');
  // 워커와 HTML 사이에 새 배포가 끼면 코드 이름이 달라요 → 담지 않고 다음 워커에 맡겨요
  if (!(await response.clone().text()).includes(OFFLINE_BUILD.entry)) throw new Error('other build');
  await cache.put(SHELL_URL, response);
}

async function saveAsset(cache: Cache, file: string): Promise<void> {
  // 지난 배포와 같은 파일(이름에 해시)은 다시 받지 않아요
  const kept = await caches.match(file, MATCH);
  if (kept) return cache.put(file, kept);
  const response = await fetch(file);
  if (!isFile(response)) throw new Error(file);
  await cache.put(file, response);
}

async function install(): Promise<void> {
  const cache = await caches.open(CURRENT);
  try {
    await saveShell(cache);
    const queue = [...OFFLINE_BUILD.files];
    const lane = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) await saveAsset(cache, file);
    };
    await Promise.all(Array.from({ length: INSTALL_LANES }, lane));
  } catch (error) {
    await caches.delete(CURRENT);
    throw error;
  }
  await scope.skipWaiting();
}

async function activate(): Promise<void> {
  await Promise.all(staleBuildCaches(await caches.keys(), CURRENT).map((name) => caches.delete(name)));
  await caches.open(STATIC_CACHE);
  await scope.clients.claim();
}

/** 글꼴·그림 담기. 담는 곳이 없으면(기능을 끔) 담지 않아요. 넘치면 오래된 것부터 지워요. */
async function saveStatic(request: Request | string, response: Response): Promise<void> {
  if (!isFile(response) || !(await caches.has(STATIC_CACHE))) return;
  const cache = await caches.open(STATIC_CACHE);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - STATIC_MAX_ENTRIES)).map((key) => cache.delete(key)));
}

async function keep(urls: readonly unknown[]): Promise<void> {
  for (const url of keepable(urls, origin)) {
    try {
      if (await caches.match(url, MATCH)) continue;
      // 브라우저가 이미 받아 둔 것이라 대부분 다시 내려받지 않아요
      await saveStatic(url, await fetch(url, { cache: 'force-cache' }));
    } catch {
      return; // 연결이 끊겼어요. 다음에 이어서 해요
    }
  }
}

// ───────────── 답하기 ─────────────

async function savedShell(): Promise<Response | undefined> {
  for (const name of [CURRENT, ...(await buildCaches()).reverse()]) {
    const found = (await caches.has(name)) ? await (await caches.open(name)).match(SHELL_URL) : undefined;
    if (found) return found;
  }
  return undefined;
}

async function answerPage(request: Request): Promise<Response> {
  const network = fetch(request);
  network.catch(() => undefined); // 저장된 화면을 연 뒤에 실패해도 조용히
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PAGE_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([network, late]);
    if (response && response.status < 500) return response;
    return (await savedShell()) ?? response ?? (await network);
  } catch {
    return (await savedShell()) ?? Response.error();
  } finally {
    clearTimeout(timer);
  }
}

async function answerAsset(request: Request): Promise<Response> {
  return (await caches.match(request, MATCH)) ?? fetch(request);
}

async function answerStatic(event: WorkerFetchEvent, refresh: boolean): Promise<Response> {
  const saved = await caches.match(event.request, MATCH);
  const load = async () => {
    const response = await fetch(event.request);
    const etag = response.headers.get('etag');
    // 그대로인 그림은 다시 적지 않아요
    if (!saved || !etag || etag !== saved.headers.get('etag')) event.waitUntil(saveStatic(event.request, response.clone()).catch(() => undefined));
    return response;
  };
  if (!saved) return load();
  if (refresh) event.waitUntil(load().catch(() => undefined));
  return saved;
}

scope.addEventListener('install', (event) => event.waitUntil(install()));
scope.addEventListener('activate', (event) => event.waitUntil(activate()));
scope.addEventListener('fetch', (event) => {
  const kind = requestKind(event.request, origin);
  if (kind === 'page') event.respondWith(answerPage(event.request));
  else if (kind === 'asset') event.respondWith(answerAsset(event.request));
  else if (kind) event.respondWith(answerStatic(event, kind === 'picture'));
});
scope.addEventListener('message', (event) => {
  const data = event.data as { type?: unknown; urls?: unknown } | null;
  if (data?.type === KEEP_MESSAGE && Array.isArray(data.urls)) event.waitUntil(keep(data.urls));
});
/** 워커로 띄운 기기 알림을 누르면: 열린 창으로, 없으면 알림함을 열어요 */
scope.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await (open ? open.focus() : scope.clients.openWindow('/notifications'));
    })(),
  );
});
