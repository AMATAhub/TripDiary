/**
 * 사진으로 여행 만들기 — 제안 여행지 빼기(하나는 남겨요)·"출발지일 수 있어요" 표시 (src/features/photoflow/newTrip.ts),
 * 진행률 알림 단계 (flowEdit.progressStep).
 */
import { describe, expect, it } from 'vitest';
import { buildPhotoFlow } from '@/domain/photoFlow';
import { progressStep } from '@/features/photoflow/flowEdit';
import { type SuggestedTrip, defaultDraft, emptyManualDraft, manualDates, setManualCity, tripFromManual, keptSuggestions, possibleOrigin, removeSuggested, suggestedDestinations, tripFromSuggestion } from '@/features/photoflow/newTrip';

const suggested: SuggestedTrip = {
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  timezone: 'Asia/Tokyo',
  destinations: [
    { name: '서울', countryCode: '410', lat: 37.5665, lng: 126.978, photos: 3 },
    { name: '교토', countryCode: '392', lat: 35.0116, lng: 135.7681, photos: 12 },
    { name: '오사카', countryCode: '392', lat: 34.6937, lng: 135.5023, photos: 5 },
  ],
};
const META = { id: 'tr-new', nowIso: '2026-11-28T00:00:00.000Z', today: '2026-11-28' };

describe('제안 여행지', () => {
  it('처음 나온 도시가 사진이 가장 많은 주 여행지가 아니면 "출발지일 수 있어요"로 봐요', () => {
    expect(possibleOrigin(suggested)).toBe('서울');
    expect(possibleOrigin({ ...suggested, destinations: [{ ...suggested.destinations[1]!, photos: 12 }, suggested.destinations[2]!] })).toBeUndefined();
    expect(possibleOrigin({ ...suggested, destinations: [suggested.destinations[0]!] })).toBeUndefined();
  });

  it('빼면 여행 여행지에서 빠지고, 직접 바꾸지 않은 이름은 남은 여행지로 다시 지어요', () => {
    const draft = defaultDraft(suggested);
    expect(draft).toEqual({ name: '서울 여행', city: '', removed: [] });
    const next = removeSuggested(suggested, draft, '서울');
    expect(next).toEqual({ name: '교토 여행', city: '', removed: ['서울'] });
    expect(keptSuggestions(suggested, next.removed).map((item) => item.name)).toEqual(['교토', '오사카']);
    expect(possibleOrigin(suggested, next.removed)).toBeUndefined();
    const result = tripFromSuggestion(suggested, next, META);
    expect(result.ok && result.trip.destinations.map((item) => item.city)).toEqual(['교토', '오사카']);
    // 이름을 직접 적었으면 그대로
    expect(removeSuggested(suggested, { ...draft, name: '가을 간사이' }, '서울').name).toBe('가을 간사이');
  });

  it('하나는 꼭 남아요: 마지막 여행지는 뺄 수 없어요', () => {
    let draft = defaultDraft(suggested);
    draft = removeSuggested(suggested, draft, '서울');
    draft = removeSuggested(suggested, draft, '오사카');
    expect(removeSuggested(suggested, draft, '교토')).toBe(draft);
    expect(suggestedDestinations(suggested, draft.removed).map((item) => item.city)).toEqual(['교토']);
    // 저장된 빼기 목록이 모두를 가리켜도 여행지는 비지 않아요
    expect(suggestedDestinations(suggested, ['서울', '교토', '오사카'])).toHaveLength(3);
    // 없는 이름은 무시해요
    expect(removeSuggested(suggested, draft, '파리')).toBe(draft);
  });

  it('엔진은 여행지마다 사진 수를 줘요 (같은 도시가 다시 나오면 더해요)', () => {
    const seoul = { lat: 37.5665, lng: 126.978 };
    const kyoto = { lat: 34.9949, lng: 135.785 };
    const shot = (id: string, at: string, point: { lat: number; lng: number }) => ({ id, takenAt: at, offset: '+09:00', ...point });
    const flow = buildPhotoFlow([shot('s1', '2026-12-10T08:00:00', seoul), shot('k1', '2026-12-10T15:00:00', kyoto), shot('k2', '2026-12-10T15:10:00', kyoto), shot('s2', '2026-12-11T10:00:00', seoul), shot('k3', '2026-12-12T10:00:00', kyoto), shot('s3', '2026-12-13T20:00:00', seoul)], null);
    expect(flow.suggestedTrip?.destinations.map((item) => [item.name, item.photos])).toEqual([['서울', 3], ['교토', 3]]);
  });
});

describe('progressStep — 진행률 알림은 10% 단위', () => {
  it('500장이어도 알림 문구는 11가지뿐이에요', () => {
    const steps = new Set(Array.from({ length: 501 }, (_, done) => progressStep(done, 500)));
    expect([...steps]).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(progressStep(3, 0)).toBe(0);
    expect(progressStep(7, 5)).toBe(100);
  });
});

describe('촬영 시각 없는 사진: 날짜와 도시를 직접 정하기', () => {
  it('도시를 적으면 이름을 "OO 여행"으로 채우고, 이름을 고친 뒤에는 그대로 둬요', () => {
    const draft = setManualCity(emptyManualDraft(), '서울');
    expect(draft.name).toBe('서울 여행');
    const named = setManualCity({ ...draft, name: '주말 산책', nameTouched: true }, '부산');
    expect(named.name).toBe('주말 산책');
  });

  it('기간이 맞을 때만 날짜 목록을 줘요', () => {
    expect(manualDates({ startDate: '', endDate: '' })).toEqual([]);
    expect(manualDates({ startDate: '2026-12-03', endDate: '2026-12-01' })).toEqual([]);
    expect(manualDates({ startDate: '2026-12-01', endDate: '2026-12-02' })).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('여행 만들기 규칙을 그대로 거쳐요: 도시·날짜가 없으면 오류, 있으면 그 기간의 여행', () => {
    const missing = tripFromManual(emptyManualDraft(), META);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors.destinations).toBeTruthy();
      expect(missing.errors.dates).toBeTruthy();
    }
    const result = tripFromManual({ ...setManualCity(emptyManualDraft(), '서울'), startDate: '2026-12-01', endDate: '2026-12-02' }, META);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.trip.name).toBe('서울 여행');
      expect(result.trip.startDate).toBe('2026-12-01');
      expect(result.trip.endDate).toBe('2026-12-02');
      expect(result.trip.destinations[0]?.city).toBe('서울');
      expect(result.trip.isSample).toBe(false);
    }
  });
});
