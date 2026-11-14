/**
 * 현재 시각 어댑터. 디버그 모드에서 가짜 현재 시각을 넣을 수 있어요.
 * 도메인 함수는 Date.now()를 직접 부르지 않고 여기서 받은 값을 인자로 받아요.
 */
const KEY = 'ttotteona:debug:now-offset';
const listeners = new Set<() => void>();

function readOffset(): number {
  try {
    const raw = sessionStorage.getItem(KEY);
    const value = raw ? Number(raw) : 0;
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

let offsetMs = typeof sessionStorage !== 'undefined' ? readOffset() : 0;

export function getNow(): Date {
  return new Date(Date.now() + offsetMs);
}

/** 가짜 현재 시각을 정해요. null이면 실제 시각으로 돌아가요. */
export function setFakeNow(target: Date | null): void {
  offsetMs = target ? target.getTime() - Date.now() : 0;
  try {
    if (offsetMs === 0) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, String(offsetMs));
  } catch {
    /* 세션 저장소를 못 써도 이번 화면에서는 동작해요 */
  }
  listeners.forEach((listener) => listener());
}

export function isFakeNow(): boolean {
  return offsetMs !== 0;
}

export function subscribeClock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
