import { Nothing, skinned } from '@/parts';
import { StatStrip } from '@/ui';
import styles from './notifications.module.css';

interface HeadProps {
  unread: number;
  total: number;
  enabled: boolean;
}

/** (새 디자인) 알림 위 숫자 요약: 안 읽음 · 전체 · 알림 켜짐 */
function NotificationsHeadTripi({ unread, total, enabled }: HeadProps) {
  return (
    <StatStrip
      className={styles.head}
      label="알림 요약"
      items={[
        { label: '안 읽은 알림', value: enabled ? unread : '-', unit: enabled ? '개' : undefined },
        { label: '전체', value: enabled ? total : '-', unit: enabled ? '개' : undefined },
        { label: '여행 알림', value: enabled ? '켜짐' : '꺼짐' },
      ]}
    />
  );
}

/** 알림 위쪽: 옛 디자인은 없음 (조각 id notifications.head) */
export const NotificationsHead = skinned('notifications.head', { classic: Nothing, tripi: NotificationsHeadTripi });
