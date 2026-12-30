import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type LocalDate, addDays, formatMonthDayWeek, parseDate, formatDayNumber } from '@/domain/date';
import { zoneLabel } from '@/domain/zoneLabel';
import { tripDayNumber } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { IconButton, cx } from '@/ui';
import styles from './diary.module.css';

interface Props {
  trip: Trip;
  date: LocalDate;
  dates: readonly LocalDate[];
  recorded: ReadonlySet<LocalDate>;
  today: LocalDate;
  onDate: (date: LocalDate) => void;
}

/** N일 차 이동: 이전·다음 + 날짜 칩 (기록 있는 날은 분홍 점) */
export function DayNav({ trip, date, dates, recorded, today, onDate }: Props) {
  const rail = useRef<HTMLDivElement>(null);
  const day = tripDayNumber(trip, date);
  const first = date <= trip.startDate;
  const last = date >= trip.endDate;

  useEffect(() => {
    // 페이지는 움직이지 않고 칩 줄만 가로로 맞춰요
    const box = rail.current;
    const current = box?.querySelector<HTMLElement>('[aria-current="date"]');
    if (box && current) box.scrollTo({ left: current.offsetLeft - box.clientWidth / 2 + current.clientWidth / 2 });
  }, [date]);

  return (
    <nav className={styles.dayNav} aria-label="여행 날짜 이동">
      <div className={styles.dayHead}>
        <IconButton icon={ChevronLeft} label="이전 날" disabled={first} onClick={() => onDate(addDays(date, -1))} />
        <div className={styles.dayTitle}>
          <p className={styles.dayNumber}>{day ? formatDayNumber(day) : '기간 밖'}</p>
          <p className={styles.dayDate}>
            {formatMonthDayWeek(date)}
            {date === today ? <span className={styles.todayTag}>오늘</span> : null}
          </p>
          <p className={styles.dayZone}>{zoneLabel(trip.timezone, trip.destinations, date)} 기준</p>
        </div>
        <IconButton icon={ChevronRight} label="다음 날" disabled={last} onClick={() => onDate(addDays(date, 1))} />
      </div>
      {dates.length > 1 ? (
        <div className={styles.dayRail} ref={rail}>
          {dates.map((value, index) => {
            const { m, d, y } = parseDate(value);
            const has = recorded.has(value);
            return (
              <button
                key={value}
                type="button"
                className={cx(styles.dayChip, value === date && styles.dayChipActive)}
                aria-current={value === date ? 'date' : undefined}
                aria-label={`${formatDayNumber(index + 1, true)} ${m}.${d}, ${formatDayNumber(index + 1)}, ${y}년 ${m}월 ${d}일${has ? ', 기록 있음' : ''}`}
                onClick={() => onDate(value)}
              >
                <span className={styles.dayChipNum}>{formatDayNumber(index + 1, true)}</span>{' '}
                <span>
                  {m}.{d}
                </span>
                {has ? <span className={styles.dayDot} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </nav>
  );
}
