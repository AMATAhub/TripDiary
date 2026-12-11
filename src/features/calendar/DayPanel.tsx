import { memo } from 'react';
import { CalendarPlus } from 'lucide-react';
import { type DayEntry } from '@/domain/calendar';
import { formatMonthDayWeek, formatRangeShort, formatTimeKo, formatDayNumber } from '@/domain/date';
import { tripDayNumber } from '@/domain/trip';
import { type Trip, TRIP_STATUS_LABEL } from '@/domain/types';
import type { TripStatus } from '@/domain/types';
import { Chip, EmptyState, LinkButton, Card, cx } from '@/ui';
import styles from './calendar.module.css';
import { SharedTripChipFor } from '@/features/collab/chips';
import { skinned } from '@/parts';
import { DayPanelTripi } from './DayPanelTripi';

interface DayPanelProps {
  date: string | null;
  today: string;
  entry: DayEntry;
  tripsById: ReadonlyMap<string, Trip>;
  statusById: ReadonlyMap<string, TripStatus>;
  hasAnyTrip: boolean;
  filtered: boolean;
}

/** 고른 날짜의 여행·일정·방문 기록. 데스크톱은 옆, 모바일은 격자 아래에 놓여요. */
const DayPanelClassic = memo(function DayPanelClassic({ date, today, entry, tripsById, statusById, hasAnyTrip, filtered }: DayPanelProps) {
  if (!date) {
    return (
      <Card as="aside" label="선택한 날짜" className={styles.panel}>
        <p className={styles.hint}>날짜를 고르면 그날의 여행과 일정이 여기에 보여요.</p>
      </Card>
    );
  }
  const dayTrips = entry.tripIds.map((id) => tripsById.get(id)).filter((trip): trip is Trip => Boolean(trip));
  const multi = dayTrips.length > 1;
  const newTrip = (
    <LinkButton to={`/trips/new?start=${date}`} variant="primary" icon={CalendarPlus} block className={styles.cta}>
      이 날짜로 새 여행 만들기
    </LinkButton>
  );

  return (
    <Card as="aside" labelledBy="calendar-panel-title" className={styles.panel}>
      <div className={styles.panelHead} aria-live="polite">
        <h2 className={styles.panelDate} id="calendar-panel-title">
          {formatMonthDayWeek(date)}
        </h2>
        {date === today ? <Chip variant="light">오늘</Chip> : null}
      </div>

      {!hasAnyTrip ? (
        <EmptyState
          title="아직 여행이 없어요"
          body="여행을 만들면 기간이 달력에 막대로 이어져 보여요."
          actions={
            <LinkButton to="/trips/new" variant="primary" icon={CalendarPlus}>
              첫 여행 만들기
            </LinkButton>
          }
        />
      ) : dayTrips.length === 0 && entry.items.length === 0 && entry.visits.length === 0 ? (
        <p className={styles.hint}>{filtered ? '선택한 여행에는 이 날 기록이 없어요.' : '이 날은 여행이 없어요.'}</p>
      ) : null}

      {dayTrips.length > 0 ? (
        <div>
          <h3 className={styles.sectionTitle}>여행 {dayTrips.length}개</h3>
          <ul className={styles.tripList}>
            {dayTrips.map((trip) => {
              const status = statusById.get(trip.id) ?? 'upcoming';
              const day = tripDayNumber(trip, date);
              return (
                <li key={trip.id} className={styles.trip}>
                  <div className={styles.tripTop}>
                    <Chip variant={status === 'past' ? 'pink' : 'lime'}>{TRIP_STATUS_LABEL[status]}</Chip>
                    {trip.isSample ? <Chip variant="dashed">샘플 여행</Chip> : null}
                    <SharedTripChipFor tripId={trip.id} />
                  </div>
                  <div>
                    <p className={cx('display', styles.tripName)}>{trip.name}</p>
                    <p className={styles.tripMeta}>
                      {day ? `${formatDayNumber(day)} · ` : ''}
                      {formatRangeShort(trip.startDate, trip.endDate)}
                    </p>
                  </div>
                  <div className={styles.tripActions}>
                    <LinkButton to={`/plan?trip=${trip.id}&date=${date}`} size="sm" ariaLabel={`${trip.name} 일정 보기`}>
                      일정 보기
                    </LinkButton>
                    <LinkButton to={`/diary?trip=${trip.id}&date=${date}`} size="sm" ariaLabel={`${trip.name} 다이어리 보기`}>
                      다이어리
                    </LinkButton>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {entry.items.length > 0 ? (
        <div>
          <h3 className={styles.sectionTitle}>일정 {entry.items.length}개</h3>
          <ul className={styles.rows}>
            {entry.items.map((item) => (
              <li key={item.id} className={styles.row}>
                <span className={styles.rowTime}>{formatTimeKo(item.start)}</span>
                <span className={styles.rowName}>{item.placeName}</span>
                {multi ? <span className={styles.rowTrip}>{tripsById.get(item.tripId)?.name}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {entry.visits.length > 0 ? (
        <div>
          <h3 className={styles.sectionTitle}>방문 기록 {entry.visits.length}개</h3>
          <ul className={styles.rows}>
            {entry.visits.map((visit) => (
              <li key={visit.id} className={styles.row}>
                <span className={styles.rowTime}>{visit.time ? formatTimeKo(visit.time) : '시간 없음'}</span>
                <span className={styles.rowName}>{visit.title}</span>
                {multi ? <span className={styles.rowTrip}>{tripsById.get(visit.tripId)?.name}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {newTrip}
    </Card>
  );
});

/** 고른 날짜 칸 (조각 id calendar.day) */
export const DayPanel = skinned('calendar.day', { classic: DayPanelClassic, tripi: DayPanelTripi });
