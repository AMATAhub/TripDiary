import { useSyncExternalStore } from 'react';
import { Cloud, LogOut } from 'lucide-react';
import { getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { accountLine } from '@/features/auth/account';
import { useLogout } from '@/features/auth/HeaderAccount';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { ProviderMark } from '@/features/auth/ProviderMark';
import { Button, Card, CardHead, LinkButton } from '@/ui';
import styles from './profile.module.css';

/**
 * 프로필 맨 위 계정 카드 (docs/design/login-external.md 2-5). 휴대폰에서는 헤더에 로그인 자리가 없어서 여기가 입구예요.
 * 클라우드 없는 빌드에서는 그리지 않아요.
 */
export function AccountCard() {
  const auth = useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
  const { busy, logout } = useLogout();
  if (!isCloudConfigured() || auth.status === 'disabled') return null;

  return (
    <Card labelledBy="profile-account">
      <CardHead icon={Cloud} title="계정" id="profile-account" />
      {auth.status === 'signed-in' ? (
        <div className={styles.account}>
          <p className={styles.accountLine}>
            {auth.user?.provider ? <ProviderMark provider={auth.user.provider} size={20} /> : null}
            <span>{accountLine(auth.user)}</span>
          </p>
          <LinkButton to="/settings?tab=security" variant="ghost">
            계정·보안
          </LinkButton>
          <Button variant="ghost" icon={LogOut} onClick={logout} disabled={busy}>
            {busy ? '로그아웃 중…' : '로그아웃'}
          </Button>
        </div>
      ) : auth.status === 'loading' ? (
        <p className={styles.meta}>로그인 상태를 확인하고 있어요.</p>
      ) : (
        <div className={styles.account}>
          <p className={styles.meta}>로그인하면 다른 기기에서도 기록을 이어 써요.</p>
          <LoginLinkButton returnTo="/profile" />
        </div>
      )}
    </Card>
  );
}
