import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { buildDateIndex, entryFor, monthWeeks } from '@/domain/calendar';
import { type LocalDate, addDays, addMonths, formatDayNumber, formatMonthDayWeek, formatTimeKo, parseDate, weekday } from '@/domain/date';
import { tripDayNumber, tripStatus } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { cx } from '@/ui';
import styles from './home.module.css';

const WEEKDAY_HEAD = ['일', '월', '화', '수', '목', '금', '토'] as const;

interface Props {
  trips: readonly Trip[];
  now: Date;
  today: LocalDate;
  /** 키보드 커서(보고 있는 달을 정해요) */
  cursor: LocalDate;
  /** 상세에 보여 줄 날짜 */
  selected: LocalDate | null;
  onCursor: (date: LocalDate) => void;
  onSelect: (date: LocalDate) => void;
}

/** 홈 캘린더의 "날짜별 보기": 한 달 격자 + 고른 날의 여행·일정. 모든 날짜가 버튼이고, 화살표 키로 옮겨 다녀요(roving tabindex). */
export function CalendarMonth({ trips, now, today, cursor, selected, onCursor, onSelect }: Props) {
  const { y, m } = parseDate(cursor);
  const weeks = useMemo(() => monthWeeks(y, m), [y, m]);
  const index = useMemo(() => buildDateIndex(trips.filter((trip) => !trip.archived)), [trips]);
  const byId = useMemo(() => new Map(trips.map((trip) => [trip.id, trip] as const)), [trips]);
  const gridRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus();
  }, [cursor]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: LocalDate;
    switch (event.key) {
      case 'ArrowLeft': next = addDays(cursor, -1); break;
      case 'ArrowRight': next = addDays(cursor, 1); break;
      case 'ArrowUp': next = addDays(cursor, -7); break;
      case 'ArrowDown': next = addDays(cursor, 7); break;
      case 'Home': next = addDays(cursor, -weekday(cursor)); break;
      case 'End': next = addDays(cursor, 6 - weekday(cursor)); break;
      case 'PageUp': next = addMonths(cursor, -1); break;
      case 'PageDown': next = addMonths(cursor, 1); break;
      default: return;
    }
    event.preventDefault();
    focusPending.current = true;
    onCursor(next);
  };

  const entry = selected ? entryFor(index, selected) : null;

  return (
    <div className={styles.monthView}>
      <div ref={gridRef} role="group" aria-label={`${y}년 ${m}월 날짜`} className={styles.dateGrid} onKeyDown={onKeyDown}>
        {WEEKDAY_HEAD.map((label) => (
          <span key={label} className={styles.dateHead} aria-hidden="true">
            {label}
          </span>
        ))}
        {weeks.flat().map((cell) => {
          if (!cell.inMonth) return <span key={cell.date} className={styles.dateBlank} aria-hidden="true" />;
          const { d } = parseDate(cell.date);
          const dayEntry = entryFor(index, cell.date);
          const dayTrips = dayEntry.tripIds.map((id) => byId.get(id)).filter((trip): trip is Trip => !!trip);
          const past = dayTrips.some((trip) => tripStatus(trip, now) === 'past');
          const planned = dayTrips.some((trip) => tripStatus(trip, now) !== 'past');
          const parts = [`${m}월 ${d}일`];
          if (cell.date === today) parts.push('오늘');
          for (const trip of dayTrips) {
            const day = tripDayNumber(trip, cell.date);
            parts.push(`${trip.name}${day ? ` ${formatDayNumber(day)}` : ''}`);
          }
          return (
            <button
              key={cell.date}
              type="button"
              data-date={cell.date}
              tabIndex={cell.date === cursor ? 0 : -1}
              aria-label={parts.join(', ')}
              aria-pressed={cell.date === selected}
              aria-current={cell.date === today ? 'date' : undefined}
              className={cx(styles.dateCell, cell.date === selected && styles.dateSelected, cell.date === today && styles.dateToday)}
              onClick={() => {
                onCursor(cell.date);
                onSelect(cell.date);
              }}
            >
              <span aria-hidden="true">{d}</span>
              <span className={styles.dateMarks} aria-hidden="true">
                {past ? <i className={cx(styles.dateMark, styles.dateMarkPast)} /> : null}
                {planned ? <i className={cx(styles.dateMark, styles.dateMarkPlan)} /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <section className={styles.dateDetail} aria-label="고른 날짜의 일정" aria-live="polite">
        {selected && entry ? (
          <>
            <h3 className={styles.dateDetailTitle}>{formatMonthDayWeek(selected)}</h3>
            {entry.tripIds.length === 0 ? <p className={styles.dateEmpty}>이 날은 여행이 없어요</p> : null}
            <ul className={styles.dateList}>
              {entry.tripIds.map((id) => {
                const trip = byId.get(id);
                if (!trip) return null;
                const day = tripDayNumber(trip, selected);
                const past = tripStatus(trip, now) === 'past';
                return (
                  <li key={id}>
                    <Link to={`${past ? '/diary' : '/plan'}?trip=${trip.id}&date=${selected}`} className={styles.dateTrip}>
                      <i className={cx(styles.dateMark, past ? styles.dateMarkPast : styles.dateMarkPlan)} aria-hidden="true" />
                      <span className={styles.dateTripName}>{trip.name}</span>
                      {day ? <span className={styles.dateTripDay}>{formatDayNumber(day)}</span> : null}
                    </Link>
                    <ul className={styles.dateItems}>
                      {entry.items
                        .filter((item) => item.tripId === id)
                        .map((item) => (
                          <li key={item.id}>
                            {formatTimeKo(item.start)} {item.placeName}
                          </li>
                        ))}
                      {entry.visits
                        .filter((visit) => visit.tripId === id)
                        .map((visit) => (
                          <li key={visit.id}>방문 기록 · {visit.title}</li>
                        ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className={styles.dateEmpty}>날짜를 고르면 그날의 여행과 일정이 보여요</p>
        )}
      </section>
    </div>
  );
}
