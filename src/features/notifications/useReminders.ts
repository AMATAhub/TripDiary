import { useCallback, useMemo } from 'react';
import { useNow, usePreferences, useStore, useTrips } from '@/data/hooks';
import { computeReminders, markRead, unreadCount } from '@/domain/notifications';
import { uniqueReminders } from './model';

/**
 * 지금 받은 알림(앱 안 알림함). 상단 바 종 배지와 알림 화면이 같은 계산을 써요.
 * 서버·푸시는 없어요: 여행과 알림 설정으로 앱을 열 때 계산해요.
 */
export function useReminders() {
  const preferences = usePreferences();
  const trips = useTrips();
  const now = useNow();
  const settings = preferences.notifications;
  const reminders = useMemo(() => uniqueReminders(computeReminders(trips, settings, now)), [trips, settings, now]);
  const unread = useMemo(() => unreadCount(reminders, settings.readIds), [reminders, settings.readIds]);
  return { reminders, readIds: settings.readIds, unread, enabled: settings.enabled };
}

/** 읽음으로 표시해요. 이미 다 읽었으면 저장하지 않아요. */
export function useMarkRead() {
  const store = useStore();
  return useCallback(
    (ids: readonly string[]) => {
      const current = store.getState().preferences.notifications.readIds;
      if (ids.every((id) => current.includes(id))) return;
      store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, readIds: markRead(p.notifications.readIds, ids) } }));
    },
    [store],
  );
}
