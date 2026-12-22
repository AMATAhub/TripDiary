import { lazy } from 'react';

/**
 * 첫 화면 코드를 늘리지 않게 따로 받아요. 첫 화면을 그린 뒤 바로 받아 두니 연결이 끊긴 뒤에도 안내가 떠요.
 * 못 받으면 없는 것처럼 지나가요(앱은 그대로 써요).
 */
const load = () => import('./OfflineHost');
const nothing = { default: () => null };

export const OfflineHost = lazy(() => load().then((module) => ({ default: module.OfflineHost }), () => nothing));
export const OfflineNote = lazy(() => load().then((module) => ({ default: module.OfflineNote }), () => nothing));
