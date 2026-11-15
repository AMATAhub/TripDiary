import { describe, expect, it } from 'vitest';
import { CITIES, COUNTRIES } from '@/domain/countries';
import { COUNTRY_LANGUAGES, LANGUAGES, destinationCountryCode, languageByCode, translationTargets } from '@/domain/languages';

describe('languages: 나라 → 현지어', () => {
  it('countries.ts의 모든 나라가 사전에 있고, 쓰는 말이 모두 정의돼 있어요', () => {
    for (const country of COUNTRIES) {
      const codes = COUNTRY_LANGUAGES[country.code];
      expect(codes, `${country.ko}(${country.code})`).toBeDefined();
      for (const code of codes ?? []) expect(LANGUAGES[code], `${country.ko}: ${code}`).toBeDefined();
    }
  });
  it('여행에 쓰이는 도시의 나라마다 목표 언어가 1개 이상이고 한국어는 없어요', () => {
    for (const city of CITIES) {
      const targets = translationTargets(city.countryCode);
      expect(targets.length, city.ko).toBeGreaterThan(0);
      expect(targets.some((target) => target.code === 'ko')).toBe(false);
    }
  });
  it('현지어가 앞, 영어가 뒤', () => {
    expect(translationTargets('392').map((l) => l.code)).toEqual(['ja', 'en']);
    expect(translationTargets('250').map((l) => l.code)).toEqual(['fr', 'en']);
    expect(translationTargets('056').map((l) => l.code)).toEqual(['nl', 'fr', 'de', 'en']);
  });
  it('영어권은 영어 하나(중복 없음), 한국·모르는 나라는 영어만', () => {
    expect(translationTargets('840').map((l) => l.code)).toEqual(['en']);
    expect(translationTargets('702').map((l) => l.code)).toEqual(['en', 'zh-CN', 'ms']);
    expect(translationTargets('410').map((l) => l.code)).toEqual(['en']);
    expect(translationTargets('').map((l) => l.code)).toEqual(['en']);
    expect(translationTargets('999').map((l) => l.code)).toEqual(['en']);
  });
  it('목적지의 나라 코드: 코드 → 나라 이름 → 빈 값', () => {
    expect(destinationCountryCode({ country: '일본', countryCode: '392' })).toBe('392');
    expect(destinationCountryCode({ country: '프랑스', countryCode: '' })).toBe('250');
    expect(destinationCountryCode({ country: 'Italy' })).toBe('380');
    expect(destinationCountryCode({ country: '아틀란티스', countryCode: '' })).toBe('');
    expect(destinationCountryCode(undefined)).toBe('');
  });
  it('언어 코드로 이름을 찾아요', () => {
    expect(languageByCode('ja')?.ko).toBe('일본어');
    expect(languageByCode('xx')).toBeUndefined();
  });
});
