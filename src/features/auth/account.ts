/**
 * 계정 표기 (순수 함수, docs/design/login-external.md 2-3·5-1).
 * 헤더가 첫 번들에서 쓰니 상태 저장소(authState)의 타입·이름표만 읽어요.
 */
import { type AccountProvider, type AuthUser, PROVIDER_LABELS } from '@/data/supabase/authState';

export const ACCOUNT_LABELS: Readonly<Record<AccountProvider, string>> = { ...PROVIDER_LABELS, email: '이메일' };

/** Apple "나의 이메일 가리기"로 받은 중계 주소인지 */
export function isHiddenAppleEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && /@privaterelay\.appleid\.com$/i.test(email.trim());
}

/** 설정 계정 줄: "구글 · name@example.com", "Apple · 이메일 가림", "카카오 · 이메일 없음". 제공자를 모르면 이메일만. */
export function accountLine(user: Pick<AuthUser, 'email' | 'provider'> | null | undefined): string {
  const email = user?.email?.trim() || null;
  const emailText = !email ? '이메일 없음' : isHiddenAppleEmail(email) ? '이메일 가림' : email;
  const provider = user?.provider ?? null;
  return provider ? `${ACCOUNT_LABELS[provider]} · ${emailText}` : emailText;
}

/** 헤더에 보일 이름: 프로필 이름 → 내 계정. 이메일은 쓰지 않아요(화면을 함께 볼 때 주소가 드러나지 않게). */
export function accountDisplayName(profileName: string | null | undefined): string {
  const name = profileName?.trim();
  return name ? name : '내 계정';
}

/** "카카오로", "구글로", "Apple로", "이메일로" (모두 받침이 없거나 ㄹ이라 '로') */
export function viaProvider(provider: AccountProvider): string {
  return `${ACCOUNT_LABELS[provider]}로`;
}

/** 헤더 계정 알약의 화면 낭독기 이름: "계정: 민지, 카카오로 로그인됨" */
export function accountAriaLabel(name: string, provider: AccountProvider | null | undefined): string {
  return provider ? `계정: ${name}, ${viaProvider(provider)} 로그인됨` : `계정: ${name}, 로그인됨`;
}

/** 로그인을 마친 토스트: "카카오로 로그인했어요." */
export function signedInMessage(provider: AccountProvider | null | undefined): string {
  return provider ? `${viaProvider(provider)} 로그인했어요.` : '로그인했어요.';
}
