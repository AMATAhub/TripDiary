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
  const start = () => {
    observer?.disconnect();
    observer = null;
    cancelSettled = whenPageSettled(run);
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
