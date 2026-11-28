/**
 * PRD §3 아이덴티티(ID-1 ~ ID-3) 수용 기준의 도메인 수준 검증.
 * 테스트 이름은 기준 ID(AC-IDx-y)로 시작해요. 아직 구현되지 않은 기준은 `it.fails`로 두고 이유를 주석에 적었어요.
 * (it.fails: 단정은 기준 그대로 두고, 지금은 실패하는 게 맞아요. 구현되면 "통과해 버려서" 실패하니 그때 it.fails를 지워요.)
 */
import { describe, expect, it } from 'vitest';
import { diffDays, eachDate } from '@/domain/date';
import { DEFAULT_MATCH_THRESHOLDS, matchPhoto } from '@/domain/photoMatch';
import { type AutoScheduleResult, autoSchedule, displayTravel } from '@/domain/schedule';
import * as tripModule from '@/domain/trip';
import { countryStatuses, realTrips, selectHome } from '@/domain/trip';
import type { PhotoMeta, Place, ScheduleItem, Trip } from '@/domain/types';
import { ROW_STATUS_LABEL, buildDayTimeline, summarizeDay, timelineRowStatus } from '@/features/diary/model';
import { KYOTO, PARIS, TOKYO, makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

// ───────────────────────── ID-1. 계획과 기록이 한 타임라인 ─────────────────────────

/** 일정 4개(2개에는 사진 연결) + 계획 밖 방문 1개인 하루 (AC-ID1-1 시나리오) */
function dayWithRecords() {
  const places = [1, 2, 3, 4].map((i) => makePlace(`p${i}`, { name: `장소${i}`, lat: 35.68 + i * 0.001, lng: 139.76 }));
  const schedule = [
    makeItem('s1', 'p1', '2026-11-20', '09:00', '10:00'),
    makeItem('s2', 'p2', '2026-11-20', '11:00', '12:00'),
    makeItem('s3', 'p3', '2026-11-20', '13:00', '14:00'),
    makeItem('s4', 'p4', '2026-11-20', '15:00', '16:00'),
  ];
  const visits = [{ id: 'v1', date: '2026-11-20', title: '편의점', time: '17:00', memo: '', updatedAt: '2026-01-01T00:00:00.000Z' }];
  const trip = makeTrip({ places, schedule, visits });
  const photos = [
    makePhoto('ph1', trip.id, { date: '2026-11-20', placeId: 'p1', linkSource: 'user' }),
    makePhoto('ph2', trip.id, { date: '2026-11-20', placeId: 'p3', linkSource: 'user' }),
  ];
  return { trip, photos };
}

describe('ID-1 한 타임라인', () => {
  it('AC-ID1-1: 그날 계획·방문·사진이 시각순 목록 하나에 있고, 항목 5개가 규칙대로 갈려요 (도메인)', () => {
    const { trip, photos } = dayWithRecords();
    const { rows } = buildDayTimeline(trip, '2026-11-20', photos);
    expect(rows.map((row) => row.time)).toEqual(['09:00', '11:00', '13:00', '15:00', '17:00']);
    // 화면의 줄 칩은 timelineRowStatus 하나로 정해져요 (계획 → "계획", 다녀옴 → "다녀옴", 계획 밖 → "계획 밖")
    expect(rows.map(timelineRowStatus)).toEqual(['visited', 'planned', 'visited', 'planned', 'off-plan']);
    expect(rows.map((row) => ROW_STATUS_LABEL[timelineRowStatus(row)])).toEqual(['다녀옴', '계획', '다녀옴', '계획', '계획 밖']);
  });

  it('AC-ID1-2: 사진을 계획 항목에 연결하면 그 항목이 "다녀옴"이 되고 예정 시작·끝은 그대로예요 (도메인)', () => {
    const { trip } = dayWithRecords();
    const before = JSON.parse(JSON.stringify(trip.schedule)) as ScheduleItem[];
    expect(summarizeDay(trip, '2026-11-20', []).plannedVisited).toBe(0);
    // 앱의 연결 동작(useDiaryActions.relinkPhoto)은 사진 메타의 placeId만 바꿔요. linkPhoto() 같은 별도 함수는 없어요.
    const linked: PhotoMeta = makePhoto('ph1', trip.id, { date: '2026-11-20', placeId: 'p2', linkSource: 'user' });
    const after = summarizeDay(trip, '2026-11-20', [linked]);
    expect(after.plannedVisited).toBe(1);
    const beforeRow = buildDayTimeline(trip, '2026-11-20', []).rows.find((entry) => entry.plan?.id === 's2');
    expect(beforeRow && timelineRowStatus(beforeRow)).toBe('planned');
    const row = buildDayTimeline(trip, '2026-11-20', [linked]).rows.find((entry) => entry.plan?.id === 's2');
    expect(row?.photos).toHaveLength(1);
    expect(row && timelineRowStatus(row)).toBe('visited');
    expect(trip.schedule).toEqual(before);
    expect(row?.plan?.start).toBe('11:00');
    expect(row?.plan?.end).toBe('12:00');
  });

  // PRD가 이름 붙인 단위 함수 planVsActual(trip, photos) (src/domain/trip.ts). 자세한 경우는 tests/unit/domain/planVsActual.test.ts.
  it('AC-ID1-3: planVsActual(trip) = 계획 N곳 · 다녀옴 M곳 (M = 방문 또는 사진이 연결된 서로 다른 계획 장소 수)', () => {
    const { trip, photos } = dayWithRecords();
    const fn = (tripModule as unknown as Record<string, unknown>)['planVsActual'];
    expect(typeof fn).toBe('function');
    const result = (fn as (t: Trip, p: readonly PhotoMeta[]) => unknown)(trip, photos);
    expect(result).toEqual({ planned: 4, visited: 2, offPlan: 1 });
    expect(tripModule.planVsActualLabel(result as tripModule.PlanVsActual)).toBe('계획 4곳 · 다녀옴 2곳');
  });

  it('AC-ID1-3 (현재 구현의 하루 합계 기준): 계획 4곳 중 사진이 붙은 2곳이 다녀옴, 계획 밖 1곳은 따로 세요', () => {
    const { trip, photos } = dayWithRecords();
    const summary = summarizeDay(trip, '2026-11-20', photos);
    expect({ planned: summary.planned, plannedVisited: summary.plannedVisited, extraVisited: summary.extraVisited }).toEqual({ planned: 4, plannedVisited: 2, extraVisited: 1 });
  });

  it('AC-ID1-3: 같은 장소에 방문과 사진이 둘 다 있어도 다녀온 곳은 한 곳으로 세요', () => {
    const { trip } = dayWithRecords();
    const withVisit: Trip = { ...trip, visits: [...trip.visits, { id: 'v2', date: '2026-11-20', title: '장소1', placeId: 'p1', time: '09:10', memo: '', updatedAt: trip.updatedAt }] };
    const photos = [makePhoto('ph1', trip.id, { date: '2026-11-20', placeId: 'p1', linkSource: 'user' })];
    expect(summarizeDay(withVisit, '2026-11-20', photos).plannedVisited).toBe(1);
  });

  it('AC-ID1-5: countryStatuses — 다녀온 나라는 visited, 계획만 있는 나라는 planned, 둘 다면 visited', () => {
    const now = new Date('2026-11-15T03:00:00Z');
    const past = makeTrip({ id: 'a', destinations: [TOKYO], startDate: '2026-05-01', endDate: '2026-05-04' });
    const planned = makeTrip({ id: 'b', destinations: [PARIS], startDate: '2026-12-01', endDate: '2026-12-04', timezone: 'Europe/Paris' });
    const both = makeTrip({ id: 'c', destinations: [KYOTO], startDate: '2027-03-01', endDate: '2027-03-03' });
    const byCode = Object.fromEntries(countryStatuses([past, planned, both], now).map((country) => [country.code, country.status]));
    expect(byCode['392']).toBe('visited'); // 일본: 지난 여행 + 예정 여행
    expect(byCode['250']).toBe('planned'); // 프랑스: 예정만
    expect(Object.keys(byCode)).toHaveLength(2);
  });
});

// ───────────────────────── ID-3. 모르는 건 모른다고 말하는 일정 ─────────────────────────

describe('ID-3 정직한 일정', () => {
  it('AC-ID3-1: 사용자가 입력한 이동은 source "user", 앱이 계산한 이동은 "estimated"로 구분돼요', () => {
    const places = [makePlace('a', { lat: 35.68, lng: 139.76 }), makePlace('b', { lat: 35.7, lng: 139.8 })];
    const schedule = [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'b', '2026-11-20', '11:00', '12:00', { travelMinutes: 33, travelSource: 'user' })];
    const trip = makeTrip({ places, schedule });
    const second = trip.schedule.find((item) => item.id === 's2');
    expect(second && displayTravel(trip, second)).toEqual({ minutes: 33, source: 'user' });
    const auto = makeTrip({ places, schedule: [schedule[0] as ScheduleItem, makeItem('s2', 'b', '2026-11-20', '11:00', '12:00')] });
    const autoSecond = auto.schedule.find((item) => item.id === 's2');
    expect(autoSecond && displayTravel(auto, autoSecond)?.source).toBe('estimated');
  });

  // R-SC4: 경로를 추정할 수 없으면(좌표 없음 등) 시간을 만들지 않고 "이동시간 확인 필요".
  it('AC-ID3-1: 경로를 추정할 수 없으면(좌표 없음) 이동 시간을 만들어 내지 않아요', () => {
    const places = [makePlace('a'), makePlace('b')];
    const trip = makeTrip({ places, schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'b', '2026-11-20', '11:00', '12:00')] });
    const second = trip.schedule.find((item) => item.id === 's2');
    const shown = second ? (displayTravel(trip, second) as { minutes?: number | null } | null) : undefined;
    expect(shown === null || shown?.minutes === null || shown?.minutes === undefined, `표시될 이동 시간: ${JSON.stringify(shown)}`).toBe(true);
  });

  it('AC-ID3-1: 도보 15km를 넘는 먼 거리도 시간을 만들어 내지 않아요 (도쿄 ↔ 오사카)', () => {
    const places = [makePlace('a', { lat: 35.68, lng: 139.76 }), makePlace('b', { lat: 34.69, lng: 135.5 })];
    const trip = makeTrip({ places, schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'b', '2026-11-20', '15:00', '16:00')] });
    const second = trip.schedule.find((item) => item.id === 's2');
    const shown = second ? (displayTravel(trip, second) as { minutes?: number | null } | null) : undefined;
    expect(shown === null || shown?.minutes === null || shown?.minutes === undefined, `표시될 이동 시간: ${JSON.stringify(shown)}`).toBe(true);
  });

  it('AC-ID3-3: realTrips는 샘플 여행을 빼요', () => {
    const sample = makeTrip({ id: 'sample', isSample: true });
    const real = makeTrip({ id: 'real' });
    expect(realTrips([sample, real]).map((trip) => trip.id)).toEqual(['real']);
  });

  it('AC-ID3-3: 샘플 여행은 나라 지도 계산(countryStatuses)에서 빠져요', () => {
    const sample = makeTrip({ id: 'sample', isSample: true, destinations: [KYOTO], startDate: '2026-05-01', endDate: '2026-05-03' });
    expect(countryStatuses([sample], new Date('2026-11-15T00:00:00Z'))).toEqual([]);
  });

  // PRD: 실제 여행이 하나라도 있으면 샘플은 "다음 여행·여행 중·지난 여행"에서 빠져요.
  // 샘플만 있는 첫 실행(R-SA1)에서는 빈 여행장 대신 샘플을 "샘플 여행" 칩과 함께 보여 줘요 (PRD AC-ID3-3 문구를 이렇게 고쳤어요).
  it('AC-ID3-3: 실제 여행이 있으면 샘플 여행은 "다음 여행"이 되지 않아요 (selectHome)', () => {
    const now = new Date('2026-11-15T00:00:00Z');
    const sample = makeTrip({ id: 'sample', isSample: true, startDate: '2026-11-20', endDate: '2026-11-22' });
    const pastSample = makeTrip({ id: 'past-sample', isSample: true, startDate: '2026-10-01', endDate: '2026-10-03' });
    const ongoingSample = makeTrip({ id: 'ongoing-sample', isSample: true, startDate: '2026-11-14', endDate: '2026-11-16' });
    const real = makeTrip({ id: 'real', startDate: '2026-12-20', endDate: '2026-12-22' });
    const home = selectHome([sample, pastSample, ongoingSample, real], now);
    expect(home.next?.id).toBe('real');
    expect(home.ongoing).toBeNull();
    expect(home.past).toEqual([]);
    expect(home.upcoming.map((trip) => trip.id)).toEqual(['real']);
  });

  it('AC-ID3-3: 샘플만 있으면(첫 실행) 샘플을 그대로 보여 줘요 — 화면은 "샘플 여행" 칩을 달아요', () => {
    const now = new Date('2026-11-15T00:00:00Z');
    const sample = makeTrip({ id: 'sample', isSample: true, startDate: '2026-11-20', endDate: '2026-11-22' });
    expect(selectHome([sample], now).next?.id).toBe('sample');
    // 보관한 실제 여행만 있으면 실제 여행이 없는 것과 같아요
    const archived = makeTrip({ id: 'archived', archived: true, startDate: '2026-12-01', endDate: '2026-12-02' });
    expect(selectHome([sample, archived], now).next?.id).toBe('sample');
  });

  it('AC-ID3-5: 확인 전에는 아무 항목도 바뀌지 않아요 — matchPhoto는 여행을 건드리지 않아요 (깊은 동결)', () => {
    const { trip } = dayWithRecords();
    const frozen = structuredClone(trip);
    const deepFreeze = <T,>(value: T): T => {
      if (value && typeof value === 'object') {
        Object.values(value as object).forEach(deepFreeze);
        Object.freeze(value);
      }
      return value;
    };
    deepFreeze(frozen);
    expect(() => matchPhoto({ takenAt: '2026-11-20T09:20:00', offset: '+09:00', lat: 35.681, lng: 139.76 }, frozen, DEFAULT_MATCH_THRESHOLDS)).not.toThrow();
    expect(frozen).toEqual(trip);
  });
});

// ───────────────────────── AC-ID3-5 matchPhoto 결과 상태 표 ─────────────────────────

describe('AC-ID3-5 사진 연결 상태 표 (§10-6: 자동은 UTC 확정 + GPS + 단일 후보만)', () => {
  const places = [
    makePlace('near', { name: '가까운 곳', lat: 35.7148, lng: 139.7967 }),
    makePlace('twin', { name: '이웃 곳', lat: 35.7149, lng: 139.7968 }),
    makePlace('far', { name: '먼 곳', lat: 35.6585, lng: 139.7022 }),
  ];
  const schedule = [makeItem('s-near', 'near', '2026-11-20', '09:00', '10:00'), makeItem('s-far', 'far', '2026-11-20', '15:00', '16:00')];
  const trip = makeTrip({ places: [places[0] as Place, places[2] as Place], schedule });
  const twinTrip = makeTrip({ places, schedule: [...schedule, makeItem('s-twin', 'twin', '2026-11-20', '09:30', '10:30')] });
  const GPS_NEAR = { lat: 35.7148, lng: 139.7967 };

  it('UTC 확정(오프셋) + GPS + 단일 후보 → 자동(matched)', () => {
    const result = matchPhoto({ takenAt: '2026-11-20T09:20:00', offset: '+09:00', ...GPS_NEAR }, trip);
    expect(result.status).toBe('matched');
  });

  it('후보가 여럿(GPS 150m 안에 장소 둘, 시각도 둘 다 90분 안) → ambiguous, 자동으로 고르지 않아요', () => {
    const result = matchPhoto({ takenAt: '2026-11-20T09:40:00', offset: '+09:00', ...GPS_NEAR }, twinTrip);
    expect(result.status).toBe('ambiguous');
  });

  it('촬영 시각이 없으면 → no-time (파일 수정일로 추측하지 않아요)', () => {
    expect(matchPhoto({ ...GPS_NEAR }, trip).status).toBe('no-time');
  });

  it('여행 기간 밖 → outside-trip', () => {
    expect(matchPhoto({ takenAt: '2026-12-25T09:20:00', offset: '+09:00', ...GPS_NEAR }, trip).status).toBe('outside-trip');
  });

  it('GPS도 일정 시각도 안 맞으면 → day-only (날짜에만 담아요)', () => {
    expect(matchPhoto({ takenAt: '2026-11-20T21:30:00', offset: '+09:00', lat: 35.0, lng: 135.0 }, trip).status).toBe('day-only');
  });

  it('오프셋이 달라도 UTC로 확정해 여행 시간대로 바꿔요 (E15: 18:00 +09:00 → 파리 10:00)', () => {
    const paris = makeTrip({ timezone: 'Europe/Paris', startDate: '2026-12-01', endDate: '2026-12-03', destinations: [PARIS] });
    const result = matchPhoto({ takenAt: '2026-12-02T18:00:00', offset: '+09:00' }, paris);
    expect(result.status === 'day-only' || result.status === 'matched' || result.status === 'ambiguous').toBe(true);
    if (result.status !== 'no-time' && result.status !== 'outside-trip') expect(result.moment).toMatchObject({ date: '2026-12-02', time: '10:00', assumedLocal: false });
  });

  // §10-6 "자동은 confidence high(UTC 확정 + GPS + 단일 후보)만". 오프셋이 없으면 제안(suggested)으로 확인을 받아요.
  it('오프셋이 없으면(UTC 미확정) GPS가 맞아도 자동 연결하지 않고 확인을 받아요', () => {
    const result = matchPhoto({ takenAt: '2026-11-20T09:20:00', ...GPS_NEAR }, trip);
    expect(result.status).not.toBe('matched');
  });

  // 같은 규칙: 시각만 맞고 GPS가 없으면 자동 연결하지 않고 제안(suggested)해요.
  it('GPS가 없으면 시각이 맞아도 자동 연결하지 않고 확인을 받아요', () => {
    const result = matchPhoto({ takenAt: '2026-11-20T09:20:00', offset: '+09:00' }, trip);
    expect(result.status).not.toBe('matched');
  });
});

// ───────────────────────── AC-ID3-4 속성 기반 검사 ─────────────────────────

/** 작은 결정적 난수 (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T,>(list: readonly T[]): T => list[int(0, list.length - 1)] as T;
  return { next, int, pick, chance: (p: number) => next() < p };
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function randomTrip(seed: number): Trip {
  const r = rng(seed);
  const dayCount = r.int(1, 6);
  const startDate = '2026-11-20';
  const dates = eachDate(startDate, `2026-11-${20 + dayCount - 1}`);
  const dayStart = r.int(7, 10) * 60;
  const dayEnd = r.int(18, 23) * 60;
  const places: Place[] = Array.from({ length: r.int(3, 14) }, (_, i) => {
    const hasCoords = r.chance(0.85);
    const hasHours = r.chance(0.4);
    const open = r.int(8, 11) * 60;
    return makePlace(`p${i}`, {
      name: `장소 ${i}`,
      ...(hasCoords ? { lat: 35.6 + r.next() * 0.2, lng: 139.6 + r.next() * 0.3 } : {}),
      stayMinutes: r.int(3, 24) * 10,
      priority: r.pick([1, 2, 3] as const),
      category: r.pick(['문화', '맛집', '카페', '산책', '쇼핑'] as const),
      hoursVerified: r.chance(0.5),
      ...(hasHours ? { openTime: hhmm(open), closeTime: hhmm(open + r.int(4, 11) * 60) } : {}),
      ...(r.chance(0.12) ? { reservedDate: r.pick(dates), reservedTime: hhmm(r.int(9, 18) * 60) } : {}),
    });
  });
  const schedule: ScheduleItem[] = [];
  places.forEach((place, i) => {
    if (!r.chance(0.6)) return;
    const start = r.int(6, 22) * 60 + r.pick([0, 15, 30, 45]);
    const end = Math.min(23 * 60 + 59, start + place.stayMinutes);
    const locked = r.chance(0.3);
    const userSet = r.chance(0.3);
    schedule.push(
      makeItem(`s${i}`, place.id, r.pick(dates), hhmm(start), hhmm(end), {
        fixed: locked,
        ...(userSet ? { timeSource: 'user' as const } : r.chance(0.5) ? { timeSource: 'auto' as const } : {}),
        travelMinutes: r.chance(0.2) ? r.int(5, 60) : 0,
        travelSource: r.chance(0.2) ? 'user' : 'estimated',
      }),
    );
  });
  return makeTrip({
    id: `rand-${seed}`,
    startDate,
    endDate: dates[dates.length - 1] as string,
    dayStart: hhmm(dayStart),
    dayEnd: hhmm(dayEnd),
    places,
    schedule,
  });
}

const isLocked = (item: ScheduleItem) => item.fixed || item.timeSource === 'user';

function lockedViolations(before: Trip, result: AutoScheduleResult): string[] {
  const problems: string[] = [];
  for (const item of before.schedule.filter(isLocked)) {
    const after = result.schedule.find((entry) => entry.id === item.id);
    if (!after) problems.push(`${item.id}: 결과에서 사라짐 (${item.date} ${item.start}-${item.end})`);
    else if (after.date !== item.date || after.start !== item.start || after.end !== item.end) {
      problems.push(`${item.id}: ${item.date} ${item.start}-${item.end} → ${after.date} ${after.start}-${after.end}`);
    }
  }
  return problems;
}

describe('AC-ID3-4 재추천은 고정·직접 정한 시각을 바꾸지 않아요 (임의 여행 200개)', () => {
  const SEEDS = Array.from({ length: 200 }, (_, i) => 1000 + i * 7919);

  it('200개 여행 × 재추천 → fixed=true 또는 timeSource="user" 일정의 날짜·시작·끝이 그대로예요', () => {
    const failures: string[] = [];
    let locked = 0;
    for (const seed of SEEDS) {
      const trip = randomTrip(seed);
      locked += trip.schedule.filter(isLocked).length;
      const result = autoSchedule(trip, undefined, { makeId: (() => { let n = 0; return () => `new-${seed}-${n++}`; })() });
      failures.push(...lockedViolations(trip, result).map((line) => `seed ${seed}: ${line}`));
    }
    expect(locked, '잠긴 일정이 충분히 만들어져야 의미가 있어요').toBeGreaterThan(150);
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('200개 여행 × (재추천 → 적용 → 다시 재추천) 두 번 해도 잠긴 일정은 처음 그대로예요', () => {
    const failures: string[] = [];
    for (const seed of SEEDS) {
      const trip = randomTrip(seed);
      let id = 0;
      const makeId = () => `n-${seed}-${id++}`;
      const first = autoSchedule(trip, undefined, { makeId });
      const applied: Trip = { ...trip, schedule: first.schedule };
      const second = autoSchedule(applied, undefined, { makeId });
      failures.push(...lockedViolations(trip, second).map((line) => `seed ${seed}: ${line}`));
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('여행 중(오늘이 기간 안)에 재추천해도 잠긴 일정은 그대로예요', () => {
    const failures: string[] = [];
    for (const seed of SEEDS) {
      const trip = randomTrip(seed);
      const days = diffDays(trip.startDate, trip.endDate) + 1;
      const middle = new Date(Date.UTC(2026, 10, 20 + Math.floor(days / 2), 3, 0)); // 도쿄 정오
      const result = autoSchedule(trip, middle, { makeId: (() => { let n = 0; return () => `m-${seed}-${n++}`; })() });
      failures.push(...lockedViolations(trip, result).map((line) => `seed ${seed}: ${line}`));
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('예약 날짜·시각이 있는 장소는 그 시각에 고정 일정으로 들어가요 (R-SC1)', () => {
    const reserved = makePlace('r', { reservedDate: '2026-11-21', reservedTime: '14:00', stayMinutes: 60 });
    const trip = makeTrip({ places: [reserved, makePlace('x')], schedule: [] });
    const item = autoSchedule(trip, undefined, { makeId: () => 'new' }).schedule.find((entry) => entry.placeId === 'r');
    expect(item).toMatchObject({ date: '2026-11-21', start: '14:00', fixed: true });
  });
});
