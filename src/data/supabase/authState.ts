/**
 * 로그인 상태 저장소 (SDK·인증 동작 없이 상태만).
 * 첫 화면 코드(상단 바 테마 버튼, ThemeSync)가 로그인 여부를 읽어도 인증 코드(./auth.ts)를 첫 번들에 끌어오지 않게 따로 뒀어요.
 * 값은 ./auth.ts의 initAuth()가 채워요. 클라우드가 설정되지 않은 빌드에서는 늘 'disabled'예요.
 */
import { useSyncExternalStore } from 'react';
import { isCloudConfigured } from './config';

export type AuthStatus = 'disabled' | 'loading' | 'signed-out' | 'signed-in';

/** 로그인 방법 (외부 계정만, 2026-11-30 소유자 결정). 버튼 순서도 이 순서예요. */
export type AuthProvider = 'kakao' | 'google' | 'apple';
export const AUTH_PROVIDERS: readonly AuthProvider[] = ['kakao', 'google', 'apple'];
export const PROVIDER_LABELS: Readonly<Record<AuthProvider, string>> = { kakao: '카카오', google: '구글', apple: 'Apple' };

/** 계정이 처음 만들어진 방법. 'email'은 예전 이메일·비밀번호 가입자예요. */
export type AccountProvider = AuthProvider | 'email';

export interface AuthUser {
  id: string;
  /** 제공자가 이메일을 주지 않았으면 null (설정의 계정 줄은 '이메일 없음' 대신 제공자만 보여 줘요) */
  email: string | null;
  /** 로그인한 방법. 모르는 제공자면 null. (추가만 한 칸이라 선택이에요) */
  provider?: AccountProvider | null;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  /** @deprecated 비밀번호 재설정을 없앴어요(2026-11-30). 늘 false예요. 옛 화면 코드가 읽어도 깨지지 않게 남겨 뒀어요. */
  recovery: boolean;
  /** 로그인 복귀 주소(/auth?code= 또는 ?error=)를 처리하지 못했을 때의 안내 */
  linkError: string | null;
}

/** Supabase 세션 사용자 중 여기서 읽는 부분만 (SDK 타입을 첫 번들에 끌어오지 않게 따로 적었어요) */
export interface SessionUserLike {
  id: string;
  email?: string | null;
  app_metadata?: { provider?: unknown; providers?: unknown } | null;
  identities?: readonly { provider?: unknown }[] | null;
}

const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ['kakao', 'google', 'apple', 'email'];

function asAccountProvider(value: unknown): AccountProvider | null {
  return typeof value === 'string' && (ACCOUNT_PROVIDERS as readonly string[]).includes(value) ? (value as AccountProvider) : null;
}

/** 로그인 방법: app_metadata.provider(처음 가입한 방법) → identities의 첫 번째 아는 제공자 순으로 봐요. */
export function accountProvider(user: SessionUserLike | null | undefined): AccountProvider | null {
  if (!user) return null;
  const fromMeta = asAccountProvider(user.app_metadata?.provider);
  if (fromMeta) return fromMeta;
  for (const identity of user.identities ?? []) {
    const found = asAccountProvider(identity?.provider);
    if (found) return found;
  }
  return null;
}

/** 세션 사용자 → 화면에 쓰는 사용자. 이메일은 비어 있으면 null이에요. */
export function toAuthUser(user: SessionUserLike | null | undefined): AuthUser | null {
  if (!user || typeof user.id !== 'string' || !user.id) return null;
  const email = typeof user.email === 'string' && user.email.trim() ? user.email.trim() : null;
  return { id: user.id, email, provider: accountProvider(user) };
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
