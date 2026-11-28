/**
 * 월별 추천 여행지 TOP 10 (100점 만점). 자료는 `monthlyPicks.json`에 있고, 읽을 때 검사해서 잘못된 줄은 버려요.
 * 점수 기준(2026-11-27 변경): 안전 20 · 날씨 20 · 시기 볼거리 30 · 혼잡·가격 15 · 평균 여행경비 15.
 * (이전 25·25·20을 비례로 바꿨어요: 안전·날씨 ×0.8, 시기 볼거리 ×1.5, 반올림)
 * 시기 볼거리(v3): 기본 10 + 연중 볼거리 4 + 그 달 인기도 6 + 대표 행사·제철 6 + 숨은 지역 축제 4 (seasonParts·localEvents, docs/research/monthly-picks.md)
 */
import { z } from 'zod';
import raw from './monthlyPicks.json';

export const SCORE_MAX = { safety: 20, weather: 20, season: 30, crowd: 15, cost: 15 } as const;
export type ScoreKey = keyof typeof SCORE_MAX;
export const SCORE_KEYS = ['safety', 'weather', 'season', 'crowd', 'cost'] as const satisfies readonly ScoreKey[];
export const SCORE_LABEL: Record<ScoreKey, string> = { safety: '안전', weather: '날씨', season: '시기 볼거리', crowd: '혼잡·가격', cost: '평균 여행경비' };

export const SOURCE_KINDS = ['climate', 'advisory', 'season', 'cost', 'agency'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const SOURCE_KIND_LABEL: Record<SourceKind, string> = { climate: '기후', advisory: '여행경보', season: '시기·볼거리', cost: '경비', agency: '관광청·기관' };

const part = (max: number) => z.number().int().min(0).max(max);
const text = z.string().trim().min(1);

const pickSchema = z
  .object({
    month: z.number().int().min(1).max(12),
    rank: z.number().int().min(1),
    city: text,
    nameEn: z.string(),
    country: text,
    countryCode: z.string(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    scores: z.object({ safety: part(SCORE_MAX.safety), weather: part(SCORE_MAX.weather), season: part(SCORE_MAX.season), crowd: part(SCORE_MAX.crowd), cost: part(SCORE_MAX.cost) }),
    total: z.number().int().min(0).max(100),
    weather: z.object({ highC: z.number(), lowC: z.number(), rainDays: z.number().optional(), rainMm: z.number().optional(), source: z.string(), note: z.string().optional() }),
    highlight: text,
    why: text,
    caution: z.string(),
    /** 혼잡·가격 점수에서 빼거나 더한 이유(예: '겨울방학(-1)'). 없으면 성수기·연휴와 겹치지 않은 달이에요. */
    crowdNotes: z.array(z.string()).optional(),
    /** 시기 볼거리의 종류: event = 날짜가 있는 행사·현상, seasonal = 제철(날씨 아님), basic = 그 달만의 볼거리를 못 찾아 기본 볼거리를 적은 것(낮은 점수) */
    seasonKind: z.enum(['event', 'seasonal', 'basic']).optional(),
    /**
     * 시기 볼거리 점수 내역(2026-11-27 v3, 선택): 기본 10 + 연중 볼거리(최대 4) + 그 달 인기도(최대 6)
     * + 대표 행사·제철(최대 6) + 숨은 지역 축제(최대 4) = 최대 30. 형식이 틀리면 내역만 버려요.
     */
    seasonParts: z
      .object({ base: z.number().int().min(0).max(10), sights: z.number().int().min(0).max(4), popularity: z.number().int().min(0).max(6), events: z.number().int().min(0).max(6), local: z.number().int().min(0).max(4) })
      .optional()
      .catch(undefined),
    /** 조사로 찾은 그 달의 숨은 지역 축제 이름(날짜 포함, 선택) */
    localEvents: z.array(z.string()).optional().catch(undefined),
    /** 안전은 그 도시(섬이면 여행하는 섬과 공항이 있는 섬)만 평가해요. nearby = 점수에 넣지 않은 근처 지역 경보(알림용) */
    safety: z.object({ level: text, note: z.string().optional(), asOf: z.string(), hazard: z.string().optional(), nearby: z.string().optional() }),
    /** 태풍·사이클론 철(기후값). risk는 그 달의 위험도 */
    typhoon: z
      .object({ season: z.string(), peakMonths: z.array(z.number().int().min(1).max(12)).catch([]), risk: z.enum(['높음', '보통', '낮음', '없음']), source: z.string().optional() })
      .optional()
      .catch(undefined),
    cost: z.object({ minManwon: z.number().min(0), maxManwon: z.number().min(0), basis: z.string() }),
    days: z.number().int().min(1).max(60),
    tags: z.array(z.string()),
    sources: z.array(z.object({ title: text, url: z.url({ protocol: /^https$/ }), kind: z.enum(SOURCE_KINDS) })),
    fixture: z.boolean().optional(),
  })
  .refine((pick) => pick.total === SCORE_KEYS.reduce((sum, key) => sum + pick.scores[key], 0), { message: 'total은 다섯 점수의 합이어야 해요' })
  .refine((pick) => pick.cost.minManwon <= pick.cost.maxManwon, { message: '경비 범위가 거꾸로예요' });

export type MonthlyPick = Omit<z.infer<typeof pickSchema>, 'fixture'> & { fixture?: boolean };

/** 잘못된 줄은 버리고, 달마다 점수 높은 순(같으면 원래 순위)으로 정렬해 순위를 1..n으로 다시 매겨요. 앱이 멈추지 않아요. */
export function parseMonthlyPicks(input: unknown): MonthlyPick[] {
  if (!Array.isArray(input)) return [];
  const valid: MonthlyPick[] = [];
  const seen = new Set<string>();
  for (const row of input as unknown[]) {
    const parsed = pickSchema.safeParse(row);
    if (!parsed.success) continue;
    const key = `${parsed.data.month}:${parsed.data.city}`;
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(parsed.data);
  }
  const out: MonthlyPick[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const list = valid
      .filter((pick) => pick.month === month)
      .sort((a, b) => b.total - a.total || a.rank - b.rank)
      .slice(0, 10);
    list.forEach((pick, index) => out.push({ ...pick, rank: index + 1 }));
  }
  return out;
}

export const MONTHLY_PICKS: readonly MonthlyPick[] = parseMonthlyPicks(raw);

export function picksForMonth(month: number, picks: readonly MonthlyPick[] = MONTHLY_PICKS): MonthlyPick[] {
  return picks.filter((pick) => pick.month === month);
}

/** 도시마다 점수가 가장 높은 달의 한 줄만 모아 점수순으로 (전체 보기) */
export function bestPerCity(picks: readonly MonthlyPick[] = MONTHLY_PICKS): MonthlyPick[] {
  const best = new Map<string, MonthlyPick>();
  for (const pick of picks) {
    const current = best.get(pick.city);
    if (!current || pick.total > current.total) best.set(pick.city, pick);
  }
  return [...best.values()].sort((a, b) => b.total - a.total || a.city.localeCompare(b.city, 'ko'));
}

export function monthsOfCity(city: string, picks: readonly MonthlyPick[] = MONTHLY_PICKS): number[] {
  return picks.filter((pick) => pick.city === city).map((pick) => pick.month);
}

/** 순위 밖까지 포함한 전체 후보 한 줄. rank는 그 달 전체 후보 중 순위(rankInMonth), inTop10은 TOP 10에 실렸는지예요. */
export type CandidatePick = MonthlyPick & { inTop10: boolean };

/** 전체 후보(monthlyAll.json)를 검사해요. 자르지 않고, 순위는 자료의 rankInMonth(없으면 점수순)를 써요. */
export function parseAllCandidates(input: unknown): CandidatePick[] {
  if (!Array.isArray(input)) return [];
  const out: CandidatePick[] = [];
  const seen = new Set<string>();
  for (const row of input as unknown[]) {
    if (!row || typeof row !== 'object') continue;
    const extra = row as { rank?: unknown; rankInMonth?: unknown; inTop10?: unknown };
    // 순위 밖 줄은 rank가 비어 있고 rankInMonth만 있어요.
    const withRank = typeof extra.rank === 'number' && extra.rank >= 1 ? row : { ...row, rank: extra.rankInMonth };
    const parsed = pickSchema.safeParse(withRank);
    if (!parsed.success) continue;
    const key = `${parsed.data.month}:${parsed.data.city}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rank = typeof extra.rankInMonth === 'number' && Number.isInteger(extra.rankInMonth) && extra.rankInMonth > 0 ? extra.rankInMonth : parsed.data.rank;
    out.push({ ...parsed.data, rank, inTop10: extra.inTop10 === true });
  }
  return out;
}

/** 달별로 나눈 전체 후보(파일 하나가 1MB를 넘지 않게). 검색할 때 고른 달만 받아요. */
const ALL_BY_MONTH = import.meta.glob<{ default: unknown }>('./monthlyAll/*.json');
const loaded = new Map<number, Promise<CandidatePick[]>>();

function loadMonth(month: number): Promise<CandidatePick[]> {
  const cached = loaded.get(month);
  if (cached) return cached;
  const loader = ALL_BY_MONTH[`./monthlyAll/${String(month).padStart(2, '0')}.json`];
  const promise = loader
    ? loader()
        .then((mod) => parseAllCandidates(mod.default))
        .catch(() => {
          loaded.delete(month);
          return [] as CandidatePick[];
        })
    : Promise.resolve([] as CandidatePick[]);
  loaded.set(month, promise);
  return promise;
}

/** 검색할 때만 전체 후보를 따로 받아요(탐색 화면 첫 로딩을 가볍게). month가 null이면 12달 모두. */
export async function loadAllCandidates(month: number | null): Promise<CandidatePick[]> {
  const months = month === null ? Array.from({ length: 12 }, (_, i) => i + 1) : [month];
  return (await Promise.all(months.map(loadMonth))).flat();
}
