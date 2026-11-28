import { describe, expect, it } from 'vitest';
import { sampleOngoingTrip, samplePastTrip } from '@/data/seed';
import { dayAgenda, flightLegs } from '@/domain/dayPlan';
import { expensePace } from '@/domain/expenses';
import { tripSchema } from '@/domain/types';

const TODAY = '2026-11-27';

describe('단계별 체험 샘플 (디버그 패널 "여행 중·다녀온 샘플")', () => {
  it('여행 중 샘플: 어제 밤 비행(21:05 → 오늘 00:55)으로 떠나 오늘이 2일 차, 오늘 일정·경비가 있어요', () => {
    const trip = sampleOngoingTrip(TODAY);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.isSample).toBe(true);
    expect([trip.startDate, trip.endDate]).toEqual(['2026-11-26', '2026-11-29']);
    const { out, back } = flightLegs(trip.places, trip);
    expect(out?.name).toBe('✈ VJ879 인천 (ICN) → 다낭 (DAD)');
    expect(back?.name).toBe('✈ VJ878 다낭 (DAD) → 인천 (ICN)');
    // 출발일은 "출발 전"뿐, 오늘은 도착 뒤 쉬는 시간 다음에 일정이 이어져요
    const firstDay = dayAgenda(trip, trip.startDate, trip.schedule.filter((item) => item.date === trip.startDate));
    expect(firstDay.map((entry) => (entry.kind === 'gap' ? entry.label : 'item'))).toEqual(['출발 전', 'item']);
    expect(trip.schedule.filter((item) => item.date === TODAY && !item.placeId.includes('-f')).length).toBe(4);
    const pace = expensePace(trip, TODAY);
    expect(pace.todayKrw).toBeGreaterThan(0);
    expect(pace.perDayLeftKrw).toBeGreaterThan(0);
  });

  it('다녀온 후 샘플: 3주 전 4일, 방문 기록·감상·환율 있는 경비', () => {
    const trip = samplePastTrip(TODAY);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.endDate < TODAY).toBe(true);
    expect(trip.visits.length).toBe(6);
    expect(trip.notes.length).toBe(2);
    expect(expensePace(trip, TODAY).totalKrw).toBe(1_140_000 + 510_000 + (2100 + 900 + 1050 + 360 + 1500 + 1800) * 43);
  });
});
