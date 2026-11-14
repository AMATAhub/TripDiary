import { CalendarDays, Clock3, Globe2, Pencil } from 'lucide-react';
import { formatNights, formatRange } from '@/domain/date';
import { tripStatus } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip } from '@/domain/types';
import { Link } from 'react-router';
import { Card, Chip, Cover, LinkButton } from '@/ui';
import styles from './plan.module.css';

/** 어느 여행인지 한 줄로: 커버 · 여행 이름 · 기간 · 나라·도시 · 하루 활동 시간 · 설정 링크 */
export function TripSummary({ trip, now }: { trip: Trip; now: Date }) {
  const status = tripStatus(trip, now);
  const places = trip.destinations.map((destination) => (destination.country && destination.country !== destination.city ? `${destination.city} · ${destination.country}` : destination.city));
  return (
    <Card className={styles.summary} labelledBy="plan-trip-name">
      <div className={styles.summaryCover} aria-hidden="true">
        <Cover src={trip.cover} seed={trip.name} />
      </div>
      <div className={styles.summaryBody}>
        <div className={styles.summaryTitleRow}>
          <h2 id="plan-trip-name" className={`display ${styles.summaryName}`}>
            {trip.name}
          </h2>
          <Chip variant={status === 'past' ? 'pink' : status === 'archived' ? 'light' : 'lime'}>{TRIP_STATUS_LABEL[status]}</Chip>
          {trip.isSample ? <Chip variant="dashed">샘플 여행</Chip> : null}
        </div>
        <ul className={styles.summaryFacts} aria-label="여행 정보">
          <li>
            <Chip icon={CalendarDays}>
              {formatRange(trip.startDate, trip.endDate)} · {formatNights(trip.startDate, trip.endDate)}
            </Chip>
          </li>
          {places.map((place) => (
            <li key={place}>
              <Chip icon={Globe2}>
                {place}
              </Chip>
            </li>
          ))}
          <li>
            <Chip icon={Clock3} title={`여행지 시간 ${trip.timezone}`}>
              하루 {trip.dayStart}–{trip.dayEnd} · {trip.timezone}
            </Chip>
          </li>
        </ul>
        {trip.origin ? (
          <p className={styles.fineNote}>
            <Link to={`/shared/${encodeURIComponent(trip.origin.token)}`} className={styles.originLink} aria-label={`${trip.origin.author}님의 “${trip.origin.title}” 공유 일정 보기`}>
              {trip.origin.author}님의 “{trip.origin.title}” 일정에서 가져왔어요
            </Link>
          </p>
        ) : null}
      </div>
      <LinkButton to={`/trips/${trip.id}/edit`} size="sm" icon={Pencil} className={styles.summaryEdit} ariaLabel={`${trip.name} 여행 설정 바꾸기`}>
        여행 설정
      </LinkButton>
    </Card>
  );
}
