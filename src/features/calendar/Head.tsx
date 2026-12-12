import type { ReactNode } from 'react';
import { skinned } from '@/parts';
import { Button, PageHeader } from '@/ui';
import styles from './calendar.module.css';

interface HeadProps {
  /** 달 이동(‹ 연도 · 월 ›). 새 디자인에서만 머리말에 올라와요 */
  nav: ReactNode;
  /** 여행 고르기. 새 디자인에서만 머리말 오른쪽 끝에 와요 */
  filter: ReactNode;
  onToday: () => void;
}

/** 옛 디자인: 제목과 "오늘"만. 달 이동·여행 고르기는 달력 카드 안에 있어요 */
function CalendarHeadClassic({ onToday }: HeadProps) {
  return (
    <PageHeader
      title="캘린더"
      actions={
        <Button size="sm" onClick={onToday}>
          오늘
        </Button>
      }
    />
  );
}

/** (새 디자인) 한 줄 머리말: 제목 옆에 ‹ 2026년 12월 ›와 "오늘", 오른쪽 끝에 여행 고르기 */
function CalendarHeadTripi({ nav, filter, onToday }: HeadProps) {
  return (
    <header className={styles.headRow}>
      <h1 className={styles.headTitle}>캘린더</h1>
      <div className={styles.headNav}>{nav}</div>
      <Button size="sm" onClick={onToday} className={styles.headToday}>
        오늘
      </Button>
      {filter ? <div className={styles.headFilter}>{filter}</div> : null}
    </header>
  );
}

/** 캘린더 위쪽 (조각 id calendar.head). 새 디자인이면 달력 카드 안 이동 줄이 여기로 올라와요 */
export const CalendarHead = skinned('calendar.head', { classic: CalendarHeadClassic, tripi: CalendarHeadTripi });
