import { describe, expect, it } from 'vitest';
import { farPlacesMessage, placesFarFromDestinations } from '@/domain/destinationFit';

const tokyo = { city: '도쿄', country: '일본', countryCode: '392', lat: 35.6762, lng: 139.6503 };
const osaka = { city: '오사카', country: '일본', countryCode: '392', lat: 34.6937, lng: 135.5023 };
const place = (id: string, name: string, lat?: number, lng?: number) => ({ id, name, lat, lng }) as never;

describe('placesFarFromDestinations', () => {
  it('도쿄 여행에 담은 교토 장소는 멀다고 알려요', () => {
    const far = placesFarFromDestinations({ destinations: [tokyo], places: [place('a', '기요미즈데라', 34.9949, 135.785), place('b', '센소지', 35.7148, 139.7967)] });
    expect(far.map((f) => f.place.name)).toEqual(['기요미즈데라']);
    expect(far[0]?.km).toBeGreaterThan(300);
    expect(far[0]?.city).toBe('도쿄');
  });

  it('여행지가 여럿이면 가장 가까운 도시를 기준으로 해요', () => {
    expect(placesFarFromDestinations({ destinations: [tokyo, osaka], places: [place('a', '기요미즈데라', 34.9949, 135.785)] })).toEqual([]);
  });

  it('좌표가 없는 여행지나 장소는 판단하지 않아요', () => {
    expect(placesFarFromDestinations({ destinations: [{ city: '어딘가', country: '' }], places: [place('a', '기요미즈데라', 34.9949, 135.785)] } as never)).toEqual([]);
    expect(placesFarFromDestinations({ destinations: [tokyo], places: [place('a', '직접 입력')] })).toEqual([]);
  });

  it('기준 거리는 바꿀 수 있어요', () => {
    const trip = { destinations: [tokyo], places: [place('a', '요코하마', 35.4437, 139.638)] };
    expect(placesFarFromDestinations(trip)).toEqual([]);
    expect(placesFarFromDestinations(trip, 10)).toHaveLength(1);
  });
});

describe('farPlacesMessage', () => {
  it('세 곳까지만 이름을 보여 줘요', () => {
    const far = ['가', '나', '다', '라'].map((name) => ({ place: place(name, name, 0, 0), km: 300, city: '도쿄' }));
    const text = farPlacesMessage(far, '도쿄');
    expect(text).toContain('가, 나, 다 외 1곳');
    expect(text).toContain('다른 도시');
  });
});
