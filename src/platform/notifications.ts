/**
 * 알림 어댑터 (웹: Notification API).
 *
 * - 권한은 사용자가 알림을 켜는 그 순간에만, 이유와 함께 물어요 (`requestNotifications(reason)`).
 *   브라우저에 따라 사용자 동작(클릭) 안에서 불러야 창이 떠요.
 * - 웹은 앱을 닫으면 알림을 예약할 수 없어요(푸시 서버 없음). 열려 있는 동안만 `show()`로 띄우고,
 *   지원하지 않거나 거절하면 앱 알림함으로 대신해요 — 부르는 쪽은 false를 받으면 알림함에만 남겨요.
 * - 네이티브(로컬 알림 예약) 구현은 setNotificationsAdapter()로 바꿔 끼워요.
 */
import { type PermissionResult, type PermissionStatusValue, preflightPermission, queryPermission } from './permissions';

export interface LocalNotice {
  title: string;
  body?: string;
  /** 같은 tag는 하나로 겹쳐 보여요 (중복 방지) */
  tag?: string;
}

export interface NotificationsAdapter {
  isSupported(): boolean;
  status(): Promise<PermissionStatusValue>;
  request(reason: string): Promise<PermissionResult>;
  /** 지금 바로 기기 알림을 띄워요. 띄우지 못하면 false (알림함으로 대신해요). */
  show(notice: LocalNotice): Promise<boolean>;
  /** 앱을 닫아도 울리는 예약 알림을 지원하는지 (웹 = false) */
  readonly canSchedule: boolean;
}

function supported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export const webNotifications: NotificationsAdapter = {
  canSchedule: false,
  isSupported: supported,
  status: () => queryPermission('notifications'),
  async request(reason) {
    if (!supported()) return 'unsupported';
    const pre = await preflightPermission({ kind: 'notifications', reason });
    if (pre !== 'prompt') return pre;
    try {
      const result = await Notification.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  },
  async show(notice) {
    if (!supported() || Notification.permission !== 'granted') return false;
    try {
      const options: NotificationOptions = { body: notice.body, tag: notice.tag, icon: '/favicon.svg' };
      // 켜진 서비스 워커가 있으면 그쪽으로 띄워요 (모바일 크롬은 new Notification을 막아요). 준비 중이면 옛 방법으로 띄워요
      const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      if (registration?.active) await registration.showNotification(notice.title, options);
      else new Notification(notice.title, options);
      return true;
    } catch {
      return false;
    }
  },
};

let adapter: NotificationsAdapter = webNotifications;

export function setNotificationsAdapter(next: NotificationsAdapter): void {
  adapter = next;
}

export function getNotifications(): NotificationsAdapter {
  return adapter;
}

/** 알림 권한을 이유와 함께 요청해요. 예: requestNotifications('여행 전날 짐 챙길 시간을 알려 드리려고 해요.') */
export function requestNotifications(reason: string): Promise<PermissionResult> {
  return adapter.request(reason);
}

export function notificationStatus(): Promise<PermissionStatusValue> {
  return adapter.status();
}

export function showNotice(notice: LocalNotice): Promise<boolean> {
  return adapter.show(notice);
}
