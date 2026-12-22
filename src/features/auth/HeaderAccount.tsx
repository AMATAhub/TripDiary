/**
 * 헤더 오른쪽 프로필 아이콘의 계정 메뉴와 첫 실행 로그인 화면 안내 (docs/design/login-external.md 2장, 3-3).
 * 셸(src/app/Shell.tsx)이 첫 화면에서 불러요. 그래서 로그인 상태 저장소(authState)와 SDK 없는 도우미(loginFlow)만 읽어요.
 * 인증 코드(@/data/supabase/auth)나 Supabase SDK를 import하지 않아요 — 첫 번들이 무거워져요(authState.ts 머리 주석).
 */
import { type KeyboardEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Bell, LogIn, LogOut, UserPlus, UserRound } from 'lucide-react';
import { usePreferences } from '@/data/hooks';
import { type AuthState, getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { deferLogin, isLoginDeferred, saveReturnPath, shouldOfferLogin } from '@/data/supabase/loginFlow';
import { badgeText, bellLabel } from '@/features/notifications/model';
import { useFlag } from '@/parts';
import { Icon, IconButton, cx, useToast } from '@/ui';
import { accountDisplayName, viaProvider } from './account';
import { useGuestName } from './guestName';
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

/** 휴대폰 폭인지 (메뉴를 화면 오른쪽에 맞춰 띄워요) */
function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, narrowSnapshot, () => false);
}

/** 로그인 화면 자신에서는 로그인 메뉴를 숨겨요(같은 화면으로 가는 버튼이 되지 않게). */
function isAuthPath(pathname: string): boolean {
  return pathname === '/auth' || pathname.startsWith('/auth/');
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

const ITEM = '[role="menuitem"]';

/** 프로필 버튼의 접근 이름: 로그인 상태 + 안 읽은 알림 수 */
function entryLabel(auth: AuthState, unread: number): string {
  const provider = auth.status === 'signed-in' ? (auth.user?.provider ?? null) : null;
  const signedIn = provider ? `계정 메뉴, ${viaProvider(provider)} 로그인됨` : '계정 메뉴, 로그인됨';
  const base = auth.status === 'signed-in' ? signedIn : auth.status === 'signed-out' ? '계정 메뉴, 로그인 전' : '계정 메뉴';
  return unread > 0 ? `${base}, 안 읽은 알림 ${unread}개` : base;
}

/**
 * 오른쪽 "프로필" 아이콘 = 계정 메뉴 (모든 폭에서 같아요. 예전 로고 옆 "내 계정"·"로그아웃" 자리를 여기로 옮겼어요).
 * 메뉴 맨 위는 언제나 "알림"(→ /notifications)이에요. 따로 있던 종 버튼을 여기로 옮겨서(소유자 결정 2026-12-10),
 * 안 읽은 알림이 있으면 프로필 아이콘에 배지 하나를 달고 "알림" 줄에 개수를 보여요. 수는 셸이 세어 넘겨요(unread).
 * - 클라우드 없는 빌드·상태 확인 중: 머리 없이 알림 · 프로필
 * - 로그인 전: 메뉴 머리 = 게스트 이름("게스트-4821", 프로필 이름을 정했으면 그 이름) · 알림 · 로그인(플래그 account.guestLogin, 끄면 프로필) · 회원가입
 *   (→ /auth, 지금 주소를 돌아갈 경로로 저장. 로그인 화면 자신에서는 같은 화면으로 가는 줄이 되지 않게 빼요)
 * - 로그인 뒤: 아이콘에 제공자 작은 표시, 메뉴 = 계정 이름(제공자) · 알림 · 프로필 · 로그아웃 (계정·보안은 설정에서)
 * 키보드: Enter·Space·↓로 열고, ↑↓·Home·End로 옮기고, Esc로 닫아요. 바깥을 누르거나 Tab이면 닫혀요.
 */
export function ProfileEntry({ unread = 0 }: { unread?: number }) {
  const auth = useAuthState();
  const location = useLocation();
  const profileName = usePreferences().name;
  const guestName = useGuestName();
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const menuId = useId();
  const { busy, logout } = useLogout();
  // 게스트("나중에 로그인하기")일 때 메뉴의 "프로필" 자리를 "로그인"으로(플래그 account.guestLogin)
  const guestLogin = useFlag('account.guestLogin');

  useEffect(() => {
    if (!open) return undefined;
    wrapRef.current?.querySelector<HTMLElement>(ITEM)?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  // 화면을 옮기면 닫아요
  useEffect(() => setOpen(false), [location.pathname]);

  const signedIn = auth.status === 'signed-in';
  const signedOut = auth.status === 'signed-out';
  const provider = signedIn ? (auth.user?.provider ?? null) : null;

  // 로그인 전에는 프로필 이름 → 게스트 이름, 로그인 뒤에는 프로필 이름 → "내 계정"
  const name = (!signedIn && !profileName.trim() && guestName) || accountDisplayName(profileName);
  const label = entryLabel(auth, unread);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) wrapRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus();
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(wrapRef.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
    const index = list.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') setOpen(false);
  };

  return (
    <span className={styles.profile} ref={wrapRef}>
      <IconButton
        icon={UserRound}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      />
      {provider ? <ProviderMark provider={provider} size={14} ring className={styles.profileBadge} /> : null}
      {unread > 0 ? (
        <span className={styles.unreadBadge} aria-hidden="true" data-testid="bell-badge">
          {badgeText(unread)}
        </span>
      ) : null}
      {open ? (
        <div className={cx(styles.menu, narrow && styles.menuNarrow)} role="menu" id={menuId} aria-label="계정" onKeyDown={onMenuKey}>
          {signedIn || signedOut ? (
            <div className={styles.menuHead}>
              {provider ? (
                <ProviderMark provider={provider} size={24} />
              ) : (
                <span className={styles.noMark} aria-hidden="true">
                  <Icon icon={UserRound} size={14} />
                </span>
              )}
              <span className={styles.menuWho}>
                <span className={styles.menuName}>{name}</span>
                <span className={styles.menuVia}>{signedIn ? (provider ? `${viaProvider(provider)} 로그인됨` : '로그인됨') : '로그인 전'}</span>
              </span>
            </div>
          ) : null}
          {/* 맨 위는 알림. 로그인 뒤 메뉴는 알림·프로필·로그아웃(계정·보안은 설정에서), 로그인 전에는 알림·프로필·회원가입 */}
          <Link role="menuitem" tabIndex={-1} to="/notifications" className={styles.menuItem} aria-label={bellLabel(unread)} onClick={() => setOpen(false)}>
            <Icon icon={Bell} size={16} />
            알림
            {unread > 0 ? (
              <span className={styles.menuCount} aria-hidden="true">
                {badgeText(unread)}
              </span>
            ) : null}
          </Link>
          {guestLogin && signedOut && !isAuthPath(location.pathname) ? (
            <Link
              role="menuitem"
              tabIndex={-1}
              to="/auth"
              className={styles.menuItem}
              onClick={() => {
                saveReturnPath(`${location.pathname}${location.search}${location.hash}`);
                setOpen(false);
              }}
            >
              <Icon icon={LogIn} size={16} />
              로그인
            </Link>
          ) : (
            <Link role="menuitem" tabIndex={-1} to="/profile" className={styles.menuItem} onClick={() => setOpen(false)}>
              <Icon icon={UserRound} size={16} />
              프로필
            </Link>
          )}
          {signedOut && !isAuthPath(location.pathname) ? (
            <Link
              role="menuitem"
              tabIndex={-1}
              to="/auth"
              className={styles.menuItem}
              onClick={() => {
                saveReturnPath(`${location.pathname}${location.search}${location.hash}`);
                setOpen(false);
              }}
            >
              <Icon icon={UserPlus} size={16} />
              회원가입
            </Link>
          ) : null}
          {signedIn ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              aria-busy={busy || undefined}
              onClick={() => {
                logout();
                close(true);
              }}
            >
              <Icon icon={LogOut} size={16} />
              {busy ? '로그아웃 중…' : '로그아웃'}
            </button>
          ) : null}
        </div>
      ) : null}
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
