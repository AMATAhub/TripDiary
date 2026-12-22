import { MapPinned, PenLine, Plus } from 'lucide-react';
import { formatDayNumber, formatDday, formatRange } from '@/domain/date';
import { scheduleForDate, tripDayNumber, tripTitlePlace, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { sampleCreditText, useTripCover } from '@/features/shared/cityCover';
import { Card, CardHead, Cover, LinkButton, cx } from '@/ui';
import styles from './trips.module.css';

/**
 * "곧 떠나는 여행": 지금 여행 중이면 N일 차 + 오늘 일정·오늘 기록하기(다이어리), 아니면 가장 가까운 예정 여행의 D-day.
 * 여행 중인 여행은 내 여행과 다이어리 책장 맨 위에 함께 보여요.
 */
interface Props {
  trip: Trip | null;
  ongoing: boolean;
  now: Date;
  photoCover?: string;
  /** 화면에 다른 분홍 버튼(폰의 떠 있는 "새 여행")이 있으면 흰 버튼으로 */
  quiet?: boolean;
  /** 새 디자인: 내 표지·사진이 없으면 여행지 사진으로 채우고, 폰에서 버튼이 하나면 제목 줄 오른쪽에 둬요 */
  tripi?: boolean;
}

function NextBannerClassic({ trip, ongoing, now, photoCover, quiet = false, tripi = false }: Props) {
  const own = trip ? (trip.cover ?? photoCover ?? trip.places.find((place) => place.image)?.image) : undefined;
  const cover = useTripCover(tripi ? trip : null, own);
  const main = quiet ? 'ghost' : 'primary';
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
    <Card variant="strong" labelledBy="trips-next" className={cx(styles.banner, tripi && !ongoing && styles.bannerInline)}>
      <CardHead title={ongoing ? '지금 여행 중' : '곧 떠나는 여행'} id="trips-next" />
      <div className={styles.bannerRow}>
        <div className={styles.bannerThumb} title={cover.sample ? sampleCreditText(cover.sample) : undefined}>
          <Cover src={cover.src} seed={trip.name} variant="thumb" />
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
              <LinkButton to={`/diary?trip=${trip.id}&date=${today}`} variant={main} size="sm" icon={PenLine}>
                오늘 기록하기
              </LinkButton>
              <LinkButton to={`/plan?trip=${trip.id}&date=${today}`} size="sm" icon={MapPinned}>
                오늘 일정
              </LinkButton>
            </>
          ) : (
            <LinkButton to={`/plan?trip=${trip.id}`} variant={main} size="sm" icon={MapPinned}>
              일정 계획
            </LinkButton>
          )}
        </div>
      </div>
    </Card>
  );
}

/** 곧 떠나는 여행(옛 디자인). 새 디자인(조각 trips.list)은 이 배너를 목록 첫 카드와 합쳐요(TripCardTripi). */
export const NextBanner = NextBannerClassic;
