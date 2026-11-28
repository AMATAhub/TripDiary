/**
 * 사진 흐름 시나리오: 정답 일정으로 사진을 만들고, 사진 정보만으로 같은 날·같은 순서의 머문 곳을 되찾는지 봐요.
 * (핵심 요구: "사진 정보만으로 여행 흐름을 올바르게 따라가야")
 */
import { describe, expect, it } from 'vitest';
import { haversineKm } from '@/domain/geo';
import { type FlowTrip, type TripFlow, buildPhotoFlow } from '@/domain/photoFlow';
import { tripSchema } from '@/domain/types';
import { type Generated, type TruthStop, generatePhotos, moveBy, rng, shuffled, truthDays } from './photoFlowFixtures';

const STAMP = '2026-11-27T00:00:00.000Z';

// ───────────────────────── 정답 일정 ─────────────────────────

const HOTEL = { lat: 35.0037, lng: 135.7596 };
const S = (key: string, date: string, start: string, minutes: number, photos: number, at: { lat: number; lng: number }, tz = 'Asia/Tokyo', extra: Partial<TruthStop> = {}): TruthStop => ({
  key, date, start, minutes, photos, lat: at.lat, lng: at.lng, tz, ...extra,
});

const KYOTO: TruthStop[] = [
  S('fushimi', '2026-12-10', '10:00', 90, 10, { lat: 34.9671, lng: 135.7727 }),
  S('tofukuji', '2026-12-10', '12:00', 45, 6, { lat: 34.9767, lng: 135.7738 }),
  S('gion-lunch', '2026-12-10', '13:30', 60, 4, { lat: 35.0037, lng: 135.7751 }),
  S('kiyomizu', '2026-12-10', '15:00', 75, 10, { lat: 34.9949, lng: 135.785 }),
  S('yasaka', '2026-12-10', '17:00', 40, 6, { lat: 35.0036, lng: 135.7786 }),
  S('hotel-1', '2026-12-10', '21:00', 20, 3, HOTEL),
  S('hotel-2', '2026-12-11', '08:00', 20, 3, HOTEL),
  S('kinkakuji', '2026-12-11', '09:30', 60, 8, { lat: 35.0394, lng: 135.7292 }),
  S('ryoanji', '2026-12-11', '11:00', 50, 6, { lat: 35.0345, lng: 135.7182 }),
  S('bamboo', '2026-12-11', '13:30', 60, 8, { lat: 35.017, lng: 135.6713 }),
  // 대나무 숲에서 300m 남짓 — 반경이 커지면 하나로 뭉쳐지는 함정
  S('tenryuji', '2026-12-11', '14:45', 45, 6, { lat: 35.0156, lng: 135.6738 }),
  S('hotel-3', '2026-12-11', '20:30', 20, 3, HOTEL),
  S('hotel-4', '2026-12-12', '08:30', 15, 3, HOTEL),
  S('nishiki', '2026-12-12', '10:00', 60, 8, { lat: 35.005, lng: 135.7649 }),
  S('nijo', '2026-12-12', '11:30', 60, 8, { lat: 35.0142, lng: 135.7481 }),
  S('station', '2026-12-12', '14:00', 30, 4, { lat: 34.9858, lng: 135.7588 }),
];

const place = (id: string, name: string, at: { lat: number; lng: number }, category = '문화') => ({
  id, name, city: '교토', lat: at.lat, lng: at.lng, category, stayMinutes: 60, priority: 2, hoursVerified: false, source: 'manual', updatedAt: STAMP,
});
const item = (id: string, placeId: string, date: string, start: string, end: string) => ({ id, placeId, date, start, end, updatedAt: STAMP });

function kyotoTrip(timezone = 'Asia/Tokyo'): FlowTrip {
  return tripSchema.parse({
    id: 'kyoto',
    name: '교토',
    destinations: [{ city: '교토', country: '일본' }],
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    timezone,
    places: [
      place('p-fushimi', '후시미이나리', { lat: 34.9671, lng: 135.7727 }),
      place('p-kiyomizu', '기요미즈데라', { lat: 34.9949, lng: 135.785 }),
      place('p-kinkaku', '금각사', { lat: 35.0394, lng: 135.7292 }),
      place('p-bamboo', '아라시야마 대나무 숲', { lat: 35.017, lng: 135.6713 }, '자연'),
      place('p-nijo', '니조성', { lat: 35.0142, lng: 135.7481 }),
      place('p-hotel', '시조 호텔', HOTEL, '숙소'),
      place('p-path', '철학의 길', { lat: 35.027, lng: 135.7944 }, '산책'),
    ],
    schedule: [
      item('s1', 'p-fushimi', '2026-12-10', '10:00', '11:30'),
      item('s2', 'p-kiyomizu', '2026-12-10', '15:00', '16:15'),
      item('s3', 'p-path', '2026-12-10', '17:30', '18:30'),
      item('s4', 'p-kinkaku', '2026-12-11', '09:30', '10:30'),
      item('s5', 'p-bamboo', '2026-12-11', '13:30', '14:30'),
      item('s6', 'p-nijo', '2026-12-12', '11:30', '12:30'),
    ],
    createdAt: STAMP,
    updatedAt: STAMP,
  });
}

// ───────────────────────── 정답과 비교 ─────────────────────────

function majority(keys: (string | undefined)[]): string | undefined {
  const counts = new Map<string | undefined, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** 날짜·머문 곳 순서·사진 소속이 정답과 같은지 */
function expectFollowsTruth(flow: TripFlow, generated: Generated, stops: readonly TruthStop[], { allowDayOnlyGps = false } = {}) {
  const expected = truthDays(stops);
  const byKey = new Map(stops.map((stop) => [stop.key, stop]));
  expect(flow.days.map((day) => day.date)).toEqual(expected.map((day) => day.date));
  flow.days.forEach((day, index) => {
    const keys = day.stops.map((stop) => majority(stop.photoIds.map((id) => generated.truth.get(id))));
    expect({ date: day.date, keys }).toEqual({ date: day.date, keys: expected[index]?.keys });
    day.stops.forEach((stop, j) => {
      const truth = byKey.get(keys[j] as string) as TruthStop;
      expect(haversineKm(stop, truth) * 1000).toBeLessThan(100);
      // 다른 머문 곳 사진이 섞이지 않아요
      for (const id of stop.photoIds) expect({ id, key: generated.truth.get(id) }).toEqual({ id, key: keys[j] });
    });
  });
  if (!allowDayOnlyGps) {
    const dayOnly = new Set(flow.days.flatMap((day) => day.dayOnlyPhotoIds));
    for (const id of dayOnly) expect(generated.noGps.has(id)).toBe(true);
  }
}

const allStops = (flow: TripFlow) => flow.days.flatMap((day) => day.stops);
const stopByKey = (flow: TripFlow, generated: Generated, key: string) => allStops(flow).find((stop) => generated.truth.get(stop.photoIds[0] as string) === key);

// ───────────────────────── 시나리오 ─────────────────────────

describe('사진 흐름 시나리오', () => {
  it('(a) 교토 3일, 모든 사진에 시간대(offset)와 GPS → 날짜·순서·숙소·이동이 정답과 같아요', () => {
    const generated = generatePhotos(KYOTO, { seed: 1, source: 'offset', device: 'Apple iPhone 15' });
    const flow = buildPhotoFlow(shuffled(generated.photos, 9), kyotoTrip());
    expectFollowsTruth(flow, generated, KYOTO);
    expect(flow.stats).toMatchObject({ total: generated.photos.length, withTime: generated.photos.length, withGps: generated.photos.length });
    expect(flow.stats.bySource['exif-offset']).toBe(generated.photos.length);
    expect(flow.outsidePhotoIds).toEqual([]);
    expect(allStops(flow).every((stop) => stop.confidence === 'high')).toBe(true);
    // 숙소: 밤 마지막 곳과 아침 첫 곳
    expect(allStops(flow).filter((stop) => stop.kind === 'lodging').map((stop) => generated.truth.get(stop.photoIds[0] as string))).toEqual(['hotel-1', 'hotel-2', 'hotel-3', 'hotel-4']);
    // 계획 비교
    expect(stopByKey(flow, generated, 'fushimi')).toMatchObject({ plan: 'planned', place: { id: 'p-fushimi' }, start: expect.stringMatching(/^10:0\d$/) });
    expect(stopByKey(flow, generated, 'gion-lunch')).toMatchObject({ plan: 'unplanned' });
    expect(stopByKey(flow, generated, 'gion-lunch')?.place).toBeUndefined();
    expect(flow.days[0]?.skippedPlaceIds).toEqual(['p-path']);
    expect(flow.days[1]?.skippedPlaceIds).toEqual([]);
    // 이동: 후시미이나리 → 도후쿠지는 걷기, 날짜를 넘는 숙소 이동은 밤새 머문 거라 수단을 모름
    const day1 = flow.days[0];
    expect(day1?.moves[0]).toMatchObject({ mode: 'walk' });
    expect(day1?.moves[0]?.km).toBeGreaterThan(0.9);
    const overnight = flow.days[1]?.moves[0];
    expect(overnight).toMatchObject({ km: 0, mode: 'unknown' });
    expect(overnight?.minutes).toBeGreaterThan(600);
    expect(flow.questions).toEqual([]);
    expect(flow.deviceHints).toEqual([]);
  });

  it('(b) 같은 여행, offset 없이 GPS만 → 찍은 곳 시간대로 같은 흐름을 되찾아요 (여행 시간대가 틀려도)', () => {
    const generated = generatePhotos(KYOTO, { seed: 2, source: 'wall' });
    const flow = buildPhotoFlow(generated.photos, kyotoTrip());
    expectFollowsTruth(flow, generated, KYOTO);
    expect(flow.stats.bySource['place-timezone']).toBe(generated.photos.length);
    expect(allStops(flow).every((stop) => stop.confidence === 'medium' && stop.timezone === 'Asia/Tokyo')).toBe(true);
    // 정확한 순간이 정답과 같아요
    for (const photo of flow.resolved) expect(Math.abs((photo.instant as number) - (generated.instants.get(photo.id) as number))).toBeLessThan(1000);
    // 여행 시간대를 방콕으로 잘못 적어도 위치 시간대가 이겨요
    const wrong = buildPhotoFlow(generated.photos, kyotoTrip('Asia/Bangkok'));
    expect(allStops(wrong).map((stop) => `${stop.date} ${stop.start}`)).toEqual(allStops(flow).map((stop) => `${stop.date} ${stop.start}`));
  });

  it('(c) 서울→도쿄→방콕 여러 시간대: 현지 날짜·시각, 비행기 이동을 찾아요', () => {
    const SEOUL = 'Asia/Seoul';
    const BKK = 'Asia/Bangkok';
    const stops: TruthStop[] = [
      S('gyeongbok', '2026-12-01', '10:00', 60, 6, { lat: 37.5796, lng: 126.977 }, SEOUL),
      S('bukchon', '2026-12-01', '11:30', 45, 5, { lat: 37.5826, lng: 126.9831 }, SEOUL),
      S('myeongdong', '2026-12-01', '14:00', 60, 6, { lat: 37.5636, lng: 126.9827 }, SEOUL),
      S('namsan', '2026-12-01', '19:00', 40, 4, { lat: 37.5512, lng: 126.9882 }, SEOUL),
      S('gimpo', '2026-12-02', '08:00', 30, 3, { lat: 37.5587, lng: 126.7945 }, SEOUL),
      S('haneda-in', '2026-12-02', '11:30', 30, 3, { lat: 35.5494, lng: 139.7798 }),
      S('sensoji', '2026-12-02', '14:00', 60, 6, { lat: 35.7148, lng: 139.7967 }),
      S('skytree', '2026-12-02', '16:00', 60, 5, { lat: 35.7101, lng: 139.8107 }),
      S('shinjuku-hotel-1', '2026-12-02', '21:00', 20, 3, { lat: 35.6938, lng: 139.7034 }),
      S('shinjuku-hotel-2', '2026-12-03', '08:00', 20, 3, { lat: 35.6938, lng: 139.7034 }),
      S('meiji', '2026-12-03', '09:30', 60, 6, { lat: 35.6764, lng: 139.6993 }),
      S('shibuya', '2026-12-03', '11:30', 45, 5, { lat: 35.6595, lng: 139.7005 }),
      S('haneda-out', '2026-12-03', '15:00', 30, 3, { lat: 35.5494, lng: 139.7798 }),
      // 방콕: offset 없는 GPS 위성 시각만 (방콕 23시 = 서울 다음 날 01시)
      S('bkk-airport', '2026-12-03', '20:30', 30, 3, { lat: 13.69, lng: 100.7501 }, BKK, { source: 'gps-utc' }),
      S('bkk-hotel-1', '2026-12-03', '23:00', 40, 3, { lat: 13.738, lng: 100.56 }, BKK, { source: 'gps-utc' }),
      S('bkk-hotel-2', '2026-12-04', '08:30', 20, 2, { lat: 13.738, lng: 100.56 }, BKK, { source: 'gps-utc' }),
      S('grand-palace', '2026-12-04', '10:00', 90, 8, { lat: 13.75, lng: 100.4913 }, BKK, { source: 'wall' }),
      S('wat-arun', '2026-12-04', '12:15', 45, 6, { lat: 13.7437, lng: 100.4889 }, BKK, { source: 'wall' }),
      S('iconsiam', '2026-12-04', '15:00', 60, 5, { lat: 13.7266, lng: 100.5103 }, BKK),
      S('bkk-hotel-3', '2026-12-04', '21:00', 20, 3, { lat: 13.738, lng: 100.56 }, BKK),
      S('bkk-hotel-4', '2026-12-05', '08:00', 20, 2, { lat: 13.738, lng: 100.56 }, BKK),
      S('bkk-airport-out', '2026-12-05', '10:00', 30, 3, { lat: 13.69, lng: 100.7501 }, BKK),
      S('incheon', '2026-12-05', '18:00', 30, 3, { lat: 37.4602, lng: 126.4407 }, SEOUL),
    ];
    const trip = tripSchema.parse({
      id: 'multi',
      name: '세 도시',
      destinations: [{ city: '도쿄', country: '일본' }, { city: '방콕', country: '태국' }],
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      timezone: SEOUL,
      createdAt: STAMP,
      updatedAt: STAMP,
    });
    const generated = generatePhotos(stops, { seed: 3, source: 'offset', device: 'Google Pixel 9' });
    const flow = buildPhotoFlow(generated.photos, trip);
    expectFollowsTruth(flow, generated, stops);
    const hotelNight = stopByKey(flow, generated, 'bkk-hotel-1');
    expect(hotelNight).toMatchObject({ date: '2026-12-03', timezone: BKK, start: expect.stringMatching(/^23:0\d$/) });
    expect(stopByKey(flow, generated, 'sensoji')?.timezone).toBe('Asia/Tokyo');
    const modeTo = (key: string) => {
      const stop = stopByKey(flow, generated, key);
      return flow.days.flatMap((day) => day.moves).find((move) => move.toStopId === stop?.id)?.mode;
    };
    expect(modeTo('haneda-in')).toBe('flight');
    expect(modeTo('bkk-airport')).toBe('flight');
    expect(modeTo('incheon')).toBe('flight');
    expect(modeTo('skytree')).toBe('walk');
    expect(modeTo('wat-arun')).toBe('walk');
    expect(flow.stats.bySource).toMatchObject({ 'gps-utc': 8, 'place-timezone': 14 });
    expect(allStops(flow).filter((stop) => stop.kind === 'lodging')).toHaveLength(6);
  });

  it('(d) 카메라 시계가 1시간 빠르면 휴대폰과 비교해 보정을 제안하고, 저절로 고치지 않아요', () => {
    const phone = generatePhotos(KYOTO, { seed: 4, source: 'offset', device: 'Apple iPhone 15', idPrefix: 'ph' });
    const camera = generatePhotos(
      KYOTO.map((stop) => ({ ...stop, photos: Math.max(3, Math.round(stop.photos / 2)) })),
      { seed: 5, source: 'wall', device: 'SONY ILCE-7M4', clockShiftMin: 60, idPrefix: 'cam' },
    );
    const photos = [...phone.photos, ...camera.photos];
    const flow = buildPhotoFlow(photos, kyotoTrip());
    expect(flow.deviceHints).toHaveLength(1);
    const [hint] = flow.deviceHints;
    expect(hint?.device).toBe('SONY ILCE-7M4');
    expect(Math.abs((hint?.offsetMinutes ?? 0) + 60)).toBeLessThanOrEqual(5);
    expect(hint?.photoCount).toBe(camera.photos.length);
    expect(flow.questions.filter((q) => q.kind === 'device-clock')).toHaveLength(1);
    // 제안만: 카메라 사진 순간은 여전히 1시간 뒤예요
    const cam = flow.resolved.find((photo) => photo.id === camera.photos[0]?.id);
    expect(((cam?.instant as number) - (camera.instants.get(cam?.id as string) as number)) / 60_000).toBeCloseTo(60, 0);

    // 사용자가 제안을 받아들이면 같은 머문 곳으로 합쳐지고 제안이 사라져요
    const fixed = buildPhotoFlow(photos, kyotoTrip(), { deviceOffsets: { 'SONY ILCE-7M4': hint?.offsetMinutes ?? 0 } });
    expect(fixed.deviceHints).toEqual([]);
    const truth: Generated = { photos, truth: new Map([...phone.truth, ...camera.truth]), instants: new Map(), outliers: new Set(), noGps: new Set() };
    expectFollowsTruth(fixed, truth, KYOTO);
  });

  it('(e) GPS가 30% 빠져도 순서는 그대로, 위치 없는 사진은 확실할 때만 머문 곳에 넣어요', () => {
    const generated = generatePhotos(KYOTO, { seed: 6, source: 'offset', gpsMissingRate: 0.3 });
    expect(generated.noGps.size / generated.photos.length).toBeGreaterThan(0.2);
    const flow = buildPhotoFlow(generated.photos, kyotoTrip());
    expectFollowsTruth(flow, generated, KYOTO);
    const inStops = new Set(allStops(flow).flatMap((stop) => stop.photoIds));
    const dayOnly = new Set(flow.days.flatMap((day) => day.dayOnlyPhotoIds));
    for (const id of generated.noGps) expect(inStops.has(id) || dayOnly.has(id)).toBe(true);
    // 규칙 그대로: 앞뒤 위치 사진이 같은 곳이고 둘 다 30분 안이면 그곳, 아니면 날짜에만
    const order = [...generated.photos].sort((x, y) => (generated.instants.get(x.id) as number) - (generated.instants.get(y.id) as number));
    let attachable = 0;
    order.forEach((photo, index) => {
      if (!generated.noGps.has(photo.id)) return;
      const at = generated.instants.get(photo.id) as number;
      const before = order.slice(0, index).reverse().find((p) => !generated.noGps.has(p.id));
      const after = order.slice(index + 1).find((p) => !generated.noGps.has(p.id));
      const ok =
        !!before && !!after && generated.truth.get(before.id) === generated.truth.get(after.id) &&
        at - (generated.instants.get(before.id) as number) <= 30 * 60_000 && (generated.instants.get(after.id) as number) - at <= 30 * 60_000;
      if (ok) attachable += 1;
      expect({ id: photo.id, inStop: inStops.has(photo.id) }).toEqual({ id: photo.id, inStop: ok });
    });
    expect(attachable).toBeGreaterThan(5);
  });

  it('(f) 자정 넘은 새벽 사진은 전날 밤으로 묶고 확인 질문을 남겨요 (해 뜨기 전 따로 찍은 사진은 그날)', () => {
    const stops: TruthStop[] = [
      S('kiyomizu', '2026-12-10', '15:00', 60, 6, { lat: 34.9949, lng: 135.785 }),
      // 22:30에 시작해 새벽 1시 반까지 (4장: 22:52, 23:37, 00:22, 01:07)
      S('pontocho', '2026-12-10', '22:30', 180, 4, { lat: 35.0068, lng: 135.7712 }),
      S('kinkakuji', '2026-12-11', '10:00', 60, 6, { lat: 35.0394, lng: 135.7292 }),
      // 해돋이: 앞 사진과 3시간 넘게 떨어진 새벽 5시 → 그날 사진
      S('sunrise', '2026-12-12', '05:30', 30, 3, { lat: 34.9949, lng: 135.785 }),
    ];
    const generated = generatePhotos(stops, { seed: 7, source: 'offset' });
    const flow = buildPhotoFlow(generated.photos, kyotoTrip());
    expectFollowsTruth(flow, generated, stops);
    const late = flow.questions.find((q) => q.kind === 'late-night');
    expect(late).toMatchObject({ kind: 'late-night', date: '2026-12-10' });
    expect(late && 'photoIds' in late ? late.photoIds : []).toHaveLength(2);
    expect(flow.questions.filter((q) => q.kind === 'late-night')).toHaveLength(1);

    const sameDay = buildPhotoFlow(generated.photos, kyotoTrip(), { lateNightMode: 'same-day' });
    const day11 = sameDay.days.find((day) => day.date === '2026-12-11');
    expect(day11?.stops[0]?.photoIds).toHaveLength(2);
    expect(day11?.stops[0]?.start).toMatch(/^00:/);
  });

  it('(g) GPS 흔들림(±40m)과 한 장씩 튀는 위치(300~900m)가 있어도 머문 곳이 늘지 않아요', () => {
    const generated = generatePhotos(KYOTO, { seed: 8, source: 'offset', jitterM: 40, outlierRate: 0.15 });
    expect(generated.outliers.size).toBeGreaterThanOrEqual(5);
    const flow = buildPhotoFlow(generated.photos, kyotoTrip());
    expectFollowsTruth(flow, generated, KYOTO);
    const jitterReasons = allStops(flow).filter((stop) => stop.reasons.some((reason) => reason.includes('튄 사진')));
    expect(jitterReasons.length).toBeGreaterThan(0);
  });

  it('(h) 여행 없이 사진만 → 기간·시간대·여행지를 제안해요 (양 끝의 집은 빼요)', () => {
    const SEOUL = 'Asia/Seoul';
    const stops: TruthStop[] = [
      S('home-out', '2026-12-20', '06:30', 20, 2, { lat: 37.55, lng: 127.0 }, SEOUL),
      S('icn-out', '2026-12-20', '08:30', 40, 3, { lat: 37.4602, lng: 126.4407 }, SEOUL),
      S('dotonbori', '2026-12-20', '15:00', 60, 5, { lat: 34.6687, lng: 135.5013 }),
      S('fushimi', '2026-12-21', '10:00', 90, 8, { lat: 34.9671, lng: 135.7727 }),
      S('kiyomizu', '2026-12-21', '14:00', 60, 6, { lat: 34.9949, lng: 135.785 }),
      S('osaka-castle', '2026-12-22', '10:00', 60, 6, { lat: 34.6873, lng: 135.5262 }),
      S('icn-in', '2026-12-22', '19:00', 30, 3, { lat: 37.4602, lng: 126.4407 }, SEOUL),
      S('home-in', '2026-12-22', '21:30', 20, 2, { lat: 37.55, lng: 127.0 }, SEOUL),
    ];
    const generated = generatePhotos(stops, { seed: 10, source: 'offset' });
    const flow = buildPhotoFlow(generated.photos, null);
    expectFollowsTruth(flow, generated, stops);
    expect(flow.suggestedTrip).toMatchObject({ startDate: '2026-12-20', endDate: '2026-12-22', timezone: 'Asia/Tokyo' });
    expect(flow.suggestedTrip?.destinations.map((d) => d.name)).toEqual(['오사카', '교토']);
    expect(allStops(flow).every((stop) => stop.plan === 'unknown')).toBe(true);
    expect(flow.outsidePhotoIds).toEqual([]);
  });

  it('(i) 사진 1,000장(10일 × 10곳)도 300ms 안에 정답 순서로 복원해요', () => {
    const random = rng(11);
    const stops: TruthStop[] = [];
    for (let day = 0; day < 10; day += 1) {
      let at = moveBy(35.0, 135.76, (random() - 0.5) * 4000, (random() - 0.5) * 4000);
      for (let k = 0; k < 10; k += 1) {
        const minutes = 8 * 60 + k * 75;
        const date = `2026-12-${String(10 + day).padStart(2, '0')}`;
        stops.push(S(`d${day}-s${k}`, date, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, 45, 10, at));
        const angle = random() * Math.PI * 2;
        const distance = 900 + random() * 2500;
        at = moveBy(at.lat, at.lng, Math.sin(angle) * distance, Math.cos(angle) * distance);
      }
    }
    const generated = generatePhotos(stops, { seed: 12, source: 'offset', gpsMissingRate: 0.1, device: 'Apple iPhone 15' });
    expect(generated.photos).toHaveLength(1000);
    const trip = { ...kyotoTrip(), endDate: '2026-12-19' };
    const input = shuffled(generated.photos, 13);
    const started = performance.now();
    const flow = buildPhotoFlow(input, trip);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(300);
    expectFollowsTruth(flow, generated, stops);
  });

  it('같은 사진이면 넣는 순서가 달라도 결과가 같아요 (결정적)', () => {
    const generated = generatePhotos(KYOTO, { seed: 14, source: 'offset', gpsMissingRate: 0.2, jitterM: 40, outlierRate: 0.1 });
    const a = buildPhotoFlow(generated.photos, kyotoTrip());
    const b = buildPhotoFlow(shuffled(generated.photos, 15), kyotoTrip());
    expect(b).toEqual(a);
  });
});
