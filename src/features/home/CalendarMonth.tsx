import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { buildDateIndex, entryFor, monthWeeks } from '@/domain/calendar';
import { type LocalDate, addDays, addMonths, diffDays, endOfMonth, formatDayNumber, formatMonthDayWeek, formatTimeKo, minDate, parseDate, weekday, weekdayKo } from '@/domain/date';
import { tripDayNumber, tripStatus } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { cx } from '@/ui';
import styles from './home.module.css';

const WEEKDAY_HEAD = ['일', '월', '화', '수', '목', '금', '토'] as const;
/** 한 날짜 칸에 쌓는 띠 수(넘치면 "+n"). 데스크톱은 카드가 낮아서 1줄이에요. */
const BAND_LANES = 2;
const COMPACT_QUERY = '(min-width: 1200px)';

function useCompact(): boolean {
  const [compact, setCompact] = useState(() => globalThis.matchMedia?.(COMPACT_QUERY).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(COMPACT_QUERY);
    if (!media) return;
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return compact;
}

/** 이 달에 걸친 여행마다 줄 번호를 정해요(여행이 이어지는 동안 같은 줄을 써서 띠가 끊기지 않아요). */
function bandLanes(trips: readonly Trip[], firstDay: LocalDate, lastDay: LocalDate): Map<string, number> {
  const lanes = new Map<string, number>();
  const ends: string[] = [];
  const visible = trips
    .filter((trip) => !trip.archived && trip.startDate <= lastDay && trip.endDate >= firstDay)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
  for (const trip of visible) {
    let lane = ends.findIndex((end) => end < trip.startDate);
    if (lane === -1) lane = ends.length;
    ends[lane] = trip.endDate;
    lanes.set(trip.id, lane);
  }
  return lanes;
}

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
  /** 새 디자인의 작은 달력: 고른 날이 없을 때 안내 문구를 숨기고, 띠 줄을 넘긴 여행은 "+n" 글자 대신 칸 맨 아래 얇은 줄로 그려요(숫자 사이에 끼지 않게) */
  quiet?: boolean;
  /** 한 칸에 쌓는 띠 수를 정해요(없으면 화면 폭에 따라 1~2줄) */
  lanes?: number;
}

/** 홈 캘린더의 "날짜별 보기": 한 달 격자 + 고른 날의 여행·일정. 모든 날짜가 버튼이고, 화살표 키로 옮겨 다녀요(roving tabindex). */
export function CalendarMonth({ trips, now, today, cursor, selected, onCursor, onSelect, quiet, lanes }: Props) {
  const { y, m } = parseDate(cursor);
  const weeks = useMemo(() => monthWeeks(y, m), [y, m]);
  const index = useMemo(() => buildDateIndex(trips.filter((trip) => !trip.archived)), [trips]);
  const byId = useMemo(() => new Map(trips.map((trip) => [trip.id, trip] as const)), [trips]);
  const compact = useCompact();
  const bandLaneCount = lanes ?? (compact ? 1 : BAND_LANES);
  const laneOf = useMemo(() => bandLanes(trips, `${y}-${String(m).padStart(2, '0')}-01`, endOfMonth(`${y}-${String(m).padStart(2, '0')}-01`)), [trips, y, m]);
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
  // 얇은 줄이 필요한 달만 띠를 조금 올려요(한 줄이라도 넘치면 달 전체의 띠 높이가 같아야 이어져 보여요)
  const thinLines = !!quiet && [...laneOf.values()].some((lane) => lane >= bandLaneCount);
  // 띠가 두 줄인 달은 위 띠가 날짜 숫자에 닿지 않게 칸을 조금 높여요
  const twoLanes = !!quiet && bandLaneCount > 1 && [...laneOf.values()].some((lane) => lane === 1);

  return (
    <div className={styles.monthView}>
      <div ref={gridRef} role="group" aria-label={`${y}년 ${m}월 날짜`} className={cx(styles.dateGrid, twoLanes && styles.dateGridTwo, thinLines && styles.dateGridThin)} onKeyDown={onKeyDown}>
        {WEEKDAY_HEAD.map((label) => (
          <span key={label} className={styles.dateHead} aria-hidden="true">
            {label}
          </span>
        ))}
        {weeks.flat().map((cell, cellIndex) => {
          if (!cell.inMonth) return <span key={cell.date} className={styles.dateBlank} aria-hidden="true" />;
          const { d } = parseDate(cell.date);
          const column = cellIndex % 7;
          const dayEntry = entryFor(index, cell.date);
          const dayTrips = dayEntry.tripIds.map((id) => byId.get(id)).filter((trip): trip is Trip => !!trip);
          // 보이는 숫자로 이름을 시작해요(큰 캘린더 MonthGrid와 같은 꼴)
          const parts = [`${d} ${weekdayKo(cell.date)}요일, ${m}월 ${d}일`];
          if (cell.date === today) parts.push('오늘');
          for (const trip of dayTrips) {
            const day = tripDayNumber(trip, cell.date);
            parts.push(`${trip.name}${day ? ` ${formatDayNumber(day)}` : ''}`);
          }
          const monthEnd = endOfMonth(cell.date);
          const bands = Array.from({ length: bandLaneCount }, (_, lane) => dayTrips.find((trip) => laneOf.get(trip.id) === lane));
          const hiddenTrips = dayTrips.filter((trip) => (laneOf.get(trip.id) ?? 0) >= bandLaneCount);
          const extra = quiet ? 0 : hiddenTrips.length;
          const thin = quiet ? hiddenTrips[0] : undefined;
          return (
            <button
              key={cell.date}
              type="button"
              data-date={cell.date}
              tabIndex={cell.date === cursor ? 0 : -1}
              aria-pressed={cell.date === selected}
              aria-current={cell.date === today ? 'date' : undefined}
              className={cx(styles.dateCell, cell.date === selected && styles.dateSelected, cell.date === today && styles.dateToday)}
              onClick={() => {
                onCursor(cell.date);
                onSelect(cell.date);
              }}
            >
              {/* 이름은 숨긴 글로 줘요(aria-label 대신): 띠 위 여행 이름이 보이는 글자로 잡혀 이름과 어긋나지 않게(label-content-name-mismatch) */}
              <span className="sr-only">{parts.join(', ')}</span>
              <span className={styles.dateNumber} aria-hidden="true">{d}</span>
              {extra > 0 ? (
                <span className={styles.dateMore} aria-hidden="true">
                  +{extra}
                </span>
              ) : null}
              {thin ? (
                <span
                  aria-hidden="true"
                  className={cx(styles.bandThin, tripStatus(thin, now) === 'past' ? styles.bandPast : styles.bandThinPlan, (cell.date === thin.startDate || column === 0) && styles.bandLeft, (cell.date === thin.endDate || column === 6 || cell.date === monthEnd) && styles.bandRight)}
                />
              ) : null}
              {bands.map((trip, lane) => {
                if (!trip) return null;
                const past = tripStatus(trip, now) === 'past';
                const isStart = cell.date === trip.startDate;
                const isEnd = cell.date === trip.endDate;
                const roundLeft = isStart || column === 0;
                const roundRight = isEnd || column === 6 || cell.date === monthEnd;
                // 이 줄(주)에서 띠가 처음 보이는 날 — 여행 이름을 적어요
                const firstInRow = isStart || column === 0 || parseDate(cell.date).d === 1;
                const span = Math.min(diffDays(cell.date, minDate(trip.endDate, minDate(monthEnd, addDays(cell.date, 6 - column)))) + 1, 7);
                return (
                  <span
                    key={trip.id}
                    aria-hidden="true"
                    className={cx(styles.band, past ? styles.bandPast : styles.bandPlan, roundLeft && styles.bandLeft, roundRight && styles.bandRight)}
                    style={{ bottom: `calc(var(--band-gap) + ${lane} * (var(--band-h) + 2px))` }}
                  >
                    {firstInRow ? (
                      <span className={styles.bandLabel} style={{ width: `calc(${span * 100}% + ${(span - 1) * 2}px - 16px)` }}>
                        {trip.name}
                      </span>
                    ) : null}
                  </span>
                );
              })}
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
        ) : quiet ? null : (
          <p className={styles.dateEmpty}>날짜를 고르면 그날의 여행과 일정이 보여요</p>
        )}
      </section>
    </div>
  );
}
