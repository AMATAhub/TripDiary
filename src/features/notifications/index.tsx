import { Link } from 'react-router';
import { BellOff, CalendarClock, CheckCheck, NotebookPen, PlaneTakeoff, Settings } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppState } from '@/data/hooks';
import { formatMonthDay } from '@/domain/date';
import { type Reminder, type ReminderKind, isUnread } from '@/domain/notifications';
import { Button, Card, CardHead, Chip, EmptyState, LinkButton, PageHeader, Skeleton, cx } from '@/ui';
import { CollabNoticeCard } from '@/features/collab/CollabNoticeHost';
import { InviteInbox } from '@/features/collab/InviteInbox';
import { groupReminders } from './model';
import { useMarkRead, useReminders } from './useReminders';
import styles from './notifications.module.css';
import { NotificationsHead } from './Head';

const GROUP_ICON: Record<ReminderKind, LucideIcon> = {
  today: CalendarClock,
  departure: PlaneTakeoff,
  record: NotebookPen,
};
const SETTINGS_PATH = '/settings?tab=notifications';

function ReminderRow({ reminder, readIds, onRead }: { reminder: Reminder; readIds: readonly string[]; onRead: (ids: string[]) => void }) {
  const fresh = isUnread(reminder, readIds);
  return (
    <li className={styles.row}>
      <Link to={reminder.to} className={cx(styles.item, !fresh && styles.itemRead)} onClick={() => onRead([reminder.id])}>
        <span className={cx(styles.dot, !fresh && styles.dotRead, reminder.kind === 'record' && fresh && styles.dotPink)} aria-hidden="true" />
        <span className={styles.text}>
          <span className={styles.title}>
            <span className="sr-only">{fresh ? '안 읽음 · ' : '읽음 · '}</span>
            {reminder.title}
          </span>
          <span className={styles.body}>{reminder.body}</span>
          <span className={styles.meta}>
            {formatMonthDay(reminder.date)}
            {fresh ? null : <span aria-hidden="true"> · 읽음</span>}
          </span>
        </span>
      </Link>
      {fresh ? (
        <Button size="sm" variant="quiet" className={styles.mark} onClick={() => onRead([reminder.id])} aria-label={`${reminder.title} 읽음으로 표시`}>
          읽음 표시
        </Button>
      ) : null}
    </li>
  );
}

/** 받은 알림: 앱 안 알림함. 종류별로 묶고, 누르면 그 일정·다이어리로 가요. 받는 규칙은 설정 › 알림 설정에 있어요. */
export default function NotificationsPage() {
  const { status } = useAppState();
  const { reminders, readIds, unread, enabled } = useReminders();
  const read = useMarkRead();
  const groups = groupReminders(reminders);

  const actions = (
    <>
      {reminders.length > 0 ? (
        <Button size="sm" variant="quiet" icon={CheckCheck} disabled={unread === 0} onClick={() => read(reminders.map((reminder) => reminder.id))}>
          모두 읽음
        </Button>
      ) : null}
      <LinkButton to={SETTINGS_PATH} size="sm" icon={Settings}>
        알림 설정
      </LinkButton>
    </>
  );

  let content;
  if (status === 'loading') {
    content = <Skeleton height={160} className={styles.empty} />;
  } else if (!enabled) {
    content = (
      <Card className={styles.empty}>
        <EmptyState
          icon={BellOff}
          title="여행 알림이 꺼져 있어요"
          body="알림 설정에서 여행 알림을 켜면 출발 전과 여행 중 알려 드릴 내용이 여기에 모여요."
          actions={
            <LinkButton to={SETTINGS_PATH} variant="primary">
              알림 설정 열기
            </LinkButton>
          }
        />
      </Card>
    );
  } else if (reminders.length === 0) {
    content = (
      <Card className={styles.empty}>
        <EmptyState title="지금 알려 드릴 게 없어요" body="여행이 가까워지면 출발 알림이, 여행 중에는 오늘의 첫 일정이 여기에 나타나요." />
      </Card>
    );
  } else {
    content = (
      <div className={styles.groups}>
        {groups.map((group) => {
          const id = `notif-${group.kind}`;
          const groupUnread = group.items.filter((item) => isUnread(item, readIds)).length;
          return (
            <Card key={group.kind} labelledBy={id}>
              <CardHead icon={GROUP_ICON[group.kind]} title={group.title} id={id} right={<Chip variant={groupUnread > 0 ? 'lime' : 'light'}>{groupUnread > 0 ? `안 읽음 ${groupUnread}` : `${group.items.length}개`}</Chip>} />
              <ul className={styles.list}>
                {group.items.map((reminder) => (
                  <ReminderRow key={reminder.id} reminder={reminder} readIds={readIds} onRead={read} />
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <PageHeader title="알림" sub={enabled && reminders.length > 0 ? (unread > 0 ? `안 읽은 알림 ${unread}개` : '모두 읽었어요') : undefined} actions={actions} />
      <NotificationsHead unread={unread} total={reminders.length} enabled={enabled} />
      <InviteInbox variant="notifications" />
      <CollabNoticeCard />
      {content}
    </div>
  );
}
