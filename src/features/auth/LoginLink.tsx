import type { ReactNode } from 'react';
import { saveReturnPath } from '@/data/supabase/loginFlow';
import { LinkButton } from '@/ui';

/**
 * 로그인 화면(/auth)으로 가는 버튼. 누르면 돌아올 경로를 기억해 두고, 로그인을 마치면 그 화면으로 돌아와요.
 * (LinkButton에는 onClick이 없어서 감싼 요소가 클릭을 받아요. 감싼 요소는 배치에 끼지 않아요.)
 */
export function LoginLinkButton({ returnTo, variant = 'primary', children = '로그인' }: { returnTo: string; variant?: 'primary' | 'ghost'; children?: ReactNode }) {
  return (
    <span style={{ display: 'contents' }} onClickCapture={() => saveReturnPath(returnTo)}>
      <LinkButton to="/auth" variant={variant}>
        {children}
      </LinkButton>
    </span>
  );
}
