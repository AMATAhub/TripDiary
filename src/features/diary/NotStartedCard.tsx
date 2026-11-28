import { CalendarRange, Plane } from 'lucide-react';
import { diffDays } from '@/domain/date';
import type { LocalDate } from '@/domain/date';
import type { Trip } from '@/domain/types';
import { Card, EmptyState, LinkButton } from '@/ui';
import styles from './diary.module.css';

/** 떠나기 전 여행의 다이어리 머리말: 다이어리는 이미 열려 있고, 준비물을 챙기고 기대되는 점을 미리 적어 둬요. */
export function NotStartedCard({ trip, today }: { trip: Trip; today: LocalDate }) {
  const left = diffDays(today, trip.startDate);
  return (
    <Card variant="strong" className={styles.notStarted} label="떠나기 전">
      <EmptyState
        icon={Plane}
        title={left === 1 ? '내일 출발해요!' : `출발까지 ${left}일 남았어요`}
        body="다이어리는 지금부터 쓸 수 있어요. 옆의 준비물을 챙기고, 아래 첫날 감상 칸에 기대되는 점을 적어 두세요. 여행이 시작되면 사진과 방문 기록이 날짜별로 정리돼요."
        actions={
          <LinkButton to={`/plan?trip=${trip.id}`} size="sm" icon={CalendarRange}>
            계획 보러 가기
          </LinkButton>
        }
      />
    </Card>
  );
}
