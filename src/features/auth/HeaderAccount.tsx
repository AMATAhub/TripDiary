/**
 * 헤더의 계정 자리와 첫 실행 로그인 화면 안내 (docs/design/login-external.md 2장, 3-3).
 * 셸(src/app/Shell.tsx)이 첫 화면에서 불러요. 그래서 로그인 상태 저장소(authState)와 SDK 없는 도우미(loginFlow)만 읽어요.
 * 인증 코드(@/data/supabase/auth)나 Supabase SDK를 import하지 않아요 — 첫 번들이 무거워져요(authState.ts 머리 주석).
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { LogIn, LogOut, UserRound } from 'lucide-react';
import { usePreferences } from '@/data/hooks';
import { type AuthState, getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { deferLogin, isLoginDeferred, saveReturnPath, shouldOfferLogin } from '@/data/supabase/loginFlow';
import { Icon, IconLink, cx, useToast } from '@/ui';
import { accountAriaLabel, accountDisplayName, viaProvider } from './account';
import { ProviderMark } from './ProviderMark';
import styles from './HeaderAccount.module.css';

/** 로그인 상태 (불러오기는 하지 않아요. 앱 시작 때 동기화 코드가 initAuth를 불러요) */
function useAuthState(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
}

const NARROW = '(max-width: 767px)';
function subscribeNarrow(listener: () => void): () => void {
  const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null;
  media?.addEventListener('change', listener);
  return () => media?.removeEventListener('change', listener);
}
const narrowSnapshot = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW).matches : false);

/** 휴대폰 폭인지 (프로필 아이콘의 이름표가 달라져요) */
function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, narrowSnapshot, () => false);
}

/** 로그인 화면 자신에서는 헤더 자리를 숨겨요(같은 화면으로 가는 버튼이 되지 않게). */
function isAuthPath(pathname: string): boolean {
  return pathname === '/auth' || pathname.startsWith('/auth/');
}

/**
 * 로고 바로 오른쪽 계정 자리 (768px 이상에서만 보여요. 휴대폰은 ProfileEntry가 맡아요).
 * - 클라우드 없는 빌드·상태 확인 중·/auth: 아무것도 그리지 않아요
 * - 로그인 전: "로그인" (1023px 이하는 40px 원 아이콘) → /auth, 지금 주소를 돌아갈 경로로 저장
 * - 로그인 뒤: 연두 알약(제공자 표시 + 이름) → 설정 › 계정·보안
 */
export function HeaderAccount() {
  const auth = useAuthState();
  const location = useLocation();
  const profileName = usePreferences().name;
  if (auth.status !== 'signed-in' && auth.status !== 'signed-out') return null;
  if (isAuthPath(location.pathname)) return null;

  if (auth.status === 'signed-out') {
    return (
      <Link
        to="/auth"
        className={cx(styles.entry, styles.login)}
        aria-label="로그인"
        title="로그인"
        onClick={() => saveReturnPath(`${location.pathname}${location.search}${location.hash}`)}
      >
        <Icon icon={LogIn} size={16} />
        <span className={styles.label}>로그인</span>
      </Link>
    );
  }

  const name = accountDisplayName(profileName);
  const provider = auth.user?.provider ?? null;
  return (
    <span className={styles.group}>
      <Link to="/settings?tab=security" className={cx(styles.entry, styles.account)} aria-label={accountAriaLabel(name, provider)} title={name}>
        {provider ? (
          <ProviderMark provider={provider} size={24} />
        ) : (
          <span className={styles.noMark} aria-hidden="true">
            <Icon icon={UserRound} size={14} />
          </span>
        )}
        <span className={cx(styles.label, styles.name)}>{name}</span>
      </Link>
      <LogoutButton />
    </span>
  );
}

/**
 * 로그아웃 동작. 로그아웃 코드(@/data/supabase/auth, SDK 포함)는 누를 때만 불러와요 — 첫 번들을 가볍게 두려고요.
 * 로그아웃해도 이 기기의 기록은 그대로 남아요(설정 › 계정·보안의 로그아웃과 같은 함수).
 */
export function useLogout(): { busy: boolean; logout: () => void } {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const logout = () => {
    if (busy) return;
    setBusy(true);
    void import('@/data/supabase/auth')
      .then(({ signOut }) => signOut())
      .then((result) => {
        if (result.ok) toast.show({ message: result.message });
        else toast.error(result.error);
      })
      .catch(() => toast.error('로그아웃하지 못했어요. 잠시 뒤 다시 시도해 주세요.'))
      .finally(() => setBusy(false));
  };
  return { busy, logout };
}

/** 로그인 뒤 계정 알약 옆 "로그아웃" (1023px 이하는 40px 원 아이콘, 휴대폰은 프로필 계정 카드가 맡아요) */
function LogoutButton() {
  const { busy, logout } = useLogout();
  return (
    <button type="button" className={cx(styles.entry, styles.logout)} aria-label="로그아웃" title="로그아웃" aria-busy={busy || undefined} onClick={logout}>
      <Icon icon={LogOut} size={16} />
      <span className={styles.label}>{busy ? '로그아웃 중…' : '로그아웃'}</span>
    </button>
  );
}


/**
 * 오른쪽 "프로필" 아이콘. 휴대폰(767px 이하)에서는 이 아이콘이 계정 입구라서, 로그인 뒤 제공자 작은 표시를 붙이고
 * 이름표를 "프로필, 카카오로 로그인됨"으로 바꿔요. 768px 이상에서는 그대로 "프로필"이에요(계정은 로고 옆 자리가 말해요).
 */
export function ProfileEntry() {
  const auth = useAuthState();
  const narrow = useNarrow();
  const provider = auth.status === 'signed-in' ? (auth.user?.provider ?? null) : null;
  const label = provider && narrow ? `프로필, ${viaProvider(provider)} 로그인됨` : '프로필';
  return (
    <span className={styles.profile}>
      <IconLink to="/profile" icon={UserRound} label={label} />
      {provider ? <ProviderMark provider={provider} size={14} ring className={styles.profileBadge} /> : null}
    </span>
  );
}

/**
 * 첫 실행 로그인 화면: 클라우드 빌드에서 로그아웃 상태로 홈(/)에 들어오면 한 번만 /auth?welcome=1 로 바꿔 보내요(replace).
 * 보여 주는 순간 본 것으로 쳐요(소유자 결정 "한 번만", 기존 미로그인 사용자도 한 번). 공유·초대·법률 화면 등 다른 경로로 들어오면 보내지 않아요.
 * 이 기기에서 로그인한 적이 있으면 첫 실행 화면을 이미 지난 것으로 쳐서, 나중에 로그아웃해도 다시 띄우지 않아요.
 */
export function FirstRunGate() {
  const status = useAuthState().status;
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (!isCloudConfigured()) return;
    if (status === 'signed-in') {
      if (!isLoginDeferred()) deferLogin();
      return;
    }
    if (!shouldOfferLogin({ status, deferred: isLoginDeferred(), pathname })) return;
    deferLogin();
    saveReturnPath(`${pathname}${search}${hash}`);
    void navigate('/auth?welcome=1', { replace: true });
  }, [status, pathname, search, hash, navigate]);
  return null;
}

/** 로그인을 마친 /auth 화면이 다음 화면에 넘기는 토스트 문구 (history state). */
export interface LoginToastState {
  loginToast: string;
}

function readLoginToast(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null;
  const value = (state as { loginToast?: unknown }).loginToast;
  return typeof value === 'string' && value ? value.slice(0, 200) : null;
}

/**
 * 로그인 성공 토스트. 토스트는 화면(경로)을 옮기면 걷히니, /auth가 옮기기 전에 띄우지 않고
 * 옮긴 화면이 그려진 뒤 여기서 띄워요. 다시 불러와도 또 뜨지 않게 주소의 state를 비워요.
 */
export function LoginToast() {
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation();
  const message = readLoginToast(state);
  useEffect(() => {
    if (!message) return;
    toast.show({ message, key: 'login-done' });
    void navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [message, pathname, search, hash, toast, navigate]);
  return null;
}
