import { beforeEach, describe, expect, it, vi } from 'vitest';

const parse = vi.fn();
vi.mock('exifr', () => ({ default: { parse }, parse }));

const { readPhotoFacts } = await import('@/platform/exif');

describe('readPhotoFacts', () => {
  beforeEach(() => parse.mockReset());
  it('촬영 시각·offset·위치에 더해 GPS 위성 시각과 기기 이름을 읽어요', async () => {
    parse.mockResolvedValue({
      DateTimeOriginal: '2026:12:10 10:00:00',
      OffsetTimeOriginal: '+09:00',
      latitude: 34.99491234,
      longitude: 135.785,
      GPSDateStamp: '2026:12:10',
      GPSTimeStamp: [1, 0, 3],
      Make: 'Apple',
      Model: 'iPhone 15',
    });
    expect(await readPhotoFacts(new ArrayBuffer(8))).toEqual({
      takenAt: '2026-12-10T10:00:00',
      offset: '+09:00',
      lat: 34.994912,
      lng: 135.785,
      gpsUtc: '2026-12-10T01:00:03Z',
      device: 'Apple iPhone 15',
    });
    expect(parse.mock.calls[0]?.[1]?.pick).toEqual(expect.arrayContaining(['GPSDateStamp', 'GPSTimeStamp', 'Make', 'Model', 'DateTimeOriginal']));
  });
  it('틀린 GPS 시각·빈 기기 이름은 빼고, 나머지는 그대로', async () => {
    parse.mockResolvedValue({ DateTimeOriginal: '2026:12:10 10:00:00', GPSDateStamp: '2026:13:40', GPSTimeStamp: [1, 0, 3], Make: '  ', Model: '' });
    expect(await readPhotoFacts(new ArrayBuffer(8))).toEqual({ takenAt: '2026-12-10T10:00:00' });
  });
  it('읽지 못하면 빈 정보예요', async () => {
    parse.mockRejectedValue(new Error('bad'));
    expect(await readPhotoFacts(new ArrayBuffer(8))).toEqual({});
    parse.mockResolvedValue(undefined);
    expect(await readPhotoFacts(new ArrayBuffer(8))).toEqual({});
  });
});
