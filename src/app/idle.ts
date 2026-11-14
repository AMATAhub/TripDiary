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

/**
 * 첫 화면의 우선순위 사진(`img[fetchpriority="high"]`, LCP 후보)을 다 받고 화면에 칠한 뒤에 run. 그런 사진이 없으면
 * 첫 화면을 칠한 뒤에. 늦어도 window load 뒤 capMs에는 불러요. 첫 화면이 DOM에 들어간 뒤(effect 안)에 불러야 해요.
 * (사진 load 이벤트만 보고 바로 다른 일을 시작하면, 사진이 칠해지기 전에 서체·지도 요청이 끼어들어 LCP가 늦어졌어요.)
 * 돌려주는 함수를 부르면 아직 안 불렀을 때 지금 바로 불러요(정리할 때 할 일을 빠뜨리지 않게).
 */
export function afterPriorityImages(run: () => void, { capMs = 2500, doc = document }: { capMs?: number; doc?: Document } = {}): () => void {
  const pending = [...doc.querySelectorAll<HTMLImageElement>('img[fetchpriority="high"]')].filter((image) => !image.complete);
  let done = false;
  let timer: number | null = null;
  const cap = () => {
    timer = window.setTimeout(fire, capMs);
  };
  let left = pending.length;
  const settle = () => {
    left -= 1;
    if (left <= 0) afterNextPaint(fire);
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
    afterNextPaint(fire);
    return fire;
  }
  for (const image of pending) {
    image.addEventListener('load', settle, { once: true });
    image.addEventListener('error', settle, { once: true });
  }
  return fire;
}
