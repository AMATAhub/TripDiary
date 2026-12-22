import { describe, expect, it } from 'vitest';
import { CITIES } from '@/domain/countries';
import { acrossSea, landmassOf } from '@/domain/landmass';

const city = (ko: string) => {
  const found = CITIES.find((entry) => entry.ko === ko);
  if (!found) throw new Error(`도시 사전에 없어요: ${ko}`);
  return found;
};

describe('바다를 건너는지', () => {
  it.each([
    ['서울', '제주'],
    ['부산', '후쿠오카'],
    ['오사카', '오키나와'],
    ['서울', '타이베이'],
    ['발리', '방콕'],
    ['뉴욕', '런던'],
  ])('%s → %s 는 바다를 건너요', (a, b) => expect(acrossSea(city(a), city(b))).toBe(true));
  it.each([
    ['서울', '부산'],
    ['도쿄', '교토'],
    ['도쿄', '삿포로'], // 해저 터널로 기차가 다녀요
    ['파리', '로마'],
    ['방콕', '싱가포르'],
    ['뉴욕', '로스앤젤레스'],
  ])('%s → %s 는 땅으로 이어져요', (a, b) => expect(acrossSea(city(a), city(b))).toBe(false));
  it('남섬 안은 이어지고, 오키나와의 섬들은 서로 떨어져 있어요', () => {
    const picton = { lat: -41.29, lng: 174.0 };
    expect(acrossSea(picton, { lat: -42.4, lng: 173.68 })).toBe(false); // 카이코우라
    expect(acrossSea(picton, { lat: -41.29, lng: 174.78 })).toBe(true); // 웰링턴
    const naha = { lat: 26.21, lng: 127.68 };
    expect(acrossSea(naha, { lat: 24.34, lng: 124.16 })).toBe(true); // 이시가키
    expect(acrossSea(naha, { lat: 24.8, lng: 125.28 })).toBe(true); // 미야코
    expect(acrossSea(naha, { lat: 26.69, lng: 127.88 })).toBe(false); // 츄라우미 수족관
  });
  it('도시 사전의 모든 도시에 값이 있어요', () => expect(CITIES.every((entry) => landmassOf(entry).length > 0)).toBe(true));
});
