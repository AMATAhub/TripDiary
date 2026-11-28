import { describe, expect, it } from 'vitest';
import { PHOTO_TIME_SOURCES, photoMetaSchema } from '@/domain/types';

/** 사진 흐름 칸이 생기기 전(2026-11-28 이전) 앱이 저장한 사진 정보 */
const OLD_META = {
  id: 'ph1',
  tripId: 'tr1',
  fileName: 'IMG_0001.jpg',
  takenAt: '2026-12-10T10:00:00',
  offset: '+09:00',
  lat: 34.9949,
  lng: 135.785,
  date: '2026-12-10',
  placeId: 'pl1',
  linkSource: 'gps',
  width: 1600,
  height: 1200,
  size: 345678,
  hash: 'abc',
  evidence: ['사진 위치가 기요미즈데라에서 150m 안이에요.'],
  createdAt: '2026-11-20T00:00:00.000Z',
};

describe('PhotoMeta 사진 흐름 칸 (추가만)', () => {
  it('옛 사진 정보는 그대로 읽히고 새 칸은 비어 있어요', () => {
    const parsed = photoMetaSchema.parse(OLD_META);
    expect(parsed).toMatchObject(OLD_META);
    expect(parsed.gpsUtc).toBeUndefined();
    expect(parsed.device).toBeUndefined();
    expect(parsed.instant).toBeUndefined();
    expect(parsed.timeSource).toBeUndefined();
    expect(parsed.localTimezone).toBeUndefined();
    expect(parsed.stopId).toBeUndefined();
  });
  it('새 칸을 저장하고 다시 읽어요', () => {
    const fields = { gpsUtc: '2026-12-10T01:00:05Z', device: 'Apple iPhone 15', instant: Date.parse('2026-12-10T01:00:00Z'), timeSource: 'exif-offset', localTimezone: 'Asia/Tokyo', stopId: 'stop-ph1' };
    expect(photoMetaSchema.parse({ ...OLD_META, ...fields })).toMatchObject(fields);
    expect(PHOTO_TIME_SOURCES).toEqual(['exif-offset', 'gps-utc', 'place-timezone', 'assumed-trip-tz', 'none']);
  });
  it('새 칸 형식이 틀리면 그 칸만 버리고 사진은 살려요', () => {
    const parsed = photoMetaSchema.parse({
      ...OLD_META,
      gpsUtc: '2026-02-30T01:00:00Z',
      device: 'x'.repeat(61),
      instant: Number.NaN,
      timeSource: 'guess',
      localTimezone: 'Mars/Olympus',
      stopId: '',
    });
    expect(parsed.id).toBe('ph1');
    for (const key of ['gpsUtc', 'device', 'instant', 'timeSource', 'localTimezone', 'stopId'] as const) expect(parsed[key]).toBeUndefined();
    expect(photoMetaSchema.parse({ ...OLD_META, gpsUtc: '2026-12-10T01:00:05+09:00', instant: 1.5 }).gpsUtc).toBeUndefined();
  });
  it('기기 이름의 보이지 않는 제어·서식 문자(방향 바꾸기·폭 없는 공백·NUL)는 지워요, 그것뿐이면 칸을 버려요', () => {
    expect(photoMetaSchema.parse({ ...OLD_META, device: '\u202eApple\u200b iPhone\u0000 15\ufeff' }).device).toBe('Apple iPhone  15');
    expect(photoMetaSchema.parse({ ...OLD_META, device: '\u202e\u200b\u0007' }).device).toBeUndefined();
    expect(photoMetaSchema.parse({ ...OLD_META, device: 42 }).device).toBeUndefined();
  });
});
