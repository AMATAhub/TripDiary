import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bestPerCity, MONTHLY_PICKS, parseMonthlyPicks, SCORE_KEYS, SCORE_MAX } from '@/domain/monthlyPicks';
import raw from '@/domain/monthlyPicks.json';

const rows = raw as Record<string, unknown>[];
const first = rows[0] as { scores: Record<string, number>; total: number };

describe('월별 추천 자료', () => {
  it('자료 파일의 모든 줄이 검사를 통과해요', () => {
    expect(MONTHLY_PICKS.length).toBe(rows.length);
  });

  it('점수는 만점 이하이고 합계는 다섯 점수의 합이에요', () => {
    for (const pick of MONTHLY_PICKS) {
      for (const key of SCORE_KEYS) expect(pick.scores[key]).toBeLessThanOrEqual(SCORE_MAX[key]);
      expect(pick.total).toBe(SCORE_KEYS.reduce((sum, key) => sum + pick.scores[key], 0));
    }
    expect(Object.values(SCORE_MAX).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('달마다 순위가 1..n이고 점수가 내림차순이에요', () => {
    for (let month = 1; month <= 12; month += 1) {
      const list = MONTHLY_PICKS.filter((pick) => pick.month === month);
      expect(list.map((pick) => pick.rank)).toEqual(list.map((_, index) => index + 1));
      expect(list.length).toBeLessThanOrEqual(10);
      for (let i = 1; i < list.length; i += 1) expect(list[i - 1]!.total).toBeGreaterThanOrEqual(list[i]!.total);
    }
  });

  it('잘못된 줄은 버리고 멈추지 않아요', () => {
    const bad = [
      { ...rows[0], total: 1 },
      { ...rows[0], month: 13 },
      { ...rows[0], scores: { ...first.scores, safety: 26 }, total: first.total + 1 },
      { ...rows[0], sources: [{ title: 'x', url: 'http://insecure.example', kind: 'climate' }] },
      { ...rows[0], city: '' },
      null,
      'x',
    ];
    expect(parseMonthlyPicks(bad)).toEqual([]);
    expect(parseMonthlyPicks({})).toEqual([]);
    expect(parseMonthlyPicks([...bad, rows[0]])).toHaveLength(1);
  });

  it('순위를 점수순으로 다시 매기고 같은 달 같은 도시는 한 번만 둬요', () => {
    const a = { ...(rows[0] as object) };
    const out = parseMonthlyPicks([{ ...a, rank: 5 }, { ...a, rank: 6 }]);
    expect(out).toHaveLength(1);
    expect(out[0]?.rank).toBe(1);
  });

  it('전체 보기는 도시마다 가장 높은 달 한 줄이에요', () => {
    const list = bestPerCity();
    expect(new Set(list.map((pick) => pick.city)).size).toBe(list.length);
    for (const pick of list) expect(pick.total).toBe(Math.max(...MONTHLY_PICKS.filter((p) => p.city === pick.city).map((p) => p.total)));
  });

  it('자료 파일 안의 주소는 모두 https예요', () => {
    const urls = [...readFileSync('src/domain/monthlyPicks.json', 'utf8').matchAll(/https?:\/\/[^"\s]+/g)].map((m) => m[0]);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !url.startsWith('https://'))).toEqual([]);
  });
});

describe('전체 후보(순위 밖 검색용)', () => {
  it('자르지 않고, rankInMonth와 inTop10을 읽어요', async () => {
    const { parseAllCandidates, MONTHLY_PICKS: picks } = await import('@/domain/monthlyPicks');
    const base = picks[0]!;
    const rows = Array.from({ length: 12 }, (_, i) => ({ ...base, city: `도시${i}`, rank: i < 10 ? i + 1 : null, rankInMonth: i + 1, inTop10: i < 10 }));
    const out = parseAllCandidates(rows);
    expect(out).toHaveLength(12);
    expect(out[11]!.rank).toBe(12);
    expect(out[11]!.inTop10).toBe(false);
    expect(out[0]!.inTop10).toBe(true);
  });
});

describe('전체 후보 파일', () => {
  it('파일의 모든 줄이 검사를 통과해요(순위 밖 줄 포함)', async () => {
    const { parseAllCandidates } = await import('@/domain/monthlyPicks');
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = 'src/domain/monthlyAll';
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(12);
    for (const file of files) {
      const rows = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as unknown[];
      expect(parseAllCandidates(rows), file).toHaveLength(rows.length);
    }
  });
});
