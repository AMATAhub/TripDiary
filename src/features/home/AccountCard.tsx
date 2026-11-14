import { Settings, UserRound } from 'lucide-react';
import { useNow, usePreferences, useTrips } from '@/data/hooks';
import { travelStats } from '@/domain/trip';
import { Card, CardHead, Cover, IconLink } from '@/ui';
import styles from './home.module.css';

/** ① 내 계정: 사진 위에 이름(연두 = 나)과 누적 여행 일수. 샘플 여행은 세지 않아요. */
export function AccountCard() {
  const preferences = usePreferences();
  const trips = useTrips();
  const now = useNow();
  const stats = travelStats(trips, now);
  const name = preferences.name.trim() || '여행자';
  const line = stats.travelDays > 0 ? `${stats.travelDays.toLocaleString('ko-KR')}일 여행` : '첫 여행을 기다리는 중';
  return (
    <Card className={styles.account} labelledBy="home-account">
      <div className={styles.accountPhoto}>
        {/* 모바일에서는 홈 맨 아래라 lazy로 둬요(첫 화면 사진과 대역폭을 나눠 쓰지 않게). 데스크톱은 화면 안이라 곧 받아요. */}
        <Cover src={preferences.avatar ?? 'asset:/img/kyoto-a.webp'} seed={name} />
      </div>
      <div className={styles.accountScrim} aria-hidden="true" />
      <div className={styles.accountBody}>
        <CardHead icon={UserRound} title="내 계정" id="home-account" onPhoto right={<IconLink to="/settings?tab=profile" icon={Settings} label="프로필 설정" variant="photo" size="sm" />} />
        <div>
          <p className={`display ${styles.accountName}`}>{name}</p>
          <p className={styles.accountStat}>{line}</p>
        </div>
      </div>
    </Card>
  );
}
