/**
 * 탐색 > 여행지 "여행지 자세히" — 추천 여행지마다 조사한 소개(액티비티·볼거리·경치·숙소 가격대·음식·치안·가는 법·가기 좋은 달).
 * 자료: cityProfiles.json (docs/research/monthly-picks.md와 같은 조사 묶음). 잘못된 줄은 버리고 앱은 멈추지 않아요.
 * 이름은 monthlyPicks.json의 city와 똑같이 맞춰요.
 */
import { z } from 'zod';

const text = z.string().trim().min(1);
const months = z.array(z.number().int().min(1).max(12));

export const PROFILE_SOURCE_KINDS = ['activity', 'sight', 'stay', 'safety', 'transport', 'food', 'general'] as const;
export type ProfileSourceKind = (typeof PROFILE_SOURCE_KINDS)[number];

export const STAY_TIERS = ['저가', '중급', '고급'] as const;

const profileSchema = z.object({
  city: text,
  nameEn: z.string(),
  summary: text,
  activities: z.array(z.object({ name: text, desc: z.string(), bestMonths: months.optional(), priceKrw: z.string().optional() })).catch([]),
  sights: z.array(z.object({ name: text, desc: z.string() })).catch([]),
  scenery: z.string().catch(''),
  stay: z
    .array(
      z
        .object({
          tier: z.enum(STAY_TIERS),
          area: z.string(),
          priceManwon: z.object({ min: z.number().min(0), max: z.number().min(0) }).refine((p) => p.max >= p.min),
          note: z.string().optional(),
        })
        .catch(undefined as never),
    )
    .transform((rows) => rows.filter(Boolean))
    .catch([]),
  food: z.array(z.string()).catch([]),
  safety: z.object({ summary: z.string(), tips: z.array(z.string()).catch([]) }).catch({ summary: '', tips: [] }),
  transport: z.object({ fromKorea: z.string(), local: z.string().optional() }).catch({ fromKorea: '' }),
  bestMonths: z.object({ text: z.string(), months: months.catch([]) }).catch({ text: '', months: [] }),
  sources: z
    .array(z.object({ title: text, url: z.url({ protocol: /^https$/ }), kind: z.enum(PROFILE_SOURCE_KINDS) }).catch(undefined as never))
    .transform((rows) => rows.filter(Boolean))
    .catch([]),
  checkedAt: z.string().catch(''),
});

export type CityProfile = z.infer<typeof profileSchema>;

export function parseProfiles(input: unknown): Map<string, CityProfile> {
  const out = new Map<string, CityProfile>();
  if (!Array.isArray(input)) return out;
  for (const row of input) {
    const parsed = profileSchema.safeParse(row);
    if (parsed.success && !out.has(parsed.data.city)) out.set(parsed.data.city, parsed.data);
  }
  return out;
}

let profiles: Promise<Map<string, CityProfile>> | null = null;

/** 소개 자료는 커서 대화상자를 열 때만 따로 받아요(탐색 화면 첫 로딩을 가볍게). */
export function loadProfiles(): Promise<Map<string, CityProfile>> {
  profiles ??= import('./cityProfiles.json').then((mod) => parseProfiles(mod.default)).catch(() => {
    profiles = null;
    return new Map<string, CityProfile>();
  });
  return profiles;
}
