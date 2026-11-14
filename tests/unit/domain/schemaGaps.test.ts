/**
 * 2회차에 더한 스키마 필드: 기본값·검증 범위·도메인 동작.
 * (사진 메모, 사진 연결 기준, 공유에서 빼기, 알림 읽음, 공유본 tripId, 직접 정한 시각, 방문↔계획 연결, 연결 근거)
 */
import { describe, expect, it } from 'vitest';
import { isUnread, markRead, unreadCount } from '@/domain/notifications';
import { DEFAULT_MATCH_THRESHOLDS, matchPhoto, thresholdsFromPreferences } from '@/domain/photoMatch';
import { autoSchedule, setItemTime, setItemTimeSource } from '@/domain/schedule';
import { isShareExcluded, shareExcludedPlaces, tripToShared } from '@/domain/share';
import {
  LIMITS,
  defaultPreferences,
  photoMetaSchema,
  placeSchema,
  preferencesSchema,
  scheduleItemSchema,
  sharedItinerarySchema,
  visitSchema,
} from '@/domain/types';
import { buildDayTimeline } from '@/features/diary/model';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-01-01T00:00:00.000Z';
const NOW = new Date('2026-11-14T03:00:00.000Z');

describe('defaults: every existing record still parses', () => {
  it('old place / schedule item / visit / photo / preferences records parse without the new fields', () => {
    expect(placeSchema.parse({ id: 'p', name: '장소', updatedAt: STAMP }).shareExclude).toBeUndefined();
    expect(scheduleItemSchema.parse({ id: 's', placeId: 'p', date: '2026-11-20', start: '09:00', end: '10:00', updatedAt: STAMP }).timeSource).toBeUndefined();
    expect(visitSchema.parse({ id: 'v', date: '2026-11-20', title: '방문', updatedAt: STAMP }).scheduleItemId).toBeUndefined();
    const photo = photoMetaSchema.parse({ id: 'ph', tripId: 't', fileName: 'a.jpg', createdAt: STAMP });
    expect(photo.note).toBeUndefined();
    expect(photo.evidence).toBeUndefined();
    const prefs = preferencesSchema.parse({ name: '지우', notifications: { enabled: true } });
    expect(prefs.photoMatch).toEqual({ distanceM: 150, minutes: 90 });
    expect(prefs.notifications.readIds).toEqual([]);
    expect(defaultPreferences().photoMatch).toEqual({ distanceM: 150, minutes: 90 });
  });
});

describe('PhotoMeta.note', () => {
  it('accepts up to 300 characters', () => {
    expect(photoMetaSchema.safeParse({ ...makePhoto('ph', 't'), note: '가'.repeat(LIMITS.photoNote) }).success).toBe(true);
    expect(photoMetaSchema.safeParse({ ...makePhoto('ph', 't'), note: '가'.repeat(LIMITS.photoNote + 1) }).success).toBe(false);
  });
});

describe('Preferences.photoMatch (NaN-proof, 원본 B15)', () => {
  it('clamps to 10~2000 m and 1~720 min, rounds, and falls back to defaults for NaN / null / text', () => {
    const parse = (photoMatch: unknown) => preferencesSchema.parse({ photoMatch }).photoMatch;
    expect(parse({ distanceM: 5, minutes: 9999 })).toEqual({ distanceM: 10, minutes: 720 });
    expect(parse({ distanceM: 333.6, minutes: '45' })).toEqual({ distanceM: 334, minutes: 45 });
    expect(parse({ distanceM: Number.NaN, minutes: null })).toEqual({ distanceM: 150, minutes: 90 });
    expect(parse({ distanceM: '', minutes: 'abc' })).toEqual({ distanceM: 150, minutes: 90 });
    expect(parse('garbage')).toEqual({ distanceM: 150, minutes: 90 });
    expect(parse(undefined)).toEqual({ distanceM: 150, minutes: 90 });
    // JSON에 NaN이 null로 저장돼도 전체 설정이 깨지지 않아요
    const roundTrip = preferencesSchema.safeParse(JSON.parse(JSON.stringify({ photoMatch: { distanceM: Number.NaN, minutes: 30 } })));
    expect(roundTrip.success && roundTrip.data.photoMatch).toEqual({ distanceM: 150, minutes: 30 });
  });

  it('thresholdsFromPreferences feeds matchPhoto: a tighter radius stops a GPS match', () => {
    expect(thresholdsFromPreferences(undefined)).toEqual(DEFAULT_MATCH_THRESHOLDS);
    expect(thresholdsFromPreferences({ distanceM: Number.NaN, minutes: 5000 })).toEqual({ distanceMeters: 150, minutes: 720 });
    const trip = makeTrip({ places: [makePlace('a', { lat: 35.0, lng: 135.0 })] });
    // 약 111m 떨어진 곳에서 찍은 사진
    const facts = { takenAt: '2026-11-21T10:00:00', offset: '+09:00', lat: 35.001, lng: 135.0 };
    expect(matchPhoto(facts, trip, thresholdsFromPreferences({ distanceM: 150, minutes: 90 })).status).toBe('matched');
    expect(matchPhoto(facts, trip, thresholdsFromPreferences({ distanceM: 50, minutes: 90 })).status).toBe('day-only');
  });
});

describe('Place.shareExclude', () => {
  const trip = makeTrip({
    startDate: '2026-11-20',
    endDate: '2026-11-22',
    places: [makePlace('a', { name: '공개 장소' }), makePlace('home', { name: '이모 댁', shareExclude: true }), makePlace('h', { name: '호텔', category: '숙소' }), makePlace('x', { name: '안 넣은 곳', shareExclude: true })],
    schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'home', '2026-11-20', '11:00', '12:00'), makeItem('s3', 'h', '2026-11-20', '20:00', '21:00')],
  });

  it('drops excluded places and their schedule items from the shared itinerary', () => {
    const result = tripToShared(trip, { id: 'local', name: '여행자' }, { token: 'tok12345', visibility: 'link', includeNotes: true, now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shared.items.map((item) => item.name)).toEqual(['공개 장소']);
    expect(JSON.stringify(result.shared)).not.toContain('이모 댁');
  });

  it('lists the scheduled places that will not be published (for the preview)', () => {
    expect(shareExcludedPlaces(trip).map((place) => place.name)).toEqual(['이모 댁']);
    expect(isShareExcluded({ category: '숙소' })).toBe(true);
    expect(isShareExcluded({ category: '맛집', shareExclude: false })).toBe(false);
  });

  it('fails as "empty" when every scheduled place is excluded', () => {
    const onlyPrivate = { ...trip, schedule: trip.schedule.filter((item) => item.placeId === 'home') };
    expect(tripToShared(onlyPrivate, { id: 'local', name: '여행자' }, { token: 'tok12345', visibility: 'link', includeNotes: false, now: NOW })).toEqual({ ok: false, reason: 'empty' });
  });

  it('a shared itinerary never carries photo notes (공유본에는 사진 정보가 없어요)', () => {
    const result = tripToShared(trip, { id: 'local', name: '여행자' }, { token: 'tok12345', visibility: 'link', includeNotes: true, now: NOW });
    expect(result.ok && Object.keys(result.shared)).not.toContain('photos');
    expect(result.ok && JSON.stringify(result.shared)).not.toMatch(/note":"[^"]+/);
  });
});

describe('SharedItinerary.tripId', () => {
  it('is optional and validated like an id', () => {
    const base = { token: 'tok12345', title: '공유', author: { id: 'local', name: '나' }, destinations: [{ city: '교토' }], timezone: 'Asia/Tokyo', month: '2026-11', days: 2, items: [], createdAt: STAMP };
    expect(sharedItinerarySchema.parse(base).tripId).toBeUndefined();
    expect(sharedItinerarySchema.parse({ ...base, tripId: 'trip_1' }).tripId).toBe('trip_1');
    expect(sharedItinerarySchema.safeParse({ ...base, tripId: '' }).success).toBe(false);
  });
});

describe('notification read state', () => {
  it('markRead dedupes, keeps the newest and caps the list', () => {
    expect(markRead(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(markRead([], ['x', 'x'])).toEqual(['x']);
    const many = Array.from({ length: LIMITS.maxReadNotifications }, (_, i) => `n${i}`);
    const next = markRead(many, ['new']);
    expect(next).toHaveLength(LIMITS.maxReadNotifications);
    expect(next.at(-1)).toBe('new');
    expect(next[0]).toBe('n1');
    expect(preferencesSchema.safeParse({ notifications: { readIds: next } }).success).toBe(true);
  });

  it('counts unread reminders by id', () => {
    const reminders = [{ id: 'today:t:2026-11-20' }, { id: 'departure:t:7' }];
    expect(unreadCount(reminders, [])).toBe(2);
    expect(unreadCount(reminders, ['departure:t:7', 'old'])).toBe(1);
    expect(isUnread({ id: 'departure:t:7' }, ['departure:t:7'])).toBe(false);
  });
});

describe('ScheduleItem.timeSource', () => {
  const trip = makeTrip({
    startDate: '2026-11-20',
    endDate: '2026-11-20',
    places: [makePlace('a', { stayMinutes: 60 }), makePlace('b', { stayMinutes: 60 })],
    schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'b', '2026-11-20', '10:30', '11:30')],
  });

  it('setItemTime marks the item as user-timed only when the start changes', () => {
    const moved = setItemTime(trip, 's2', { start: '15:00' }, { stamp: STAMP });
    expect(moved.trip.schedule.find((item) => item.id === 's2')?.timeSource).toBe('user');
    const longer = setItemTime(trip, 's2', { stayMinutes: 90 }, { stamp: STAMP });
    expect(longer.trip.schedule.find((item) => item.id === 's2')?.timeSource).toBeUndefined();
  });

  it('autoSchedule keeps a user-timed item where it is; releasing it lets the recommendation move it again', () => {
    const userTimed = setItemTime(trip, 's2', { start: '15:00' }, { stamp: STAMP }).trip;
    const kept = autoSchedule(userTimed, undefined, { stamp: STAMP });
    expect(kept.schedule.find((item) => item.id === 's2')).toMatchObject({ start: '15:00', timeSource: 'user' });
    const released = setItemTimeSource(userTimed, 's2', 'auto', { stamp: STAMP });
    const redone = autoSchedule(released, undefined, { stamp: STAMP });
    expect(redone.schedule.find((item) => item.placeId === 'b')?.start).not.toBe('15:00');
    expect(setItemTimeSource(trip, 's1', 'auto')).toBe(trip);
  });
});

describe('Visit.scheduleItemId', () => {
  it('attaches a "다녀왔어요" visit to its own plan row even when the same place is planned twice that day', () => {
    const trip = makeTrip({
      places: [makePlace('a')],
      schedule: [makeItem('morning', 'a', '2026-11-20', '09:00', '10:00'), makeItem('evening', 'a', '2026-11-20', '18:00', '19:00')],
      visits: [visitSchema.parse({ id: 'v1', date: '2026-11-20', title: '저녁에 다시', placeId: 'a', time: '18:00', scheduleItemId: 'evening', updatedAt: STAMP })],
    });
    const { rows } = buildDayTimeline(trip, '2026-11-20', []);
    expect(rows.find((row) => row.plan?.id === 'evening')?.visits.map((v) => v.id)).toEqual(['v1']);
    expect(rows.find((row) => row.plan?.id === 'morning')?.visits).toEqual([]);
  });
});

describe('PhotoMeta.evidence', () => {
  it('holds up to five short sentences', () => {
    expect(photoMetaSchema.safeParse({ ...makePhoto('ph', 't'), evidence: ['사진 위치가 기요미즈데라에서 150m 안이에요.'] }).success).toBe(true);
    expect(photoMetaSchema.safeParse({ ...makePhoto('ph', 't'), evidence: Array(6).fill('x') }).success).toBe(false);
  });
});
