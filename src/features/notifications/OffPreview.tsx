import { useMemo } from 'react';
import { Link } from 'react-router';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { useNow, usePreferences, useStore, useTrips } from '@/data/hooks';
import { formatTimeKo } from '@/domain/date';
import { selectHome, tripStatus } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, EmptyState, Icon, LinkButton, useToast } from '@/ui';
import { skinned } from '@/parts';
import { requestPermission } from '@/features/settings/permissionsWeb';
import styles from './notifications.module.css';

const SETTINGS_PATH = '/settings?tab=notifications';

interface Example {
  /** 왼쪽 작은 때 표시 (출발 며칠 전은 D-n으로 짧게) */
  when: string;
  title: string;
  body: string;
}

const cityOf = (trip: Trip | undefined): string => trip?.destinations[0]?.city ?? trip?.name ?? '여행지';

/** 출발 며칠 전 → 왼쪽 칸에 맞는 짧은 표시 (0일 전은 출발 당일) */
const ddayShort = (days: number): string => (days === 0 ? 'D-day' : `D-${days}`);

/**
 * 켜면 오는 알림 예시: 알림함이 실제로 만드는 문구(src/domain/notifications.ts)에 내 여행 이름만 넣어요.
 * 보내는 시각처럼 엔진에 없는 약속이나 지어낸 숫자는 쓰지 않아요(시안의 "20:00"·"08:00"은 엔진에 없어서 빼요).
 */
function examplesFor(trips: readonly Trip[], now: Date, daysBefore: readonly number[]): Example[] {
  const { ongoing, next } = selectHome(trips, now);
  const departing = next ?? undefined;
  const during = ongoing ?? next ?? undefined;
  const past = [...trips].filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  const days = [...daysBefore].sort((a, b) => b - a);
  const lead = days[days.length - 1];
  const packing = departing?.packing ?? [];
  const ready = packing.length > 0 ? ` · 준비 ${Math.round((packing.filter((item) => item.done).length / packing.length) * 100)}%` : '';
  const firstItem = during ? [...during.schedule].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0] : undefined;
  const firstPlace = firstItem ? during?.places.find((place) => place.id === firstItem.placeId)?.name : undefined;
  return [
    {
      when: days.length > 0 ? days.map(ddayShort).join('·') : '출발 전',
      title: lead === undefined || lead === 0 ? `오늘 ${cityOf(departing)} 여행을 떠나요` : `${cityOf(departing)} 출발 ${lead}일 전이에요`,
      body: `챙길 것과 일정을 한 번 확인해 보세요${ready}`,
    },
    {
      when: '여행 중 그날',
      title: firstItem && firstPlace ? `오늘 첫 일정 · ${formatTimeKo(firstItem.start)} ${firstPlace}` : '오늘 첫 일정',
      body: during ? `${during.name} · 그날 일정을 알려 드려요` : '그날 일정을 알려 드려요',
    },
    {
      when: '다녀온 뒤',
      title: '기록을 남겨 볼까요',
      body: past ? `${past.name} · 사진이나 한 줄 메모로 남겨 두면 오래 기억나요` : '사진이나 한 줄 메모로 남겨 두면 오래 기억나요',
    },
  ];
}

/**
 * (새 디자인) 알림이 꺼져 있을 때: 켜면 무엇이 오는지 예시 세 개와 "알림 켜기" 하나.
 * 설정 › 알림 설정 탭(플래그 settings.notifPreview)에서도 같은 카드를 써요. 그때 아래 줄은 켜면 고를 수 있는 것을 알려요.
 */
export function OffPreviewTripi({ inSettings = false }: { inSettings?: boolean }) {
  const trips = useTrips();
  const now = useNow();
  const store = useStore();
  const toast = useToast();
  const daysBefore = usePreferences().notifications.daysBefore;
  const examples = useMemo(() => examplesFor(trips, now, daysBefore), [trips, now, daysBefore]);

  const turnOn = async () => {
    store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, enabled: true } }));
    toast.show({ message: '여행 알림을 켰어요. 받을 내용은 알림 설정에서 고를 수 있어요.' });
    if (store.getState().preferences.permissions.notifications !== 'unknown') return;
    // 켜는 순간이 기기 알림 권한을 물을 때예요 (설정 › 알림 설정의 스위치와 같아요)
    const result = await requestPermission('notifications');
    store.updatePreferences((p) => ({ ...p, permissions: { ...p.permissions, notifications: result.state } }));
    // 기기 알림을 거절해도 앱 안 알림함에는 모여요. 바꾸는 방법은 설정 › 권한에 있어요
    if (result.state === 'denied') toast.show({ message: '기기 알림은 거절했어요. 알림은 이 화면에 모이고, 설정 › 권한에서 바꿀 수 있어요.' });
  };

  return (
    <Card labelledBy="notif-off-title" className={styles.offCard}>
      <div className={styles.off}>
        <span className={styles.offBell} aria-hidden="true">
          <Icon icon={Bell} size={26} />
        </span>
        <h2 className={styles.offTitle} id="notif-off-title">
          여행 알림이 꺼져 있어요
        </h2>
        <p className={styles.offSub}>켜면 이런 걸 알려 드려요</p>
        <ul className={styles.offList} aria-label="알림 예시">
          {examples.map((example) => (
            <li key={example.when} className={styles.offItem}>
              <span className={styles.offWhen}>{example.when}</span>
              <span className={styles.text}>
                <span className={styles.title}>{example.title}</span>
                <span className={styles.body}>{example.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <Button variant="primary" icon={BellRing} block onClick={() => void turnOn()}>
          알림 켜기
        </Button>
        {inSettings ? (
          <p className={styles.offFoot}>켜면 출발 며칠 전·하루 요약·방해 금지 시간을 고를 수 있어요</p>
        ) : (
          <p className={styles.offFoot}>
            하나씩 고를 수 있어요 · <Link to={SETTINGS_PATH}>알림 설정</Link>
          </p>
        )}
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
