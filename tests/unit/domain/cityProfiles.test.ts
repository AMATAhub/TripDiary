import { describe, expect, it } from 'vitest';
import raw from '@/domain/cityProfiles.json';
import { parseProfiles } from '@/domain/cityProfiles';
import { readdirSync, readFileSync } from 'node:fs';
import { MONTHLY_PICKS, parseAllCandidates } from '@/domain/monthlyPicks';

const good = {
  city: '테스트시',
  nameEn: 'Testcity',
  summary: '바다와 골목이 함께 있어요.',
  activities: [{ name: '호핑 투어', desc: '섬 세 곳을 돌아요', bestMonths: [3, 4], priceKrw: '약 5만원' }],
  sights: [{ name: '전망대', desc: '해 질 녘이 좋아요' }],
  scenery: '언덕에서 바다가 보여요.',
  stay: [
    { tier: '중급', area: '해변', priceManwon: { min: 8, max: 15 }, note: '1박 객실 기준' },
    { tier: '고급', area: '해변', priceManwon: { min: 30, max: 10 } },
  ],
  food: ['해산물'],
  safety: { summary: '여행경보 없음', tips: ['소매치기 주의'] },
  transport: { fromKorea: '인천 직항 약 4시간', local: '택시' },
  bestMonths: { text: '3~5월이 좋아요', months: [3, 4, 5] },
  sources: [
    { title: '관광청', url: 'https://example.org/a', kind: 'general' },
    { title: '안전하지 않은 주소', url: 'http://example.org/b', kind: 'safety' },
  ],
  checkedAt: '2026-11',
};

describe('여행지 자세히(cityProfiles)', () => {
  it('맞는 줄은 읽고, 깨진 숙소 줄·https가 아닌 출처는 그 항목만 버려요', () => {
    const map = parseProfiles([good, { city: '' }, 'x']);
    expect(map.size).toBe(1);
    const p = map.get('테스트시')!;
    expect(p.stay).toHaveLength(1);
    expect(p.stay[0]!.tier).toBe('중급');
    expect(p.sources.map((s) => s.url)).toEqual(['https://example.org/a']);
  });

  it('배열이 아니면 빈 결과예요', () => {
    expect(parseProfiles({}).size).toBe(0);
  });

  it('파일의 모든 줄이 검사를 통과하고, 이름이 추천 목록(순위 밖 후보 포함)의 도시와 맞아요', () => {
    const rows = raw as unknown[];
    const map = parseProfiles(rows);
    expect(map.size).toBe(rows.length);
    const pickCities = new Set([...MONTHLY_PICKS, ...readdirSync('src/domain/monthlyAll').flatMap((f) => parseAllCandidates(JSON.parse(readFileSync(`src/domain/monthlyAll/${f}`, 'utf8'))))].map((p) => p.city));
    for (const city of map.keys()) expect(pickCities.has(city), city).toBe(true);
  });
});
