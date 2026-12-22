import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEEP_MESSAGE, STATIC_CACHE, keepable, requestKind, staleBuildCaches } from '@/platform/offline/rules';

const ORIGIN = 'https://trip.example';
const kind = (path: string, mode = 'no-cors', method = 'GET') => requestKind({ url: path.startsWith('http') || path.startsWith('blob:') ? path : `${ORIGIN}${path}`, method, mode }, ORIGIN);

describe('인터넷 없이 열기: 워커가 맡는 요청', () => {
  it('화면 이동은 맡고, 로그인·초대·서버·비밀 값이 붙은 주소·파일은 맡지 않아요', () => {
    for (const path of ['/', '/plan?trip=abc', '/diary', '/shared/abcd1234', '/settings?tab=design', '/notifications', '/authors']) expect(kind(path, 'navigate'), path).toBe('page');
    for (const path of ['/auth', '/auth?code=x', '/auth/callback', '/join/abc', '/api/flight', '/?code=x', '/settings?error=denied', '/plan?access_token=x', '/google123.html', '/img/a.webp', '/index.html']) expect(kind(path, 'navigate'), path).toBeNull();
  });

  it('우리 정적 파일만 담고, 서버 응답·다른 사이트·글자 인식 파일·blob은 담지 않아요', () => {
    expect(kind('/assets/index-a.js')).toBe('asset');
    expect(kind('/fonts/pretendard.css')).toBe('frozen');
    expect(kind('/geo/countries-110m.json')).toBe('frozen');
    expect(kind('/img/a.webp')).toBe('picture');
    expect(kind('/bg/sea-768.webp')).toBe('picture');
    for (const url of ['/api/flight?no=1', '/ocr/worker.min.js', '/og/default.jpg', '/sw.js', '/index.html', 'https://db.supabase.co/rest/v1/trips', 'https://trip.example.evil.co/assets/a.js', 'http://trip.example/assets/a.js', `blob:${ORIGIN}/1`, 'not a url']) expect(kind(url), url).toBeNull();
    expect(kind('/assets/a.js', 'cors', 'POST')).toBeNull();
  });

  it('화면이 알려 준 주소도 글꼴·그림만, 겹치지 않게, 300개까지만 받아요', () => {
    expect(keepable([`${ORIGIN}/img/a.webp`, `${ORIGIN}/img/a.webp`, `${ORIGIN}/api/x`, 'https://evil.example/img/a.webp', 7, null, `${ORIGIN}/fonts/a.woff2`], ORIGIN)).toEqual([`${ORIGIN}/img/a.webp`, `${ORIGIN}/fonts/a.woff2`]);
    expect(keepable(Array.from({ length: 900 }, (_, index) => `${ORIGIN}/img/${index}.webp`), ORIGIN)).toHaveLength(300);
  });

  it('지금 배포와 바로 앞 배포만 남겨요', () => {
    const names = ['other', 'tripdiary-offline-build-1', 'tripdiary-offline-build-2', STATIC_CACHE, 'tripdiary-offline-build-3', 'tripdiary-offline-build-4'];
    expect(staleBuildCaches(names, 'tripdiary-offline-build-4')).toEqual(['tripdiary-offline-build-1', 'tripdiary-offline-build-2']);
    expect(staleBuildCaches(['tripdiary-offline-build-4'], 'tripdiary-offline-build-4')).toEqual([]);
  });
});

// ───────────── 워커 (가짜 캐시·네트워크) ─────────────

class FakeCache {
  readonly entries = new Map<string, Response>();
  private key = (request: Request | string) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  match = async (request: Request | string) => this.entries.get(this.key(request))?.clone();
  put = async (request: Request | string, response: Response) => {
    this.entries.delete(this.key(request));
    this.entries.set(this.key(request), response);
  };
  delete = async (request: Request | string) => this.entries.delete(this.key(request));
  keys = async () => [...this.entries.keys()].map((url) => new Request(url));
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();
  keys = async () => [...this.stores.keys()];
  has = async (name: string) => this.stores.has(name);
  delete = async (name: string) => this.stores.delete(name);
  open = async (name: string) => {
    const store = this.stores.get(name) ?? new FakeCache();
    this.stores.set(name, store);
    return store;
  };
  match = async (request: Request | string) => {
    for (const store of this.stores.values()) {
      const found = await store.match(request);
      if (found) return found;
    }
    return undefined;
  };
}

type Listener = (event: Record<string, unknown>) => void;

describe('인터넷 없이 열기: 서비스 워커', () => {
  let listeners: Map<string, Listener>;
  let store: FakeCaches;
  let network: ReturnType<typeof vi.fn<(input: Request | string) => Promise<Response>>>;
  const windows: { focus: () => Promise<void> }[] = [];
  const openWindow = vi.fn(async () => undefined);
  const HTML = '<script type="module" src="/assets/index-new.js"></script>';

  /** 우리 주소에서 온 온전한 응답 (type 'basic') */
  const file = (body: string, contentType: string, status = 200) => {
    const response = new Response(body, { status, headers: { 'content-type': contentType } });
    Object.defineProperty(response, 'type', { value: 'basic' });
    const clone = response.clone.bind(response);
    response.clone = () => {
      const copy = clone();
      Object.defineProperty(copy, 'type', { value: 'basic' });
      return copy;
    };
    return response;
  };
  const urlOf = (input: Request | string) => new URL(typeof input === 'string' ? input : input.url, ORIGIN).pathname;

  async function fire(type: string, event: Record<string, unknown> = {}): Promise<Response | undefined> {
    const work: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get(type)?.({ ...event, waitUntil: (task: Promise<unknown>) => work.push(task), respondWith: (response: Promise<Response>) => (answer = response) });
    const response = await answer;
    for (let index = 0; index < work.length; index += 1) await work[index];
    return response;
  }
  const visit = (path: string, mode = 'navigate') => fire('fetch', { request: { url: `${ORIGIN}${path}`, method: 'GET', mode } });

  beforeEach(async () => {
    listeners = new Map();
    store = new FakeCaches();
    windows.length = 0;
    openWindow.mockClear();
    network = vi.fn(async (input: Request | string) => {
      const path = urlOf(input);
      if (path.startsWith('/assets/')) return file(`code ${path}`, 'text/javascript');
      if (path.startsWith('/img/')) return file('picture', 'image/webp');
      return file(HTML, 'text/html');
    });
    vi.stubGlobal('caches', store);
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('OFFLINE_BUILD', { id: 'new', entry: '/assets/index-new.js', files: ['/assets/index-new.js', '/assets/plan.js'] });
    vi.stubGlobal('self', {
      location: { origin: ORIGIN },
      clients: { claim: async () => undefined, matchAll: async () => windows, openWindow },
      skipWaiting: async () => undefined,
      addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    });
    vi.resetModules();
    await import('@/platform/offline/worker');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('HTML과 코드를 한 벌로 담고, 끊기면 어느 화면이든 그 HTML을 줘요', async () => {
    await fire('install');
    await fire('activate');
    expect([...(store.stores.get('tripdiary-offline-build-new')?.entries.keys() ?? [])].map((url) => new URL(url).pathname).sort()).toEqual(['/assets/index-new.js', '/assets/plan.js', '/index.html']);
    network.mockRejectedValue(new TypeError('offline'));
    expect(await (await visit('/plan?trip=secret'))?.text()).toBe(HTML);
    expect(await (await visit('/assets/plan.js', 'cors'))?.text()).toBe('code /assets/plan.js');
    // 화면 주소는 담지 않아요
    expect(JSON.stringify([...store.stores.values()].flatMap((cache) => [...cache.entries.keys()]))).not.toContain('secret');
  });

  it('받는 사이 새 배포가 끼거나(HTML이 다른 배포) 파일 하나라도 못 받으면 아무것도 담지 않아요', async () => {
    network.mockImplementation(async (input) => (urlOf(input).startsWith('/assets/') ? file('x', 'text/javascript') : file('<script src="/assets/index-other.js"></script>', 'text/html')));
    await expect(fire('install')).rejects.toThrow('other build');
    expect(store.stores.size).toBe(0);
    // 없는 파일 대신 HTML이 와도 실패예요
    network.mockImplementation(async () => file(HTML, 'text/html'));
    await expect(fire('install')).rejects.toThrow('/assets/');
    expect(store.stores.size).toBe(0);
  });

  it('지난 배포와 같은 파일은 다시 받지 않아요', async () => {
    const old = await store.open('tripdiary-offline-build-old');
    await old.put('/assets/plan.js', file('kept', 'text/javascript'));
    await fire('install');
    expect(network.mock.calls.map(([input]) => urlOf(input))).not.toContain('/assets/plan.js');
    expect(await (await store.stores.get('tripdiary-offline-build-new')?.match('/assets/plan.js'))?.text()).toBe('kept');
  });

  it('연결돼 있으면 늘 서버의 HTML이 먼저예요. 서버 오류면 저장된 것, 저장된 것이 없으면 서버 답 그대로예요', async () => {
    network.mockImplementation(async () => file('busy', 'text/plain', 503));
    expect((await visit('/'))?.status).toBe(503);
    network.mockImplementation(async (input) => (urlOf(input).startsWith('/assets/') ? file('x', 'text/javascript') : file(HTML, 'text/html')));
    await fire('install');
    network.mockImplementation(async () => file('newer page', 'text/html'));
    expect(await (await visit('/'))?.text()).toBe('newer page');
    network.mockImplementation(async () => file('busy', 'text/plain', 503));
    expect(await (await visit('/'))?.text()).toBe(HTML);
  });

  it('답이 없으면 3초 뒤에 저장된 화면을 열어요', async () => {
    await fire('install');
    vi.useFakeTimers();
    network.mockImplementation(() => new Promise<Response>(() => undefined));
    let done = false;
    const answer = visit('/').then((response) => {
      done = true;
      return response;
    });
    await vi.advanceTimersByTimeAsync(2_900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(await (await answer)?.text()).toBe(HTML);
  });

  it('그림은 쓰면서 담고, 기능을 꺼서 담는 곳이 없으면 담지 않아요. 온전한 파일만 담아요', async () => {
    await visit('/img/a.webp', 'no-cors');
    expect(store.stores.size).toBe(0);
    await fire('activate');
    await visit('/img/a.webp', 'no-cors');
    await fire('message', { data: { type: KEEP_MESSAGE, urls: [`${ORIGIN}/img/b.webp`, `${ORIGIN}/api/secret`] } });
    network.mockImplementation(async () => file('gone', 'image/webp', 404));
    await visit('/img/missing.webp', 'no-cors');
    expect((await store.stores.get(STATIC_CACHE)?.keys())?.map((request) => new URL(request.url).pathname)).toEqual(['/img/a.webp', '/img/b.webp']);
  });

  it('맡지 않는 요청에는 답하지 않아요', async () => {
    for (const path of ['/auth?code=x', '/join/abc', '/api/flight']) expect(await visit(path), path).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });

  it('기기 알림을 누르면 열린 창으로 가고, 없으면 알림함을 열어요', async () => {
    const close = vi.fn();
    await fire('notificationclick', { notification: { close } });
    expect(close).toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith('/notifications');
    openWindow.mockClear();
    const focus = vi.fn(async () => undefined);
    windows.push({ focus });
    await fire('notificationclick', { notification: { close } });
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
