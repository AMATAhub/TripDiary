import { Bell } from 'lucide-react';
import { IconLink } from '@/ui';
import { badgeText, bellLabel } from './model';
import { useReminders } from './useReminders';
import styles from './NotificationBell.module.css';

/** 상단 바 종: 알림 화면(/notifications)으로 가요. 안 읽은 알림이 있으면 배지 하나를 달아요. */
export function NotificationBell() {
  const { unread } = useReminders();
  return (
    <span className={styles.wrap}>
      <IconLink to="/notifications" icon={Bell} label={bellLabel(unread)} />
      {unread > 0 ? (
        <span className={styles.badge} aria-hidden="true" data-testid="bell-badge">
          {badgeText(unread)}
        </span>
      ) : null}
    </span>
  );
}
