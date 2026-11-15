import type { ComponentType } from 'react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useAppState } from '@/data/hooks';
import { Skeleton, cx } from '@/ui';
import { AccountCard } from './AccountCard';
import { CalendarCard } from './CalendarCard';
import { MapCard } from './MapCard';
import { NextTripCard } from './NextTripCard';
import { RegionGuideCard } from './RegionGuideCard';
import styles from './home.module.css';

interface HomeCard {
  id: string;
  /** 실패했을 때 보여 줄 이름 ("지도를 불러오지 못했어요") */
  label: string;
  row: 1 | 2;
  slotClass: string | undefined;
  Component: ComponentType;
}

/**
 * 홈 카드 목록. 새 카드를 추가하려면 컴포넌트를 만들고 여기에 한 줄 넣어요.
 * (열 비율은 home.module.css의 .row1 / .row2에서 정해요 — README "홈 카드 추가하는 법")
 */
export const HOME_CARDS: readonly HomeCard[] = [
  { id: 'account', label: '내 계정을', row: 1, slotClass: styles.slotAccount, Component: AccountCard },
  { id: 'calendar', label: '캘린더를', row: 1, slotClass: styles.slotCalendar, Component: CalendarCard },
  { id: 'next', label: '다음 여행을', row: 1, slotClass: styles.slotNext, Component: NextTripCard },
  // 지난 여행은 다이어리 책장(/diary)에서 봐요. 이 자리는 나라·지역별 명소·축제 둘러보기예요.
  { id: 'region', label: '지역 둘러보기를', row: 2, slotClass: styles.slotRegion, Component: RegionGuideCard },
  { id: 'map', label: '지도를', row: 2, slotClass: styles.slotMap, Component: MapCard },
];

function Row({ row, loading }: { row: 1 | 2; loading: boolean }) {
  return (
    <div className={row === 1 ? styles.row1 : styles.row2}>
      {HOME_CARDS.filter((card) => card.row === row).map(({ id, label, slotClass, Component }) => (
        <div key={id} className={cx(styles.slot, slotClass)}>
          {loading ? (
            <Skeleton style={{ borderRadius: 'var(--radius-card)' }} />
          ) : (
            <ErrorBoundary label={label}>
              <Component />
            </ErrorBoundary>
          )}
        </div>
      ))}
    </div>
  );
}

/** 홈: 상단 바 바로 아래부터 5카드. 큰 제목·설명 문단은 두지 않아요. */
export default function HomePage() {
  const loading = useAppState().status === 'loading';
  return (
    <div className={styles.grid} aria-busy={loading}>
      <h1 className="sr-only">홈</h1>
      <Row row={1} loading={loading} />
      <Row row={2} loading={loading} />
    </div>
  );
}
