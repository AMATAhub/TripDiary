import { useMyEmailInvites } from '@/data/hooks';
import { useReminders } from './useReminders';

/**
 * 안 읽은 알림 수. 상단 바 프로필(계정) 메뉴의 배지와 메뉴 맨 위 "알림" 줄이 써요
 * (소유자 결정 2026-12-10: 따로 있던 종 버튼을 프로필 메뉴 안 맨 위로 옮겼어요).
 * 받은 함께 편집 초대도 안 읽은 수에 더해요 (docs/design/collab.md 6-1).
 */
export function useUnreadNotifications(): number {
  const { unread: reminders } = useReminders();
  return reminders + useMyEmailInvites().invites.length;
}
