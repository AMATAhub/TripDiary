import { CalendarRange, Plane } from 'lucide-react';
import { diffDays } from '@/domain/date';
import type { LocalDate } from '@/domain/date';
import type { Trip } from '@/domain/types';
import { Card, EmptyState, LinkButton } from '@/ui';
import styles from './diary.module.css';

/** 아직 시작하지 않은 여행의 다이어리: 계획은 여기서 다루지 않고 내 여행으로 안내해요. */
export function NotStartedCard({ trip, today }: { trip: Trip; today: LocalDate }) {
  const left = diffDays(today, trip.startDate);
  return (
    <Card variant="strong" className={styles.notStarted} label="아직 시작하지 않은 여행">
      <EmptyState
        icon={Plane}
        title="여행이 시작되면 여기서 기록해요"
        body={`${left === 1 ? '내일 출발해요.' : `출발까지 ${left}일 남았어요.`} 떠나기 전 준비와 기대되는 점은 내 여행에서 적어 두면, 첫날 다이어리에 함께 남아요.`}
        actions={
          <>
            <LinkButton to={`/trips?trip=${trip.id}`} variant="primary" size="sm">
              내 여행에서 준비하기
            </LinkButton>
            <LinkButton to={`/plan?trip=${trip.id}`} size="sm" icon={CalendarRange}>
              계획 보러 가기
            </LinkButton>
          </>
        }
      />
    </Card>
  );
}
