import type { Ref } from 'react';
import type { AuthProvider } from '@/data/supabase/authState';
import { cx } from '@/ui';
import { ProviderLogo } from './ProviderMark';
import styles from './provider.module.css';

/**
 * 버튼 글자 (docs/design/login-external.md 3-2). 한국어 화면은 제공자 이름을 "구글"로 맞춰요(계정 줄·토스트와 같아요). 로고는 공식 G 그대로예요.
 * 카카오 검수에서 표준 문구를 요구하면 "카카오 로그인"으로 바꿔요.
 */
export const PROVIDER_BUTTON_TEXT: Readonly<Record<AuthProvider, string>> = {
  kakao: '카카오로 계속하기',
  google: '구글로 계속하기',
  apple: 'Apple로 계속하기',
};

/**
 * 제공자 버튼 하나. 높이 48px, 로고는 왼쪽 18px 안쪽, 글자는 가운데 — 세 버튼이 같은 크기·배치예요.
 * - disabled: 흐리게, 누를 수 없음 (상태 확인 중·다른 버튼 진행 중·오프라인)
 * - pending: 누른 버튼. 진하게 두고 다시 누를 수 없게 aria-disabled만 달아요(포커스가 버튼에 남아요).
 */
export function ProviderButton({ provider, onClick, disabled, pending, ref }: { provider: AuthProvider; onClick: () => void; disabled?: boolean; pending?: boolean; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      className={cx(styles.button, styles[provider])}
      onClick={pending ? undefined : onClick}
      disabled={disabled && !pending}
      aria-disabled={pending ? true : undefined}
      data-provider={provider}
    >
      <span className={styles.logo}>
        <ProviderLogo provider={provider} size={18} />
      </span>
      {PROVIDER_BUTTON_TEXT[provider]}
    </button>
  );
}
