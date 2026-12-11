import { PageHeader } from '@/ui';
import { AccountCard } from './AccountCard';
import { ProfileCard } from './ProfileCards';
import { ProfileHead } from './Head';
import styles from './profile.module.css';

/** 프로필: 계정(클라우드 빌드만), 사진과 이름. 화면 테마·데이터 관리는 설정 › 화면·데이터. 예전 주소 /settings?tab=profile 도 여기로 와요. */
export default function ProfilePage() {
  return (
    <div className={styles.page}>
      <PageHeader title="프로필" />
      <ProfileHead />
      <AccountCard />
      <ProfileCard />
    </div>
  );
}
