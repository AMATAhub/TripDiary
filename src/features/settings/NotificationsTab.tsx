import { Link } from 'react-router';
import { Bell, CalendarClock, CheckCheck, Moon } from 'lucide-react';
import { useNow, usePreferences, useStore, useTrips } from '@/data/hooks';
import { DAYS_BEFORE_OPTIONS, type Reminder, computeReminders, daysBeforeLabel, isQuietNow, isUnread, markRead, unreadCount } from '@/domain/notifications';
import { selectHome } from '@/domain/trip';
import { Button, Card, CardHead, Chip, EmptyState, Icon, Note, cx, useToast } from '@/ui';
import { requestPermission } from './permissionsWeb';
import { Row, Switch } from './parts';
import styles from './settings.module.css';

const KIND_LABEL: Record<Reminder['kind'], string> = { today: '오늘', departure: '출발', record: '기록' };

function SettingsCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const trips = useTrips();
  const now = useNow();
  const settings = preferences.notifications;

  const update = (patch: Partial<typeof settings>) => store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, ...patch } }));

  const toggleEnabled = async (enabled: boolean) => {
    update({ enabled });
    if (enabled && store.getState().preferences.permissions.notifications === 'unknown') {
      // 켜는 순간이 알림 권한을 물을 때예요
      const result = await requestPermission('notifications');
      store.updatePreferences((p) => ({ ...p, permissions: { ...p.permissions, notifications: result.state } }));
      if (result.state !== 'granted') toast.show({ message: '기기 알림은 꺼져 있어도 알림함에서 확인할 수 있어요.' });
    }
  };

  const toggleDay = (day: number) => {
    const has = settings.daysBefore.includes(day);
    const next = has ? settings.daysBefore.filter((d) => d !== day) : [...settings.daysBefore, day].sort((a, b) => b - a).slice(0, 5);
    update({ daysBefore: next });
  };

  const home = selectHome(trips, now);
  const focus = home.ongoing ?? home.next;
  const zone = focus?.timezone;
  const quietNow = zone ? isQuietNow(now, zone, settings) : false;

  return (
    <Card labelledBy="set-notif">
      <CardHead icon={Bell} title="알림 설정" id="set-notif" right={<Chip variant={settings.enabled ? 'pink' : 'light'}>{settings.enabled ? '켜짐' : '꺼짐'}</Chip>} />
      <div className={styles.stack}>
        <Row title="여행 알림 켜기" desc="출발 전과 여행 중 알려 드려요.">
          <Switch label="여행 알림 켜기" checked={settings.enabled} onChange={(value) => void toggleEnabled(value)} />
        </Row>
        <Note>웹에서는 앱을 열었을 때 알림함에서 확인해요. 앱을 닫아 둔 동안 기기로 알림을 보내지는 않아요.</Note>
        <hr className={styles.divider} />
        <div className={styles.stack}>
          <p className={styles.rowTitle}>출발 며칠 전에 알릴까요</p>
          <div className={styles.chips} role="group" aria-label="출발 며칠 전 알림">
            {DAYS_BEFORE_OPTIONS.map((day) => (
              <button key={day} type="button" className={styles.toggleChip} aria-pressed={settings.daysBefore.includes(day)} onClick={() => toggleDay(day)} disabled={!settings.enabled}>
                {daysBeforeLabel(day)}
              </button>
            ))}
          </div>
        </div>
        <Row title="하루 요약" desc="여행 중 아침에 오늘 첫 일정을 알려 줘요.">
          <Switch label="하루 요약" checked={settings.dailyBriefing} disabled={!settings.enabled} onChange={(dailyBriefing) => update({ dailyBriefing })} />
        </Row>
        <hr className={styles.divider} />
        <div className={styles.stack}>
          <p className={cx(styles.rowTitle, styles.titleIcon)}>
            <Icon icon={Moon} size={14} />
            방해 금지 시간
          </p>
          <div className={styles.twoCols}>
            <label className={styles.rowText}>
              <span className={styles.label}>시작</span>
              <input type="time" className={styles.timeInput} value={settings.quietStart} disabled={!settings.enabled} onChange={(event) => event.target.value && update({ quietStart: event.target.value })} />
            </label>
            <label className={styles.rowText}>
              <span className={styles.label}>끝</span>
              <input type="time" className={styles.timeInput} value={settings.quietEnd} disabled={!settings.enabled} onChange={(event) => event.target.value && update({ quietEnd: event.target.value })} />
            </label>
          </div>
          <p className={styles.desc}>
            여행지의 현지 시각 기준이에요.
            {focus && zone ? ` 지금 ${focus.name}의 현지 시각은 방해 금지 시간${quietNow ? '이에요' : '이 아니에요'}.` : ''}
          </p>
        </div>
      </div>
    </Card>
  );
}

function InboxCard() {
  const preferences = usePreferences();
  const store = useStore();
  const trips = useTrips();
  const now = useNow();
  const reminders = computeReminders(trips, preferences.notifications, now);
  const readIds = preferences.notifications.readIds;
  const unread = unreadCount(reminders, readIds);

  const read = (ids: string[]) => {
    const current = store.getState().preferences.notifications.readIds;
    if (ids.every((id) => current.includes(id))) return;
    store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, readIds: markRead(p.notifications.readIds, ids) } }));
  };

  return (
    <Card labelledBy="set-inbox">
      <CardHead
        icon={CalendarClock}
        title="알림함"
        id="set-inbox"
        right={
          <span className={styles.inboxHeadRight}>
            <Chip>{unread > 0 ? `안 읽음 ${unread}` : `${reminders.length}개`}</Chip>
            {reminders.length > 0 ? (
              <Button size="sm" variant="quiet" icon={CheckCheck} disabled={unread === 0} onClick={() => read(reminders.map((reminder) => reminder.id))}>
                모두 읽음
              </Button>
            ) : null}
          </span>
        }
      />
      {!preferences.notifications.enabled ? (
        <EmptyState title="알림이 꺼져 있어요" body="왼쪽에서 여행 알림을 켜면 출발 전과 여행 중 알려 드릴 내용이 여기에 모여요." />
      ) : reminders.length === 0 ? (
        <EmptyState title="지금 알려 드릴 게 없어요" body="여행이 가까워지면 출발 알림이, 여행 중에는 오늘의 첫 일정이 여기에 나타나요." />
      ) : (
        <ul className={styles.list}>
          {reminders.map((reminder) => {
            const fresh = isUnread(reminder, readIds);
            return (
              <li key={reminder.id} className={styles.inboxRow}>
                <Link to={reminder.to} className={cx(styles.inboxItem, !fresh && styles.inboxRead)} onClick={() => read([reminder.id])}>
                  {fresh ? <span className={cx(styles.inboxDot, reminder.kind === 'record' && styles.inboxDotPink)} aria-hidden="true" /> : <span className={styles.inboxDotEmpty} aria-hidden="true" />}
                  <span className={styles.rowText}>
                    <span className={styles.rowTitle}>
                      {fresh ? <span className="sr-only">안 읽음 · </span> : null}
                      {reminder.title} <Chip>{KIND_LABEL[reminder.kind]}</Chip>
                      {!fresh ? <span className={styles.inboxReadLabel}>읽음</span> : null}
                    </span>
                    <span className={styles.desc}>{reminder.body}</span>
                  </span>
                </Link>
                {fresh ? (
                  <Button size="sm" variant="quiet" className={styles.inboxMark} onClick={() => read([reminder.id])} aria-label={`${reminder.title} 읽음으로 표시`}>
                    읽음 표시
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function NotificationsTab() {
  return (
    <>
      <SettingsCard />
      <InboxCard />
    </>
  );
}
