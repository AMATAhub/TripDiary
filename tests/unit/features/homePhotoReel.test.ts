import { describe, expect, it } from 'vitest';
import { demoTrips } from '@/data/seed';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta } from '@/domain/types';
import { ALL_TRIPS, DEFAULT_REEL_SETTINGS, parseReelSettings, reelSlides, reelTripOptions, slideDiaryLink, wrapIndex } from '@/features/home/photoReel';

const trips = demoTrips('2026-11-15', 4);
const kyoto = trips.find((trip) => trip.id === 'demo-kyoto')!;
const rome = trips.find((trip) => trip.id === 'demo-rome')!;

function photo(id: string, tripId: string, extra: Partial<PhotoMeta> = {}): PhotoMeta {
  return { id, tripId, fileName: `${id}.jpg`, linkSource: 'none', width: 10, height: 10, size: 1, hash: id, createdAt: '2026-11-01T00:00:00.000Z', ...extra };
}

describe('홈 사진 카드 목록 (reelSlides)', () => {
  const photos = [
    photo('r1', rome.id, { date: rome.startDate, takenAt: `${rome.startDate}T09:00:00` }),
    photo('k2', kyoto.id, { date: kyoto.startDate, takenAt: `${kyoto.startDate}T15:00:00` }),
    photo('k1', kyoto.id, { date: kyoto.startDate, takenAt: `${kyoto.startDate}T09:00:00`, placeId: kyoto.places[0]!.id }),
    photo('gone', 'deleted-trip'),
    photo('avatar', PROFILE_PHOTO_TRIP_ID),
    photo('nofile', kyoto.id, { fileMissing: true }),
  ];

  it('최근 여행부터, 여행 안에서는 찍은 차례대로. 여행이 없는 사진·파일 없는 사진·프로필 사진은 빼요', () => {
    expect(reelSlides(trips, photos).map((slide) => slide.photoId)).toEqual(['k1', 'k2', 'r1']);
  });

  it('장소가 연결된 사진은 장소 이름, 여행 이름과 날짜를 붙여요', () => {
    const [first] = reelSlides(trips, photos);
    expect(first).toEqual({ photoId: 'k1', tripId: kyoto.id, tripName: kyoto.name, date: kyoto.startDate, placeName: kyoto.places[0]!.name });
    expect(slideDiaryLink(first!)).toBe(`/diary?trip=demo-kyoto&date=${kyoto.startDate}`);
    expect(slideDiaryLink({ tripId: 'a b' })).toBe('/diary?trip=a%20b');
  });

  it('여행을 고르면 그 여행 사진만, 보관한 여행은 빼요', () => {
    expect(reelSlides(trips, photos, rome.id).map((slide) => slide.photoId)).toEqual(['r1']);
    const archived = trips.map((trip) => (trip.id === kyoto.id ? { ...trip, archived: true } : trip));
    expect(reelSlides(archived, photos, ALL_TRIPS).map((slide) => slide.photoId)).toEqual(['r1']);
  });

  it('여행 고르기 목록은 사진이 있는 여행만, 장 수와 함께', () => {
    expect(reelTripOptions(trips, photos)).toEqual([
      { value: kyoto.id, label: `${kyoto.name} · 2장`, count: 2 },
      { value: rome.id, label: `${rome.name} · 1장`, count: 1 },
    ]);
  });
});

describe('보기 설정 읽기', () => {
  it('없거나 틀린 값은 기본값(보통 · 자동 재생 · 채우기 · 모든 여행)', () => {
    expect(parseReelSettings(null)).toEqual(DEFAULT_REEL_SETTINGS);
    expect(parseReelSettings('{bad')).toEqual(DEFAULT_REEL_SETTINGS);
    expect(parseReelSettings(JSON.stringify({ speed: 'warp', autoplay: 'yes', fit: 'zoom', trip: '' }))).toEqual(DEFAULT_REEL_SETTINGS);
  });

  it('맞는 값은 그대로', () => {
    expect(parseReelSettings(JSON.stringify({ speed: 'slow', autoplay: false, fit: 'contain', trip: 'demo-rome' }))).toEqual({ speed: 'slow', autoplay: false, fit: 'contain', trip: 'demo-rome' });
  });

  it('위치는 끝에서 처음으로 감아요', () => {
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(-1, 5)).toBe(4);
    expect(wrapIndex(3, 0)).toBe(0);
  });
});
