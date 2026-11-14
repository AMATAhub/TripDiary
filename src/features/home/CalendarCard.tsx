import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { addMonths, dateInTimeZone, deviceTimeZone, formatDate, formatRangeShort, parseDate } from '@/domain/date';
import { defaultTimelineStart, layoutTimeline, timelineWindow, tripCoverRef, tripStatus } from '@/domain/trip';
import { Card, CardHead, Cover, IconButton, cx } from '@/ui';
import styles from './home.module.css';

const LANE_HEIGHT = 46;

/** ② 캘린더: 6개월 가로 타임라인. 여행 칩은 실제 시작일 위치에, 겹치면 계단식으로. */
export function CalendarCard() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const today = dateInTimeZone(now, deviceTimeZone());
  const [start, setStart] = useState(() => defaultTimelineStart(today));
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const window = useMemo(() => timelineWindow(start), [start]);
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.('(max-width: 767px)').matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  // 좁은 화면에서는 칩이 더 넓은 비율을 차지해요 → 겹침 계산도 그 폭으로.
  const chipSpan = narrow ? 0.4 : 0.27;
  const chips = useMemo(() => layoutTimeline(trips, window, chipSpan), [trips, window, chipSpan]);
  const first = window.months[0];
  const last = window.months[window.months.length - 1];
  const todayYm = parseDate(today);
  const year = first?.year ?? todayYm.y;
  const years = useMemo(() => {
    const set = new Set<number>([todayYm.y - 1, todayYm.y, todayYm.y + 1, year]);
    for (const trip of trips) {
      set.add(parseDate(trip.startDate).y);
      set.add(parseDate(trip.endDate).y);
    }
    return [...set].sort((a, b) => a - b);
  }, [trips, todayYm.y, year]);

  const move = (months: number) => {
    setDirection(months > 0 ? 'next' : 'prev');
    setStart((current) => addMonths(current, months));
  };
  const todayIndex = window.months.findIndex((month) => month.year === todayYm.y && month.month === todayYm.m);
  const emptyOffset = todayIndex >= 0 ? (todayIndex + 0.1) / 6 : 0.38;

  return (
    <Card labelledBy="home-calendar">
      <CardHead
        icon={CalendarDays}
        title="캘린더"
        id="home-calendar"
        right={
          <select
            className={styles.yearSelect}
            aria-label="연도 선택"
            value={year}
            onChange={(event) => {
              const next = Number(event.target.value);
              setDirection(next >= year ? 'next' : 'prev');
              setStart(formatDate({ y: next, m: first?.month ?? 1, d: 1 }));
            }}
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        }
      />
      <div className={styles.period}>
        <IconButton icon={ChevronLeft} label="이전 6개월" variant="bare" size="sm" onClick={() => move(-6)} />
        <p className={styles.periodLabel} aria-live="polite">
          {first && last ? `${first.year !== last.year ? `${first.year}년 ` : ''}${first.month}월 – ${last.year !== first.year ? `${last.year}년 ` : ''}${last.month}월` : ''}
        </p>
        <IconButton icon={ChevronRight} label="다음 6개월" variant="bare" size="sm" onClick={() => move(6)} />
      </div>
      <div className={styles.timeline}>
        <div className={styles.months} aria-hidden="true">
          {window.months.map((month) => (
            <span key={`${month.year}-${month.month}`} className={cx(styles.month, month.year === todayYm.y && month.month === todayYm.m && styles.monthNow)}>
              {month.label}
            </span>
          ))}
        </div>
        <ul className={cx(styles.lanes, direction === 'prev' && styles.lanesBack)} key={start} aria-label="이 기간의 여행">
          {chips.map(({ trip, offset, lane }) => {
            const status = tripStatus(trip, now);
            return (
              <li key={trip.id}>
                <Link
                  to={status === 'past' ? `/diary?trip=${trip.id}` : `/plan?trip=${trip.id}`}
                  className={cx(styles.tripChip, status === 'past' && styles.tripChipPast)}
                  style={{ left: `${offset * 100}%`, top: lane * LANE_HEIGHT, width: `${(chipSpan - 0.01) * 100}%` }}
                >
                  <span className={styles.tripChipText}>
                    <span className={styles.tripChipName}>{trip.name}</span>
                    {' '}
                    <span className={styles.tripChipDate}>{formatRangeShort(trip.startDate, trip.endDate)}</span>
                    {trip.isSample ? <span className="sr-only"> 샘플 여행</span> : null}
                  </span>
                  <Cover src={tripCoverRef(trip, photos)} seed={trip.name} variant="thumb" className={styles.tripChipThumb} />
                </Link>
              </li>
            );
          })}
          {trips.length === 0 ? (
            <li>
              <Link to="/trips/new" className={cx(styles.tripChip, styles.tripChipDashed)} style={{ left: `${emptyOffset * 100}%`, top: 0 }}>
                첫 여행 놓기
              </Link>
            </li>
          ) : null}
        </ul>
        <div className={styles.calendarFoot}>
          <Link to="/calendar" className={styles.textLink}>
            날짜별 달력
          </Link>
        </div>
      </div>
    </Card>
  );
}
