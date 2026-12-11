import { useMemo } from 'react';
import { Link } from 'react-router';
import { BellOff, BellRing, CalendarClock, NotebookPen, PlaneTakeoff } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNow, useStore, useTrips } from '@/data/hooks';
import { selectHome, tripStatus } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, EmptyState, Icon, LinkButton, useToast } from '@/ui';
import { skinned } from '@/parts';
import { requestPermission } from '@/features/settings/permissionsWeb';
import styles from './notifications.module.css';

const SETTINGS_PATH = '/settings?tab=notifications';

interface Example {
  when: string;
  title: string;
  body: string;
  icon: LucideIcon;
}

const cityOf = (trip: Trip | undefined): string => trip?.destinations[0]?.city ?? '여행지';

/** 켜면 오는 알림 예시: 내 여행 이름을 넣되, 없는 숫자는 지어내지 않아요 */
function examplesFor(trips: readonly Trip[], now: Date): Example[] {
  const { ongoing, next } = selectHome(trips, now);
  const upcoming = next ?? ongoing ?? undefined;
  const past = [...trips].filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  const packing = upcoming?.packing ?? [];
  const ready = packing.length > 0 ? ` · 준비 ${Math.round((packing.filter((item) => item.done).length / packing.length) * 100)}%` : '';
  const firstItem = upcoming ? [...upcoming.schedule].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0] : undefined;
  const firstPlace = firstItem ? upcoming?.places.find((place) => place.id === firstItem.placeId)?.name : undefined;
  return [
    { when: '출발 전날 20:00', title: `내일 ${cityOf(upcoming)}로 떠나요`, body: `준비물을 챙겼는지 확인해요${ready}`, icon: PlaneTakeoff },
    { when: '여행 중 아침 08:00', title: firstPlace ? `오늘은 ${firstPlace}부터` : '오늘의 첫 일정', body: firstItem ? `첫 일정은 ${firstItem.start}에 시작해요` : '그날 일정을 한 번에 알려 드려요', icon: CalendarClock },
    { when: '다녀온 다음 날', title: `${past ? cityOf(past) : '여행'} 사진을 정리할까요?`, body: '사진을 그날 일정에 붙여 다이어리로 남겨요', icon: NotebookPen },
  ];
}

/** (새 디자인) 알림이 꺼져 있을 때: 켜면 무엇이 오는지 예시 세 개와 "알림 켜기" 하나 */
function OffPreviewTripi() {
  const trips = useTrips();
  const now = useNow();
  const store = useStore();
  const toast = useToast();
  const examples = useMemo(() => examplesFor(trips, now), [trips, now]);

  const turnOn = async () => {
    store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, enabled: true } }));
    toast.show({ message: '여행 알림을 켰어요. 받을 내용은 알림 설정에서 고를 수 있어요.' });
    if (store.getState().preferences.permissions.notifications !== 'unknown') return;
    // 켜는 순간이 기기 알림 권한을 물을 때예요 (설정 › 알림 설정의 스위치와 같아요)
    const result = await requestPermission('notifications');
    store.updatePreferences((p) => ({ ...p, permissions: { ...p.permissions, notifications: result.state } }));
  };

  return (
    <Card labelledBy="notif-off-title" className={styles.empty}>
      <div className={styles.off}>
        <h2 className={styles.offTitle} id="notif-off-title">
          여행 알림이 꺼져 있어요
        </h2>
        <p className={styles.offSub}>켜면 이런 걸 알려 드려요 (예시)</p>
        <ul className={styles.offList}>
          {examples.map((example) => (
            <li key={example.when} className={styles.offItem}>
              <span className={styles.offIcon} aria-hidden="true">
                <Icon icon={example.icon} size={18} />
              </span>
              <span className={styles.text}>
                <span className={styles.offWhen}>{example.when}</span>
                <span className={styles.title}>{example.title}</span>
                <span className={styles.body}>{example.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <Button variant="primary" icon={BellRing} block onClick={() => void turnOn()}>
          알림 켜기
        </Button>
        <p className={styles.offFoot}>
          하나씩 고를 수 있어요 · <Link to={SETTINGS_PATH}>알림 설정</Link>
        </p>
      </div>
    </Card>
  );
}

/** 옛 디자인: 빈 상자와 "알림 설정 열기" */
function OffPreviewClassic() {
  return (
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
}

/** 알림이 꺼져 있을 때 (조각 id notifications.off) */
export const OffPreview = skinned('notifications.off', { classic: OffPreviewClassic, tripi: OffPreviewTripi });
