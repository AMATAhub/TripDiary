/** 알림 화면·종 배지의 순수 로직 (React 없음) */
import type { Reminder, ReminderKind } from '@/domain/notifications';

export interface ReminderGroup {
  kind: ReminderKind;
  title: string;
  items: Reminder[];
}

/** 종류별 묶음 제목과 순서 (알림 화면) */
export const GROUP_TITLE: Record<ReminderKind, string> = {
  today: '오늘 일정',
  departure: '출발 알림',
  record: '기록 남기기',
};
const GROUP_ORDER: readonly ReminderKind[] = ['today', 'departure', 'record'];

/** 같은 id의 알림은 하나만 남겨요 (중복 알림 방지). 먼저 나온 것을 남겨요. */
export function uniqueReminders(reminders: readonly Reminder[]): Reminder[] {
  const seen = new Set<string>();
  return reminders.filter((reminder) => {
    if (seen.has(reminder.id)) return false;
    seen.add(reminder.id);
    return true;
  });
}

/** 종류별로 묶어요. 비어 있는 종류는 빼요. */
export function groupReminders(reminders: readonly Reminder[]): ReminderGroup[] {
  return GROUP_ORDER.map((kind) => ({ kind, title: GROUP_TITLE[kind], items: reminders.filter((reminder) => reminder.kind === kind) })).filter((group) => group.items.length > 0);
}

/** 배지에 보이는 숫자 (10개부터는 9+) */
export function badgeText(unread: number): string {
  return unread > 9 ? '9+' : String(unread);
}

/** 계정 메뉴 "알림" 줄의 접근 이름: 안 읽은 알림이 있으면 개수도 말해요 */
export function bellLabel(unread: number): string {
  return unread > 0 ? `알림 (안 읽음 ${unread}개)` : '알림';
}
