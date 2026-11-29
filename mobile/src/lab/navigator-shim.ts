/**
 * exifr 묶음은 불러올 때 `navigator.userAgent.includes(...)`로 iPhone인지 확인해요.
 * React Native의 `navigator`에는 `userAgent`가 없어서 그대로 두면 앱이 켜지자마자 멈춰요.
 * 그래서 exifr보다 먼저 이 파일을 불러와 빈 문자열을 넣어 둬요.
 */
const nav = (globalThis as { navigator?: { userAgent?: unknown } }).navigator;

if (nav && typeof nav.userAgent !== 'string') {
  try {
    nav.userAgent = '';
  } catch {
    Object.defineProperty(nav, 'userAgent', { value: '', configurable: true });
  }
}

export {};
