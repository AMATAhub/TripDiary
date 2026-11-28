/**
 * 첫 화면이 다 그려진 뒤(window load 다음, 브라우저가 한가할 때)에 할 일을 미뤄요.
 * 세계지도 데이터처럼 첫 화면 사진(LCP)과 대역폭·CPU를 다투면 안 되는 것에 써요.
 * 돌려주는 함수를 부르면 취소돼요.
 */
export function whenPageSettled(run: () => void, { timeout = 2000 }: { timeout?: number } = {}): () => void {
  let cancelled = false;
  let idleId: number | null = null;
  let timerId: number | null = null;
  const fire = () => {
    if (!cancelled) run();
  };
  const schedule = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(fire, { timeout });
    else timerId = window.setTimeout(fire, 200);
  };
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', schedule);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
    if (timerId !== null) window.clearTimeout(timerId);
  };
}

/**
 * 요소가 화면 가까이(rootMargin) 오고 첫 화면이 다 그려진 뒤에 한 번 run.
 * IntersectionObserver가 없으면 첫 화면이 그려진 뒤에 바로 불러요.
 */
export function whenNearViewportAndSettled(element: Element, run: () => void, rootMargin = '300px'): () => void {
  let cancelSettled: (() => void) | null = null;
  let observer: IntersectionObserver | null = null;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    observer?.disconnect();
    observer = null;
    // 첫 화면 사진(LCP)이 칠해진 뒤, 한가할 때
    let cancelIdle: (() => void) | null = null;
    let active = true;
    afterPriorityImages(() => {
      if (active) cancelIdle = whenPageSettled(run);
    });
    cancelSettled = () => {
      active = false;
      cancelIdle?.();
    };
  };
  if (typeof IntersectionObserver === 'undefined') {
    start();
  } else {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) start();
      },
      { rootMargin },
    );
    observer.observe(element);
  }
  return () => {
    observer?.disconnect();
    cancelSettled?.();
  };
}

/** 다음 두 프레임이 그려진 뒤(= 지금 DOM의 변화가 화면에 칠해진 뒤). 백그라운드 탭에서는 rAF가 멈춰서 타이머로 대신해요. */
function afterNextPaint(run: () => void): void {
  if (typeof window.requestAnimationFrame !== 'function' || document.visibilityState === 'hidden') {
    window.setTimeout(run, 50);
    return;
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(run));
}

/** LCP를 칠했다는 기록을 기다리는 최대 시간(사진이 LCP가 아니면 기록이 오지 않아요) */
const LCP_ENTRY_WAIT_MS = 600;

/**
 * 사진들 중 하나가 LCP로 칠해졌다는 기록(largest-contentful-paint)이 온 뒤 다음 프레임에 run.
 * 두 프레임(rAF)만 기다리면 실제 화면 표시(presentation)보다 먼저 불릴 때가 있어서, 그사이에 시작한 요청이 LCP 전에 끼어들었어요.
 * 기록을 못 받으면(지원 안 함·사진이 LCP가 아님) 늦어도 LCP_ENTRY_WAIT_MS 뒤에 불러요.
 */
function afterImagesPainted(images: readonly HTMLImageElement[], run: () => void): void {
  const supported = typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes ?? []).includes('largest-contentful-paint');
  if (images.length === 0 || !supported || document.visibilityState === 'hidden') {
    afterNextPaint(run);
    return;
  }
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    window.clearTimeout(timer);
    afterNextPaint(run);
  };
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { element?: Element | null })[]) {
      if (entry.element && images.includes(entry.element as HTMLImageElement)) finish();
    }
  });
  const timer = window.setTimeout(finish, LCP_ENTRY_WAIT_MS);
  observer.observe({ type: 'largest-contentful-paint', buffered: true });
}

/**
 * 첫 화면의 우선순위 사진(`img[fetchpriority="high"]`, LCP 후보)을 다 받고 화면에 칠한 뒤에 run. 그런 사진이 없으면
 * 첫 화면을 칠한 뒤에. 늦어도 window load 뒤 capMs에는 불러요. 첫 화면이 DOM에 들어간 뒤(effect 안)에 불러야 해요.
 * (사진 load 이벤트만 보고 바로 다른 일을 시작하면, 사진이 칠해지기 전에 서체·지도 요청이 끼어들어 LCP가 늦어졌어요.)
 * 돌려주는 함수를 부르면 아직 안 불렀을 때 지금 바로 불러요(정리할 때 할 일을 빠뜨리지 않게).
 */
export function afterPriorityImages(run: () => void, { capMs = 2500, doc = document }: { capMs?: number; doc?: Document } = {}): () => void {
  const images = [...doc.querySelectorAll<HTMLImageElement>('img[fetchpriority="high"]')];
  const pending = images.filter((image) => !image.complete);
  let done = false;
  let timer: number | null = null;
  const cap = () => {
    timer = window.setTimeout(fire, capMs);
  };
  let left = pending.length;
  const settle = () => {
    left -= 1;
    if (left <= 0) afterImagesPainted(images, fire);
  };
  function cleanup() {
    window.removeEventListener('load', cap);
    if (timer !== null) window.clearTimeout(timer);
    for (const image of pending) {
      image.removeEventListener('load', settle);
      image.removeEventListener('error', settle);
    }
  }
  function fire() {
    if (done) return;
    done = true;
    cleanup();
    run();
  }
  if (doc.readyState === 'complete') cap();
  else window.addEventListener('load', cap, { once: true });
  if (pending.length === 0) {
    afterImagesPainted(images, fire);
    return fire;
  }
  for (const image of pending) {
    image.addEventListener('load', settle, { once: true });
    image.addEventListener('error', settle, { once: true });
  }
  return fire;
}

// ───────────── 첫 화면 사진 문(gate) ─────────────

let gateOpen = false;
let gateScheduled = false;
const gateListeners = new Set<() => void>();

/** 첫 화면의 우선순위 사진을 칠했는지(또는 기다릴 사진이 없었는지). */
export function priorityImagesSettled(): boolean {
  return gateOpen;
}

export function subscribePriorityImages(listener: () => void): () => void {
  gateListeners.add(listener);
  return () => gateListeners.delete(listener);
}

/**
 * 첫 화면이 DOM에 들어간 뒤(App의 useLayoutEffect) 한 번 불러요. 우선순위 사진(LCP 후보)을 다 칠하면 문을 열어요.
 * 그 전에는 화면 밖·덜 중요한 사진(lazy `Cover`)과 배경 사진이 요청을 시작하지 않아요 — 첫 화면 사진과 대역폭을 다투지 않게.
 * 늦어도 window load 뒤 2.5초에는 열어요.
 */
export function openPriorityGateWhenSettled(): void {
  if (gateOpen || gateScheduled) return;
  gateScheduled = true;
  afterPriorityImages(() => {
    gateOpen = true;
    gateListeners.forEach((listener) => listener());
  });
}

/** 테스트용 */
export function resetPriorityGate(open = false): void {
  gateOpen = open;
  gateScheduled = false;
}
