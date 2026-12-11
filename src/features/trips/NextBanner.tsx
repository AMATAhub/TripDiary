import { MapPinned, PenLine, Plus } from 'lucide-react';
import { formatDayNumber, formatDday, formatRange } from '@/domain/date';
import { scheduleForDate, tripDayNumber, tripTitlePlace, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { countDays } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { Card, CardHead, Cover, LinkButton, PhotoCover, StatusPill } from '@/ui';
import { skinned } from '@/parts';
import styles from './trips.module.css';

/**
 * "곧 떠나는 여행": 지금 여행 중이면 N일 차 + 오늘 일정·오늘 기록하기(다이어리), 아니면 가장 가까운 예정 여행의 D-day.
 * 여행 중인 여행은 내 여행과 다이어리 책장 맨 위에 함께 보여요.
 */
function NextBannerClassic({ trip, ongoing, now, photoCover }: { trip: Trip | null; ongoing: boolean; now: Date; photoCover?: string }) {
  if (!trip) {
    return (
      <Card variant="strong" labelledBy="trips-next" className={styles.banner}>
        <CardHead title="곧 떠나는 여행" id="trips-next" />
        <div className={styles.bannerEmpty}>
          <p>예정된 여행이 없어요. 다음 여행을 하나 만들어 둘까요?</p>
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
  const todayCount = ongoing ? scheduleForDate(trip, today).length : 0;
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
            {trip.name} · {ongoing ? (todayCount > 0 ? `오늘 일정 ${todayCount}곳` : '오늘 일정 없음') : formatRange(trip.startDate, trip.endDate)}
          </p>
        </div>
        <div className={styles.bannerActions}>
          {ongoing ? (
            <>
              <LinkButton to={`/diary?trip=${trip.id}&date=${today}`} variant="primary" size="sm" icon={PenLine}>
                오늘 기록하기
              </LinkButton>
              <LinkButton to={`/plan?trip=${trip.id}&date=${today}`} size="sm" icon={MapPinned}>
                오늘 일정
              </LinkButton>
            </>
          ) : (
            <LinkButton to={`/plan?trip=${trip.id}`} variant="primary" size="sm" icon={MapPinned}>
              일정 계획
            </LinkButton>
          )}
        </div>
      </div>
    </Card>
  );
}

type BannerProps = { trip: Trip | null; ongoing: boolean; now: Date; photoCover?: string };

/** (새 디자인) 곧 떠나는 여행을 사진 표지로: D-day·기간·일정·장소 숫자와 주요 행동 하나 */
function NextBannerTripi(props: BannerProps) {
  const { trip, ongoing, now, photoCover } = props;
  if (!trip) return <NextBannerClassic {...props} />;
  const today = tripToday(trip, now);
  const day = tripDayNumber(trip, today);
  const badge = ongoing ? (day ? `여행 ${formatDayNumber(day)}` : '여행 중') : formatDday(today, trip.startDate);
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const places = trip.places.filter((place) => !isFramePlace(place)).length;
  return (
    <Card variant="strong" labelledBy="trips-next" className={styles.bannerTripi}>
      <CardHead title={ongoing ? '지금 여행 중' : '곧 떠나는 여행'} id="trips-next" />
      <PhotoCover
        src={trip.cover ?? photoCover ?? trip.places.find((place) => place.image)?.image}
        seed={trip.name}
        title={tripTitlePlace(trip) || trip.name}
        sub={`${trip.name} · ${formatRange(trip.startDate, trip.endDate)}`}
        badge={badge ? <StatusPill tone="lime">{badge}</StatusPill> : null}
        size="sm"
        stats={[
          { label: '기간', value: nights > 0 ? `${nights}박${nights + 1}일` : '당일' },
          { label: ongoing ? '오늘 일정' : '일정', value: ongoing ? scheduleForDate(trip, today).length : trip.schedule.length, unit: '개' },
          { label: '장소', value: places, unit: '곳' },
        ]}
      />
      <div className={styles.bannerActions}>
        {ongoing ? (
          <>
            <LinkButton to={`/diary?trip=${trip.id}&date=${today}`} variant="primary" size="sm" icon={PenLine}>
              오늘 기록하기
            </LinkButton>
            <LinkButton to={`/plan?trip=${trip.id}&date=${today}`} size="sm" icon={MapPinned}>
              오늘 일정
            </LinkButton>
          </>
        ) : (
          <LinkButton to={`/plan?trip=${trip.id}`} variant="primary" size="sm" icon={MapPinned}>
            일정 계획
          </LinkButton>
        )}
      </div>
    </Card>
  );
}

/** 곧 떠나는 여행: 옛/새 디자인 (조각 id trips.list) */
export const NextBanner = skinned('trips.list', { classic: NextBannerClassic, tripi: NextBannerTripi });
