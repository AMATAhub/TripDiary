import { describe, expect, it } from 'vitest';
import { COUNTRIES, flagEmoji } from '@/domain/countries';

describe('flagEmoji', () => {
  it('ISO 숫자 코드로 국기 이모지를 만들어요', () => {
    expect(flagEmoji('250')).toBe('🇫🇷');
    expect(flagEmoji('392')).toBe('🇯🇵');
    expect(flagEmoji('158')).toBe('🇹🇼');
    expect(flagEmoji('826')).toBe('🇬🇧');
  });

  it('사전의 모든 나라에 국기가 있어요', () => {
    for (const country of COUNTRIES) expect(flagEmoji(country.code), country.ko).toMatch(/^\p{Regional_Indicator}{2}$/u);
  });

  it('모르는 코드나 빈 값은 빈 문자열이에요', () => {
    expect(flagEmoji('')).toBe('');
    expect(flagEmoji(undefined)).toBe('');
    expect(flagEmoji('999')).toBe('');
  });
});
