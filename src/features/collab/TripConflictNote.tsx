/** 같이 쓰는 여행에 고를 충돌 항목이 있으면 여행 화면에서 알려요 (8-4) */
import { useTripAccess } from '@/data/hooks';
import { LinkButton, Note } from '@/ui';
import { useLazyCloudStatus } from './env';
import styles from './collab.module.css';

export function TripConflictNote({ tripId, className }: { tripId: string; className?: string }) {
  const access = useTripAccess(tripId);
  const cloud = useLazyCloudStatus();
  const count = access.shared && cloud ? cloud.conflicts.filter((conflict) => conflict.tripId === tripId).length : 0;
  if (count === 0) return null;
  return (
    <Note tone="warn" className={className}>
      <span className={styles.inlineNote}>
        함께 고친 내용 중 고를 항목이 {count}개 있어요.{' '}
        <LinkButton size="sm" to="/settings?tab=security">
          고르기
        </LinkButton>
      </span>
    </Note>
  );
}
