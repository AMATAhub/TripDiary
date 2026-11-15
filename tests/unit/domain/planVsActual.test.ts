/**
 * PRD AC-ID1-3 / R-ST5: 계획 대비 다녀옴. 날짜·시각을 쓰지 않는 순수 계산이라 두 시간대(npm test)에서 같아야 해요.
 */
import { describe, expect, it } from 'vitest';
import { planVsActual, planVsActualLabel, visitedScheduleItems } from '@/domain/trip';
import type { Visit } from '@/domain/types';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-01-01T00:00:00.000Z';
const visit = (id: string, over: Partial<Visit> = {}): Visit => ({ id, date: '2026-11-20', title: id, memo: '', updatedAt: STAMP, ...over });

function base() {
  const places = [1, 2, 3, 4, 5].map((i) => makePlace(`p${i}`));
  const schedule = [
    makeItem('s1', 'p1', '2026-11-20', '09:00', '10:00'),
    makeItem('s2', 'p2', '2026-11-20', '11:00', '12:00'),
    makeItem('s3', 'p3', '2026-11-21', '09:00', '10:00'),
    makeItem('s4', 'p4', '2026-11-21', '11:00', '12:00'),
    makeItem('s4b', 'p4', '2026-11-22', '11:00', '12:00'), // 같은 장소 두 번 → 계획은 한 곳
  ];
  return makeTrip({ places, schedule });
}

describe('planVsActual', () => {
  it('계획 장소 수와, 방문·사진이 연결된 서로 다른 계획 장소 수를 세요', () => {
    const trip = { ...base(), visits: [visit('v1', { placeId: 'p1' }), visit('v2', { title: '편의점', time: '17:00' })] };
    const photos = [makePhoto('a', trip.id, { placeId: 'p1' }), makePhoto('b', trip.id, { placeId: 'p3' })];
    expect(planVsActual(trip, photos)).toEqual({ planned: 4, visited: 2, offPlan: 1 });
    expect(planVsActualLabel(planVsActual(trip, photos))).toBe('계획 4곳 · 다녀옴 2곳');
  });

  it('"다녀왔어요"(scheduleItemId만 있는 방문)도 그 계획 장소로 세요', () => {
    const trip = { ...base(), visits: [visit('v1', { scheduleItemId: 's2' })] };
    expect(planVsActual(trip, [])).toMatchObject({ visited: 1, offPlan: 0 });
  });

  it('방문 기록에 붙은 사진은 방문으로 한 번만 세고, 다른 여행의 사진은 빼요', () => {
    const trip = { ...base(), visits: [visit('v1', { placeId: 'p2' })] };
    const photos = [makePhoto('a', trip.id, { placeId: 'p2', visitId: 'v1' }), makePhoto('b', 'other-trip', { placeId: 'p1' })];
    expect(planVsActual(trip, photos)).toEqual({ planned: 4, visited: 1, offPlan: 0 });
  });

  it('계획에 없는 담은 장소의 사진은 계획 밖, 날짜에만 담긴 사진은 세지 않아요', () => {
    const trip = base();
    const photos = [makePhoto('a', trip.id, { placeId: 'p5' }), makePhoto('b', trip.id, { date: '2026-11-20' }), makePhoto('c', trip.id, { placeId: 'gone' })];
    expect(planVsActual(trip, photos)).toEqual({ planned: 4, visited: 0, offPlan: 1 });
  });

  it('지워진 장소를 가리키는 일정은 계획으로 세지 않아요', () => {
    const trip = { ...base(), schedule: [...base().schedule, makeItem('ghost', 'missing', '2026-11-20', '13:00', '14:00')] };
    expect(planVsActual(trip, []).planned).toBe(4);
  });

  it('문구: 계획 없으면 다녀온 곳만, 둘 다 없으면 null', () => {
    expect(planVsActualLabel({ planned: 0, visited: 0, offPlan: 0 })).toBeNull();
    expect(planVsActualLabel({ planned: 0, visited: 0, offPlan: 3 })).toBe('다녀옴 3곳');
    expect(planVsActualLabel({ planned: 3, visited: 0, offPlan: 2 })).toBe('계획 3곳 · 다녀옴 0곳');
  });
});

describe('visitedScheduleItems (홈 "오늘 일정" 칩, AC-ID1-4)', () => {
  it('그날 방문·사진이 붙은 일정만 다녀옴이에요 (다이어리와 같은 규칙)', () => {
    const trip = { ...base(), visits: [visit('v1', { date: '2026-11-21', scheduleItemId: 's4' })] };
    const photos = [makePhoto('a', trip.id, { date: '2026-11-21', placeId: 'p3' }), makePhoto('b', trip.id, { date: '2026-11-20', placeId: 'p4' })];
    expect([...visitedScheduleItems(trip, '2026-11-21', photos)].sort()).toEqual(['s3', 's4']);
    expect([...visitedScheduleItems(trip, '2026-11-20', photos)]).toEqual([]);
  });

  it('장소로만 연결된 사진은 그날 그 장소의 첫 일정에 붙어요', () => {
    const trip = { ...base(), schedule: [makeItem('x1', 'p1', '2026-11-20', '09:00', '10:00'), makeItem('x2', 'p1', '2026-11-20', '15:00', '16:00')] };
    expect([...visitedScheduleItems(trip, '2026-11-20', [makePhoto('a', trip.id, { date: '2026-11-20', placeId: 'p1' })])]).toEqual(['x1']);
  });
});
