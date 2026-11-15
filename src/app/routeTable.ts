/**
 * 주소 → 화면 코드(기능 폴더) 규칙. 라우터(routes.tsx)와 첫 화면 미리 받기(boot.ts)가 같이 써요.
 * 이 파일은 아무것도 import하지 않아요(boot.ts가 앱 코드 없이 혼자 실행돼요).
 */
export type RouteFeature = 'home' | 'trips' | 'trip-editor' | 'plan' | 'calendar' | 'diary' | 'explore' | 'shared' | 'stats' | 'settings' | 'auth';

export const ROUTE_FEATURES: readonly RouteFeature[] = ['home', 'trips', 'trip-editor', 'plan', 'calendar', 'diary', 'explore', 'shared', 'stats', 'settings', 'auth'];

/** 주소에 맞는 기능 폴더 이름 (아래 <Routes>와 같은 규칙). 없는 주소면 null. */
export function featureForPath(pathname: string): RouteFeature | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return 'home';
  if (path === '/trips') return 'trips';
  if (path === '/trips/new' || /^\/trips\/[^/]+\/edit$/.test(path)) return 'trip-editor';
  if (path === '/plan') return 'plan';
  if (path === '/calendar') return 'calendar';
  if (path === '/diary') return 'diary';
  if (path === '/explore') return 'explore';
  if (/^\/shared\/[^/]+$/.test(path)) return 'shared';
  if (path === '/stats') return 'stats';
  if (path === '/settings') return 'settings';
  if (path === '/auth') return 'auth';
  return null;
}
