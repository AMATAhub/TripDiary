import { BookOpen, MapPinned, Plus } from 'lucide-react';
import { formatDayNumber, formatDday, formatRange } from '@/domain/date';
import { tripDayNumber, tripTitlePlace, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Card, CardHead, Cover, LinkButton } from '@/ui';
import styles from './trips.module.css';

/** "곧 떠나는 여행": 지금 여행 중이면 N일 차, 아니면 가장 가까운 예정 여행의 D-day */
export function NextBanner({ trip, ongoing, now, photoCover }: { trip: Trip | null; ongoing: boolean; now: Date; photoCover?: string }) {
  if (!trip) {
    return (
      <Card variant="strong" labelledBy="trips-next" className={styles.banner}>
        <CardHead title="곧 떠나는 여행" id="trips-next" />
        <div className={styles.bannerEmpty}>
          <p>예정된 여행이 없어요. 가고 싶은 곳이 생기면 하나 만들어 둘까요?</p>
          <LinkButton to="/trips/new" variant="primary" size="sm" icon={Plus}>
            새 여행
          </LinkButton>
        </div>
      </Card>
    );
  }
  const today = tripToday(trip, now);
  const day = tripDayNumber(trip, today);
  const badge = ongoing ? (day ? `여행 ${formatDayNumber(day)}` : '여행 중') : formatDday(today, trip.startDate);
  return (
    <Card variant="strong" labelledBy="trips-next" className={styles.banner}>
      <CardHead title={ongoing ? '지금 여행 중' : '곧 떠나는 여행'} id="trips-next" />
      <div className={styles.bannerRow}>
        <div className={styles.bannerThumb}>
          <Cover src={trip.cover ?? photoCover ?? trip.places.find((place) => place.image)?.image} seed={trip.name} variant="thumb" />
        </div>
        <div className={styles.bannerText}>
          <div className={styles.bannerTitle}>
            <h2 className={`display ${styles.bannerPlace}`}>{tripTitlePlace(trip) || trip.name}</h2>
            {badge ? <span className={styles.dday}>{badge}</span> : null}
          </div>
          <p className={styles.bannerMeta}>
            {trip.name} · {formatRange(trip.startDate, trip.endDate)}
          </p>
        </div>
        <div className={styles.bannerActions}>
          <LinkButton to={`/plan?trip=${trip.id}`} variant="primary" size="sm" icon={MapPinned}>
            일정 계획
          </LinkButton>
          {ongoing ? (
            <LinkButton to={`/diary?trip=${trip.id}&date=${today}`} size="sm" icon={BookOpen}>
              오늘 기록
            </LinkButton>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
