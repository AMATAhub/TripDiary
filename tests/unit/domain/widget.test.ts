import { describe, expect, it } from 'vitest';
import {
  WIDGET_LIMITS,
  buildWidgetSnapshot,
  memoryCaption,
  memoryPhotos,
  planNowIndex,
  widgetEntryAt,
  widgetFocus,
  zonedInstant,
} from '@/domain/widget';
import { zonedNow } from '@/domain/date';
import { scheduleForDate, selectHome, visitedScheduleItems } from '@/domain/trip';
import { dayNoteSchema, visitSchema, type Trip } from '@/domain/types';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-11-01T00:00:00.000Z';
const d = (iso: string) => new Date(iso);
/** 고정 난수 (섞기 결과를 테스트에서 고정) */
const fixedRandom = () => 0.42;
const HOUR = 3600_000;

/** 도쿄(UTC+9) 여행: 11월 20–23일, 첫날 일정 3개(+ 항공편), 둘째 날 1개 */
function tokyoTrip(over: Partial<Trip> = {}) {
  return makeTrip({
    id: 'tokyo',
    name: '도쿄 가을 여행',
    places: [
      makePlace('p1', { name: '아사쿠사' }),
      makePlace('p2', { name: '우에노 공원' }),
      makePlace('p3', { name: '스시 저녁' }),
      makePlace('p4', { name: '시부야' }),
      makePlace('pf', { name: '7C1101 인천 → 나리타', providerId: 'flight:7C1101' }),
    ],
    schedule: [
      makeItem('sf', 'pf', '2026-11-20', '06:00', '08:30'),
      makeItem('s1', 'p1', '2026-11-20', '09:00', '11:00'),
      makeItem('s2', 'p2', '2026-11-20', '13:00', '15:00'),
      makeItem('s3', 'p3', '2026-11-20', '18:00', '19:30'),
      makeItem('s4', 'p4', '2026-11-21', '10:00', '12:00'),
    ],
    ...over,
  });
}

describe('zonedInstant', () => {
  it('turns a wall clock in the trip time zone into the real instant', () => {
    expect(new Date(zonedInstant('2026-11-20', '09:00', 'Asia/Tokyo')).toISOString()).toBe('2026-11-20T00:00:00.000Z');
    expect(new Date(zonedInstant('2026-07-01', '12:00', 'Europe/Paris')).toISOString()).toBe('2026-07-01T10:00:00.000Z');
    expect(new Date(zonedInstant('2026-12-01', '12:00', 'Europe/Paris')).toISOString()).toBe('2026-12-01T11:00:00.000Z');
  });
});

describe('AC-W1 어떤 여행을 볼지', () => {
  const past = makeTrip({ id: 'past', startDate: '2026-10-01', endDate: '2026-10-03' });
  const soon = makeTrip({ id: 'soon', startDate: '2026-12-10', endDate: '2026-12-12' });
  const later = makeTrip({ id: 'later', startDate: '2027-01-10', endDate: '2027-01-12' });
  const nowDate = d('2026-11-01T00:00:00Z');

  it('picks the nearest upcoming trip for the D-day, ahead of past trips', () => {
    expect(widgetFocus([later, past, soon], [], nowDate)).toMatchObject({ kind: 'countdown', trip: { id: 'soon' } });
  });

  it('an ongoing trip wins over an upcoming one; of two ongoing, the earlier start wins', () => {
    const a = makeTrip({ id: 'a', startDate: '2026-10-30', endDate: '2026-11-03' });
    const b = makeTrip({ id: 'b', startDate: '2026-10-31', endDate: '2026-11-02' });
    expect(widgetFocus([soon, b, a], [], d('2026-11-01T03:00:00Z'))).toMatchObject({ kind: 'trip', trip: { id: 'a' } });
  });

  it('agrees with the home selection when there are no samples', () => {
    const trips = [later, past, soon];
    for (const at of ['2026-09-01T00:00:00Z', '2026-10-02T03:00:00Z', '2026-12-11T03:00:00Z', '2027-02-01T00:00:00Z']) {
      const home = selectHome(trips, d(at));
      const focus = widgetFocus(trips, [], d(at));
      const expected = home.ongoing ?? home.next ?? home.past[0];
      expect(focus.kind === 'empty' ? null : focus.trip.id).toBe(expected?.id ?? null);
    }
  });

  it('remembers the most recent past trip that has photos', () => {
    const older = makeTrip({ id: 'older', startDate: '2026-08-01', endDate: '2026-08-03' });
    expect(widgetFocus([older, past], [makePhoto('x', 'older')], nowDate)).toMatchObject({ kind: 'memory', trip: { id: 'older' } });
    expect(widgetFocus([older, past], [], nowDate)).toMatchObject({ kind: 'memory', trip: { id: 'past' } });
  });

  it('ignores sample and archived trips, and is empty when nothing real is left', () => {
    const sample = makeTrip({ id: 'sample', isSample: true, startDate: '2026-12-01', endDate: '2026-12-02' });
    const archived = makeTrip({ id: 'arch', archived: true, startDate: '2026-12-01', endDate: '2026-12-02' });
    expect(widgetFocus([sample, archived], [], nowDate)).toEqual({ kind: 'empty' });
    expect(widgetFocus([], [], nowDate)).toEqual({ kind: 'empty' });
  });
});

describe('AC-W2 D-day', () => {
  it('counts down by the trip time zone and changes at local midnight', () => {
    const trip = tokyoTrip();
    // 도쿄 11월 17일 12:00 → D-3. 다음 항목은 도쿄 11월 18일 0시(= 11월 17일 15:00Z)
    const snap = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-11-17T03:00:00Z'), horizonMs: 24 * HOUR });
    expect(snap.entries[0]).toMatchObject({ kind: 'countdown', badge: 'D-3', title: '도쿄 가을 여행', place: '도쿄, 일본', dateLabel: '11월 20 – 23일', path: '/plan?trip=tokyo' });
    // 항공편 같은 뼈대 일정보다 첫 장소를 보여요
    expect(snap.entries[0]!.next).toEqual({ time: '첫날 9:00', name: '아사쿠사' });
    expect(snap.entries[1]).toMatchObject({ kind: 'countdown', badge: 'D-2', at: Date.parse('2026-11-17T15:00:00Z') });
  });

  it('says when the trip starts if the first day has no plan yet', () => {
    const trip = makeTrip({ startDate: '2026-11-20', endDate: '2026-11-21' });
    const [entry] = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-11-17T03:00:00Z'), horizonMs: 1 }).entries;
    expect(entry?.next).toBeUndefined();
    expect(entry?.message).toBe('11월 20일 (금)에 떠나요');
  });

  it('ends a long countdown with a date-only entry instead of a stale D-n (AC-W4)', () => {
    const far = makeTrip({ id: 'far', startDate: '2026-12-20', endDate: '2026-12-22' });
    const snap = buildWidgetSnapshot({ trips: [far], photos: [], now: d('2026-11-01T00:00:00Z') });
    const last = snap.entries[snap.entries.length - 1]!;
    expect(last).toMatchObject({ kind: 'countdown', badge: '12월 20일', message: '이날 떠나요' });
    expect(last.at).toBeGreaterThanOrEqual(snap.generatedAt + WIDGET_LIMITS.horizonMs);
    expect(snap.entries.filter((entry) => /^D-/.test(entry.badge))).toHaveLength(snap.entries.length - 1);
  });
});

describe('AC-W3 여행 중: 지금·다음 일정', () => {
  const trip = tokyoTrip();
  // 도쿄 11월 20일 08:00 (= 11월 19일 23:00Z)
  const snap = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-11-19T23:00:00Z'), horizonMs: 36 * HOUR });
  const at = (iso: string) => widgetEntryAt(snap, Date.parse(iso));

  it('starts on day 1 with the first place as next, skipping the flight', () => {
    expect(snap.entries[0]).toMatchObject({ kind: 'trip', badge: '1일 차', dateLabel: '11월 20일 (금)', path: '/plan?trip=tokyo&date=2026-11-20' });
    expect(snap.entries[0]!.now).toBeUndefined();
    expect(snap.entries[0]!.next).toEqual({ time: '9:00', name: '아사쿠사' });
  });

  it('moves to now/next as plans start and end, without the app', () => {
    // 도쿄 10:00 → 지금 아사쿠사, 다음 우에노
    expect(at('2026-11-20T01:00:00Z')).toMatchObject({ now: { time: '9:00 – 11:00', name: '아사쿠사' }, next: { time: '13:00', name: '우에노 공원' } });
    // 도쿄 11:00 끝나는 분까지는 아직 아사쿠사 (오늘 일정 카드와 같아요)
    expect(at('2026-11-20T02:00:30Z')?.now?.name).toBe('아사쿠사');
    // 도쿄 12:00 (빈 시간) → 지금 없음, 다음 우에노
    const gap = at('2026-11-20T03:00:00Z');
    expect(gap?.now).toBeUndefined();
    expect(gap?.next).toEqual({ time: '13:00', name: '우에노 공원' });
    // 도쿄 18:30 → 지금 스시 저녁, 다음은 내일 첫 일정
    expect(at('2026-11-20T09:30:00Z')).toMatchObject({ now: { name: '스시 저녁' }, next: { time: '내일 10:00', name: '시부야' } });
  });

  it('says the day is done after the last plan, then rolls to day 2 at midnight', () => {
    const done = at('2026-11-20T11:00:00Z'); // 도쿄 20:00
    expect(done?.message).toBe('오늘 일정을 모두 마쳤어요');
    expect(done?.next).toEqual({ time: '내일 10:00', name: '시부야' });
    expect(at('2026-11-20T15:00:00Z')).toMatchObject({ badge: '2일 차', dateLabel: '11월 21일 (토)' });
  });

  it('puts an entry at each plan start and one minute after each end, in order', () => {
    const times = snap.entries.map((entry) => new Date(entry.at).toISOString());
    for (const edge of ['2026-11-20T00:00:00.000Z', '2026-11-20T02:01:00.000Z', '2026-11-20T04:00:00.000Z', '2026-11-20T06:01:00.000Z', '2026-11-20T09:00:00.000Z', '2026-11-20T10:31:00.000Z', '2026-11-20T15:00:00.000Z']) {
      expect(times).toContain(edge);
    }
    for (let i = 1; i < snap.entries.length; i += 1) expect(snap.entries[i]!.at).toBeGreaterThan(snap.entries[i - 1]!.at);
  });

  it('uses the same "now" as the today card (frames and visited plans are skipped)', () => {
    const visitedTrip = tokyoTrip({ visits: [visitSchema.parse({ id: 'v', date: '2026-11-20', title: '아사쿠사', scheduleItemId: 's1', updatedAt: STAMP })] });
    for (const iso of ['2026-11-19T21:30:00Z', '2026-11-20T01:00:00Z', '2026-11-20T05:00:00Z', '2026-11-20T11:00:00Z']) {
      const local = zonedNow(d(iso), visitedTrip.timezone);
      const items = scheduleForDate(visitedTrip, local.date);
      const visited = visitedScheduleItems(visitedTrip, local.date, []);
      // TodayPlanCard: items.findIndex(item => !isFrame && item.end >= nowTime && !visited.has(item.id))
      const index = planNowIndex(visitedTrip, items, local.time, visited);
      const entry = buildWidgetSnapshot({ trips: [visitedTrip], photos: [], now: d(iso), horizonMs: 1 }).entries[0]!;
      const shown = entry.now?.name ?? (entry.next?.time.startsWith('내일') ? undefined : entry.next?.name);
      const expected = index >= 0 ? (visitedTrip.places.find((place) => place.id === items[index]!.placeId)?.name) : undefined;
      expect(shown).toBe(expected);
    }
    // 다녀온 아사쿠사는 도쿄 10:00에 "지금"이 아니에요
    const [entry] = buildWidgetSnapshot({ trips: [visitedTrip], photos: [], now: d('2026-11-20T01:00:00Z'), horizonMs: 1 }).entries;
    expect(entry?.now).toBeUndefined();
    expect(entry?.next?.name).toBe('우에노 공원');
  });

  it('shows a free-day line on a day without places', () => {
    const empty = tokyoTrip({ schedule: [] });
    const [entry] = buildWidgetSnapshot({ trips: [empty], photos: [], now: d('2026-11-20T03:00:00Z'), horizonMs: 1 }).entries;
    expect(entry?.message).toBe('오늘은 자유 일정이에요');
  });

  it('ends with a time-free entry when the timeline runs out mid-trip', () => {
    const long = tokyoTrip({ endDate: '2026-12-20' });
    const snap = buildWidgetSnapshot({ trips: [long], photos: [], now: d('2026-11-20T01:00:00Z'), maxEntries: 4 });
    expect(snap.entries).toHaveLength(4);
    expect(snap.entries[3]).toMatchObject({ kind: 'trip', badge: '여행 중', message: '앱을 열면 오늘 일정을 다시 맞춰요' });
    expect(snap.entries[3]!.now).toBeUndefined();
  });
});

describe('AC-W4 D-day → 여행 중 → 사진 다이어리', () => {
  it('flips at local midnight of the first day and after the last day', () => {
    const trip = makeTrip({ id: 'short', startDate: '2026-11-20', endDate: '2026-11-20', places: [makePlace('p1', { name: '공항 산책' })], schedule: [makeItem('s1', 'p1', '2026-11-20', '10:00', '11:00')] });
    const photo = makePhoto('ph1', 'short', { date: '2026-11-20', lat: 35.6, lng: 139.7 });
    const snap = buildWidgetSnapshot({ trips: [trip], photos: [photo], now: d('2026-11-19T12:00:00Z'), horizonMs: 48 * HOUR, random: fixedRandom });
    expect(snap.entries[0]!.kind).toBe('countdown');
    expect(widgetEntryAt(snap, Date.parse('2026-11-19T15:00:00Z'))?.kind).toBe('trip');
    expect(widgetEntryAt(snap, Date.parse('2026-11-20T15:00:00Z'))?.kind).toBe('memory');
    expect(snap.entries[snap.entries.length - 1]!.kind).toBe('memory');
    expect(snap.photoIds).toEqual(['ph1']);
  });

  it('goes back to the D-day when a new trip exists (rule 3)', () => {
    const past = makeTrip({ id: 'past', startDate: '2026-10-01', endDate: '2026-10-02' });
    const next = makeTrip({ id: 'next', startDate: '2026-12-24', endDate: '2026-12-26' });
    const [entry] = buildWidgetSnapshot({ trips: [past, next], photos: [makePhoto('a', 'past')], now: d('2026-11-01T00:00:00Z'), horizonMs: 1 }).entries;
    expect(entry).toMatchObject({ kind: 'countdown', path: '/plan?trip=next' });
  });
});

describe('AC-W5 사진 다이어리', () => {
  const trip = makeTrip({
    id: 'kyoto',
    name: '교토',
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    places: [makePlace('pk', { name: '기요미즈데라' }), makePlace('secret', { name: '우리 집', shareExclude: true })],
    visits: [
      visitSchema.parse({ id: 'v1', date: '2026-10-02', title: '절', memo: '단풍이 막 들기 시작했어요', updatedAt: STAMP }),
      visitSchema.parse({ id: 'v2', date: '2026-10-02', title: '집', placeId: 'secret', memo: '집 메모', updatedAt: STAMP }),
    ],
    notes: [dayNoteSchema.parse({ date: '2026-10-03', text: '마지막 날, 비가 왔어요', updatedAt: STAMP })],
  });
  const routed = [
    makePhoto('r1', 'kyoto', { date: '2026-10-01', lat: 35, lng: 135, placeId: 'pk', note: '첫날 저녁 노을' }),
    makePhoto('r2', 'kyoto', { date: '2026-10-02', routePin: { lat: 35, lng: 135, source: 'manual' }, visitId: 'v1' }),
    makePhoto('r3', 'kyoto', { date: '2026-10-03', lat: 35, lng: 135 }),
  ];
  const plain = makePhoto('n1', 'kyoto', { date: '2026-10-01' });
  const missing = makePhoto('m1', 'kyoto', { date: '2026-10-01', lat: 35, lng: 135, fileMissing: true });
  const sensitive = makePhoto('s1', 'kyoto', { lat: 35, lng: 135, placeId: 'secret' });
  const sensitiveVisit = makePhoto('s2', 'kyoto', { lat: 35, lng: 135, visitId: 'v2' });
  const other = makePhoto('o1', 'other', { lat: 1, lng: 1 });
  const now = d('2026-11-01T00:00:00Z');

  it('uses only photos on the photo route, with a file, outside sensitive places', () => {
    const chosen = memoryPhotos(trip, [plain, missing, sensitive, sensitiveVisit, other, ...routed], fixedRandom);
    expect(chosen.map((photo) => photo.id).sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('falls back to any photo of the trip when none is on the route, and stops at the limit', () => {
    expect(memoryPhotos(trip, [plain, missing], fixedRandom).map((photo) => photo.id)).toEqual(['n1']);
    const many = Array.from({ length: 20 }, (_, i) => makePhoto(`x${String(i).padStart(2, '0')}`, 'kyoto', { lat: 1, lng: 1 }));
    expect(memoryPhotos(trip, many, Math.random)).toHaveLength(WIDGET_LIMITS.maxPhotos);
  });

  it('is the same order for the same random numbers', () => {
    const a = memoryPhotos(trip, routed, fixedRandom).map((photo) => photo.id);
    const b = memoryPhotos(trip, [...routed].reverse(), fixedRandom).map((photo) => photo.id);
    expect(a).toEqual(b);
  });

  it('captions with the photo note, then the visit memo, then the day note — or nothing', () => {
    expect(memoryCaption(trip, routed[0]!)).toBe('첫날 저녁 노을');
    expect(memoryCaption(trip, routed[1]!)).toBe('단풍이 막 들기 시작했어요');
    expect(memoryCaption(trip, routed[2]!)).toBe('마지막 날, 비가 왔어요');
    expect(memoryCaption(trip, plain)).toBeUndefined();
  });

  it('changes the photo every 3 hours with its date, place and caption', () => {
    const snap = buildWidgetSnapshot({ trips: [trip], photos: routed, now, horizonMs: 9 * HOUR, random: fixedRandom });
    expect(snap.entries.map((entry) => entry.at - snap.generatedAt)).toEqual([0, 3 * HOUR, 6 * HOUR]);
    expect(new Set(snap.entries.map((entry) => entry.photoId)).size).toBe(3);
    const first = snap.entries.find((entry) => entry.photoId === 'r1');
    expect(first).toMatchObject({ kind: 'memory', badge: '다녀온 여행', photoLabel: '10월 1일 · 기요미즈데라', caption: '첫날 저녁 노을', path: '/diary?trip=kyoto&date=2026-10-01' });
    expect(snap.entries.find((entry) => entry.photoId === 'r3')?.photoLabel).toBe('10월 3일');
    expect([...snap.photoIds].sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('shows the same photo at the same time when the timeline is rebuilt later', () => {
    const a = buildWidgetSnapshot({ trips: [trip], photos: routed, now, horizonMs: 24 * HOUR, random: fixedRandom });
    const b = buildWidgetSnapshot({ trips: [trip], photos: routed, now: d('2026-11-01T04:10:00Z'), horizonMs: 8 * HOUR, random: fixedRandom });
    for (const entry of b.entries.slice(1)) expect(widgetEntryAt(a, entry.at)?.photoId).toBe(entry.photoId);
    expect(b.entries[1]!.at).toBe(Date.parse('2026-11-01T06:00:00Z'));
  });

  it('shows only the photo when there is no text', () => {
    const [entry] = buildWidgetSnapshot({ trips: [trip], photos: [makePhoto('solo', 'kyoto', { lat: 1, lng: 1 })], now, random: fixedRandom }).entries;
    expect(entry?.photoId).toBe('solo');
    expect(entry?.caption).toBeUndefined();
    expect(entry?.message).toBeUndefined();
  });

  it('keeps one still entry when no past trip has photos', () => {
    const bare = makeTrip({ id: 'bare', startDate: '2026-10-01', endDate: '2026-10-02' });
    const snap = buildWidgetSnapshot({ trips: [bare], photos: [], now });
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0]).toMatchObject({ kind: 'memory', message: '사진을 넣으면 여기서 그때를 다시 보여 줘요', path: '/diary?trip=bare' });
    expect(snap.photoIds).toEqual([]);
  });
});

describe('AC-W6 스냅숏에 넣는 것', () => {
  const KEYS = ['at', 'kind', 'path', 'badge', 'title', 'place', 'dateLabel', 'now', 'next', 'message', 'photoId', 'photoLabel', 'caption'];

  it('only carries allowed keys and no coordinates or file data', () => {
    const trips = [tokyoTrip(), makeTrip({ id: 'k', startDate: '2026-10-01', endDate: '2026-10-02' })];
    const photos = [makePhoto('p', 'k', { lat: 35.1, lng: 135.2, device: 'Phone', note: '메모' })];
    for (const now of ['2026-11-01T00:00:00Z', '2026-11-20T01:00:00Z', '2026-12-01T00:00:00Z']) {
      const snap = buildWidgetSnapshot({ trips, photos, now: d(now), random: fixedRandom });
      expect(Object.keys(snap).sort()).toEqual(['entries', 'generatedAt', 'photoIds', 'v']);
      for (const entry of snap.entries) for (const key of Object.keys(entry)) expect(KEYS).toContain(key);
      const text = JSON.stringify(snap);
      expect(text).not.toMatch(/35\.1|135\.2|Phone|base64|blob:/);
    }
  });

  it('drops photos and captions when "show photos and notes" is off', () => {
    const trip = makeTrip({ id: 'k', startDate: '2026-10-01', endDate: '2026-10-02' });
    const photos = [makePhoto('a', 'k', { lat: 1, lng: 1, note: '비밀 메모' }), makePhoto('b', 'k', { lat: 1, lng: 1 })];
    const snap = buildWidgetSnapshot({ trips: [trip], photos, now: d('2026-11-01T00:00:00Z'), showPrivate: false });
    expect(snap.photoIds).toEqual([]);
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0]).toMatchObject({ kind: 'memory', message: '사진 2장' });
    expect(JSON.stringify(snap)).not.toMatch(/비밀 메모|"photoId"|"caption"/);
  });

  it('clips long names and captions', () => {
    const trip = makeTrip({ id: 'long', name: '가'.repeat(60), startDate: '2026-10-01', endDate: '2026-10-02' });
    const photo = makePhoto('p', 'long', { lat: 1, lng: 1, note: '나'.repeat(300) });
    const [entry] = buildWidgetSnapshot({ trips: [trip], photos: [photo], now: d('2026-11-01T00:00:00Z') }).entries;
    expect(Array.from(entry!.title)).toHaveLength(WIDGET_LIMITS.nameChars);
    expect(Array.from(entry!.caption!)).toHaveLength(WIDGET_LIMITS.captionChars);
    expect(entry!.caption!.endsWith('…')).toBe(true);
  });
});

describe('AC-W7 누르면 열 경로', () => {
  it('encodes trip ids and only uses plan, diary and explore paths', () => {
    const odd = makeTrip({ id: 'a&b=c', startDate: '2026-12-01', endDate: '2026-12-02' });
    const [entry] = buildWidgetSnapshot({ trips: [odd], photos: [], now: d('2026-11-01T00:00:00Z'), horizonMs: 1 }).entries;
    expect(entry?.path).toBe('/plan?trip=a%26b%3Dc');
    const empty = buildWidgetSnapshot({ trips: [], photos: [], now: d('2026-11-01T00:00:00Z') });
    expect(empty.entries).toEqual([expect.objectContaining({ kind: 'empty', path: '/explore?tab=shared', badge: '둘러보기' })]);
  });
});

describe('widgetEntryAt', () => {
  it('returns the last started entry, or the first one before the timeline', () => {
    const snap = { entries: [{ at: 10 }, { at: 20 }, { at: 30 }] as never[] };
    expect(widgetEntryAt(snap, 5)).toEqual({ at: 10 });
    expect(widgetEntryAt(snap, 25)).toEqual({ at: 20 });
    expect(widgetEntryAt(snap, 99)).toEqual({ at: 30 });
    expect(widgetEntryAt({ entries: [] }, 1)).toBeUndefined();
  });
});

describe('글자 정리 (앱 확인 규칙과 같아요)', () => {
  it('drops invisible and direction characters, keeps emoji joiners, and falls back when nothing is left', () => {
    const place = makePlace('p1', { name: '​‮' });
    const trip = makeTrip({
      id: 'z',
      name: '​​',
      timezone: 'Asia/Seoul',
      startDate: '2026-11-20',
      endDate: '2026-11-21',
      places: [place],
      schedule: [makeItem('s1', 'p1', '2026-11-20', '09:00', '10:00')],
      notes: [dayNoteSchema.parse({ date: '2026-11-20', text: '👩‍💻 코딩 여행', createdAt: STAMP, updatedAt: STAMP })],
    });
    const snapshot = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-11-20T00:00:00Z'), horizonMs: HOUR });
    const entry = snapshot.entries[0]!;
    expect(entry.title).toBe('여행');
    expect(entry.now?.name ?? entry.next?.name).toBe('일정');
    const later = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-12-01T00:00:00Z'), horizonMs: HOUR });
    expect(later.entries[0]!.caption).toBe('👩‍💻 코딩 여행');
  });
});

describe('서머타임이 바뀌는 날', () => {
  it('changes D-n at the first real instant of a day whose midnight does not exist (Santiago)', () => {
    // 칠레는 2026-09-06 0시에 시계를 1시로 당겨요(UTC-4 → UTC-3). 그날의 첫 순간은 현지 1:00 = 04:00Z
    const trip = makeTrip({ id: 'cl', timezone: 'America/Santiago', startDate: '2026-09-20', endDate: '2026-09-22' });
    const snapshot = buildWidgetSnapshot({ trips: [trip], photos: [], now: d('2026-09-05T12:00:00Z'), horizonMs: 2 * 24 * HOUR });
    const ats = snapshot.entries.map((entry) => entry.at);
    expect([...ats].sort((a, b) => a - b)).toEqual(ats);
    const d14 = snapshot.entries.find((entry) => entry.badge === 'D-14');
    expect(d14 && new Date(d14.at).toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(widgetEntryAt(snapshot, Date.parse('2026-09-06T03:59:00Z'))?.badge).toBe('D-15');
  });
});
