import { type KeyboardEvent, memo, useEffect, useMemo, useRef } from 'react';
import { type CalendarCell, type DateIndex, type DayEntry, entryFor, monthWeeks, tripsInRange, weekLayout } from '@/domain/calendar';
import { type LocalDate, addDays, addMonths, formatMonthDay, parseDate, weekday, weekdayKo } from '@/domain/date';
import { Cover, cx } from '@/ui';
import styles from './calendar.module.css';

export interface BarTrip {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isSample: boolean;
  /** 같이 쓰는 여행 (막대 이름 앞에 "함께 편집 · ") */
  shared?: boolean;
  past: boolean;
  cover?: string;
}

const WEEKDAY_HEAD = ['일', '월', '화', '수', '목', '금', '토'] as const;

interface DayCellProps {
  cell: CalendarCell;
  entry: DayEntry;
  tripNames: string;
  isToday: boolean;
  isSelected: boolean;
  isCursor: boolean;
  overflow: number;
  startTrip?: BarTrip;
  onPick: (date: LocalDate) => void;
}

const DayCell = memo(function DayCell({ cell, entry, tripNames, isToday, isSelected, isCursor, overflow, startTrip, onPick }: DayCellProps) {
  const { d } = parseDate(cell.date);
  const parts = [`${d} ${weekdayKo(cell.date)}요일, ${formatMonthDay(cell.date)}`];
  if (isToday) parts.push('오늘');
  if (tripNames) parts.push(`여행 ${tripNames}`);
  if (entry.items.length > 0) parts.push(`일정 ${entry.items.length}개`);
  if (entry.visits.length > 0) parts.push(`방문 기록 ${entry.visits.length}개`);
  return (
    <div
      role="gridcell"
      tabIndex={isCursor ? 0 : -1}
      aria-selected={isSelected}
      aria-current={isToday ? 'date' : undefined}
      aria-label={parts.join(', ')}
      data-date={cell.date}
      className={cx(styles.cell, !cell.inMonth && styles.outside, isSelected && styles.selected)}
      onClick={() => onPick(cell.date)}
    >
      <span className={cx(styles.num, isToday && styles.today)} aria-hidden="true">
        {d}
      </span>
      {startTrip ? (
        <span className={styles.startThumb} aria-hidden="true">
          <Cover src={startTrip.cover} seed={startTrip.name} variant="thumb" />
        </span>
      ) : null}
      {entry.items.length > 0 || entry.visits.length > 0 || overflow > 0 ? (
        <span className={styles.counts} aria-hidden="true">
          {entry.items.length > 0 ? (
            <span className={styles.count} data-n={entry.items.length}>
              <i className={cx(styles.dot, styles.dotPlan)} />
            </span>
          ) : null}
          {entry.visits.length > 0 ? (
            <span className={styles.count} data-n={entry.visits.length}>
              <i className={cx(styles.dot, styles.dotVisit)} />
            </span>
          ) : null}
          {overflow > 0 ? <span className={styles.more} data-n={`+${overflow}`} /> : null}
        </span>
      ) : null}
    </div>
  );
});

interface MonthGridProps {
  year: number;
  month: number;
  index: DateIndex;
  trips: readonly BarTrip[];
  tripsById: ReadonlyMap<string, BarTrip>;
  today: LocalDate;
  cursor: LocalDate;
  selected: LocalDate | null;
  onCursor: (date: LocalDate) => void;
  onPick: (date: LocalDate) => void;
}

/** 일~토 달력 격자 (role=grid). 화살표·Home/End·PageUp/PageDown으로 움직이고 Enter/Space로 골라요. */
export function MonthGrid({ year, month, index, trips, tripsById, today, cursor, selected, onCursor, onPick }: MonthGridProps) {
  const weeks = useMemo(() => monthWeeks(year, month), [year, month]);
  const layouts = useMemo(() => {
    const first = weeks[0]?.[0]?.date ?? '';
    const lastWeek = weeks[weeks.length - 1];
    const last = lastWeek?.[lastWeek.length - 1]?.date ?? '';
    const near = tripsInRange(trips, first, last);
    return weeks.map((week) => weekLayout(week, near));
  }, [weeks, trips]);

  const startOf = useMemo(() => {
    const map = new Map<string, BarTrip>();
    for (const trip of trips) if (!map.has(trip.startDate)) map.set(trip.startDate, trip);
    return map;
  }, [trips]);

  const gridRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus();
  }, [cursor, year, month]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: LocalDate;
    switch (event.key) {
      case 'ArrowLeft':
        next = addDays(cursor, -1);
        break;
      case 'ArrowRight':
        next = addDays(cursor, 1);
        break;
      case 'ArrowUp':
        next = addDays(cursor, -7);
        break;
      case 'ArrowDown':
        next = addDays(cursor, 7);
        break;
      case 'Home':
        next = addDays(cursor, -weekday(cursor));
        break;
      case 'End':
        next = addDays(cursor, 6 - weekday(cursor));
        break;
      case 'PageUp':
        next = addMonths(cursor, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        next = addMonths(cursor, event.shiftKey ? 12 : 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        onPick(cursor);
        return;
      default:
        return;
    }
    event.preventDefault();
    focusPending.current = true;
    onCursor(next);
  };

  return (
    <div ref={gridRef} role="grid" aria-label={`${year}년 ${month}월 달력`} className={styles.grid} onKeyDown={onKeyDown}>
      <div role="row" className={styles.weekdays}>
        {WEEKDAY_HEAD.map((label) => (
          <div key={label} role="columnheader" aria-label={`${label}요일`} className={styles.weekday}>
            {label}
          </div>
        ))}
      </div>
      {weeks.map((week, weekIndex) => {
        const layout = layouts[weekIndex];
        return (
          <div role="row" key={week[0]?.date} className={styles.week}>
            {week.map((cell, col) => {
              const entry = entryFor(index, cell.date);
              const names = entry.tripIds.map((id) => tripsById.get(id)?.name).filter(Boolean).join(', ');
              return (
                <DayCell
                  key={cell.date}
                  cell={cell}
                  entry={entry}
                  tripNames={names}
                  isToday={cell.date === today}
                  isSelected={cell.date === selected}
                  isCursor={cell.date === cursor}
                  overflow={layout?.overflow[col] ?? 0}
                  startTrip={startOf.get(cell.date)}
                  onPick={onPick}
                />
              );
            })}
            <div className={styles.bars} aria-hidden="true">
              {layout?.segments.map((segment) => {
                const trip = tripsById.get(segment.tripId);
                if (!trip) return null;
                const label = `${trip.shared ? '함께 편집 · ' : ''}${trip.isSample ? '샘플 · ' : ''}${trip.name}`;
                return (
                  <span
                    key={`${segment.tripId}-${segment.lane}`}
                    className={cx(styles.bar, trip.past && styles.barPast, segment.continuesBefore && styles.barBefore, segment.continuesAfter && styles.barAfter)}
                    style={{ gridColumn: `${segment.startCol + 1} / ${segment.endCol + 2}`, gridRow: segment.lane + 1 }}
                    title={label}
                  >
                    <span className={styles.barText}>{label}</span>
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
