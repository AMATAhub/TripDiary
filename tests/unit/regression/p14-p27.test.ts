/**
 * 회귀 P14~P27 중 순수 로직으로 확인하는 부분 (브라우저 시나리오는 tests/e2e/regression-p14-p27.spec.ts).
 */
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { demoTrips, sampleKyotoTrip } from '@/data/seed';
import { AppStore } from '@/data/store';
import { mergeTrips } from '@/domain/merge';
import { isBlocked } from '@/domain/share';
import { type Trip } from '@/domain/types';
import { exportBackup, exportBackupZip, parseBackupText } from '@/features/backup';
import { resolveDiaryDate } from '@/features/diary/model';
import { outsideMessage, outsideRangeCounts, parseDestinationInput, timezoneForDestinations } from '@/features/trip-editor/model';
import { SAMPLE_CATALOG, candidateToPlace, samplePlaceProvider } from '@/platform/places';
import { KYOTO, PARIS, TOKYO, makeItem, makePlace, makeTrip } from '../helpers/factories';

const TODAY = '2026-11-14';

async function storeWith(trips: Trip[]): Promise<AppStore> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  await store.importTrips(trips);
  return store;
}

describe('P14: 두 탭의 감상은 합쳐지고 사라지지 않아요', () => {
  const base = makeTrip({ id: 'p14', notes: [] });
  it('서로 다른 날 감상은 둘 다 남아요', () => {
    const tabA = { ...base, notes: [{ date: '2026-11-20', text: 'A의 감상', updatedAt: '2026-11-20T10:00:00.000Z' }] };
    const tabB = { ...base, notes: [{ date: '2026-11-21', text: 'B의 감상', updatedAt: '2026-11-20T10:00:05.000Z' }] };
    const merged = mergeTrips(tabB, tabA);
    expect(merged.trip.notes.map((note) => note.text).sort()).toEqual(['A의 감상', 'B의 감상']);
    const reverse = mergeTrips(tabA, tabB).trip.notes;
    const byDate = (list: { date: string }[]) => [...list].sort((a, b) => a.date.localeCompare(b.date));
    expect(byDate(reverse)).toEqual(byDate(merged.trip.notes)); // 어느 쪽에서 합쳐도 같은 결과
  });
  it('같은 날을 둘 다 고쳤으면 더 나중에 쓴 글이 남고 충돌로 알려요', () => {
    const tabA = { ...base, notes: [{ date: '2026-11-20', text: 'A가 먼저', updatedAt: '2026-11-20T10:00:00.000Z' }] };
    const tabB = { ...base, notes: [{ date: '2026-11-20', text: 'A가 먼저 / B가 이어 씀', updatedAt: '2026-11-20T10:00:09.000Z' }] };
    const merged = mergeTrips(tabA, tabB);
    expect(merged.trip.notes).toHaveLength(1);
    expect(merged.trip.notes[0]?.text).toBe('A가 먼저 / B가 이어 씀');
    expect(merged.conflicts.some((conflict) => conflict.kind === 'note')).toBe(true);
  });
});

describe('P15: 샘플 장소 사진은 기록에 복사되지 않아요', () => {
  it('샘플 카탈로그의 사진은 asset: 참조이고, 담은 장소에도 그대로 참조만 남아요', () => {
    for (const candidate of SAMPLE_CATALOG) {
      expect(candidate.image ?? '').toMatch(/^asset:\//);
      const place = candidateToPlace(candidate, '2026-11-14T00:00:00.000Z');
      expect(place.image ?? '').not.toContain('data:');
    }
  });
  it('샘플 장소 6곳을 담은 여행 한 개는 수 KB 안팎이에요 (예전에는 1.3MB)', () => {
    const places = SAMPLE_CATALOG.map((candidate) => candidateToPlace(candidate, '2026-11-14T00:00:00.000Z'));
    const trip = makeTrip({ places });
    expect(places).toHaveLength(6);
    expect(JSON.stringify(trip).length).toBeLessThan(20_000);
  });
});

describe('P16: 샘플과 내 기록 분리', () => {
  it('백업에는 샘플 여행이 들어가지 않고, 몇 개를 뺐는지 알려요', async () => {
    const store = await storeWith([...demoTrips(TODAY, 4), sampleKyotoTrip(TODAY)]);
    const { blob, summary } = exportBackup(store.getState());
    const data = JSON.parse(await blob.text()) as { trips: { id: string; isSample?: boolean }[] };
    expect(data.trips.some((trip) => trip.isSample)).toBe(false);
    expect(summary.samplesExcluded).toBe(1);
    expect(summary.trips).toBe(5);
  });
  it('샘플 표시가 붙은 여행을 가져와도 isSample이 유지돼요', async () => {
    const sample = sampleKyotoTrip(TODAY);
    const text = JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-14T00:00:00.000Z', trips: [sample] });
    const parsed = parseBackupText(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.trips[0]?.isSample).toBe(true);
  });
});

describe('P17: 교토 샘플 장소는 다른 도시 여행에서 "범위 밖"으로 구분돼요', () => {
  it('도쿄 기준으로 찾으면 모든 교토 샘플 장소가 80km 넘게 떨어져 있다고 나와요', async () => {
    const results = await samplePlaceProvider.search('', { near: { lat: TOKYO.lat, lng: TOKYO.lng } });
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((candidate) => (candidate.distanceKm ?? 0) > 80)).toBe(true);
  });
  it('교토 기준으로 찾으면 가까운 곳으로 나와요', async () => {
    const results = await samplePlaceProvider.search('', { near: { lat: KYOTO.lat, lng: KYOTO.lng } });
    expect(results.every((candidate) => (candidate.distanceKm ?? 999) <= 80)).toBe(true);
  });
});

describe('P18: 시간대는 목적지로 추론해요', () => {
  it.each([
    ['일본 도쿄', 'Asia/Tokyo'],
    ['프랑스 파리', 'Europe/Paris'],
    ['미국 뉴욕', 'America/New_York'],
    ['교토', 'Asia/Tokyo'],
  ])('%s → %s', (typed, zone) => {
    const destination = parseDestinationInput(typed);
    expect(destination).not.toBeNull();
    expect(timezoneForDestinations([destination!])).toBe(zone);
  });
  it('모르는 곳은 추론하지 않아요(값을 지어내지 않아요)', () => {
    const unknown = parseDestinationInput('아무도모르는마을');
    expect(unknown).not.toBeNull();
    expect(timezoneForDestinations([unknown!])).toBeUndefined();
  });
});

describe('P20: 목적지는 국가 코드와 좌표가 있는 구조예요', () => {
  it('"일본 도쿄" → { city: 도쿄, country: 일본, countryCode: 392, lat, lng }', () => {
    expect(parseDestinationInput('일본 도쿄')).toMatchObject({ city: '도쿄', country: '일본', countryCode: '392' });
    const tokyo = parseDestinationInput('일본 도쿄')!;
    expect(typeof tokyo.lat).toBe('number');
    expect(typeof tokyo.lng).toBe('number');
  });
  it('영문 입력도 같은 도시로 모아요', () => {
    expect(parseDestinationInput('Kyoto')).toMatchObject({ city: '교토', countryCode: '392' });
  });
});

describe('P21: 여행 중에는 오늘(여행지 현지 날짜)이 열려요', () => {
  const trip = makeTrip({ startDate: '2026-11-22', endDate: '2026-11-25', timezone: 'Asia/Tokyo' });
  it('도쿄 11-25 01:00 (뉴욕은 11-24) → 11-25', () => {
    expect(resolveDiaryDate(trip, new Date('2026-11-24T16:00:00Z'), null, null)).toBe('2026-11-25');
  });
  it('도쿄 11-25 20:00 → 11-25', () => {
    expect(resolveDiaryDate(trip, new Date('2026-11-25T11:00:00Z'), null, null)).toBe('2026-11-25');
  });
  it('여행 전이면 첫날, 요청한 날짜가 기간 안이면 그 날짜', () => {
    expect(resolveDiaryDate(trip, new Date('2026-11-01T00:00:00Z'), null, null)).toBe('2026-11-22');
    expect(resolveDiaryDate(trip, new Date('2026-11-25T11:00:00Z'), '2026-11-23', null)).toBe('2026-11-23');
  });
});

describe('P22: 기간을 줄여도 기록은 지우지 않고 알려요', () => {
  it('기간 밖 일정·방문·메모 수를 세고 "지우지는 않고 그대로 둬요"라고 말해요', () => {
    const trip = makeTrip({
      places: [makePlace('a')],
      schedule: [makeItem('i1', 'a', '2026-11-20', '10:00', '11:00'), makeItem('i2', 'a', '2026-11-22', '10:00', '11:00')],
      notes: [
        { date: '2026-11-22', text: '둘째 날', updatedAt: '2026-11-22T00:00:00.000Z' },
        { date: '2026-11-20', text: '첫째 날', updatedAt: '2026-11-20T00:00:00.000Z' },
      ],
    });
    const counts = outsideRangeCounts(trip, '2026-11-20', '2026-11-20');
    expect(counts).toMatchObject({ schedule: 1, visits: 0, notes: 1, total: 2 });
    expect(outsideMessage(counts)).toContain('지우지는 않고 그대로 둬요');
    expect(trip.schedule).toHaveLength(2);
  });
});

describe('P23: 공유 일정 출처는 백업에도 남아요', () => {
  it('origin(token·제목·작성자)이 내보내기→읽기에서 그대로예요', async () => {
    const origin = { token: 'sample-kyoto', title: '단풍 따라 걷는 교토 사흘', author: 'TripDiary 샘플' };
    const store = await storeWith([makeTrip({ id: 'copy', origin, destinations: [KYOTO] })]);
    const { blob } = exportBackup(store.getState());
    const parsed = parseBackupText(await blob.text());
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.trips[0]?.origin).toEqual(origin);
  });
});

describe('P24: 차단한 작성자의 일정은 걸러져요', () => {
  it('isBlocked는 작성자 id로 판단해요', () => {
    expect(isBlocked({ author: { id: 'writer-1', name: '여행작가' } }, [{ id: 'writer-1' }])).toBe(true);
    expect(isBlocked({ author: { id: 'writer-2', name: '다른 사람' } }, [{ id: 'writer-1' }])).toBe(false);
  });
});

describe('P27: 사진 파일이 백업에 들어가요', () => {
  // 고침: ‘사진까지 함께 내려받기’(ZIP)는 사진 파일까지 담아요. 기록만 담는 JSON은 여전히 사진 파일이 없고, 그렇다고 알려요.
  it('사진 백업(ZIP) 요약은 사진 파일 포함을 알리고, JSON 요약은 빠졌다고 알려요', async () => {
    const store = await storeWith([makeTrip({ id: 'with-photo', destinations: [PARIS] })]);
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], { type: 'image/jpeg' });
    await store.addPhoto(
      { id: 'ph_p27', tripId: 'with-photo', fileName: 'a.jpg', linkSource: 'none', width: 1, height: 1, size: 8, hash: 'h27', createdAt: '2026-11-14T00:00:00.000Z' },
      { full: jpeg, thumb: jpeg },
    );
    const zip = await exportBackupZip(store.getState(), (id, variant) => store.getPhotoBlob(id, variant));
    expect(zip.summary.photosIncluded).toBe(true);
    expect(zip.summary.photoFiles).toBe(1);
    const json = exportBackup(store.getState()).summary;
    expect(json.photosIncluded).toBe(false);
    expect(json.message).toContain('사진 파일은 들어가지 않으니');
  });
});
