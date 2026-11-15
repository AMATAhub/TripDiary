import { PageHeader } from '@/ui';
import styles from '@/features/settings/settings.module.css';
import { ProfileCards } from './ProfileCards';

/** 프로필: 이름·배경 사진·화면 테마와 이 기기의 기록 관리. 예전 주소 /settings?tab=profile 도 여기로 와요. */
export default function ProfilePage() {
  return (
    <div className={styles.page}>
      <PageHeader title="프로필" />
      <div className={styles.panel}>
        <ProfileCards />
      </div>
    </div>
  );
}
