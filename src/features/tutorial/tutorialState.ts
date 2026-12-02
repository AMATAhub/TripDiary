/**
 * 앱 사용법 튜토리얼의 상태 (SDK 없이, 이 기기의 localStorage만).
 * - 본 적 있는지: 'ttotteona:tutorial-done'. 이 기기에서 한 번만 보여 줘요(첫 실행 로그인 화면의 "한 번만"과 같은 방식).
 * - 다시 보기 요청: 설정 › 도움말의 버튼이 부르면 셸의 TutorialGate가 다시 열어요.
 * 셸이 첫 화면에서 불러요. 무거운 코드를 import하지 않아요.
 */
import type { AuthStatus } from '@/data/supabase/authState';

export const TUTORIAL_DONE_KEY = 'ttotteona:tutorial-done';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 이 기기에서 튜토리얼을 본 적 있는지. 저장소를 못 읽으면 본 것으로 쳐서 매번 뜨지 않게 해요. */
export function isTutorialDone(): boolean {
  try {
    const store = storage();
    if (!store) return true;
    return store.getItem(TUTORIAL_DONE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markTutorialDone(): void {
  try {
    storage()?.setItem(TUTORIAL_DONE_KEY, '1');
  } catch {
    /* 못 남기면 다음 첫 방문에 한 번 더 보여요 */
  }
}

/**
 * 튜토리얼을 지금 보여 줄지.
 * - 홈(/)에서만, 아직 안 봤을 때만.
 * - 클라우드 빌드는 첫 실행 로그인 화면(/auth?welcome=1)을 지난 뒤예요: 로그인했거나, 로그아웃 상태라도 그 화면을 이미 본 기기.
 *   deferredAtRender는 렌더 때 읽은 값이어야 해요. 같은 effect 차례에 FirstRunGate가 "본 것"으로 남기고 /auth로 보내기 때문이에요.
 * - 로그인 상태를 확인하는 중(loading)이면 기다려요.
 */
export function shouldShowTutorial(input: { cloud: boolean; status: AuthStatus; deferredAtRender: boolean; done: boolean; pathname: string }): boolean {
  if (input.done || input.pathname !== '/') return false;
  if (!input.cloud) return true;
  if (input.status === 'signed-in') return true;
  if (input.status === 'signed-out') return input.deferredAtRender;
  return false;
}

const listeners = new Set<() => void>();

/** 설정 › 도움말의 "앱 사용법 다시 보기" */
export function requestTutorial(): void {
  for (const listener of listeners) listener();
}

export function onTutorialRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
