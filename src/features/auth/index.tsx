/**
 * /auth — 외부 계정(카카오·구글·Apple) 로그인 화면이자 첫 실행 로그인 화면(?welcome=1).
 * docs/design/login-external.md 3·4장. 이메일·비밀번호 로그인은 없어요(2026-11-30 소유자 결정).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { House, LogOut } from 'lucide-react';
import { availableProviders, consumeReturnPath, deferLogin, isAppleConfirmPending, signInWithProvider, signOut, useAuth } from '@/data/supabase/auth';
import { AUTH_CANCELLED_MESSAGE } from '@/data/supabase/authErrors';
import type { AuthProvider } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { Button, Card, Cover, LinkButton, Note, useToast } from '@/ui';
import { Logo } from '@/ui/Logo';
import { accountLine, signedInMessage } from './account';
import type { LoginToastState } from './HeaderAccount';
import { AUTH_COPY, legacyNotice, openingMessage } from './copy';
import { ProviderButton } from './ProviderButton';
import { ProviderMark } from './ProviderMark';
import styles from './auth.module.css';
import providerStyles from './provider.module.css';
import { AuthHead } from './Head';

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}
const onlineSnapshot = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

/** 연결 상태. 오프라인이면 제공자 버튼을 흐리게 두고, 연결되면 저절로 켜요. */
function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, onlineSnapshot, () => true);
}

/** 화면을 그린 뒤에도 앱 정보를 다시 보는 때(ms). 안드로이드 앱은 window.TripDiaryApp을 늦게(injectedJavaScript) 넣을 수 있어요. */
const PROVIDER_RECHECK_MS = [0, 250, 1000, 3000];

function subscribeProviders(listener: () => void): () => void {
  const timers = PROVIDER_RECHECK_MS.map((ms) => setTimeout(listener, ms));
  window.addEventListener('pageshow', listener);
  window.addEventListener('focus', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    for (const timer of timers) clearTimeout(timer);
    window.removeEventListener('pageshow', listener);
    window.removeEventListener('focus', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}
const providersSnapshot = () => availableProviders().join(',');

/**
 * 이 기기에서 보여 줄 로그인 방법. 처음 한 번만 정하지 않고 앱 정보가 늦게 들어와도 다시 맞춰요
 * (안드로이드 앱에서 Apple 버튼이 남지 않게). 어떤 경로로 로그인할지는 누를 때 다시 정해요(signInWithProvider).
 */
function useProviders(): AuthProvider[] {
  const key = useSyncExternalStore(subscribeProviders, providersSnapshot, providersSnapshot);
  return useMemo(() => (key ? (key.split(',') as AuthProvider[]) : []), [key]);
}

type Message = { tone: 'info' | 'warn' | 'error'; text: string };

export default function AuthPage() {
  const configured = isCloudConfigured();
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const search = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const welcome = search.get('welcome') === '1';
  const legacy = legacyNotice(search, hash);
  const providers = useProviders();
  // 제공자 화면(또는 앱의 인증 창)에서 돌아온 주소(/auth?code=…)로 열렸는지. 주소에서 code가 지워져도 처음 값을 기억해요.
  const [returning] = useState(() => search.has('code'));
  const [pending, setPending] = useState<AuthProvider | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const lock = useRef(false);
  const started = useRef(false);
  const left = useRef(false);
  const buttons = useRef<Partial<Record<AuthProvider, HTMLButtonElement | null>>>({});

  // 첫 실행 화면은 한 번 보여 준 순간 본 것으로 쳐요(소유자 결정 "한 번만").
  useEffect(() => {
    if (welcome && configured) deferLogin();
  }, [welcome, configured]);

  // 복귀 주소의 오류(제공자 화면에서 거부, 만료 등). 취소는 오류 색 없이 안내로 보여요. 예전 메일 링크면 아래 안내가 대신해요.
  useEffect(() => {
    if (!auth.linkError || legacy) return;
    setMessage({ tone: auth.linkError === AUTH_CANCELLED_MESSAGE ? 'info' : 'error', text: auth.linkError });
  }, [auth.linkError, legacy]);

  // 이 화면에서 로그인이 끝나면(복귀 주소 처리, 아이폰 앱의 Apple 로그인) 돌아갈 경로로 가고 토스트를 띄워요.
  // 이미 로그인한 채로 이 화면을 열었으면 "로그인했어요" 화면을 그대로 보여 줘요.
  const status = auth.status;
  const provider = auth.user?.provider ?? null;
  useEffect(() => {
    if (status !== 'signed-in' || left.current || !(returning || started.current)) return;
    left.current = true;
    // 토스트는 옮긴 화면이 띄워요(LoginToast). 여기서 띄우면 화면을 옮길 때 걷혀요.
    // 회원탈퇴 전 Apple 확인에서 돌아온 것이면 "로그인했어요"를 띄우지 않아요(탈퇴 창이 이어서 열려요).
    const state: LoginToastState | undefined = isAppleConfirmPending() ? undefined : { loginToast: signedInMessage(provider) };
    void navigate(consumeReturnPath() ?? '/', { replace: true, state });
  }, [status, provider, returning, navigate]);

  // 앱이 옮겨 준 복귀 주소(?code=…&from=app)는 처리가 끝나면 주소에서 표시와 쓴 code를 지워요(다시 불러와도 같은 처리를 하지 않게).
  const fromApp = search.has('from');
  useEffect(() => {
    if (!fromApp || status === 'loading' || left.current) return;
    const next = new URLSearchParams(location.search);
    next.delete('from');
    next.delete('code');
    const query = next.toString();
    void navigate({ pathname: location.pathname, search: query ? `?${query}` : '', hash: location.hash }, { replace: true });
  }, [fromApp, status, location.pathname, location.search, location.hash, navigate]);

  // 제공자 화면에서 뒤로 가기로 돌아오면(페이지 캐시) 버튼을 다시 켜요.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      lock.current = false;
      setPending(null);
      setMessage(null);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const onProvider = async (chosen: AuthProvider) => {
    if (!configured || lock.current) return;
    lock.current = true;
    started.current = true;
    // 앱이 꺼졌다가 홈(/)으로 다시 열려도 첫 실행 로그인 화면이 저장한 돌아갈 경로를 덮어쓰지 않게, 로그인을 시작하면 본 것으로 쳐요.
    deferLogin();
    setPending(chosen);
    setMessage({ tone: 'info', text: openingMessage(chosen) });
    const result = await signInWithProvider(chosen);
    // 제공자 화면으로 옮기는 중이면(또는 앱이 이 화면을 /auth?code= 로 옮길 때까지) 기다림 상태를 그대로 둬요.
    if (result.ok && result.redirecting) return;
    lock.current = false;
    setPending(null);
    if (result.ok) {
      setMessage(null);
      return;
    }
    setMessage({ tone: result.cancelled ? 'info' : 'error', text: result.error });
    if (result.cancelled) buttons.current[chosen]?.focus();
  };

  const onLater = () => {
    deferLogin();
    void navigate(consumeReturnPath() ?? '/', { replace: true });
  };

  const onSignOut = async () => {
    if (lock.current) return;
    lock.current = true;
    setSigningOut(true);
    const result = await signOut();
    lock.current = false;
    setSigningOut(false);
    if (result.ok) toast.show({ message: result.message });
    else toast.error(result.error);
  };

  const signedIn = status === 'signed-in';
  // 돌아온 주소를 처리하는 동안과, 로그인이 끝나 돌아갈 경로로 옮기기 직전까지 '마무리 중'이에요.
  const finishing = returning && (status === 'loading' || signedIn);
  const checking = status === 'loading';
  const busy = checking || pending !== null || finishing;
  const heading = signedIn && !finishing ? AUTH_COPY.signedIn : welcome && !legacy ? AUTH_COPY.welcome : AUTH_COPY.normal;

  // 상태 줄: 마무리 중 → (진행 중이 아니면) 오프라인 → 진행·취소·오류 문구
  const statusLine: Message | null = finishing ? { tone: 'info', text: AUTH_COPY.finishing } : !online && !pending ? { tone: 'warn', text: AUTH_COPY.offline } : message;

  return (
    <div className={styles.wrap}>
      <div className={styles.panel}>
        <div className={styles.photo}>
          <Cover src="asset:/bg/sea-1280.webp" seed="TripDiary 바다" className={styles.photoImg} eager />
          <div className={styles.photoScrim} aria-hidden="true" />
          <div className={styles.photoCaption}>
            <Logo className={styles.brand} onPhoto />
            <p className={styles.tagline}>계획은 가볍게, 추억은 오래.</p>
          </div>
        </div>

        <Card variant="strong" className={styles.formCard} labelledBy="auth-title">
          <div className={styles.head}>
            <h1 className={styles.title} id="auth-title">
              {configured ? heading.title : AUTH_COPY.normal.title}
            </h1>
            {configured ? <p className={styles.sub}>{heading.sub}</p> : null}
          </div>
          {configured && !signedIn ? <AuthHead /> : null}

          {!configured ? (
            <>
              <Note>
                <strong>이 버전은 이 기기에만 저장해요.</strong> 로그인 없이 모든 기능을 쓸 수 있어요. 다른 기기로 옮길 때는 설정의 기록 백업을 써요.
              </Note>
              <div className={styles.actions}>
                <LinkButton to="/" variant="primary" icon={House} block>
                  먼저 둘러보기
                </LinkButton>
              </div>
            </>
          ) : signedIn && !finishing ? (
            <div className={styles.account}>
              <p className={styles.accountLine}>
                {auth.user?.provider ? <ProviderMark provider={auth.user.provider} size={20} /> : null}
                <span>{accountLine(auth.user)}</span>
              </p>
              <div className={styles.actions}>
                <LinkButton to="/" variant="primary" icon={House} block>
                  홈으로
                </LinkButton>
                <LinkButton to="/settings?tab=security" variant="ghost" block>
                  계정·보안 설정
                </LinkButton>
                <Button variant="quiet" icon={LogOut} onClick={() => void onSignOut()} disabled={signingOut} block>
                  {signingOut ? '로그아웃하는 중…' : '로그아웃'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {legacy ? <Note tone="info">{legacy}</Note> : null}

              <div className={providerStyles.group} role="group" aria-label="로그인 방법" aria-busy={busy}>
                {providers.map((item) => (
                  <ProviderButton
                    key={item}
                    provider={item}
                    ref={(node) => {
                      buttons.current[item] = node;
                    }}
                    onClick={() => void onProvider(item)}
                    pending={pending === item}
                    disabled={checking || finishing || !online || (pending !== null && pending !== item)}
                  />
                ))}
              </div>

              {/* 안내·경고는 polite 영역이 읽고, 오류는 Note 자신(role=alert)이 읽어요. 오류를 polite 영역 안에 두면 두 번 읽혀요. */}
              <div className={styles.message} id="auth-message">
                <div aria-live="polite">{statusLine && statusLine.tone !== 'error' ? <Note tone={statusLine.tone}>{statusLine.text}</Note> : null}</div>
                {statusLine?.tone === 'error' ? <Note tone="error">{statusLine.text}</Note> : null}
              </div>

              <div className={styles.later}>
                <Button variant="quiet" block onClick={onLater}>
                  {AUTH_COPY.later}
                </Button>
                <p className={styles.help}>{AUTH_COPY.help}</p>
                {providers.includes('apple') ? <p className={styles.help}>{AUTH_COPY.appleRelay}</p> : null}
                <p className={styles.terms}>
                  로그인하면 <Link to="/terms">이용약관</Link>과 <Link to="/privacy">개인정보 처리방침</Link>에 동의하게 돼요.
                </p>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
