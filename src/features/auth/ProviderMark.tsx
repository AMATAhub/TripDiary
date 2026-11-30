/**
 * 로그인 제공자 로고와 작은 원 표시 (docs/design/login-external.md 2-3·3-2).
 * 헤더(HeaderAccount)가 첫 번들에서 불러요 — 인증 코드(@/data/supabase/auth)나 SDK를 import하지 않아요.
 *
 * 로고 모양 출처 (외부 파일을 불러오지 않고 경로를 인라인으로 넣었어요. 색은 바꾸지 않아요):
 * - 구글 "G": Google Identity › Sign in with Google 브랜드 지침(developers.google.com/identity/branding-guidelines)의
 *   네 색 G 로고. 예전 로그인 화면의 GoogleMark 경로 그대로예요.
 * - 카카오 말풍선: Kakao Developers › 카카오 로그인 › 디자인 가이드(developers.kakao.com/docs/latest/ko/kakaologin/design-guide)
 *   버튼 리소스의 심볼(18×18 말풍선). 검수 전에 리소스 원본 경로와 다시 맞춰 봐야 해요(미확인).
 * - Apple 로고: Apple › Sign in with Apple 버튼 리소스(developer.apple.com/design/resources)의 Apple 로고 모양.
 *   lucide의 Apple(과일 그림)이나 U+F8FF 글자는 쓰지 않아요. 검수 전에 리소스 원본과 다시 맞춰 봐야 해요(미확인).
 */
import { Mail } from 'lucide-react';
import type { AccountProvider } from '@/data/supabase/authState';
import { cx } from '@/ui';
import styles from './provider.module.css';

/**
 * 구글 네 색 G (색은 구글 지침 그대로, 다크에서도 바꾸지 않아요).
 * 색 하드코딩 예외(브랜드): 아래 네 hex(#EA4335·#4285F4·#FBBC05·#34A853)는 구글 공식 로고 색이라 토큰으로 바꾸지 않아요.
 * 버튼 면·테두리·글자는 --brand-google-* 토큰을 써요.
 */
function GoogleLogo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** 카카오 말풍선 심볼 (색은 부모의 currentColor = --brand-kakao-symbol) */
function KakaoLogo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9 0.6C4.029 0.6 0 3.713 0 7.554c0 2.39 1.558 4.497 3.932 5.75l-0.998 3.648c-0.088 0.322 0.28 0.579 0.563 0.392l4.375-2.888c0.369 0.036 0.745 0.055 1.128 0.055 4.971 0 9-3.113 9-6.957C18 3.713 13.971 0.6 9 0.6"
      />
    </svg>
  );
}

/** Apple 로고 (색은 부모의 currentColor = --brand-apple-ink) */
function AppleLogo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </svg>
  );
}

/** 제공자 로고만 (버튼 안 18px 등). 이메일 계정은 편지 아이콘이에요. */
export function ProviderLogo({ provider, size = 18 }: { provider: AccountProvider; size?: number }) {
  if (provider === 'google') return <GoogleLogo size={size} />;
  if (provider === 'kakao') return <KakaoLogo size={size} />;
  if (provider === 'apple') return <AppleLogo size={size} />;
  return <Mail size={size} strokeWidth={1.75} aria-hidden="true" />;
}

const LOGO_SIZE: Record<MarkSize, number> = { 24: 14, 20: 12, 14: 8 };
type MarkSize = 24 | 20 | 14;

/**
 * 제공자 표시: 브랜드 면의 원 + 로고. 헤더 알약(24), 설정 계정 줄(20), 프로필 아이콘 배지(14, ring = 2px 테두리).
 * 장식이라 화면 낭독기에는 읽히지 않아요(이름은 부르는 쪽이 글자로 줘요).
 */
export function ProviderMark({ provider, size = 24, ring, className }: { provider: AccountProvider; size?: MarkSize; ring?: boolean; className?: string }) {
  return (
    <span className={cx(styles.mark, styles[`mark${size}`], styles[`mark_${provider}`], ring && styles.ring, className)} aria-hidden="true">
      <ProviderLogo provider={provider} size={LOGO_SIZE[size]} />
    </span>
  );
}
