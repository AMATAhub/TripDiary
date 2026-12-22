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
  /**
   * 이 계정에 연결된 로그인 방법 모두 (예: 구글로 만들고 Apple을 연결한 계정은 ['google', 'apple']).
   * 회원탈퇴 때 Apple 연결도 끊을지 정하는 데 써요. 추가만 한 선택 칸이라 없으면 provider만 봐요(2026-12-02).
   */
  providers?: AccountProvider[];
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  /**
   * 로그인은 이 기기에 남아 있는데 접속 표를 아직 새로 받지 못했어요(인터넷 없이 연 경우 등). 추가만 한 선택 칸이에요.
   * 이때 서버에 물으면 로그인 없는 요청으로 나가서 "내 것" 목록이 조용히 비어 와요 → 표를 받을 때까지 계정 자료는 묻지도 맞추지도 않아요.
   */
  kept?: boolean;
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
  identities?: readonly SessionIdentityLike[] | null;
}

/** Supabase user.identities 한 줄 (로그인 방법 하나). 같은 이메일로 여러 방법을 쓰면 한 계정에 여러 줄이 생겨요 */
export interface SessionIdentityLike {
  provider?: unknown;
  last_sign_in_at?: unknown;
  identity_data?: { email?: unknown } | null;
}

const ACCOUNT_PROVIDERS: readonly AccountProvider[] = ['kakao', 'google', 'apple', 'email'];

function asAccountProvider(value: unknown): AccountProvider | null {
  return typeof value === 'string' && (ACCOUNT_PROVIDERS as readonly string[]).includes(value) ? (value as AccountProvider) : null;
}

/** 로그인 방법: app_metadata.provider(처음 가입한 방법) → identities의 첫 번째 아는 제공자 순으로 봐요. */
/**
 * 지금 로그인한 방법. Supabase는 확인된 같은 이메일의 로그인 방법을 한 계정으로 합쳐서(예: 구글로 만든 계정에 Apple 연결),
 * app_metadata.provider는 "처음 만든 방법"이에요. 그래서 로그인 방법마다 있는 last_sign_in_at이 가장 늦은 것을 먼저 써요.
 * 시각이 없으면(예전 세션·테스트) app_metadata.provider → 아는 첫 방법 순이에요.
 */
export function accountProvider(user: SessionUserLike | null | undefined): AccountProvider | null {
  return latestIdentity(user)?.provider ?? fallbackProvider(user);
}

function fallbackProvider(user: SessionUserLike | null | undefined): AccountProvider | null {
  if (!user) return null;
  const fromMeta = asAccountProvider(user.app_metadata?.provider);
  if (fromMeta) return fromMeta;
  for (const identity of user.identities ?? []) {
    const found = asAccountProvider(identity?.provider);
    if (found) return found;
  }
  return null;
}

function signInTime(value: unknown): number {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NaN;
}

/** 가장 최근에 로그인한 아는 방법(시각이 있는 것만). 없으면 null */
function latestIdentity(user: SessionUserLike | null | undefined): { provider: AccountProvider; email: string | null } | null {
  let best: { provider: AccountProvider; email: string | null; at: number } | null = null;
  for (const identity of user?.identities ?? []) {
    const provider = asAccountProvider(identity?.provider);
    const at = signInTime(identity?.last_sign_in_at);
    if (!provider || Number.isNaN(at)) continue;
    if (!best || at > best.at) {
      const raw = identity?.identity_data?.email;
      best = { provider, email: typeof raw === 'string' && raw.trim() ? raw.trim() : null, at };
    }
  }
  return best ? { provider: best.provider, email: best.email } : null;
}

/** 연결된 아는 로그인 방법 (identities → app_metadata.providers 순, 겹치면 한 번) */
function linkedProviders(user: SessionUserLike): AccountProvider[] {
  const found: AccountProvider[] = [];
  const add = (value: unknown) => {
    const provider = asAccountProvider(value);
    if (provider && !found.includes(provider)) found.push(provider);
  };
  for (const identity of user.identities ?? []) add(identity?.provider);
  const fromMeta = user.app_metadata?.providers;
  if (Array.isArray(fromMeta)) fromMeta.forEach(add);
  return found;
}

/** 이 계정에 Apple 로그인이 연결돼 있는지 (회원탈퇴 때 Apple 연결도 끊어요) */
export function hasAppleLogin(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return user.provider === 'apple' || (user.providers ?? []).includes('apple');
}

/** 세션 사용자 → 화면에 쓰는 사용자. 이메일은 비어 있으면 null이에요. */
export function toAuthUser(user: SessionUserLike | null | undefined): AuthUser | null {
  if (!user || typeof user.id !== 'string' || !user.id) return null;
  const latest = latestIdentity(user);
  // 계정 줄에는 지금 로그인한 방법의 이메일을 보여요(Apple '이메일 가리기'면 전달용 주소). 없으면 계정 이메일
  const accountEmail = typeof user.email === 'string' && user.email.trim() ? user.email.trim() : null;
  const result: AuthUser = { id: user.id, email: latest?.email ?? accountEmail, provider: latest?.provider ?? fallbackProvider(user) };
  const providers = linkedProviders(user);
  if (providers.length > 0) result.providers = providers;
  return result;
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
