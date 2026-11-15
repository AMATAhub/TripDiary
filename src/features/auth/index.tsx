import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, House, KeyRound, LogIn, LogOut, Mail, UserPlus } from 'lucide-react';
import {
  type AuthResult,
  requestPasswordReset,
  signIn,
  signOut,
  signUp,
  updatePassword,
  useAuth,
  validateEmail,
  validatePassword,
} from '@/data/supabase/auth';
import { isCloudConfigured } from '@/data/supabase/config';
import { Button, Card, Cover, LinkButton, Note, PillTabs, type TabItem, TextField, isImeComposing, useToast } from '@/ui';
import styles from './auth.module.css';

type Mode = 'login' | 'signup' | 'reset' | 'update';
type TabMode = Exclude<Mode, 'update'>;

const TABS: readonly TabItem<TabMode>[] = [
  { value: 'login', label: '로그인', icon: LogIn },
  { value: 'signup', label: '회원가입', icon: UserPlus },
  { value: 'reset', label: '비밀번호 재설정', icon: KeyRound },
];

const TITLES: Record<Mode, { title: string; sub: string }> = {
  login: { title: '다시 만나 반가워요', sub: '로그인하면 다른 기기와 기록을 이어 쓸 수 있어요.' },
  signup: { title: '첫 여행을 함께해요', sub: '가입해도 기록은 먼저 이 기기에 저장돼요.' },
  reset: { title: '비밀번호를 잊으셨나요?', sub: '가입한 이메일로 재설정 링크를 보내 드려요.' },
  update: { title: '새 비밀번호 설정', sub: '앞으로 쓸 비밀번호를 정해 주세요.' },
};

const SUBMIT_LABEL: Record<Mode, string> = {
  login: '로그인',
  signup: '회원가입',
  reset: '재설정 메일 보내기',
  update: '비밀번호 바꾸기',
};

interface FieldErrors {
  email?: string;
  password?: string;
  confirm?: string;
}

function parseMode(value: string | null): Mode {
  return value === 'signup' || value === 'reset' || value === 'update' ? value : 'login';
}

export default function AuthPage() {
  const configured = isCloudConfigured();
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requested = parseMode(params.get('mode'));
  // 새 비밀번호 화면은 재설정 링크로 들어왔거나 로그인한 상태에서만 열려요
  const mode: Mode = auth.recovery ? 'update' : requested === 'update' && auth.status !== 'signed-in' && auth.status !== 'loading' ? 'reset' : requested;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (auth.linkError) setMessage({ tone: 'error', text: auth.linkError });
  }, [auth.linkError]);

  const changeMode = (next: TabMode) => {
    setErrors({});
    setMessage(null);
    setPassword('');
    setConfirm('');
    const nextParams = new URLSearchParams(params);
    if (next === 'login') nextParams.delete('mode');
    else nextParams.set('mode', next);
    setParams(nextParams, { replace: true });
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    if (mode !== 'update') {
      const emailError = validateEmail(email);
      if (emailError) next.email = emailError;
    }
    if (mode !== 'reset') {
      const passwordError = mode === 'login' ? (password ? null : '비밀번호를 입력해 주세요.') : validatePassword(password);
      if (passwordError) next.password = passwordError;
    }
    if ((mode === 'signup' || mode === 'update') && !next.password && confirm !== password) {
      next.confirm = '두 비밀번호가 달라요. 한 번 더 확인해 주세요.';
    }
    return next;
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!configured || lock.current) return; // 연타·중복 제출 방지
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = found.email ? 'auth-email' : found.password ? 'auth-password' : 'auth-confirm';
      document.getElementById(first)?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setMessage(null);
    let result: AuthResult;
    try {
      if (mode === 'login') result = await signIn(email, password);
      else if (mode === 'signup') result = await signUp(email, password);
      else if (mode === 'reset') result = await requestPasswordReset(email);
      else result = await updatePassword(password);
    } finally {
      lock.current = false;
      setBusy(false);
    }
    if (!result.ok) {
      setMessage({ tone: 'error', text: result.error });
      return;
    }
    setPassword('');
    setConfirm('');
    if (mode === 'login') {
      toast.show({ message: result.message });
      navigate('/', { replace: true });
    } else if (mode === 'update') {
      toast.show({ message: result.message });
      navigate('/settings?tab=security', { replace: true });
    } else {
      setMessage({ tone: 'info', text: result.message });
    }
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

  // 조합 중(한글 입력)의 Enter로 폼이 제출되지 않게 막아요
  const guardIme = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
  };

  const heading = TITLES[mode];
  const signedIn = auth.status === 'signed-in' && !auth.recovery;
  const formDisabled = !configured || busy || auth.status === 'loading';

  return (
    <div className={styles.wrap}>
      <div className={styles.panel}>
        <div className={styles.photo}>
          <Cover src="asset:/bg/sea-1280.webp" seed="TripDiary 바다" className={styles.photoImg} eager />
          <div className={styles.photoScrim} aria-hidden="true" />
          <div className={styles.photoCaption}>
            <img className={styles.brand} src="/img/brand/tripdiary-logo-dark.svg" alt="TripDiary" width={190} height={56} />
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
              {mode !== 'update' ? <PillTabs items={TABS} value={mode} onChange={changeMode} label="로그인 방법" className={styles.tabs} /> : null}

              <form onSubmit={submit} onKeyDown={guardIme} noValidate aria-busy={busy} aria-describedby={message ? 'auth-message' : undefined}>
                <fieldset className={styles.form} disabled={formDisabled}>
                  <legend className="sr-only">{SUBMIT_LABEL[mode]}</legend>
                  {mode !== 'update' ? (
                    <TextField
                      id="auth-email"
                      label="이메일"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={254}
                      value={email}
                      onChange={(value) => {
                        setEmail(value);
                        if (errors.email) setErrors({ ...errors, email: undefined });
                      }}
                      error={errors.email}
                      placeholder="name@example.com"
                    />
                  ) : null}
                  {mode !== 'reset' ? (
                    <TextField
                      id="auth-password"
                      label={mode === 'update' ? '새 비밀번호' : '비밀번호'}
                      type="password"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      maxLength={128}
                      value={password}
                      onChange={(value) => {
                        setPassword(value);
                        if (errors.password) setErrors({ ...errors, password: undefined });
                      }}
                      error={errors.password}
                      hint={mode === 'login' ? undefined : '8자 이상으로 정해 주세요.'}
                    />
                  ) : null}
                  {mode === 'signup' || mode === 'update' ? (
                    <TextField
                      id="auth-confirm"
                      label="비밀번호 확인"
                      type="password"
                      autoComplete="new-password"
                      maxLength={128}
                      value={confirm}
                      onChange={(value) => {
                        setConfirm(value);
                        if (errors.confirm) setErrors({ ...errors, confirm: undefined });
                      }}
                      error={errors.confirm}
                    />
                  ) : null}
                  <Button type="submit" variant="primary" block icon={mode === 'reset' ? Mail : mode === 'signup' ? UserPlus : mode === 'update' ? KeyRound : LogIn}>
                    {busy ? '처리하는 중…' : SUBMIT_LABEL[mode]}
                  </Button>
                </fieldset>
              </form>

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
