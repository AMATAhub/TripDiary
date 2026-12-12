import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { addMonths, dateInTimeZone, deviceTimeZone, formatDday, formatRangeShort, parseDate } from '@/domain/date';
import { tripCoverRef, tripStatus } from '@/domain/trip';
import { Card, CardHead, Cover, IconButton, StatusPill, cx } from '@/ui';
import { CalendarMonth } from './CalendarMonth';
import styles from './home.module.css';

/** 다가오는 여행 줄 목록에 보여 줄 수(좁은 화면은 2줄: 홈이 너무 길어지지 않게) */
const UPCOMING_ROWS = 3;
const UPCOMING_ROWS_NARROW = 2;
const NARROW_QUERY = '(max-width: 767px)';

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.(NARROW_QUERY).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(NARROW_QUERY);
    if (!media) return;
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

/**
 * ② 캘린더(새 디자인, 조각 home.calendar): 접지 않는 작은 달력 + 다가오는 여행 줄 목록.
 * 달력은 다음 여행이 있는 달부터 보여 주고, 여행 기간은 색 띠로 칠해요(날짜를 누르면 그날 일정).
 */
export function CalendarCardTripi() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const today = dateInTimeZone(now, deviceTimeZone());
  const upcoming = useMemo(
    () =>
      trips
        .filter((trip) => {
          if (trip.archived) return false;
          const status = tripStatus(trip, now);
          return status === 'upcoming' || status === 'ongoing';
        })
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [trips, now],
  );
  const nextTrip = upcoming[0];
  // 다음 여행이 있으면 그 달부터, 없으면 이번 달
  const [cursor, setCursor] = useState(() => (nextTrip && nextTrip.startDate > today ? nextTrip.startDate : today));
  const [selected, setSelected] = useState<string | null>(null);
  const { y, m } = parseDate(cursor);
  const narrow = useNarrow();
  const shown = upcoming.slice(0, narrow ? UPCOMING_ROWS_NARROW : UPCOMING_ROWS);

  return (
    <Card labelledBy="home-calendar" className={cx(styles.calendarCard, styles.calTripi)}>
      <CardHead
        icon={CalendarDays}
        title="캘린더"
        id="home-calendar"
        right={
          <Link to="/calendar" className={styles.textLink}>
            달력 크게
          </Link>
        }
      />
      <div className={styles.calTripiBody}>
        <div className={styles.period}>
          <IconButton icon={ChevronLeft} label="이전 달" variant="bare" size="sm" onClick={() => setCursor((current) => addMonths(current, -1))} />
          <p className={styles.periodLabel} aria-live="polite">
            {y}년 {m}월
          </p>
          <IconButton icon={ChevronRight} label="다음 달" variant="bare" size="sm" onClick={() => setCursor((current) => addMonths(current, 1))} />
        </div>
        <CalendarMonth trips={trips} now={now} today={today} cursor={cursor} selected={selected} onCursor={setCursor} onSelect={(date) => setSelected((current) => (current === date ? null : date))} quiet lanes={narrow ? 1 : 2} />
        <section className={styles.upcoming} aria-labelledby="home-upcoming">
          <p className={styles.upcomingHead}>
            <span id="home-upcoming">다가오는 여행 {upcoming.length}</span>
            {upcoming.length > 0 ? (
              <Link to="/trips?filter=upcoming" className={styles.textLink}>
                모두
              </Link>
            ) : null}
          </p>
          {trips.length === 0 ? (
            <Link to="/trips/new" className={cx(styles.upcomingRow, styles.upcomingEmpty)}>
              첫 여행 놓기
            </Link>
          ) : shown.length === 0 ? (
            <p className={styles.dateEmpty}>
              다가오는 여행이 없어요.{' '}
              <Link to="/trips/new" className={styles.textLink}>
                새 여행 만들기
              </Link>
            </p>
          ) : (
            <ul className={styles.upcomingList} aria-label="다가오는 여행">
              {shown.map((trip, index) => {
                const range = formatRangeShort(trip.startDate, trip.endDate);
                const dday = formatDday(today, trip.startDate);
                const city = trip.destinations[0]?.city;
                return (
                  <li key={trip.id}>
                    <Link to={`/plan?trip=${trip.id}`} className={styles.upcomingRow} title={`${trip.name} · ${range}`}>
                      <Cover src={tripCoverRef(trip, photos)} seed={trip.name} variant="thumb" className={styles.upcomingThumb} />
                      <span className={styles.upcomingText}>
                        <span className={styles.upcomingName}>{trip.name}</span>
                        <span className={styles.upcomingSub}>
                          {range}
                          {city ? ` · ${city}` : ''}
                          {trip.isSample ? ' · 샘플' : ''}
                        </span>
                      </span>
                      <StatusPill tone={index === 0 ? 'lime' : 'chip'}>{dday ?? '여행 중'}</StatusPill>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Card>
  );
}
