import { memo, useMemo } from 'react';
import { Link } from 'react-router';
import { CalendarPlus } from 'lucide-react';
import type { DayEntry } from '@/domain/calendar';
import { type LocalDate, formatDday, formatDayNumber, formatMonthDayWeek, formatRangeShort } from '@/domain/date';
import { tripCoverRef, tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip, TripStatus } from '@/domain/types';
import { Card, Chip, Cover, EmptyState, LinkButton, StatusPill } from '@/ui';
import { SharedTripChipFor } from '@/features/collab/chips';
import styles from './calendar.module.css';

interface DayPanelProps {
  date: string | null;
  today: string;
  entry: DayEntry;
  tripsById: ReadonlyMap<string, Trip>;
  statusById: ReadonlyMap<string, TripStatus>;
  hasAnyTrip: boolean;
  filtered: boolean;
}

/** 일정 줄의 장소(사진·종류)와 고정 여부를 여행에서 찾아요 */
function placeOf(trip: Trip | undefined, itemId: string) {
  const item = trip?.schedule.find((row) => row.id === itemId);
  const place = item ? trip?.places.find((row) => row.id === item.placeId) : undefined;
  return { place, fixed: item?.fixed ?? false };
}

/** (새 디자인) 고른 날짜: 머리에 날짜·몇 일 차, 아래에 시각·장소 사진 줄. 데스크톱은 옆, 폰은 달력 아래 시트처럼 */
export const DayPanelTripi = memo(function DayPanelTripi({ date, today, entry, tripsById, statusById, hasAnyTrip, filtered }: DayPanelProps) {
  if (!date) {
    return (
      <Card as="aside" label="선택한 날짜" className={styles.panel}>
        <p className={styles.hint}>날짜를 고르면 그날의 여행과 일정이 여기에 보여요.</p>
      </Card>
    );
  }
  const dayTrips = entry.tripIds.map((id) => tripsById.get(id)).filter((trip): trip is Trip => Boolean(trip));
  const single = dayTrips.length === 1 ? dayTrips[0] : undefined;
  const multi = dayTrips.length > 1;
  const empty = dayTrips.length === 0 && entry.items.length === 0 && entry.visits.length === 0;
  const dayLine = (trip: Trip) => {
    const day = tripDayNumber(trip, date);
    return `${trip.name}${day ? ` · ${formatDayNumber(day)}` : ''}`;
  };

  return (
    <Card as="aside" labelledBy="calendar-panel-title" className={styles.panel}>
      <div className={styles.sheetGrab} aria-hidden="true" />
      <div className={styles.dayHead} aria-live="polite">
        <div className={styles.dayHeadText}>
          <h2 className={styles.panelDate} id="calendar-panel-title">
            {formatMonthDayWeek(date)}
          </h2>
          {single ? <p className={styles.daySub}>{dayLine(single)}</p> : null}
        </div>
        {date === today ? <Chip variant="light">오늘</Chip> : null}
        {single ? (
          <span className={styles.dayLinks}>
            <Link to={`/plan?trip=${single.id}&date=${date}`} className={styles.dayOpen}>
              <span className="sr-only">{single.name} </span>일정 보기
            </Link>
            <Link to={`/diary?trip=${single.id}&date=${date}`} className={styles.dayOpen}>
              <span className="sr-only">{single.name} </span>다이어리
            </Link>
          </span>
        ) : null}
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
      ) : empty ? (
        <p className={styles.hint}>{filtered ? '선택한 여행에는 이 날 기록이 없어요.' : '이 날은 여행이 없어요.'}</p>
      ) : null}

      {multi ? (
        <ul className={styles.dayTrips} aria-label={`이 날 여행 ${dayTrips.length}개`}>
          {dayTrips.map((trip) => (
            <li key={trip.id} className={styles.dayTrip}>
              <span className={styles.dayTripName}>{dayLine(trip)}</span>
              <Link to={`/plan?trip=${trip.id}&date=${date}`} className={styles.dayOpen}>
                <span className="sr-only">{trip.name} </span>일정 보기
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {single && (single.isSample || statusById.get(single.id) === 'past') ? (
        <div className={styles.tripTop}>
          {statusById.get(single.id) === 'past' ? <Chip variant="pink">다녀옴</Chip> : null}
          {single.isSample ? <Chip variant="dashed">샘플 여행</Chip> : null}
          <SharedTripChipFor tripId={single.id} />
        </div>
      ) : null}

      {entry.items.length > 0 ? (
        <ul className={styles.dayRows} aria-label={`일정 ${entry.items.length}개`}>
          {entry.items.map((item) => {
            const trip = tripsById.get(item.tripId);
            const { place, fixed } = placeOf(trip, item.id);
            const sub = [place?.category, fixed ? '고정' : null, multi ? trip?.name : null].filter(Boolean).join(' · ');
            return (
              <li key={item.id} className={styles.dayRow}>
                <span className={styles.dayTime}>{item.start}</span>
                <span className={styles.dayText}>
                  <span className={styles.dayName}>{item.placeName}</span>
                  {sub ? <span className={styles.daySubRow}>{sub}</span> : null}
                </span>
                {place?.image ? <Cover src={place.image} seed={item.placeName} variant="thumb" className={styles.dayThumb} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {entry.visits.length > 0 ? (
        <ul className={styles.dayRows} aria-label={`방문 기록 ${entry.visits.length}개`}>
          {entry.visits.map((visit) => (
            <li key={visit.id} className={styles.dayRow}>
              <span className={styles.dayTime}>{visit.time ?? '–'}</span>
              <span className={styles.dayText}>
                <span className={styles.dayName}>{visit.title}</span>
                <span className={styles.daySubRow}>방문 기록{multi ? ` · ${tripsById.get(visit.tripId)?.name ?? ''}` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {hasAnyTrip ? (
        <LinkButton to={`/trips/new?start=${date}`} variant={dayTrips.length > 0 ? 'ghost' : 'primary'} icon={CalendarPlus} block className={styles.cta}>
          이 날짜로 새 여행 만들기
        </LinkButton>
      ) : null}
    </Card>
  );
});

/** (새 디자인) 보고 있는 달에 걸친 여행 줄 목록 */
export function MonthTrips({ trips, month, today, statusById, photos }: { trips: readonly Trip[]; month: string; today: LocalDate; statusById: ReadonlyMap<string, TripStatus>; photos: readonly PhotoMeta[] }) {
  const rows = useMemo(() => trips.filter((trip) => trip.startDate.slice(0, 7) <= month && trip.endDate.slice(0, 7) >= month).sort((a, b) => a.startDate.localeCompare(b.startDate)), [trips, month]);
  const firstUpcoming = rows.find((trip) => statusById.get(trip.id) === 'upcoming')?.id;
  return (
    <Card labelledBy="calendar-month-trips" className={styles.panel}>
      <h2 className={styles.monthTripsTitle} id="calendar-month-trips">
        {Number(month.slice(5, 7))}월 여행 {rows.length}
      </h2>
      {rows.length === 0 ? (
        <p className={styles.hint}>이 달에는 여행이 없어요.</p>
      ) : (
        <ul className={styles.monthTrips}>
          {rows.map((trip) => {
            const status = statusById.get(trip.id) ?? 'upcoming';
            const range = formatRangeShort(trip.startDate, trip.endDate);
            const pill = status === 'upcoming' ? (formatDday(today, trip.startDate) ?? '예정') : status === 'ongoing' ? '여행 중' : '다녀옴';
            return (
              <li key={trip.id}>
                <Link to={`/plan?trip=${trip.id}`} className={styles.monthTrip}>
                  <Cover src={tripCoverRef(trip, photos)} seed={trip.name} variant="thumb" className={styles.monthTripThumb} />
                  <span className={styles.monthTripText}>
                    <span className={styles.monthTripName}>{trip.name}</span>
                    <span className={styles.monthTripSub}>
                      {range} · 일정 {trip.schedule.length}
                      {trip.isSample ? ' · 샘플' : ''}
                    </span>
                  </span>
                  <StatusPill tone={status === 'past' ? 'pink' : trip.id === firstUpcoming || status === 'ongoing' ? 'lime' : 'chip'}>{pill}</StatusPill>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
