import { describe, expect, it } from 'vitest';
import {
  convertLegacyState,
  convertLegacyTrip,
  convertLegacyTrips,
  isLegacySampleId,
  mapLegacyImage,
  mergeLegacyPreferences,
  readLegacyEnvelope,
} from '@/domain/legacy';
import { defaultPreferences, tripSchema } from '@/domain/types';

const NOW = '2026-11-14T03:00:00.000Z';
const opts = { now: NOW };

function legacyTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: '0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10',
    name: '오사카 먹방',
    cities: ['일본·오사카', '교토'],
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    timezone: 'Asia/Tokyo',
    status: 'upcoming',
    companion: '연인',
    mode: 'TRANSIT',
    pace: 'active',
    dayStart: '08:30',
    dayEnd: '20:00',
    accommodation: '난바 호텔',
    cover: '/images/kyoto.jpg',
    places: [
      { id: 'p1', name: '도톤보리', city: '오사카', country: '일본', lat: 34.6687, lng: 135.5013, timezone: 'Asia/Tokyo', category: '맛집', provider: 'manual', duration: 90, priority: 3, note: '타코야키', address: '주오구', website: 'https://example.com/a', hours: { '1': [{ open: '10:00', close: '22:00' }], '2': [{ open: '09:00', close: '24:00' }] } },
      { id: 'p2', name: '오사카성', city: '오사카', country: '일본', lat: 34.6873, lng: 135.5262, timezone: 'Asia/Tokyo', category: '문화', provider: 'manual', duration: 120, priority: 1 },
      { id: 'g1', provider: 'google', providerId: 'x', name: '저장한 Google 장소', city: '', country: '', timezone: 'Asia/Tokyo', category: '정보 다시 불러오기', lat: 0, lng: 0, duration: 60, priority: 2 },
    ],
    items: [
      { id: 'i1', placeId: 'p2', date: '2026-12-01', time: '10:00', duration: 120, travelMinutes: 0, travelSource: 'none', locked: true, note: '예약 번호 123', reason: '', order: 0 },
      { id: 'i2', placeId: 'p1', date: '2026-12-01', time: '13:00', duration: 90, travelMinutes: 15, travelSource: 'estimate', locked: false, note: '', reason: '', order: 1 },
    ],
    visits: [
      { id: 'v1', name: '도톤보리 산책', date: '2026-12-01', time: '19:00', note: '야경', source: 'manual', placeId: 'p1' },
      { id: 'v2', name: '', date: '2026-12-02', time: '', note: '', source: 'manual', itineraryItemId: 'i1' },
    ],
    routes: [{ fromId: 'p2', toId: 'p1', minutes: 35, source: 'manual' }],
    dayNotes: { '2026-12-01': '첫날 좋았다', '2026-12-02': '   ' },
    unknownField: { evil: true },
    ...overrides,
  };
}

describe('convertLegacyTrip', () => {
  it('maps a full legacy trip onto the new schema', () => {
    const { trip, skipped } = convertLegacyTrip(legacyTrip(), opts);
    expect(skipped).toEqual([]);
    expect(trip).not.toBeNull();
    if (!trip) return;
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.id).toBe('0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10');
    expect(trip.destinations.map((d) => d.city)).toEqual(['오사카', '교토']);
    expect(trip.destinations[1]?.countryCode).not.toBe('');
    expect(trip.companionStyle).toBe('커플');
    expect(trip.lodging).toEqual({ name: '난바 호텔' });
    expect(trip.cover).toBe('asset:/img/kyoto-a.webp');
    expect(trip.isSample).toBe(false);
    expect(trip.archived).toBe(false);
    expect(trip.dayStart).toBe('08:30');
    expect('unknownField' in trip).toBe(false);
    expect('mode' in trip).toBe(false);
  });

  it('converts places: priority, hours summary, google placeholder coords, address into note', () => {
    const { trip } = convertLegacyTrip(legacyTrip(), opts);
    const [p1, p2, g1] = trip!.places;
    expect(p1).toMatchObject({ priority: 1, category: '맛집', stayMinutes: 90, openTime: '09:00', closeTime: '23:59', hoursVerified: false, url: 'https://example.com/a' });
    expect(p1?.note).toContain('타코야키');
    expect(p1?.note).toContain('주소: 주오구');
    expect(p1?.note).not.toContain('일정 메모');
    expect(p2?.priority).toBe(2);
    expect(p2?.note).toContain('일정 메모(12-01 10:00): 예약 번호 123');
    expect(g1?.lat).toBeUndefined();
    expect(g1?.source).toBe('provider');
    expect(g1?.category).toBe('기타');
  });

  it('maps items: locked → fixed, end = time + duration, manual routes → user travel', () => {
    const { trip } = convertLegacyTrip(legacyTrip(), opts);
    const [i1, i2] = trip!.schedule;
    expect(i1).toMatchObject({ id: 'i1', placeId: 'p2', start: '10:00', end: '12:00', fixed: true, travelSource: 'estimated' });
    expect(i2).toMatchObject({ id: 'i2', start: '13:00', end: '14:30', fixed: false, travelMinutes: 35, travelSource: 'user' });
  });

  it('maps visits and dayNotes, linking visits through itinerary items', () => {
    const { trip } = convertLegacyTrip(legacyTrip(), opts);
    expect(trip!.visits[0]).toMatchObject({ id: 'v1', title: '도톤보리 산책', placeId: 'p1', time: '19:00', memo: '야경' });
    expect(trip!.visits[1]).toMatchObject({ id: 'v2', placeId: 'p2', title: '오사카성' });
    expect(trip!.visits[1]?.time).toBeUndefined();
    expect(trip!.notes).toEqual([{ date: '2026-12-01', text: '첫날 좋았다', updatedAt: NOW }]);
  });

  it('marks demo- trips as samples and archived status as archived', () => {
    expect(convertLegacyTrip(legacyTrip({ id: 'demo-kyoto' }), opts).trip?.isSample).toBe(true);
    expect(convertLegacyTrip(legacyTrip({ status: 'archived' }), opts).trip?.archived).toBe(true);
    expect(isLegacySampleId('demo-x')).toBe(true);
    expect(isLegacySampleId(3)).toBe(false);
  });

  it('skips only the invalid items and keeps the rest of the trip', () => {
    const raw = legacyTrip({
      places: [...legacyTrip().places, { id: 'bad', name: '' }, 'nope', { id: 'p1', name: '중복' }],
      items: [...legacyTrip().items, { id: 'i3', placeId: 'missing', date: '2026-12-01', time: '10:00' }, { id: 'i4', placeId: 'p1', date: '2026-13-40', time: '10:00' }, { id: 'i5', placeId: 'p1', date: '2026-12-02', time: '9시' }],
      visits: [{ id: 'v9', name: '날짜 없음' }],
      dayNotes: { 'not-a-date': 'x', '2026-12-02': 42 },
    });
    const { trip, skipped } = convertLegacyTrip(raw, opts);
    expect(trip).not.toBeNull();
    expect(trip!.places).toHaveLength(3);
    expect(trip!.schedule).toHaveLength(2);
    expect(trip!.visits).toHaveLength(0);
    expect(skipped).toHaveLength(9);
    for (const item of skipped) {
      expect(item.what).toContain('오사카 먹방');
      expect(item.reason.length).toBeGreaterThan(0);
    }
  });

  it('rejects a trip only when it cannot be recovered (no dates / no id)', () => {
    expect(convertLegacyTrip(legacyTrip({ startDate: 'x' }), opts).trip).toBeNull();
    expect(convertLegacyTrip(legacyTrip({ id: '' }), opts).trip).toBeNull();
    expect(convertLegacyTrip('string', opts).trip).toBeNull();
    expect(convertLegacyTrip(legacyTrip({ startDate: '2020-01-01', endDate: '2023-01-01' }), opts).trip).toBeNull();
  });

  it('repairs what it can: swapped dates, bad timezone, missing cities, long names, odd ids', () => {
    const { trip } = convertLegacyTrip(
      legacyTrip({ id: 'has space', startDate: '2026-12-05', endDate: '2026-12-01', timezone: 'Mars/Base', cities: [], name: '가'.repeat(150), companion: '외계인', cover: 'data:image/png;base64,AAAA' }),
      opts,
    );
    expect(trip).not.toBeNull();
    expect(trip!.id).toMatch(/^trip_[0-9a-f]{16}$/);
    expect(trip!.startDate).toBe('2026-12-01');
    expect(trip!.endDate).toBe('2026-12-05');
    // 잘못된 시간대 → 장소 도시(오사카)의 시간대
    expect(trip!.timezone).toBe('Asia/Tokyo');
    expect(trip!.destinations[0]?.city).toBe('오사카');
    expect(trip!.name).toHaveLength(60);
    expect(trip!.companionStyle).toBe('');
    expect(trip!.cover).toBeUndefined();
    // 같은 입력이면 같은 id (다시 옮겨도 중복이 생기지 않아요)
    const again = convertLegacyTrip(legacyTrip({ id: 'has space' }), opts);
    expect(again.trip!.id).toBe(trip!.id);
  });

  it('keeps references when a place id has to be regenerated', () => {
    const base = legacyTrip();
    const raw = legacyTrip({
      places: [{ ...base.places[1], id: 'place with space' }],
      items: [{ id: 'i1', placeId: 'place with space', date: '2026-12-01', time: '10:00', duration: 60 }],
      visits: [],
      routes: [],
    });
    const { trip } = convertLegacyTrip(raw, opts);
    expect(trip!.schedule[0]?.placeId).toBe(trip!.places[0]?.id);
  });
});

describe('convertLegacyTrips', () => {
  it('drops duplicate trip ids and non-objects, keeps the others', () => {
    const { trips, skipped } = convertLegacyTrips([legacyTrip(), legacyTrip(), null, legacyTrip({ id: 'other' })], opts);
    expect(trips.map((t) => t.id)).toEqual(['0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10', 'other']);
    expect(skipped).toHaveLength(2);
  });

  it('returns nothing for non-arrays', () => {
    expect(convertLegacyTrips({ not: 'array' }, opts)).toEqual({ trips: [], skipped: [] });
  });

  it('enforces the trip count limit', () => {
    const { trips, skipped } = convertLegacyTrips([legacyTrip({ id: 'a' }), legacyTrip({ id: 'b' }), legacyTrip({ id: 'c' })], opts, 2);
    expect(trips).toHaveLength(2);
    expect(skipped[0]?.what).toContain('1개');
  });
});

describe('readLegacyEnvelope', () => {
  it('reads the {state, pending, revision, writerId, changeId} envelope', () => {
    const raw = JSON.stringify({ state: { version: 1, trips: [] }, pending: false, revision: 12, writerId: 'w', changeId: 'c' });
    expect(readLegacyEnvelope(raw)).toEqual({ ok: true, state: { version: 1, trips: [] }, revision: 12 });
  });

  it('promotes a bare state like the original did', () => {
    const result = readLegacyEnvelope(JSON.stringify({ version: 1, trips: [] }));
    expect(result.ok).toBe(true);
  });

  it('tolerates NaN-turned-null settings (B15)', () => {
    const raw = JSON.stringify({ state: { version: 1, trips: [legacyTrip()], preferences: { matchDistance: null, matchMinutes: null } } });
    const result = readLegacyEnvelope(raw);
    expect(result.ok).toBe(true);
    if (result.ok) expect(convertLegacyState(result.state, opts).trips).toHaveLength(1);
  });

  it('rejects broken or foreign values', () => {
    expect(readLegacyEnvelope(null).ok).toBe(false);
    expect(readLegacyEnvelope('{oops').ok).toBe(false);
    expect(readLegacyEnvelope('[1,2]').ok).toBe(false);
    expect(readLegacyEnvelope('{"state":{"trips":"no"}}').ok).toBe(false);
    expect(readLegacyEnvelope('x'.repeat(20), 10).ok).toBe(false);
  });
});

describe('convertLegacyState', () => {
  const photo = (overrides: Record<string, unknown> = {}) => ({
    id: 'photo-1',
    tripId: '0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10',
    hash: 'abc',
    name: 'IMG_1.jpg',
    mime: 'image/jpeg',
    size: 1234,
    date: '2026-12-01',
    time: '13:10',
    note: '맛있었다',
    metadata: { confidence: 'high', evidence: [], originalLocalTime: '2026-12-01T13:10:00', offset: '+09:00', lat: 34.66, lng: 135.5 },
    itemId: 'i2',
    cover: true,
    ...overrides,
  });

  it('converts photo records and moves photo notes into the photo itself (not the day note)', () => {
    const result = convertLegacyState({ trips: [legacyTrip()], photos: [photo(), photo({ id: 'photo-2', cover: true, note: '', itemId: undefined, visitId: 'v1' })] }, opts);
    expect(result.photos).toHaveLength(2);
    const [first, second] = result.photos;
    expect(first?.legacyId).toBe('photo-1');
    expect(first?.cover).toBe(true);
    expect(second?.cover).toBe(false);
    expect(first?.meta).toMatchObject({ id: 'photo-1', tripId: '0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10', fileName: 'IMG_1.jpg', takenAt: '2026-12-01T13:10:00', offset: '+09:00', placeId: 'p1', linkSource: 'user', date: '2026-12-01', size: 1234, hash: 'abc' });
    expect(second?.meta.visitId).toBe('v1');
    expect(first?.meta.note).toBe('맛있었다');
    expect(second?.meta.note).toBeUndefined();
    const note = result.trips[0]?.notes.find((n) => n.date === '2026-12-01');
    expect(note?.text).toContain('첫날 좋았다');
    expect(note?.text).not.toContain('맛있었다');
  });

  it('keeps a photo note longer than 300 characters: first 300 on the photo, the full text in the day note', () => {
    const long = '가'.repeat(450);
    const result = convertLegacyState({ trips: [legacyTrip()], photos: [photo({ note: long, metadata: { evidence: ['촬영 시각 일치', 42, '사용자 확인'], originalLocalTime: '2026-12-01T13:10:00' } })] }, opts);
    expect(result.photos[0]?.meta.note).toHaveLength(300);
    expect(result.photos[0]?.meta.evidence).toEqual(['촬영 시각 일치', '사용자 확인']);
    expect(result.trips[0]?.notes.find((n) => n.date === '2026-12-01')?.text).toContain(`사진 메모 전문 · IMG_1.jpg: ${long}`);
  });

  it('skips photos of unknown trips and photos without ids', () => {
    const result = convertLegacyState({ trips: [legacyTrip()], photos: [photo({ tripId: 'nope' }), photo({ id: 7 }), photo()] }, opts);
    expect(result.photos).toHaveLength(1);
    expect(result.skipped).toHaveLength(2);
  });

  it('handles a non-object state', () => {
    expect(convertLegacyState(undefined, opts).trips).toEqual([]);
  });
});

describe('mapLegacyImage', () => {
  it('keeps only known bundled images', () => {
    expect(mapLegacyImage('__ASSET__img05_619a326a.jpg__')).toBe('asset:/img/kyoto-a.webp');
    expect(mapLegacyImage('__ASSET__img06_x.jpg__')).toBe('asset:/img/kyoto-b.webp');
    expect(mapLegacyImage('/images/italy.jpg')).toBeUndefined();
    expect(mapLegacyImage('https://evil.example/x.png')).toBeUndefined();
    expect(mapLegacyImage('data:image/jpeg;base64,kyoto')).toBeUndefined();
    expect(mapLegacyImage(42)).toBeUndefined();
  });
});

describe('mergeLegacyPreferences', () => {
  it('fills empty new settings from legacy ones without overriding user choices', () => {
    const current = defaultPreferences();
    const merged = mergeLegacyPreferences(current, {
      preferences: { nickname: '민지', notifications: true, quietStart: '23:00', quietEnd: 'bad', matchDistance: null },
      blockedAuthors: ['0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10', '나쁜 작성자', 5],
      permissionHistory: { photos: 'granted', location: 'revoked', notifications: 'prompt' },
    });
    expect(merged.name).toBe('민지');
    expect(merged.notifications.enabled).toBe(true);
    expect(merged.notifications.quietStart).toBe('23:00');
    expect(merged.notifications.quietEnd).toBe('08:00');
    expect(merged.permissions).toEqual({ photos: 'granted', location: 'denied', notifications: 'unknown' });
    expect(merged.blockedAuthors).toEqual([
      { id: '0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10', name: '차단한 여행자' },
      { id: '나쁜 작성자', name: '나쁜 작성자' },
    ]);
    expect(current.name).toBe('');

    const named = mergeLegacyPreferences({ ...current, name: '새이름' }, { preferences: { nickname: '민지' } });
    expect(named.name).toBe('새이름');
    expect(mergeLegacyPreferences(current, { preferences: { nickname: '여행자' } }).name).toBe('');
  });
});

describe('schema gaps filled from the original (2회차)', () => {
  it('maps a sensitive place (“민감한 위치 · 공유 제외”) to shareExclude', () => {
    const raw = legacyTrip();
    const places = [{ ...raw.places[0], sensitive: true }, raw.places[1]];
    const { trip } = convertLegacyTrip({ ...raw, places }, opts);
    expect(trip?.places.find((p) => p.id === 'p1')?.shareExclude).toBe(true);
    expect(trip?.places.find((p) => p.id === 'p2')?.shareExclude).toBeUndefined();
  });

  it('carries matchDistance/matchMinutes into photoMatch only when finite, clamped, and only over defaults', () => {
    const current = defaultPreferences();
    expect(current.photoMatch).toEqual({ distanceM: 150, minutes: 90 });
    expect(mergeLegacyPreferences(current, { preferences: { matchDistance: 300, matchMinutes: 45 } }).photoMatch).toEqual({ distanceM: 300, minutes: 45 });
    expect(mergeLegacyPreferences(current, { preferences: { matchDistance: 99999, matchMinutes: 0 } }).photoMatch).toEqual({ distanceM: 2000, minutes: 1 });
    expect(mergeLegacyPreferences(current, { preferences: { matchDistance: null, matchMinutes: Number.NaN } }).photoMatch).toEqual({ distanceM: 150, minutes: 90 });
    const chosen = { ...current, photoMatch: { distanceM: 50, minutes: 30 } };
    expect(mergeLegacyPreferences(chosen, { preferences: { matchDistance: 300, matchMinutes: 45 } }).photoMatch).toEqual({ distanceM: 50, minutes: 30 });
  });
});
