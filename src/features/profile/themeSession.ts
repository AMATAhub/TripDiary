/**
 * 방문 한 번(탭 하나) 동안의 화면 테마 선택. 의존하는 코드가 없는 작은 모듈이라 boot.ts(앱 코드보다 먼저 도는 스크립트)도 써요.
 * 로그인하지 않은 방문자는 방문(새 탭·새 창)마다 '기기 설정 따르기'로 시작하고, 고른 값은 sessionStorage에만 남아요.
 * 저장소(preferences.theme)에는 쓰지 않아요 — 로그인 사용자용 자리는 ./theme.ts의 persistThemeChoice가 맡아요.
 */
export type SessionTheme = 'system' | 'light' | 'dark';

export const SESSION_THEME_KEY = 'ttotteona:theme';

function isSessionTheme(value: unknown): value is SessionTheme {
  return value === 'system' || value === 'light' || value === 'dark';
}

function readStored(): SessionTheme {
  try {
    const value = sessionStorage.getItem(SESSION_THEME_KEY);
    return isSessionTheme(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

let current: SessionTheme = readStored();
const listeners = new Set<() => void>();

export function getSessionTheme(): SessionTheme {
  return current;
}

export function setSessionTheme(theme: SessionTheme): void {
  current = theme;
  try {
    if (theme === 'system') sessionStorage.removeItem(SESSION_THEME_KEY);
    else sessionStorage.setItem(SESSION_THEME_KEY, theme);
  } catch {
    /* 저장하지 못해도 이번 화면에서는 바뀐 채로 둬요 */
  }
  listeners.forEach((listener) => listener());
}

export function subscribeSessionTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function darkQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
}

/** 기기가 지금 다크로 보이는지 */
export function systemPrefersDark(): boolean {
  return darkQuery()?.matches ?? false;
}

/** 기기의 라이트/다크가 바뀔 때 알려 줘요 */
export function subscribeSystemDark(listener: () => void): () => void {
  const media = darkQuery();
  media?.addEventListener('change', listener);
  return () => media?.removeEventListener('change', listener);
}

/** <html data-theme>와 주소창 색(theme-color)에 테마를 반영해요 */
export function applyTheme(theme: SessionTheme): 'light' | 'dark' {
  const dark = theme === 'dark' || (theme === 'system' && systemPrefersDark());
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#14262f' : '#cfe6f5');
  return dark ? 'dark' : 'light';
}
