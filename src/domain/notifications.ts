/**
 * 알림함 계산 (순수 함수).
 * 웹에서는 네이티브 예약 알림이 없으니, 앱을 열었을 때 "지금 알려야 할 것"을 여행·설정에서 계산해요.
 * 날짜는 전부 여행지 현지 기준(tripToday / dateInTimeZone)이고, 타임스탬프에서 날짜를 계산하지 않아요.
 */
import { type LocalDate, type LocalTime, diffDays, formatMonthDay, formatTimeKo, timeToMinutes, zonedNow } from './date';
import { realTrips, scheduleForDate, tripToday, placeById } from './trip';
import { LIMITS, type Trip } from './types';

export interface NotificationSettings {
  enabled: boolean;
  daysBefore: readonly number[];
  dailyBriefing: boolean;
  quietStart: LocalTime;
  quietEnd: LocalTime;
}

export type ReminderKind = 'today' | 'departure' | 'record';

export interface Reminder {
  /** 같은 상황이면 같은 id (여행 + 종류 + 기준) */
  id: string;
  kind: ReminderKind;
  tripId: string;
  title: string;
  body: string;
  /** 이 알림이 가리키는 여행지 현지 날짜 */
  date: LocalDate;
  /** 눌렀을 때 갈 곳 */
  to: string;
}

/** 다녀온 뒤 기록을 권하는 기간(일) */
export const RECORD_WINDOW_DAYS = 7;

/** 출발 알림 후보 (며칠 전) */
export const DAYS_BEFORE_OPTIONS = [14, 7, 3, 1, 0] as const;

export function daysBeforeLabel(days: number): string {
  return days === 0 ? '출발 당일' : `${days}일 전`;
}

/**
 * 방해 금지 시간대에 속하는지. 자정을 넘기는 구간(22:00~08:00)도 처리해요.
 * 시작 = 끝이면 방해 금지를 쓰지 않는 것으로 봐요.
 */
export function isQuietTime(time: LocalTime, start: LocalTime, end: LocalTime): boolean {
  const t = timeToMinutes(time);
  const s = timeToMinutes(start);
  const e = timeToMinutes(end);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

/** 여행지 현지 시각 기준으로 지금이 방해 금지 시간인지 */
export function isQuietNow(now: Date, timeZone: string, settings: Pick<NotificationSettings, 'quietStart' | 'quietEnd'>): boolean {
  return isQuietTime(zonedNow(now, timeZone).time, settings.quietStart, settings.quietEnd);
}

function departureReminder(trip: Trip, today: LocalDate, settings: NotificationSettings): Reminder | null {
  const left = diffDays(today, trip.startDate);
  if (left < 0) return null;
  // 지나간 기준 중 가장 가까운 것 하나 (D-7을 놓쳤어도 D-1 전까지는 알림함에 남아 있어요)
  const threshold = [...settings.daysBefore].filter((d) => d >= left).sort((a, b) => a - b)[0];
  if (threshold === undefined) return null;
  const place = trip.destinations[0]?.city ?? trip.name;
  const title = left === 0 ? `오늘 ${place} 여행을 떠나요` : `${place} 출발 ${left}일 전이에요`;
  return {
    id: `departure:${trip.id}:${threshold}`,
    kind: 'departure',
    tripId: trip.id,
    title,
    body: `${trip.name} · ${formatMonthDay(trip.startDate)} 출발. 챙길 것과 일정을 한 번 확인해 보세요.`,
    date: trip.startDate,
    to: `/plan?trip=${trip.id}`,
  };
}

function todayReminder(trip: Trip, today: LocalDate): Reminder {
  const first = scheduleForDate(trip, today)[0];
  const place = first ? placeById(trip, first.placeId) : undefined;
  return {
    id: `today:${trip.id}:${today}`,
    kind: 'today',
    tripId: trip.id,
    title: first && place ? `오늘 첫 일정 · ${formatTimeKo(first.start)} ${place.name}` : '오늘은 정해 둔 일정이 없어요',
    body: first ? `${trip.name} · ${formatMonthDay(today)}` : `${trip.name} · 가고 싶은 곳을 일정에 넣어 볼까요?`,
    date: today,
    to: `/plan?trip=${trip.id}&date=${today}`,
  };
}

function recordReminder(trip: Trip, today: LocalDate): Reminder | null {
  const since = diffDays(trip.endDate, today);
  if (since < 1 || since > RECORD_WINDOW_DAYS) return null;
  if (trip.visits.length > 0 || trip.notes.length > 0) return null;
  return {
    id: `record:${trip.id}`,
    kind: 'record',
    tripId: trip.id,
    title: '기록을 남겨 볼까요',
    body: `${trip.name} · 사진이나 한 줄 메모로 남겨 두면 오래 기억나요.`,
    date: trip.endDate,
    to: `/diary?trip=${trip.id}`,
  };
}

/**
 * 지금 알림함에 보여 줄 알림. 켜져 있지 않으면 비어 있어요.
 * 순서: 오늘 일정 → 곧 떠나는 순 출발 알림 → 다녀온 뒤 기록. 샘플·보관한 여행은 제외해요.
 */
export function computeReminders(trips: readonly Trip[], settings: NotificationSettings, now: Date): Reminder[] {
  if (!settings.enabled) return [];
  const today: Reminder[] = [];
  const departures: { left: number; reminder: Reminder }[] = [];
  const records: Reminder[] = [];
  for (const trip of realTrips(trips)) {
    if (trip.archived) continue;
    const day = tripToday(trip, now);
    if (day >= trip.startDate && day <= trip.endDate) {
      if (settings.dailyBriefing) today.push(todayReminder(trip, day));
    } else if (day < trip.startDate) {
      const reminder = departureReminder(trip, day, settings);
      if (reminder) departures.push({ left: diffDays(day, trip.startDate), reminder });
    } else {
      const reminder = recordReminder(trip, day);
      if (reminder) records.push(reminder);
    }
  }
  departures.sort((a, b) => a.left - b.left);
  return [...today, ...departures.map((d) => d.reminder), ...records];
}

// ───────────── 읽음 상태 (preferences.notifications.readIds) ─────────────

/** 읽은 알림 id 목록에 더해요. 중복 없이, 가장 최근 것부터 상한(300개)만 남겨요. */
export function markRead(readIds: readonly string[], ids: readonly string[], cap: number = LIMITS.maxReadNotifications): string[] {
  const fresh = ids.filter((id) => id.length > 0 && id.length <= 160);
  const added = new Set(fresh);
  const kept = readIds.filter((id) => !added.has(id));
  return [...kept, ...new Set(fresh)].slice(-cap);
}

export function isUnread(reminder: Pick<Reminder, 'id'>, readIds: readonly string[]): boolean {
  return !readIds.includes(reminder.id);
}

export function unreadCount(reminders: readonly Pick<Reminder, 'id'>[], readIds: readonly string[]): number {
  const read = new Set(readIds);
  return reminders.filter((reminder) => !read.has(reminder.id)).length;
}
