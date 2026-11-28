/**
 * 로그인 상태 저장소 (SDK·인증 동작 없이 상태만).
 * 첫 화면 코드(상단 바 테마 버튼, ThemeSync)가 로그인 여부를 읽어도 인증 코드(./auth.ts)를 첫 번들에 끌어오지 않게 따로 뒀어요.
 * 값은 ./auth.ts의 initAuth()가 채워요. 클라우드가 설정되지 않은 빌드에서는 늘 'disabled'예요.
 */
import { useSyncExternalStore } from 'react';
import { isCloudConfigured } from './config';

export type AuthStatus = 'disabled' | 'loading' | 'signed-out' | 'signed-in';

export interface AuthUser {
  id: string;
  email: string | null;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  /** 비밀번호 재설정 메일 링크로 들어와서 새 비밀번호를 정해야 하는 상태 */
  recovery: boolean;
  /** 인증 링크(메일)를 처리하지 못했을 때의 안내 */
  linkError: string | null;
}

let state: AuthState = {
  status: isCloudConfigured() ? 'loading' : 'disabled',
  user: null,
  recovery: false,
  linkError: null,
};
const listeners = new Set<() => void>();

export function setAuthState(patch: Partial<AuthState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function getAuthState(): AuthState {
  return state;
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 지금 로그인해 있는지 (클라우드가 없는 빌드에서는 늘 false) */
export function isSignedInNow(): boolean {
  return state.status === 'signed-in';
}

const signedInSnapshot = () => state.status === 'signed-in';

/** 로그인 여부 훅. 상태를 불러오지는 않아요(앱 시작 때 startCloudSync가 initAuth를 불러요). */
export function useSignedIn(): boolean {
  return useSyncExternalStore(subscribeAuth, signedInSnapshot, () => false);
}
