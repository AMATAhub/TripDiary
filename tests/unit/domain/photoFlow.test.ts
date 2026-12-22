import { describe, expect, it } from 'vitest';
import { type FlowPhotoInput, type FlowTrip, buildPhotoFlow, moveMode } from '@/domain/photoFlow';
import { deviceClockHints } from '@/domain/photoFlowDevices';
import { type DayPhoto, adaptiveRadius, clusterDay } from '@/domain/photoFlowStops';
import { resolvePhotoTime, timezoneAt, wallToInstant, zonedParts } from '@/domain/photoFlowTime';
import { isValidGpsUtc, normalizeDevice, normalizeGpsUtc } from '@/domain/photoMatch';
import { tripSchema } from '@/domain/types';
import { moveBy } from './photoFlowFixtures';

const STAMP = '2026-11-27T00:00:00.000Z';
const KIYOMIZU = { lat: 34.9949, lng: 135.785 };
const BAMBOO = { lat: 35.017, lng: 135.6713 };

const place = (id: string, name: string, at: { lat: number; lng: number }, category = '문화') => ({
  id, name, city: '교토', lat: at.lat, lng: at.lng, category, stayMinutes: 60, priority: 2, hoursVerified: false, source: 'manual', updatedAt: STAMP,
});

function trip(overrides: Record<string, unknown> = {}): FlowTrip {
  return tripSchema.parse({
    id: 't',
    name: '교토',
    destinations: [{ city: '교토', country: '일본' }],
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    timezone: 'Asia/Tokyo',
    places: [place('p-kiyo', '기요미즈데라', KIYOMIZU)],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  });
}

let n = 0;
/** 교토 현지 벽시계 + offset(+09:00) 사진 */
const at = (time: string, point?: { lat: number; lng: number }, extra: Partial<FlowPhotoInput> = {}): FlowPhotoInput => ({
  id: `x${String(++n).padStart(3, '0')}`,
  takenAt: time.length === 5 ? `2026-12-10T${time}:00` : time,
  offset: '+09:00',
  ...(point ? { lat: point.lat, lng: point.lng } : {}),
  ...extra,
});
const near = (point: { lat: number; lng: number }, northM: number, eastM = 0) => moveBy(point.lat, point.lng, northM, eastM);
const resolveOpts = (assumedTimezone?: string) => ({ hint: { tripTimezone: assumedTimezone, destinations: [] }, assumedTimezone });

describe('EXIF 값 다듬기', () => {
  it('GPS 날짜·시각을 UTC ISO로 (배열·문자열), 틀리면 버려요', () => {
    expect(normalizeGpsUtc('2026:11:22', [9, 41, 5.4])).toBe('2026-11-22T09:41:05Z');
    expect(normalizeGpsUtc('2026-11-22', '09:41:05')).toBe('2026-11-22T09:41:05Z');
    expect(normalizeGpsUtc('2026:02:30', [9, 41, 5])).toBeUndefined();
    expect(normalizeGpsUtc('2026:11:22', [24, 0, 0])).toBeUndefined();
    expect(normalizeGpsUtc('2026:11:22', [9, 41])).toBeUndefined();
    expect(normalizeGpsUtc(undefined, [9, 41, 5])).toBeUndefined();
    expect(isValidGpsUtc('2026-11-22T09:41:05Z')).toBe(true);
    expect(isValidGpsUtc('2026-11-22T09:41:05+09:00')).toBe(false);
  });
  it('기기 이름: 제조사가 모델에 이미 있으면 한 번만, 60자까지', () => {
    expect(normalizeDevice('Apple', 'iPhone 15 Pro')).toBe('Apple iPhone 15 Pro');
    expect(normalizeDevice('Canon', 'Canon EOS R6')).toBe('Canon EOS R6');
    expect(normalizeDevice('  SONY\u0000 ', ' ILCE-7M4 ')).toBe('SONY ILCE-7M4');
    expect(normalizeDevice('', '')).toBeUndefined();
    expect(normalizeDevice(3, null)).toBeUndefined();
    expect(normalizeDevice('A', 'B'.repeat(100))?.length).toBe(60);
    // 보이지 않는 서식 문자(방향 바꾸기·폭 없는 공백)는 지우고, 제어 문자는 띄어쓰기로
    expect(normalizeDevice('\u202eApple', 'iPh\u200bone\u009f 15\u2066')).toBe('Apple iPhone 15');
    expect(normalizeDevice('\u200b', '\u202e\u0085')).toBeUndefined();
  });
});

describe('정확한 순간 (근거 순서)', () => {
  it('exif-offset: 벽시계 − offset, 현지 시간대는 찍은 곳(GPS)', () => {
    const photo = resolvePhotoTime(at('10:00', KIYOMIZU), resolveOpts('Asia/Seoul'));
    expect(photo).toMatchObject({ timeSource: 'exif-offset', instant: Date.parse('2026-12-10T01:00:00Z'), local: { date: '2026-12-10', time: '10:00', timezone: 'Asia/Tokyo' } });
  });
  it('exif-offset, 위치 없음: offset이 같은 여행 시간대 → 없으면 Etc/GMT', () => {
    expect(resolvePhotoTime(at('10:00'), resolveOpts('Asia/Tokyo')).local?.timezone).toBe('Asia/Tokyo');
    const bangkokOffset = resolvePhotoTime(at('10:00', undefined, { offset: '+07:00' }), resolveOpts('Asia/Tokyo'));
    expect(bangkokOffset.local).toEqual({ date: '2026-12-10', time: '10:00', timezone: 'Etc/GMT-7' });
  });
  it('gps-utc: offset이 없으면 위성 시각을 써요 (기기 보정은 위성 시각에 더하지 않아요)', () => {
    // 보정한 벽시계(09:40)와 위성 시각(09:58)이 30분 안이라 위성 시각을 믿어요
    const photo = at('10:00', KIYOMIZU, { offset: undefined, gpsUtc: '2026-12-10T00:58:30Z', device: 'Cam' });
    const resolved = resolvePhotoTime(photo, { ...resolveOpts('Asia/Tokyo'), deviceOffsets: { Cam: -20 } });
    expect(resolved).toMatchObject({ timeSource: 'gps-utc', instant: Date.parse('2026-12-10T00:58:30Z'), local: { time: '09:58', timezone: 'Asia/Tokyo' } });
    expect(resolved.timeConflict).toBeUndefined();
  });
  it('gps-utc가 벽시계 + 찍은 곳 시간대와 30분 넘게 다르면(오래된 위치 고정 시각) 벽시계를 쓰고 확인 필요로 남겨요', () => {
    // 위성 시각 08:10(현지) — 촬영 벽시계 10:00과 1시간 50분 차이
    const stale = at('10:00', KIYOMIZU, { offset: undefined, gpsUtc: '2026-12-09T23:10:00Z' });
    expect(resolvePhotoTime(stale, resolveOpts('Asia/Tokyo'))).toMatchObject({ timeSource: 'place-timezone', instant: Date.parse('2026-12-10T01:00:00Z'), local: { time: '10:00' }, timeConflict: true });
    // 30분 안이면 위성 시각 그대로 (확실)
    const close = at('10:00', KIYOMIZU, { offset: undefined, gpsUtc: '2026-12-10T00:35:00Z' });
    expect(resolvePhotoTime(close, resolveOpts('Asia/Tokyo'))).toMatchObject({ timeSource: 'gps-utc', instant: Date.parse('2026-12-10T00:35:00Z') });
    // 흐름에서는 그 머문 곳이 '높음'이 아니고 근거 문장이 붙어요
    const conflicted = buildPhotoFlow([stale, at('10:10', KIYOMIZU, { offset: undefined, gpsUtc: '2026-12-09T23:20:00Z' })], trip());
    const stop = conflicted.days[0]?.stops[0];
    expect(stop?.confidence).toBe('medium');
    expect(stop?.reasons).toContain('GPS 시각과 촬영 시각이 달라 확인이 필요해요.');
    const agreed = buildPhotoFlow([close, at('10:10', KIYOMIZU, { offset: undefined, gpsUtc: '2026-12-10T01:10:00Z' })], trip());
    expect(agreed.days[0]?.stops[0]?.confidence).toBe('high');
    expect(agreed.days[0]?.stops[0]?.reasons).not.toContain('GPS 시각과 촬영 시각이 달라 확인이 필요해요.');
  });
  it('place-timezone: GPS 근처 도시 시간대로 벽시계를 읽어요 (여행 시간대와 달라도)', () => {
    const photo = resolvePhotoTime({ id: 'b', takenAt: '2026-12-04T10:00:00', lat: 13.75, lng: 100.4913 }, resolveOpts('Asia/Seoul'));
    expect(photo).toMatchObject({ timeSource: 'place-timezone', instant: Date.parse('2026-12-04T03:00:00Z'), local: { date: '2026-12-04', time: '10:00', timezone: 'Asia/Bangkok' } });
  });
  it('place-timezone: 300km 안에 도시가 없으면 1000km 안 여행지 시간대', () => {
    const nemuro = { lat: 43.33, lng: 145.58 };
    expect(timezoneAt(nemuro, [])).toBeUndefined();
    expect(timezoneAt(nemuro, [{ lat: 43.0618, lng: 141.3545, timezone: 'Asia/Tokyo' }])).toBe('Asia/Tokyo');
    const flow = buildPhotoFlow([{ id: 'n', takenAt: '2026-12-10T10:00:00', ...nemuro }], trip({ destinations: [{ city: '삿포로', country: '일본' }], timezone: 'Asia/Seoul' }));
    expect(flow.resolved[0]?.timeSource).toBe('place-timezone');
    const far = buildPhotoFlow([{ id: 'n', takenAt: '2026-12-10T10:00:00', ...nemuro }], trip({ timezone: 'Asia/Seoul' }));
    expect(far.resolved[0]?.timeSource).toBe('assumed-trip-tz');
  });
  it('assumed-trip-tz와 none', () => {
    expect(resolvePhotoTime({ id: 'a', takenAt: '2026-12-10T10:00:00' }, resolveOpts('Asia/Bangkok'))).toMatchObject({ timeSource: 'assumed-trip-tz', instant: Date.parse('2026-12-10T03:00:00Z') });
    const flow = buildPhotoFlow([{ id: 'none', lat: 35, lng: 135.7 }, at('10:00', KIYOMIZU)], trip());
    expect(flow.noTimePhotoIds).toEqual(['none']);
    expect(flow.resolved.find((photo) => photo.id === 'none')).toMatchObject({ timeSource: 'none' });
    expect(flow.resolved.find((photo) => photo.id === 'none')?.instant).toBeUndefined();
  });
  it('틀린 offset은 없는 것으로 보고 다음 근거로 내려가요', () => {
    expect(resolvePhotoTime(at('10:00', KIYOMIZU, { offset: '+25:00' }), resolveOpts('Asia/Tokyo')).timeSource).toBe('place-timezone');
  });
  it('기기 보정(deviceOffsets)은 벽시계에 더해요', () => {
    const base = resolvePhotoTime(at('10:00', KIYOMIZU, { device: 'Cam' }), resolveOpts('Asia/Tokyo'));
    const shifted = resolvePhotoTime(at('10:00', KIYOMIZU, { device: 'Cam' }), { ...resolveOpts('Asia/Tokyo'), deviceOffsets: { Cam: -60 } });
    expect((base.instant as number) - (shifted.instant as number)).toBe(60 * 60_000);
    expect(shifted.local?.time).toBe('09:00');
  });
  it('서머타임: 파리 3월 29일 10시는 UTC 08시, 1월은 09시', () => {
    expect(new Date(wallToInstant(Date.parse('2026-03-29T10:00:00Z'), 'Europe/Paris')).toISOString()).toBe('2026-03-29T08:00:00.000Z');
    expect(new Date(wallToInstant(Date.parse('2026-01-15T10:00:00Z'), 'Europe/Paris')).toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(zonedParts(Date.parse('2026-03-29T08:00:00Z'), 'Europe/Paris')).toMatchObject({ date: '2026-03-29', time: '10:00' });
  });
  it('여행이 없으면 확실한 사진들에서 가장 많은 시간대를 가정해요', () => {
    const flow = buildPhotoFlow([at('10:00', KIYOMIZU), at('10:10', KIYOMIZU), { id: 'bare', takenAt: '2026-12-10T11:00:00' }], null);
    expect(flow.resolved.find((photo) => photo.id === 'bare')).toMatchObject({ timeSource: 'assumed-trip-tz', local: { timezone: 'Asia/Tokyo', time: '11:00' } });
  });
});

describe('기기 시계 제안', () => {
  const pair = (shift: number, count: number) => {
    const photos: FlowPhotoInput[] = [];
    const spots = [KIYOMIZU, BAMBOO, { lat: 35.0394, lng: 135.7292 }, { lat: 35.0142, lng: 135.7481 }];
    spots.slice(0, count).forEach((spot, i) => {
      const hour = String(10 + i * 2).padStart(2, '0');
      for (const minute of ['00', '10', '20']) {
        photos.push({ id: `ph-${i}-${minute}`, takenAt: `2026-12-10T${hour}:${minute}:00`, offset: '+09:00', ...spot, device: 'Phone' });
        const wall = new Date(Date.parse(`2026-12-10T${hour}:${minute}:00Z`) + (shift + 5) * 60_000).toISOString().slice(0, 19);
        photos.push({ id: `cam-${i}-${minute}`, takenAt: wall, ...spot, device: 'Cam' });
      }
    });
    return photos;
  };
  it('같은 곳 사진 시각이 꾸준히 90분 어긋나면 제안하고, 질문을 남기고, 고치지는 않아요', () => {
    const photos = pair(90, 3);
    const flow = buildPhotoFlow(photos, trip());
    expect(flow.deviceHints).toEqual([expect.objectContaining({ device: 'Cam', offsetMinutes: -95, photoCount: 9 })]);
    expect(flow.deviceHints[0]?.evidence).toContain('Phone');
    expect(flow.questions).toContainEqual(expect.objectContaining({ kind: 'device-clock', device: 'Cam', offsetMinutes: -95 }));
    expect(flow.resolved.find((photo) => photo.id === 'cam-0-00')?.local?.time).toBe('11:35');
  });
  it('30분보다 작은 차이, 비교할 곳이 한 곳뿐, 기기가 하나면 제안하지 않아요', () => {
    expect(buildPhotoFlow(pair(10, 3), trip()).deviceHints).toEqual([]);
    expect(buildPhotoFlow(pair(90, 1), trip()).deviceHints).toEqual([]);
    expect(deviceClockHints(buildPhotoFlow(pair(90, 3).filter((photo) => photo.device === 'Cam'), trip()).resolved)).toEqual([]);
  });
});

describe('하루 나누기', () => {
  const nightPhotos = () => [
    at('2026-12-10T22:40:00', KIYOMIZU),
    at('2026-12-11T00:20:00', KIYOMIZU),
    at('2026-12-11T01:30:00', KIYOMIZU),
    // 5시간 넘게 지나 새벽 사진 → 그날
    at('2026-12-11T06:40:00', BAMBOO),
    at('2026-12-11T06:50:00', BAMBOO),
  ];
  it('자정~04시 사진이 앞 사진과 3시간 안이면 전날 밤으로 묶고 질문을 남겨요', () => {
    const photos = nightPhotos();
    const flow = buildPhotoFlow(photos, trip());
    expect(flow.days.map((day) => [day.date, day.stops.flatMap((stop) => stop.photoIds)])).toEqual([
      ['2026-12-10', photos.slice(0, 3).map((photo) => photo.id)],
      ['2026-12-11', photos.slice(3).map((photo) => photo.id)],
    ]);
    expect(flow.questions).toEqual([expect.objectContaining({ kind: 'late-night', date: '2026-12-10', photoIds: [photos[1]?.id, photos[2]?.id] })]);
    expect(flow.resolved.find((photo) => photo.id === photos[1]?.id)).toMatchObject({ day: '2026-12-10', lateNight: true });
  });
  it('same-day면 찍은 날짜 그대로 두고, 질문은 남겨요', () => {
    const flow = buildPhotoFlow(nightPhotos(), trip(), { lateNightMode: 'same-day' });
    expect(flow.days.map((day) => day.stops.flatMap((stop) => stop.photoIds).length)).toEqual([1, 4]);
    expect(flow.questions[0]).toMatchObject({ kind: 'late-night', date: '2026-12-10' });
  });
  it('새벽에 앞 사진 없이 시작하면(3시간 넘게 떨어짐) 새벽 사진도 그날이에요', () => {
    const flow = buildPhotoFlow([at('2026-12-11T03:30:00', KIYOMIZU), at('2026-12-11T03:40:00', KIYOMIZU)], trip());
    expect(flow.days.map((day) => day.date)).toEqual(['2026-12-11']);
    expect(flow.questions).toEqual([]);
  });
  it('전날 밤이 여행 기간 밖이면(출발 전날 공항 23시) 첫날 00:30 사진을 전날로 붙이지 않고 여행에 남겨요', () => {
    const airport = at('2026-12-09T23:00:00', KIYOMIZU);
    const first = at('2026-12-10T00:30:00', KIYOMIZU);
    const flow = buildPhotoFlow([airport, first], trip());
    expect(flow.outsidePhotoIds).toEqual([airport.id]);
    expect(flow.days.map((day) => [day.date, day.stops.flatMap((stop) => stop.photoIds)])).toEqual([['2026-12-10', [first.id]]]);
    expect(flow.resolved.find((photo) => photo.id === first.id)).toMatchObject({ day: '2026-12-10' });
    expect(flow.resolved.find((photo) => photo.id === first.id)?.lateNight).toBeUndefined();
    expect(flow.questions.filter((question) => question.kind === 'late-night')).toEqual([]);
    // 마지막 날 밤에서 이어진 새벽은 그대로 마지막 날에 붙어요
    const last = buildPhotoFlow([at('2026-12-12T23:30:00', KIYOMIZU), at('2026-12-13T00:40:00', KIYOMIZU)], trip());
    expect(last.outsidePhotoIds).toEqual([]);
    expect(last.days.map((day) => day.date)).toEqual(['2026-12-12']);
  });
  it('여행 기간 밖(현지 날짜) 사진은 따로 모아요', () => {
    const flow = buildPhotoFlow([at('2026-12-09T23:00:00', KIYOMIZU), at('10:00', KIYOMIZU), at('2026-12-13T09:00:00', KIYOMIZU)], trip());
    expect(flow.outsidePhotoIds).toHaveLength(2);
    expect(flow.days.map((day) => day.date)).toEqual(['2026-12-10']);
  });
});

describe('머문 곳 묶기', () => {
  const dayPhotos = (photos: FlowPhotoInput[]) => buildPhotoFlow(photos, null).resolved.filter((photo) => photo.instant !== undefined) as DayPhoto[];

  it('반경은 가장 가까운 이동의 절반, 150~400m (이동이 거의 없으면 250m)', () => {
    expect(adaptiveRadius(dayPhotos([at('10:00', KIYOMIZU), at('10:10', KIYOMIZU)]))).toBe(250);
    const dense = dayPhotos([at('10:00', KIYOMIZU), at('11:00', near(KIYOMIZU, 220)), at('12:00', near(KIYOMIZU, 440))]);
    expect(adaptiveRadius(dense)).toBe(150);
    const sparse = dayPhotos([at('10:00', KIYOMIZU), at('11:00', near(KIYOMIZU, 3000)), at('12:00', near(KIYOMIZU, 9000))]);
    expect(adaptiveRadius(sparse)).toBe(400);
    const middle = dayPhotos([at('10:00', KIYOMIZU), at('11:00', near(KIYOMIZU, 500)), at('12:00', near(KIYOMIZU, 1500))]);
    expect(adaptiveRadius(middle)).toBe(250);
  });

  it('GPS 튐: A-B-A(B 한 장, 30분 안)는 한 곳, 중심은 B를 빼고 계산해요', () => {
    const photos = [at('10:00', KIYOMIZU), at('10:05', KIYOMIZU), at('10:10', near(KIYOMIZU, 700)), at('10:15', KIYOMIZU), at('11:30', BAMBOO), at('11:40', BAMBOO)];
    const { clusters } = clusterDay(dayPhotos(photos));
    expect(clusters).toHaveLength(2);
    expect(clusters[0]?.photos).toHaveLength(4);
    expect(clusters[0]?.jitterIds).toEqual([photos[2]?.id]);
    expect(Math.abs((clusters[0]?.center.lat ?? 0) - KIYOMIZU.lat)).toBeLessThan(1e-6);
    const flow = buildPhotoFlow(photos, trip());
    expect(flow.days[0]?.stops[0]?.reasons).toContain('위치가 잠깐 튄 사진 1장을 같은 곳으로 봤어요.');
  });

  it('한 장이라도 오래 다녀온 곳(앞뒤 간격 30분 넘음)은 따로 머문 곳이에요', () => {
    const photos = [at('10:00', KIYOMIZU), at('10:30', near(KIYOMIZU, 700)), at('11:00', KIYOMIZU)];
    expect(clusterDay(dayPhotos(photos)).clusters).toHaveLength(3);
  });

  it('같은 곳에서 60분 넘게 띄엄띄엄 찍어도 다른 곳이 사이에 없으면 한 곳 (3시간 안)', () => {
    expect(clusterDay(dayPhotos([at('10:00', KIYOMIZU), at('11:30', KIYOMIZU), at('13:00', KIYOMIZU)])).clusters).toHaveLength(1);
    expect(clusterDay(dayPhotos([at('10:00', KIYOMIZU), at('14:00', KIYOMIZU)])).clusters).toHaveLength(2);
  });

  it('위치 없는 사진: 앞뒤 위치 사진이 같은 곳이고 둘 다 30분 안일 때만 넣어요', () => {
    const photos = [
      at('09:50'), // 앞 사진 없음 → 날짜에만
      at('10:00', KIYOMIZU),
      at('10:15'), // 앞뒤 같은 곳, 15분 → 넣어요
      at('10:30', KIYOMIZU),
      at('10:45'), // 뒤가 다른 곳 → 날짜에만
      at('11:30', BAMBOO),
      at('12:30'), // 뒤 사진과 45분 → 날짜에만
      at('12:10', BAMBOO),
      at('13:15', BAMBOO),
    ];
    const flow = buildPhotoFlow(photos, trip());
    const [day] = flow.days;
    expect(day?.stops[0]?.photoIds).toEqual([photos[1]?.id, photos[2]?.id, photos[3]?.id]);
    expect(day?.stops[0]?.reasons).toContain('위치 없는 사진 1장은 앞뒤 사진이 이곳이라 함께 넣었어요.');
    expect(day?.dayOnlyPhotoIds).toEqual([photos[0]?.id, photos[4]?.id, photos[6]?.id]);
  });

  it('대표 사진은 가운데, 시각·좌표·id가 정해져요', () => {
    const photos = [at('10:00', KIYOMIZU), at('10:10', KIYOMIZU), at('10:20', KIYOMIZU), at('10:30', KIYOMIZU)];
    const stop = buildPhotoFlow(photos, trip()).days[0]?.stops[0];
    expect(stop).toMatchObject({ id: `stop-${photos[0]?.id}`, start: '10:00', end: '10:30', timezone: 'Asia/Tokyo', coverPhotoId: photos[1]?.id, lat: KIYOMIZU.lat, lng: KIYOMIZU.lng });
    const long = buildPhotoFlow([{ ...at('10:00', KIYOMIZU), id: 'z'.repeat(80) }], trip()).days[0]?.stops[0];
    expect(long?.id.length).toBeLessThanOrEqual(80);
  });
});

describe('장소·계획·신뢰도', () => {
  const twin = { lat: KIYOMIZU.lat + 0.0009, lng: KIYOMIZU.lng };
  it('기준 거리 안 담은 장소가 하나면 그곳, 계획한 곳, 높은 신뢰도', () => {
    const stop = buildPhotoFlow([at('10:00', near(KIYOMIZU, 40)), at('10:10', near(KIYOMIZU, 40))], trip()).days[0]?.stops[0];
    expect(stop).toMatchObject({ place: { id: 'p-kiyo', name: '기요미즈데라' }, plan: 'planned', confidence: 'high', kind: 'stop' });
    expect(stop?.reasons[0]).toBe('GPS 위치와 정확한 촬영 시각(시간대 포함)이 있어요.');
    expect(stop?.reasons.some((reason) => reason.startsWith('기요미즈데라에서'))).toBe(true);
  });
  it('여러 곳이 가까우면 고르지 않고 질문을 남겨요', () => {
    const flow = buildPhotoFlow([at('10:00', KIYOMIZU)], trip({ places: [place('p-kiyo', '기요미즈데라', KIYOMIZU), place('p-twin', '산넨자카', twin)] }));
    const stop = flow.days[0]?.stops[0];
    expect(stop?.place).toBeUndefined();
    expect(stop?.plan).toBe('planned');
    expect(flow.questions).toEqual([expect.objectContaining({ kind: 'ambiguous-place', stopId: stop?.id, candidates: [expect.objectContaining({ id: 'p-kiyo' }), expect.objectContaining({ id: 'p-twin' })] })]);
  });
  it('여러 곳 중 그날 일정 시각까지 맞는 곳이 하나면 그곳 (matchPhoto와 같은 규칙)', () => {
    const flow = buildPhotoFlow(
      [at('10:00', KIYOMIZU)],
      trip({ places: [place('p-kiyo', '기요미즈데라', KIYOMIZU), place('p-twin', '산넨자카', twin)], schedule: [{ id: 's', placeId: 'p-twin', date: '2026-12-10', start: '09:30', end: '10:30', updatedAt: STAMP }] }),
    );
    expect(flow.days[0]?.stops[0]?.place?.id).toBe('p-twin');
    expect(flow.questions).toEqual([]);
  });
  it('계획 밖·계획 없음·여행 없음', () => {
    expect(buildPhotoFlow([at('10:00', BAMBOO)], trip()).days[0]?.stops[0]?.plan).toBe('unplanned');
    expect(buildPhotoFlow([at('10:00', BAMBOO)], trip({ places: [] })).days[0]?.stops[0]?.plan).toBe('unknown');
    expect(buildPhotoFlow([at('10:00', BAMBOO)], null).days[0]?.stops[0]?.plan).toBe('unknown');
  });
  it('시간대를 위치로 추정했으면 보통 신뢰도', () => {
    const stop = buildPhotoFlow([at('10:00', KIYOMIZU, { offset: undefined })], trip()).days[0]?.stops[0];
    expect(stop?.confidence).toBe('medium');
    expect(stop?.reasons[0]).toBe('GPS 위치는 있지만 시간대는 찍은 곳(가까운 도시)으로 추정했어요.');
  });
  it('계획에 있었는데 사진이 없는 곳 (모호한 후보는 빼요)', () => {
    const flow = buildPhotoFlow(
      [at('10:00', KIYOMIZU)],
      trip({
        places: [place('p-kiyo', '기요미즈데라', KIYOMIZU), place('p-gold', '금각사', { lat: 35.0394, lng: 135.7292 })],
        schedule: [
          { id: 'a', placeId: 'p-gold', date: '2026-12-10', start: '13:00', end: '14:00', updatedAt: STAMP },
          { id: 'b', placeId: 'p-kiyo', date: '2026-12-10', start: '10:00', end: '11:00', updatedAt: STAMP },
          { id: 'c', placeId: 'p-gold', date: '2026-12-11', start: '10:00', end: '11:00', updatedAt: STAMP },
        ],
      }),
    );
    expect(flow.days[0]?.skippedPlaceIds).toEqual(['p-gold']);
  });
});

describe('숙소', () => {
  const night = (hotel: { lat: number; lng: number }, morning: { lat: number; lng: number }, nextDate = '2026-12-11') => [
    at('10:00', BAMBOO),
    at('21:00', hotel),
    at(`${nextDate}T08:00:00`, morning),
    at(`${nextDate}T10:00:00`, BAMBOO),
  ];
  it('밤 마지막 곳과 다음 날 아침 첫 곳이 300m 안이면 둘 다 숙소', () => {
    const flow = buildPhotoFlow(night(KIYOMIZU, near(KIYOMIZU, 200)), trip({ places: [] }));
    expect(flow.days.map((day) => day.stops.map((stop) => stop.kind))).toEqual([['stop', 'lodging'], ['lodging', 'stop']]);
    expect(flow.days[0]?.stops[1]?.reasons.at(-1)).toContain('숙소로 보여요');
  });
  it('300m 넘게 떨어졌거나 날짜가 이어지지 않으면 숙소로 보지 않아요', () => {
    expect(buildPhotoFlow(night(KIYOMIZU, near(KIYOMIZU, 450)), trip({ places: [] })).days.flatMap((day) => day.stops).every((stop) => stop.kind === 'stop')).toBe(true);
    expect(buildPhotoFlow(night(KIYOMIZU, KIYOMIZU, '2026-12-12'), trip({ places: [] })).days.flatMap((day) => day.stops).every((stop) => stop.kind === 'stop')).toBe(true);
  });
  it('담은 숙소(분류 숙소)와 맞으면 숙소', () => {
    const stop = buildPhotoFlow([at('15:00', KIYOMIZU)], trip({ places: [place('h', '호텔', KIYOMIZU, '숙소')] })).days[0]?.stops[0];
    expect(stop).toMatchObject({ kind: 'lodging', place: { id: 'h' } });
  });
});

describe('이동', () => {
  it('속도로 수단을 추정해요', () => {
    expect(moveMode(1, 20)).toBe('walk'); // 3km/h
    expect(moveMode(5, 15)).toBe('transit'); // 20km/h
    expect(moveMode(1.5, 3)).toBe('unknown'); // 30km/h인데 2km 이하
    expect(moveMode(60, 60)).toBe('drive');
    expect(moveMode(300, 60)).toBe('flight'); // 300km/h
    expect(moveMode(200, 70)).toBe('train'); // 171km/h: 차로는 못 내는 속도, 땅으로 이어지면 기차
    expect(moveMode(600, 2000)).toBe('flight'); // 500km 넘음
    expect(moveMode(3, 0)).toBe('unknown');
    expect(moveMode(20, 1)).toBe('unknown'); // 100km도 안 되는데 비행기 속도 → GPS 오류
    expect(moveMode(2, 400)).toBe('unknown'); // 6시간 넘게 지남
  });
  it('느리게 걸린 먼 거리는 걷기가 아니고, 빠른 육로는 기차, 바다를 건너면 비행이에요', () => {
    const SEOUL = { lat: 37.555, lng: 126.971 };
    const BUSAN = { lat: 35.115, lng: 129.041 };
    const JEJU = { lat: 33.507, lng: 126.493 };
    const TOKYO = { lat: 35.681, lng: 139.767 };
    const KYOTO = { lat: 34.985, lng: 135.758 };
    expect(moveMode(20, 240)).toBe('transit'); // 4시간에 20km: 타고 가서 머문 거예요
    expect(moveMode(5, 200)).toBe('transit'); // 1.5km/h로 5km를 걷지는 않아요
    expect(moveMode(4.5, 70)).toBe('walk'); // 3.9km/h로 꾸준히 걸은 거리
    expect(moveMode(320, 170, SEOUL, BUSAN)).toBe('train');
    expect(moveMode(370, 160, TOKYO, KYOTO)).toBe('train');
    expect(moveMode(450, 180, SEOUL, JEJU)).toBe('flight');
    expect(moveMode(450, 500, SEOUL, JEJU)).toBe('flight'); // 오래 걸려도 바다는 걸어서 못 건너요
    expect(moveMode(0, 100)).toBe('walk');
  });
  it('이동은 실제 사진 순간 차이만 쓰고, 날짜를 넘으면 도착한 날에 넣어요', () => {
    const flow = buildPhotoFlow([at('10:00', KIYOMIZU), at('10:20', KIYOMIZU), at('11:00', near(KIYOMIZU, 2000)), at('2026-12-11T09:00:00', BAMBOO)], trip());
    expect(flow.days[0]?.moves).toEqual([expect.objectContaining({ km: 2, minutes: 40, mode: 'walk' })]);
    expect(flow.days[1]?.moves).toEqual([expect.objectContaining({ fromStopId: flow.days[0]?.stops[1]?.id, toStopId: flow.days[1]?.stops[0]?.id, minutes: 22 * 60, mode: 'unknown' })]);
  });
});

describe('통계·제안·입력', () => {
  it('근거별 개수, 같은 id는 한 번만', () => {
    const photos = [at('10:00', KIYOMIZU), at('10:05', KIYOMIZU, { offset: undefined }), { id: 'g', gpsUtc: '2026-12-10T01:10:00Z' }, { id: 'w', takenAt: '2026-12-10T10:20:00' }, { id: 'none' }];
    const flow = buildPhotoFlow([...photos, { ...photos[0], lat: 1, lng: 1 } as FlowPhotoInput], trip());
    expect(flow.stats).toEqual({ total: 5, withTime: 4, withGps: 2, bySource: { 'exif-offset': 1, 'gps-utc': 1, 'place-timezone': 1, 'assumed-trip-tz': 1, none: 1 } });
  });
  it('여행이 있으면 suggestedTrip이 없어요', () => {
    expect(buildPhotoFlow([at('10:00', KIYOMIZU)], trip()).suggestedTrip).toBeUndefined();
  });
  it('집은 맨 처음과 맨 끝에만 나올 때만 빼요', () => {
    const seoul = { lat: 37.5665, lng: 126.978 };
    const s = (date: string, time: string, point: { lat: number; lng: number }) => ({ id: `${date}${time}`, takenAt: `${date}T${time}:00`, offset: '+09:00', ...point });
    const roundTrip = buildPhotoFlow([s('2026-12-10', '08:00', seoul), s('2026-12-10', '15:00', KIYOMIZU), s('2026-12-11', '20:00', seoul)], null);
    expect(roundTrip.suggestedTrip).toMatchObject({ startDate: '2026-12-10', endDate: '2026-12-11', timezone: 'Asia/Tokyo', destinations: [{ name: '교토', countryCode: '392' }] });
    const twice = buildPhotoFlow([s('2026-12-10', '08:00', seoul), s('2026-12-10', '15:00', KIYOMIZU), s('2026-12-11', '10:00', seoul), s('2026-12-12', '10:00', KIYOMIZU), s('2026-12-13', '20:00', seoul)], null);
    expect(twice.suggestedTrip?.destinations.map((d) => d.name)).toEqual(['서울', '교토']);
    expect(buildPhotoFlow([], null).suggestedTrip).toBeUndefined();
  });
});

describe('저장해 둔 흐름 결과(saved)', () => {
  it('저장한 순간·근거·시간대를 다시 정하지 않아요 (기기 시계 보정이 들어 있어도 두 번 더하지 않아요)', () => {
    const instant = Date.parse('2026-12-10T01:30:00Z');
    const flow = buildPhotoFlow([{ id: 's1', takenAt: '2026-12-10T11:30:00', ...KIYOMIZU, device: 'Cam', saved: { instant, timeSource: 'assumed-trip-tz', timezone: 'Asia/Tokyo' } }], trip(), { deviceOffsets: { Cam: -60 } });
    expect(flow.resolved[0]).toMatchObject({ instant, timeSource: 'assumed-trip-tz', local: { date: '2026-12-10', time: '10:30', timezone: 'Asia/Tokyo' } });
    // 근거가 약하니 신뢰도도 그대로 낮춰요
    expect(flow.days[0]?.stops[0]?.confidence).toBe('medium');
  });

  it('저장한 날짜를 지키고(질문 없음), 같은 머문 곳 id끼리는 거리·시간이 떨어져도 한 곳이에요', () => {
    const night = at('2026-12-11T02:30:00', KIYOMIZU, { saved: { day: '2026-12-11' } });
    const a = at('09:00', KIYOMIZU, { saved: { stopId: 'stop-a' } });
    const b = at('13:00', BAMBOO, { saved: { stopId: 'stop-a' } });
    const flow = buildPhotoFlow([at('23:30', KIYOMIZU), night, a, b], trip());
    expect(flow.questions.filter((question) => question.kind === 'late-night')).toEqual([]);
    expect(flow.days.find((day) => day.date === '2026-12-11')?.stops[0]?.photoIds).toEqual([night.id]);
    const kept = flow.days[0]?.stops.find((stop) => stop.photoIds.includes(a.id));
    expect(kept?.photoIds).toEqual([a.id, b.id]);
    expect(kept?.reasons[1]).toBe('흐름에서 확인해 저장한 머문 곳이에요 (사진 2장).');
  });
});

describe('위치를 모르거나 짐작한 사진', () => {
  const CITY = { lat: 35.0116, lng: 135.7681 };
  it('GPS 사진과 도시 좌표만 있는 사진이 한 묶음이면, 자리는 GPS로만 정해요', () => {
    const saved = { day: '2026-12-10', stopId: 'stop~1' };
    const flow = buildPhotoFlow([at('10:00', BAMBOO, { saved }), at('10:01', CITY, { saved, approx: true }), at('10:02', CITY, { saved, approx: true })], trip());
    const stop = flow.days[0]?.stops[0];
    expect(flow.days[0]?.stops).toHaveLength(1);
    expect(stop?.approx).toBeUndefined();
    expect(stop).toMatchObject({ lat: 35.017, lng: 135.6713 });
    expect(stop?.reasons.join(' ')).toContain('위치 없는 사진 2장');
    expect(flow.stats.withGps).toBe(1);
  });
  it('좌표가 아예 없는 추정 사진도 동선에 남고, 장소·거리를 지어내지 않아요', () => {
    const saved = { day: '2026-12-10', stopId: 'stop~1' };
    const flow = buildPhotoFlow([at('10:00', undefined, { saved, approx: true }), at('12:00', KIYOMIZU)], trip());
    expect(flow.days[0]?.stops.map((stop) => stop.approx)).toEqual([true, undefined]);
    expect(flow.days[0]?.moves).toEqual([expect.objectContaining({ approx: true, mode: 'unknown' })]);
  });
  it('위치를 모르는 사진은 90분 넘게 떨어지거나 다른 곳을 다녀오면 다른 곳이에요', () => {
    const lost = (time: string, spot = 'city') => at(time, CITY, { approx: true, spot });
    const flow = buildPhotoFlow([lost('09:00'), lost('09:20'), lost('12:00'), lost('12:10', 'p-1'), at('12:30', KIYOMIZU), lost('12:40', 'p-1')], trip());
    expect(flow.days[0]?.stops.map((stop) => stop.photoIds.length)).toEqual([2, 1, 1, 1, 1]);
  });
  it('일정으로 짐작한 장소는 후보로만 두고 확인을 받아요', () => {
    const flow = buildPhotoFlow([at('10:00', undefined, { approx: true, spot: 'a', hintPlaceId: 'p-kiyo' }), at('10:05', undefined, { approx: true, spot: 'a', hintPlaceId: 'p-kiyo' })], trip({ schedule: [{ id: 's', date: '2026-12-10', placeId: 'p-kiyo', start: '10:00', end: '11:00', updatedAt: STAMP }] }));
    expect(flow.days[0]?.stops[0]).toMatchObject({ approx: true, confidence: 'low', place: { id: 'p-kiyo', hint: true } });
    expect(flow.days[0]?.skippedPlaceIds).toEqual([]);
  });
  it('짐작한 위치는 묶이지만 자리와 신뢰도를 바꾸지 않아요', () => {
    const flow = buildPhotoFlow([at('10:00', KIYOMIZU), at('10:03', near(KIYOMIZU, 120), { guess: true })], trip());
    expect(flow.days[0]?.stops).toHaveLength(1);
    expect(flow.days[0]?.stops[0]).toMatchObject({ lat: KIYOMIZU.lat, lng: KIYOMIZU.lng, confidence: 'high' });
    const only = buildPhotoFlow([at('10:00', KIYOMIZU, { guess: true })], trip());
    expect(only.days[0]?.stops[0]).toMatchObject({ guess: true, confidence: 'low', place: { id: 'p-kiyo' } });
  });
  it('같은 순간이면 id가 아니라 올린 순서를 지켜요', () => {
    const flow = buildPhotoFlow([at('10:00', KIYOMIZU, { id: 'z', order: 0 }), at('10:00', KIYOMIZU, { id: 'a', order: 2 }), at('10:00', KIYOMIZU, { id: 'm', order: 1 })], trip());
    expect(flow.days[0]?.stops[0]?.photoIds).toEqual(['z', 'm', 'a']);
  });
});

describe('넓은 장소', () => {
  it('공원을 걸으며 찍은 사진은 한 곳이고, 가장자리 사진과 가까운 담은 장소를 찾아요', () => {
    // 6분마다 180m씩 걸어 900m
    const walk = [0, 1, 2, 3, 4, 5].map((i) => at(`10:${String(i * 6).padStart(2, '0')}`, near(BAMBOO, i * 180)));
    const flow = buildPhotoFlow(walk, trip({ places: [place('p-gate', '공원 정문', near(BAMBOO, -20))] }));
    expect(flow.days[0]?.stops).toHaveLength(1);
    expect(flow.days[0]?.stops[0]?.place?.id).toBe('p-gate');
  });
  it('서로 다른 담은 장소이거나 한자리에 모인 두 곳은 가까워도 나눠요', () => {
    const second = near(BAMBOO, 260);
    const two = [at('10:00', BAMBOO), at('10:08', second)];
    expect(buildPhotoFlow(two, trip({ places: [place('a', '숲', BAMBOO), place('b', '절', second)] })).days[0]?.stops).toHaveLength(2);
    const dwell = [at('10:00', BAMBOO), at('10:01', BAMBOO), at('10:02', BAMBOO), at('10:10', second), at('10:11', second), at('10:12', second)];
    expect(buildPhotoFlow(dwell, trip({ places: [] })).days[0]?.stops).toHaveLength(2);
  });
});
