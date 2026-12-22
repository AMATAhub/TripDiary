/**
 * 여행 카드(이미지로 저장): 무엇이 카드에 들어가고 무엇이 절대 들어가지 않는지, 자리 잡기와 글자 줄이기.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import type { PhotoMeta, Trip } from '@/domain/types';
import { diaryFlow } from '@/features/diary/diaryFlow';
import { CARD_HEIGHT, CARD_WIDTH, ellipsize, routeSlots, statsOf, wrapText } from '@/features/tripcard/draw';
import { CARD_STOPS_MAX, cardFileName, defaultCardStyle, pickEvenly, tripCardContent } from '@/features/tripcard/model';
import { inNativeWebView } from '@/platform/native/bridge';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

const D1 = '2026-11-20';
const D2 = '2026-11-21';
const STAMP = '2026-01-01T00:00:00.000Z';

const PLACES = [
  makePlace('tower', { name: '도쿄 타워', lat: 35.6586, lng: 139.7454, category: '문화' }),
  makePlace('temple', { name: '센소지', lat: 35.7148, lng: 139.7967, category: '문화' }),
  makePlace('hotel', { name: '비밀 호텔', lat: 35.69, lng: 139.7, category: '숙소' }),
  // 호텔에서 100m쯤: 이름 있는 다른 장소라 숨기지 않아요
  makePlace('cafe', { name: '호텔 옆 카페', lat: 35.6909, lng: 139.7, category: '카페' }),
  makePlace('friend', { name: '친구 집', lat: 35.62, lng: 139.65, category: '기타', shareExclude: true }),
];

const shot = (id: string, takenAt: string, lat?: number, lng?: number, over: Partial<PhotoMeta> = {}) =>
  makePhoto(id, 't1', { takenAt, offset: '+09:00', date: takenAt.slice(0, 10), ...(lat !== undefined ? { lat, lng } : {}), ...over });

const content = (trip: Trip, photos: PhotoMeta[], options = { names: true, dates: true }) => tripCardContent(trip, photos, diaryFlow(trip, photos, DEFAULT_MATCH_THRESHOLDS), options);

const PHOTOS = [
  shot('tower1', `${D1}T10:00:00`, 35.6586, 139.7454),
  shot('tower2', `${D1}T10:20:00`, 35.6586, 139.7454),
  shot('friend1', `${D1}T13:00:00`, 35.62, 139.65),
  shot('nowhere', `${D1}T16:00:00`, 35.66, 139.8),
  shot('hotel1', `${D1}T22:00:00`, 35.69, 139.7),
  shot('hotel2', `${D2}T08:00:00`, 35.69, 139.7),
  shot('temple1', `${D2}T11:00:00`, 35.7148, 139.7967),
];
const TRIP = makeTrip({ name: '도쿄 겨울', places: PLACES, startDate: D1, endDate: '2026-11-23' });

describe('카드 내용', () => {
  it('숙소와 "공유에서 빼기" 장소는 이름·번호·사진·개수 어디에도 없어요', () => {
    const card = content(TRIP, PHOTOS);
    expect(card.stops.map((stop) => stop.name)).toEqual(['도쿄 타워', undefined, '센소지']);
    expect(card.stops.map((stop) => stop.no)).toEqual([1, 2, 3]);
    expect(card.placeCount).toBe(3);
    expect(card.photoCount).toBe(4);
    expect([...card.photoIds].sort()).toEqual(['nowhere', 'temple1', 'tower1', 'tower2']);
    const text = JSON.stringify(card);
    for (const secret of ['비밀 호텔', '친구 집', 'hotel1', 'hotel2', 'friend1']) expect(text).not.toContain(secret);
  });

  it('좌표·촬영 시각·메모·동행자 같은 값은 내용에 담지 않아요', () => {
    const trip = makeTrip({ ...TRIP, notes: [{ date: D1, text: '비밀 일기', updatedAt: STAMP }], visits: [{ id: 'v1', date: D1, title: '도쿄 타워', placeId: 'tower', memo: '비밀 메모', updatedAt: STAMP }] });
    const text = JSON.stringify(content(trip, PHOTOS));
    for (const secret of ['비밀 일기', '비밀 메모', '35.6', '139.7', 'T10:00', '10:00']) expect(text).not.toContain(secret);
  });

  it('숙소 옆이라도 이름 있는 다른 장소는 보여요. 어디인지 모르는 가까운 곳은 숙소로 봐요', () => {
    const near = content(TRIP, [shot('cafe1', `${D1}T09:00:00`, 35.6909, 139.7, { placeId: 'cafe' })]);
    expect(near.stops.map((stop) => stop.name)).toEqual(['호텔 옆 카페']);
    const trip = makeTrip({ ...TRIP, places: PLACES.filter((place) => place.id !== 'cafe').map((place) => (place.id === 'hotel' ? { ...place, lat: 35.6912 } : place)) });
    const unknown = content(trip, [shot('x1', `${D1}T09:00:00`, 35.69005, 139.7)]);
    expect(unknown).toMatchObject({ placeCount: 0, photoCount: 0, stops: [], photoIds: [] });
  });

  it('밤 마지막 곳과 다음 날 아침 첫 곳이 같으면(숙소 추정) 담은 숙소가 없어도 빼요', () => {
    const trip = makeTrip({ ...TRIP, places: [] });
    const card = content(trip, [shot('a', `${D1}T12:00:00`, 35.6586, 139.7454), shot('n', `${D1}T23:00:00`, 35.73, 139.6), shot('m', `${D2}T07:30:00`, 35.73, 139.6), shot('b', `${D2}T12:00:00`, 35.7148, 139.7967)]);
    expect(card.stops).toHaveLength(2);
    expect(card.photoIds.sort()).toEqual(['a', 'b']);
  });

  it('추정한 숙소에 낮에 들러 찍은 사진(체크인·짐 찾기)도 빼요', () => {
    const trip = makeTrip({ ...TRIP, places: [] });
    const shots = [shot('checkin', `${D1}T15:30:00`, 35.73, 139.6), shot('walk', `${D1}T18:00:00`, 35.6586, 139.7454), shot('n', `${D1}T23:00:00`, 35.73, 139.6), shot('m', `${D2}T07:30:00`, 35.73, 139.6), shot('b', `${D2}T12:00:00`, 35.7148, 139.7967), shot('bags', `${D2}T17:00:00`, 35.7302, 139.6001)];
    const card = content(trip, shots);
    expect([...card.photoIds].sort()).toEqual(['b', 'walk']);
    expect(card).toMatchObject({ photoCount: 2, placeCount: 2 });
    expect(card.stops).toHaveLength(2);
  });

  it('추정한 숙소가 분류 없는 장소에 연결돼 있으면 그 장소의 이름·방문 기록·다른 날 사진도 빼요', () => {
    const trip = makeTrip({ ...TRIP, places: [makePlace('bnb', { name: '비밀 에어비앤비', lat: 35.73, lng: 139.6, category: '기타' }), ...PLACES.slice(0, 2)], visits: [{ id: 'v1', date: D1, title: '비밀 에어비앤비', placeId: 'bnb', memo: '', updatedAt: STAMP }] });
    const at = (id: string, time: string) => shot(id, time, 35.73, 139.6, { placeId: 'bnb', linkSource: 'gps' });
    const card = content(trip, [at('noon', `${D1}T13:00:00`), shot('t', `${D1}T18:00:00`, 35.6586, 139.7454), at('n', `${D1}T23:00:00`), at('m', `${D2}T07:30:00`), shot('s', `${D2}T12:00:00`, 35.7148, 139.7967)]);
    expect(card).toMatchObject({ placeCount: 2, photoCount: 2 });
    expect(JSON.stringify(card)).not.toMatch(/에어비앤비|noon/);
  });

  it('좌표 없이 이름만 붙인 "공유에서 빼기" 장소도, 다른 날 같은 자리에서 찍은 사진까지 빼요', () => {
    const trip = makeTrip({ ...TRIP, places: [makePlace('home', { name: '친구 집', lat: undefined, lng: undefined, category: '기타', shareExclude: true })] });
    const card = content(trip, [shot('d1', `${D1}T13:00:00`, 35.62, 139.65, { placeId: 'home', linkSource: 'user' }), shot('a', `${D1}T18:00:00`, 35.6586, 139.7454), shot('d2', `${D2}T14:00:00`, 35.6202, 139.6501), shot('b', `${D2}T18:00:00`, 35.7148, 139.7967)]);
    expect([...card.photoIds].sort()).toEqual(['a', 'b']);
    expect(card).toMatchObject({ placeCount: 2, photoCount: 2 });
  });

  it('숙소 사진이 옆 장소와 한 묶음이 돼도 한 장씩 빼요. 그 장소에서 찍은 사진과 직접 고른 사진은 남아요', () => {
    // 호텔에서 북쪽 220m 거리에 있는 이름 있는 장소 (한 묶음으로 묶이는 거리)
    const trip = makeTrip({ ...TRIP, places: [makePlace('hotel', { name: '비밀 호텔', lat: 35.69, lng: 139.7, category: '숙소' }), makePlace('market', { name: '골목 시장', lat: 35.692, lng: 139.7, category: '쇼핑' })] });
    const market = (id: string, minute: number, lat: number, over: Partial<PhotoMeta> = {}) => shot(id, `${D1}T14:${String(minute).padStart(2, '0')}:00`, lat, 139.7, { placeId: 'market', linkSource: 'gps', ...over });
    const photos = [market('lobby', 0, 35.6902), market('gate', 6, 35.6908), market('m1', 8, 35.692), market('m2', 12, 35.6921), market('m3', 16, 35.6919), market('picked', 18, 35.6908, { linkSource: 'user' })];
    const card = content(trip, photos);
    expect(card.stops.map((stop) => stop.name)).toEqual(['골목 시장']);
    expect([...card.photoIds].sort()).toEqual(['m1', 'm2', 'm3', 'picked']);
    expect(JSON.stringify(card)).not.toMatch(/lobby|gate/);
    // 남는 사진이 없으면 번호도 없어요
    expect(content(trip, [market('lobby', 0, 35.6902)])).toMatchObject({ stops: [], placeCount: 0, photoCount: 0 });
  });

  it('숨긴 장소에 직접 연결한 사진은 위치가 없어도 빼요. 숨긴 장소의 방문 기록도 세지 않아요', () => {
    const trip = makeTrip({ ...TRIP, visits: [{ id: 'v1', date: D1, title: '친구네', placeId: 'friend', memo: '', updatedAt: STAMP }] });
    const card = content(trip, [shot('p1', `${D1}T10:00:00`, undefined, undefined, { placeId: 'friend' }), shot('p2', `${D1}T11:00:00`, undefined, undefined, { visitId: 'v1' }), shot('p3', `${D1}T12:00:00`)]);
    expect(card).toMatchObject({ placeCount: 0, photoCount: 1, photoIds: ['p3'] });
  });

  it('이름을 끄면 장소·도시 이름이 없고, 날짜를 끄면 날짜가 없어요. 여행 이름은 그대로예요', () => {
    const on = content(TRIP, PHOTOS);
    expect(on.cities).toBe('도쿄');
    expect(on.dates).toBe('2026년 11월 20 – 23일');
    const off = content(TRIP, PHOTOS, { names: false, dates: false });
    expect(off.stops.every((stop) => stop.name === undefined)).toBe(true);
    expect(off).not.toHaveProperty('cities');
    expect(off).not.toHaveProperty('dates');
    expect(JSON.stringify(off)).not.toMatch(/센소지|타워|2026|11월/);
    expect(off).toMatchObject({ title: '도쿄 겨울', nights: '3박 4일', placeCount: on.placeCount, photoCount: on.photoCount });
  });

  it('해를 넘긴 여행은 두 해를 모두 적어요', () => {
    expect(content(makeTrip({ startDate: '2026-12-30', endDate: '2027-01-02' }), []).dates).toBe('2026년 12월 30일 – 2027년 1월 2일');
  });

  it('사진이 없으면 방문 기록 순서로 동선을 그려요. 같은 곳은 한 번만 세요', () => {
    const visit = (id: string, date: string, time: string, title: string, placeId?: string) => ({ id, date, time, title, ...(placeId ? { placeId } : {}), memo: '', updatedAt: STAMP });
    const trip = makeTrip({ ...TRIP, visits: [visit('v3', D2, '09:00', '길거리 간식'), visit('v2', D1, '15:00', '센소지', 'temple'), visit('v1', D1, '10:00', '타워', 'tower'), visit('v4', D2, '20:00', '타워 또', 'tower')] });
    const card = content(trip, []);
    expect(card.stops.map((stop) => stop.name)).toEqual(['도쿄 타워', '센소지', '길거리 간식']);
    expect(card.placeCount).toBe(3);
    expect(defaultCardStyle(card)).toBe('route');
  });

  it('머문 곳이 하나도 없으면 숫자 모양이 처음이에요', () => {
    expect(defaultCardStyle(content(makeTrip({ places: [] }), [shot('x', `${D1}T10:00:00`)]))).toBe('number');
  });

  it('곳이 많으면 처음과 끝을 지키며 고르게 골라 놓고, 나머지는 몇 곳인지 알려요', () => {
    const places = Array.from({ length: 11 }, (_, i) => makePlace(`p${i}`, { name: `곳${i}`, lat: 35 + i * 0.05, lng: 139 }));
    const trip = makeTrip({ places });
    const photos = places.map((place, i) => shot(`s${i}`, `${i < 6 ? D1 : D2}T${String(9 + (i % 6) * 2).padStart(2, '0')}:00:00`, place.lat, 139));
    const card = content(trip, photos);
    expect(card.stops).toHaveLength(CARD_STOPS_MAX);
    expect(card.stops[0]?.name).toBe('곳0');
    expect(card.stops.at(-1)?.name).toBe('곳10');
    expect(card.moreStops).toBe(5);
    expect(card.placeCount).toBe(11);
  });

  it('파일 없이 정보만 온 사진은 세기만 하고 카드에 놓지 않아요. 내 사진 표지가 있으면 먼저 써요', () => {
    const card = content(makeTrip({ ...TRIP, cover: 'photo:temple1' }), PHOTOS.map((photo) => (photo.id === 'tower1' ? { ...photo, fileMissing: true } : photo)));
    expect(card.photoCount).toBe(4);
    expect(card.photoIds[0]).toBe('temple1');
    expect(card.photoIds).not.toContain('tower1');
    // 숨긴 사진이 표지여도 카드에는 나오지 않아요
    expect(content(makeTrip({ ...TRIP, cover: 'photo:hotel1' }), PHOTOS).photoIds).not.toContain('hotel1');
  });

  it('고르게 고르기', () => {
    expect(pickEvenly([1, 2, 3], 5)).toEqual([1, 2, 3]);
    expect(pickEvenly([1, 2, 3, 4, 5], 3)).toEqual([1, 3, 5]);
    expect(pickEvenly([1, 2], 0)).toEqual([]);
  });

  it('파일 이름: 쓸 수 없는 글자를 빼고, 여행 이름이 비면 기본 이름', () => {
    expect(cardFileName('파리/니스: "겨울"?')).toBe('파리 니스 겨울 카드.jpg');
    expect(cardFileName('///')).toBe('TripDiary 여행 카드.jpg');
  });
});

describe('카드 자리와 글자', () => {
  const measure = (text: string) => Array.from(text).length * 10;

  it.each([1, 2, 3, 4, 5, 6])('폴라로이드 %i개: 칸을 벗어나지 않고 서로 덮지 않아요', (count) => {
    for (const [top, bottom] of [[320, 1590], [520, 1548]] as const) {
      const slots = routeSlots(count, top, bottom);
      expect(slots).toHaveLength(count);
      slots.forEach((slot, i) => {
        expect(slot.x).toBeGreaterThanOrEqual(0);
        expect(slot.x + slot.w).toBeLessThanOrEqual(CARD_WIDTH);
        expect(slot.y).toBeGreaterThanOrEqual(top - 1);
        expect(slot.y + slot.h).toBeLessThanOrEqual(Math.min(bottom + 1, CARD_HEIGHT));
        for (const other of slots.slice(i + 1)) {
          const apartX = slot.x + slot.w <= other.x || other.x + other.w <= slot.x;
          const apartY = slot.y + slot.h <= other.y;
          expect(apartX || apartY, `${i} ${JSON.stringify(slot)} ${JSON.stringify(other)}`).toBe(true);
        }
      });
    }
  });

  it('긴 글은 …로 줄이고, 합쳐진 이모지는 반으로 자르지 않아요', () => {
    expect(ellipsize('짧아요', 100, measure)).toBe('짧아요');
    expect(ellipsize('아주아주아주긴이름', 50, measure)).toBe('아주아주…');
    expect(ellipsize('가👨‍👩‍👧나다라마', 70, measure)).toBe('가👨‍👩‍👧…');
  });

  it('띄어쓰기에서 줄을 나누고 줄 수를 넘기면 마지막 줄을 줄여요', () => {
    expect(wrapText('교토 단풍 여행', 60, 2, measure)).toEqual(['교토 단풍', '여행']);
    expect(wrapText('하나 둘 셋 넷 다섯 여섯', 40, 2, measure)).toEqual(['하나 둘', '셋 넷…']);
    expect(wrapText('띄어쓰기없는아주긴제목', 40, 9, measure)).toEqual(['띄어쓰기', '없는아주', '긴제목']);
  });

  it('0인 숫자는 적지 않아요', () => {
    expect(statsOf(content(makeTrip({ places: [] }), []))).toEqual([['3박 4일', '여행']]);
  });
});

describe('앱 안인지', () => {
  const win = window as unknown as Record<string, unknown>;
  afterEach(() => {
    delete win.ReactNativeWebView;
    delete win.TripDiaryApp;
  });
  it('앱 정보가 늦게 와도 통로만 있으면 앱으로 봐요', () => {
    expect(inNativeWebView()).toBe(false);
    win.ReactNativeWebView = { postMessage: () => undefined };
    expect(inNativeWebView()).toBe(true);
    delete win.ReactNativeWebView;
    win.TripDiaryApp = {};
    expect(inNativeWebView()).toBe(true);
  });
});
