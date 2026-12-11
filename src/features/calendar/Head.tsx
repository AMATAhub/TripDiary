import { useMemo } from 'react';
import { type LocalDate, formatDday } from '@/domain/date';
import { selectHome } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Nothing, skinned } from '@/parts';
import { StatStrip } from '@/ui';
import styles from './calendar.module.css';

interface HeadProps {
  trips: readonly Trip[];
  today: LocalDate;
  now: Date;
}

/** (새 디자인) 캘린더 위 숫자 요약: 이번 달 여행 · 올해 여행 · 다음 여행까지 */
function CalendarHeadTripi({ trips, today, now }: HeadProps) {
  const items = useMemo(() => {
    const month = today.slice(0, 7);
    const year = today.slice(0, 4);
    const thisMonth = trips.filter((trip) => trip.startDate.slice(0, 7) <= month && trip.endDate.slice(0, 7) >= month).length;
    const thisYear = trips.filter((trip) => trip.startDate.slice(0, 4) === year || trip.endDate.slice(0, 4) === year).length;
    const { ongoing, next } = selectHome(trips, now);
    const nextText = ongoing ? '여행 중' : next ? (formatDday(today, next.startDate) ?? '-') : '없음';
    return [
      { label: '이번 달 여행', value: thisMonth, unit: '개' },
      { label: '올해 여행', value: thisYear, unit: '개' },
      { label: '다음 여행', value: nextText },
    ];
  }, [trips, today, now]);
  return <StatStrip label="캘린더 요약" items={items} className={styles.head} />;
}

/** 캘린더 위쪽: 옛 디자인은 없음 (조각 id calendar.head) */
export const CalendarHead = skinned('calendar.head', { classic: Nothing, tripi: CalendarHeadTripi });
