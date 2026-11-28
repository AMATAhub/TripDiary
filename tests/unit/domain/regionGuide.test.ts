import { describe, expect, it } from 'vitest';
import { CITIES, COUNTRIES } from '@/domain/countries';
import { DESTINATION_GUIDES } from '@/domain/destinations';
import { REGION_COUNTRIES, REGION_GUIDES, REGION_ITEM_KIND_LABEL, defaultRegionGuide, findRegionGuide } from '@/domain/regionGuide';

const allItems = REGION_GUIDES.flatMap((region) => region.items.map((item) => ({ region, item })));

describe('regionGuide 사전', () => {
  it('지역은 CITIES의 도시, 나라는 COUNTRIES의 나라예요', () => {
    for (const region of REGION_GUIDES) {
      const city = CITIES.find((entry) => entry.ko === region.city);
      expect(city, region.city).toBeDefined();
      expect(city?.countryCode).toBe(region.countryCode);
      expect(COUNTRIES.some((country) => country.code === region.countryCode), region.countryCode).toBe(true);
    }
  });

  it('DESTINATION_GUIDES의 나라를 모두 다뤄요 (나라마다 지역 1~4곳, 지역마다 4~8개)', () => {
    const guideCountries = new Set(DESTINATION_GUIDES.map((guide) => guide.countryCode));
    const covered = new Set(REGION_COUNTRIES.map((country) => country.code));
    for (const code of guideCountries) expect(covered.has(code), code).toBe(true);
    for (const country of REGION_COUNTRIES) {
      expect(country.regions.length, country.name).toBeGreaterThanOrEqual(1);
      expect(country.regions.length, country.name).toBeLessThanOrEqual(4);
      expect(country.name).toBe(COUNTRIES.find((entry) => entry.code === country.code)?.ko);
      for (const region of country.regions) {
        expect(region.items.length, region.city).toBeGreaterThanOrEqual(4);
        expect(region.items.length, region.city).toBeLessThanOrEqual(8);
      }
    }
  });

  it('id가 겹치지 않아요 (지역·항목)', () => {
    const regionIds = REGION_GUIDES.map((region) => region.id);
    expect(new Set(regionIds).size).toBe(regionIds.length);
    const itemIds = allItems.map(({ item }) => item.id);
    expect(new Set(itemIds).size).toBe(itemIds.length);
    for (const { region, item } of allItems) expect(item.id.startsWith(`${region.id}-`), item.id).toBe(true);
  });

  it('축제·계절에는 달이나 계절이 있고, 정확한 날짜는 없어요', () => {
    const exactDate = /\d+\s*일(?!본)|\d{4}|\d{1,2}[./]\d{1,2}/;
    for (const { item } of allItems) {
      if (item.kind === 'festival' || item.kind === 'season') {
        expect(item.when, item.id).toBeTruthy();
        expect(item.when, item.id).toMatch(/\d+월|봄|여름|가을|겨울|연말|보름|설|부활절/);
      }
      if (item.when) expect(item.when, item.id).not.toMatch(exactDate);
      expect(item.summary, item.id).not.toMatch(/\d+월\s*\d+일/);
    }
    // 축제·행사와 명소가 섞여 있어요
    expect(allItems.filter(({ item }) => item.kind === 'festival').length).toBeGreaterThanOrEqual(30);
    expect(allItems.filter(({ item }) => item.kind === 'spot').length).toBeGreaterThanOrEqual(100);
  });

  it('공식 사이트 주소는 https이고, 사진은 보유한 정적 파일만 써요', () => {
    for (const { item } of allItems) {
      if (item.url) {
        const url = new URL(item.url);
        expect(url.protocol, item.id).toBe('https:');
        expect(url.username + url.password, item.id).toBe('');
      }
      if (item.image) expect(item.image, item.id).toMatch(/^asset:\/img\/kyoto-[ab]\.webp$/);
    }
  });

  it('이름과 설명은 비어 있지 않고 한 줄 길이예요', () => {
    for (const { item } of allItems) {
      expect(item.name.trim(), item.id).not.toBe('');
      expect(item.summary.length, item.id).toBeGreaterThan(8);
      expect(item.summary.length, item.id).toBeLessThanOrEqual(42);
      expect(REGION_ITEM_KIND_LABEL[item.kind]).toBeTruthy();
    }
  });
});

describe('defaultRegionGuide', () => {
  it('다음 여행의 도시가 있으면 그 지역', () => {
    expect(defaultRegionGuide({ city: '파리', countryCode: '250' }).id).toBe('paris');
    expect(defaultRegionGuide({ city: '니스', countryCode: '250' }).id).toBe('nice');
  });

  it('도시는 없고 나라만 있으면 그 나라의 첫 지역', () => {
    expect(defaultRegionGuide({ city: '밀라노', countryCode: '380' }).id).toBe('rome');
  });

  it('없으면 사전의 첫 나라·첫 지역', () => {
    expect(defaultRegionGuide().id).toBe(REGION_GUIDES[0]?.id);
    expect(defaultRegionGuide({ city: '카이로', countryCode: '818' }).id).toBe(REGION_GUIDES[0]?.id);
    expect(findRegionGuide('kyoto')?.city).toBe('교토');
    expect(findRegionGuide('nowhere')).toBeUndefined();
  });
});
