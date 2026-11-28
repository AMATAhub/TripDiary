import { describe, expect, it } from 'vitest';
import { categoryTotals, expenseDays, expensePace, formatMoney, localCurrency, missingRates, settlements, timeSlotOf, toKrw, travelers } from '@/domain/expenses';
import { expenseSchema, tripSchema, type Expense } from '@/domain/types';

const STAMP = '2026-11-27T00:00:00.000Z';
let n = 0;
const expense = (patch: Partial<Expense> & Pick<Expense, 'amount' | 'currency'>): Expense =>
  expenseSchema.parse({ id: `ex${++n}`, category: '식사', date: '2026-12-14', payer: '나', split: [], createdAt: STAMP, updatedAt: STAMP, ...patch });
const trip = (expenses: Expense[], rates?: Record<string, number>) =>
  tripSchema.parse({
    id: 'tr1',
    name: '보홀',
    destinations: [{ city: '보홀', country: '필리핀' }],
    startDate: '2026-12-14',
    endDate: '2026-12-17',
    timezone: 'Asia/Manila',
    companions: [{ name: '민지' }, { name: '준호' }],
    expenses,
    expenseRates: rates,
    createdAt: STAMP,
    updatedAt: STAMP,
  });

describe('경비 기본', () => {
  it('현지 통화 짐작 · 금액 표시 · 원화 환산', () => {
    expect(localCurrency({ destinations: [{ city: '보홀', country: '필리핀' }] } as never)).toBe('PHP');
    expect(formatMoney(12000, 'KRW')).toBe('12,000원');
    expect(formatMoney(1500.5, 'PHP')).toBe('1,500.5 PHP');
    expect(toKrw(100, 'PHP', { PHP: 24 })).toBe(2400);
    expect(toKrw(100, 'JPY', {})).toBeNull();
  });
  it('여행 인원은 나 + 동행', () => {
    expect(travelers(trip([]))).toEqual(['나', '민지', '준호']);
  });
  it('시간대: 새벽·오전·오후·저녁·없음', () => {
    expect(['03:00', '09:30', '12:00', '23:59', undefined].map(timeSlotOf)).toEqual(['dawn', 'morning', 'afternoon', 'evening', 'none']);
  });
});

describe('여행 중 경비 관리 (expensePace)', () => {
  const list = () => [
    expense({ amount: 300_000, currency: 'KRW', category: '여행 준비', date: '2026-12-01' }),
    expense({ amount: 40_000, currency: 'KRW', date: '2026-12-14' }),
    expense({ amount: 1000, currency: 'PHP', date: '2026-12-15' }),
    expense({ amount: 500, currency: 'JPY', date: '2026-12-15' }),
  ];
  it('쓴 돈·오늘 쓴 돈·현지 하루 평균 (여행 준비와 환율 없는 돈은 평균에서 빠져요)', () => {
    const pace = expensePace(trip(list(), { PHP: 24 }), '2026-12-15');
    expect(pace).toMatchObject({ totalKrw: 364_000, todayKrw: 24_000, daysSoFar: 2, daysLeft: 3, dailyAvgKrw: 32_000 });
    expect(pace.budgetLeftKrw).toBeUndefined();
  });
  it('예산이 있으면 남은 예산과, 오늘을 포함한 남은 날에 하루 쓸 수 있는 돈', () => {
    const pace = expensePace({ ...trip(list(), { PHP: 24 }), budget: 500_000 }, '2026-12-15');
    expect(pace.budgetLeftKrw).toBe(136_000);
    // 오늘 쓴 24,000원을 되돌려 놓고 남은 3일로 나눠요: (136,000 + 24,000) / 3
    expect(Math.round(pace.perDayLeftKrw ?? 0)).toBe(53_333);
  });
  it('여행이 끝나면 남은 날은 0, 지난 날은 여행 일수로 맞춰요', () => {
    const pace = expensePace({ ...trip(list(), { PHP: 24 }), budget: 500_000 }, '2026-12-20');
    expect(pace).toMatchObject({ daysSoFar: 4, daysLeft: 0, todayKrw: 0 });
    expect(pace.perDayLeftKrw).toBeUndefined();
  });
});

describe('분류 비율과 날짜별 정리', () => {
  it('환율 없는 통화는 원화 합계에서 빼고 알려요', () => {
    const t = trip([expense({ amount: 30000, currency: 'KRW', category: '교통' }), expense({ amount: 1000, currency: 'PHP' }), expense({ amount: 500, currency: 'JPY' })], { PHP: 24 });
    const { rows, totalKrw, skipped } = categoryTotals(t);
    expect(totalKrw).toBe(54000);
    expect(rows.map((row) => row.category)).toEqual(['교통', '식사']);
    expect(rows[0]?.ratio).toBeCloseTo(30000 / 54000);
    expect(skipped).toBe(1);
    expect(missingRates(t)).toEqual(['JPY']);
  });
  it('날짜순 · 하루 안 시각순 · 시간대 소계', () => {
    const t = trip([expense({ amount: 3, currency: 'KRW', date: '2026-12-15', time: '19:00' }), expense({ amount: 1, currency: 'KRW', time: '08:00' }), expense({ amount: 2, currency: 'KRW', date: '2026-12-15', time: '10:00' })]);
    const days = expenseDays(t);
    expect(days.map((day) => day.date)).toEqual(['2026-12-14', '2026-12-15']);
    expect(days[1]?.items.map((item) => item.time)).toEqual(['10:00', '19:00']);
    expect(days[1]?.slots).toEqual({ morning: 2, evening: 3 });
  });
});

describe('정산', () => {
  it('셋이 나눈 비용을 최소 송금으로', () => {
    // 나 90,000 (셋이) · 민지 30,000 (셋이) → 1인 40,000. 나 +50,000, 민지 −10,000, 준호 −40,000
    const t = trip([expense({ amount: 90000, currency: 'KRW' }), expense({ amount: 30000, currency: 'KRW', payer: '민지' })]);
    const [krw] = settlements(t);
    expect(krw?.transfers).toEqual([
      { from: '준호', to: '나', amount: 40000 },
      { from: '민지', to: '나', amount: 10000 },
    ]);
  });
  it('일부만 나눈 경비 · 환율 없는 통화는 따로 정산', () => {
    const t = trip([expense({ amount: 20000, currency: 'KRW', split: ['나', '민지'] }), expense({ amount: 300, currency: 'JPY', payer: '준호', split: ['준호', '민지'] })]);
    const result = settlements(t);
    expect(result.map((row) => row.currency)).toEqual(['KRW', 'JPY']);
    expect(result[0]?.transfers).toEqual([{ from: '민지', to: '나', amount: 10000 }]);
    expect(result[1]?.transfers).toEqual([{ from: '민지', to: '준호', amount: 150 }]);
  });
});
