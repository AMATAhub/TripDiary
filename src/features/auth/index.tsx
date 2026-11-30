import { useEffect, useRef, useState } from 'react';
import { ArrowRight, House, LogOut, Mail } from 'lucide-react';
import { signInWithProvider, signOut, useAuth } from '@/data/supabase/auth';
import { isCloudConfigured } from '@/data/supabase/config';
import { Button, Card, Cover, LinkButton, Note, useToast } from '@/ui';
import { Logo } from '@/ui/Logo';
import styles from './auth.module.css';

// 이메일·비밀번호 로그인을 없앴어요(2026-11-30). 이 화면은 로그인 개편 UI 단계에서 카카오·구글·Apple 화면으로 다시 만들어요.
const HEADING = { title: '다시 만나 반가워요', sub: '로그인하면 다른 기기와 기록을 이어 쓸 수 있어요.' };

/** 구글 로그인 버튼의 "G" 표시 (구글 안내의 네 가지 색) */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function AuthPage() {
  const configured = isCloudConfigured();
  const auth = useAuth();
  const toast = useToast();
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (auth.linkError) setMessage({ tone: 'error', text: auth.linkError });
  }, [auth.linkError]);

  // 구글 화면으로 넘어가면 이 페이지를 떠나요. 실패했을 때만 여기서 알려 줘요.
  const onGoogle = async () => {
    if (!configured || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage(null);
    const result = await signInWithProvider('google');
    if (!result.ok || !result.redirecting) {
      lock.current = false;
      setBusy(false);
    }
    if (!result.ok) setMessage({ tone: result.cancelled ? 'info' : 'error', text: result.error });
  };

  const onSignOut = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const result = await signOut();
    lock.current = false;
    setBusy(false);
    if (result.ok) toast.show({ message: result.message });
    else toast.error(result.error);
  };

  const heading = HEADING;
  const signedIn = auth.status === 'signed-in';
  const formDisabled = !configured || busy || auth.status === 'loading';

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
              {signedIn ? '로그인했어요' : heading.title}
            </h1>
            {configured ? <p className={styles.sub}>{signedIn ? '이 기기와 클라우드에 기록을 함께 둘 수 있어요.' : heading.sub}</p> : null}
          </div>

          {!configured ? (
            <Note>
              <strong>이 버전은 이 기기에만 저장해요.</strong> 로그인 없이 모든 기능을 쓸 수 있어요. 다른 기기로 옮길 때는 설정의 기록 백업을 써요.
            </Note>
          ) : null}

          {signedIn ? (
            <div className={styles.account}>
              <p className={styles.accountEmail}>
                <Mail size={14} strokeWidth={1.5} aria-hidden="true" /> {auth.user?.email ?? '이메일 없음'}
              </p>
              <div className={styles.actions}>
                <LinkButton to="/" variant="primary" icon={House} block>
                  홈으로
                </LinkButton>
                <LinkButton to="/settings?tab=security" variant="ghost" block>
                  계정·보안 설정
                </LinkButton>
                <Button variant="quiet" icon={LogOut} onClick={onSignOut} disabled={busy} block>
                  {busy ? '로그아웃하는 중…' : '로그아웃'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {configured ? (
                <div className={styles.social}>
                  <Button variant="ghost" block onClick={onGoogle} disabled={formDisabled}>
                    <GoogleMark />
                    Google로 계속하기
                  </Button>
                </div>
              ) : null}

              <div className={styles.message} id="auth-message" aria-live="polite">
                {message ? <Note tone={message.tone === 'error' ? 'error' : 'info'}>{message.text}</Note> : null}
              </div>

              <div className={styles.actions}>
                {configured ? (
                  <LinkButton to="/" variant="quiet" icon={ArrowRight}>
                    먼저 둘러보기
                  </LinkButton>
                ) : (
                  <LinkButton to="/" variant="primary" icon={House} block>
                    먼저 둘러보기
                  </LinkButton>
                )}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
