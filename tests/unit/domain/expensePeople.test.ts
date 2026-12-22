import { describe, expect, it } from 'vitest';
import { carryPeople, expensePeople, expensesWith, parseAmount, settlements } from '@/domain/expenses';
import type { Expense, Trip } from '@/domain/types';
import { type TripForm, addCompanion, addToForm, renameCompanion, savedCompanion, takenNames } from '@/features/trip-editor/model';

const STAMP = '2026-12-01T00:00:00.000Z';
const LATER = '2026-12-22T00:00:00.000Z';
let n = 0;
const expense = (patch: Partial<Expense>): Expense => ({ id: `e${(n += 1)}`, title: '', amount: 1000, currency: 'KRW', category: '식사', date: '2026-12-14', payer: '나', split: [], createdAt: STAMP, updatedAt: STAMP, ...patch });
const trip = (companions: string[], expenses: Expense[]) => ({ destinations: [], companions: companions.map((name) => ({ name })), expenses }) as unknown as Trip;
const transfers = (t: Trip) => settlements(t).flatMap((group) => group.transfers);

// 분석 문서 웹 14번의 예: 민수가 9만 원, 내가 6만 원을 내고 셋이 나눠요
const base = () => [expense({ amount: 90_000, payer: '민수' }), expense({ amount: 60_000 })];
const before = ['나', '민수', '지영'];

describe('동행을 고쳐도 정산은 그대로 (carryPeople)', () => {
  it('처음: 지영이 민수에게 4만 원, 나에게 1만 원', () => {
    expect(transfers(trip(['민수', '지영'], base()))).toEqual([
      { from: '지영', to: '민수', amount: 40_000 },
      { from: '지영', to: '나', amount: 10_000 },
    ]);
  });
  it('지영을 빼도 지영 몫이 남아 있어요', () => {
    const list = carryPeople(base(), before, ['나', '민수'], [], LATER);
    expect(list.map((item) => item.split)).toEqual([before, before]);
    expect(list.every((item) => item.updatedAt === LATER)).toBe(true);
    expect(transfers(trip(['민수'], list))).toEqual(transfers(trip(['민수', '지영'], base())));
    expect(expensePeople(trip(['민수'], list))).toEqual(before);
  });
  it('민수를 김민수로 바꾸면 경비의 이름도 바뀌고, 옛 이름은 남지 않아요', () => {
    const source = [...base(), expense({ amount: 10_000, payer: '지영', split: ['민수', '지영'] })];
    const list = carryPeople(source, before, ['나', '김민수', '지영'], [{ from: '민수', to: '김민수' }], LATER);
    const after = trip(['김민수', '지영'], list);
    expect(expensePeople(after)).toEqual(['나', '김민수', '지영']);
    expect(list[1]).toBe(source[1]); // 바뀐 것이 없는 경비는 그대로
    expect(list[2]?.split).toEqual(['김민수', '지영']);
    expect(transfers(after)).toEqual(transfers(trip(['민수', '지영'], source)).map((t) => ({ ...t, from: t.from.replace('민수', '김민수'), to: t.to.replace('민수', '김민수') })));
  });
  it('두 사람 이름을 서로 바꿔도 섞이지 않고, 이름을 바꾸면서 다른 사람을 뺄 수도 있어요', () => {
    const swapped = carryPeople([expense({ payer: '민수', split: ['민수'] })], before, before, [{ from: '민수', to: '지영' }, { from: '지영', to: '민수' }], LATER);
    expect(swapped[0]).toMatchObject({ payer: '지영', split: ['지영'] });
    const both = carryPeople(base(), before, ['나', '김민수'], [{ from: '민수', to: '김민수' }], LATER);
    expect(both[0]).toMatchObject({ payer: '김민수', split: ['나', '김민수', '지영'] });
  });
  it('사람을 더하기만 하면 "모두"로 나눈 경비는 함께 나눠요', () => {
    const source = base();
    expect(carryPeople(source, before, [...before, '하나'], [], LATER)).toEqual(source);
  });
  it('이미 동행에서 빠진 사람의 이름이 적힌 경비도 그 사람 몫을 지켜요', () => {
    const old = trip(['민수'], [expense({ amount: 30_000, payer: '민수', split: ['나', '민수', '지영'] })]);
    expect(transfers(old)).toEqual([
      { from: '나', to: '민수', amount: 10_000 },
      { from: '지영', to: '민수', amount: 10_000 },
    ]);
  });
  it('이 사람이 들어 있는 경비 수', () => {
    const t = trip(['민수', '지영'], [expense({ split: ['나', '민수'] }), expense({ payer: '지영', split: ['나'] }), expense({})]);
    expect([expensesWith(t, '민수'), expensesWith(t, '지영'), expensesWith(t, '하나')]).toEqual([2, 2, 0]);
  });
});

describe('여행 수정에서 동행 이름', () => {
  const saved = trip(['민수', '지영'], base());
  const form = (companions: string[], renames?: TripForm['renames']) => ({ companions, renames }) as TripForm;
  it('뺀 사람의 이름은 다른 사람에게 줄 수 없어요(두 사람의 돈이 합쳐져요). 바꿔서 비게 된 이름은 쓸 수 있어요', () => {
    expect(takenNames(form(['민수']), saved, '민수')).toEqual(['나', '지영']);
    expect(takenNames(form(['민수']), trip(['민수'], [expense({ split: ['나', '민수', '지영'] })]), '민수')).toEqual(['나', '지영']);
    const renamed = form(['김민수', '지영'], [{ from: '민수', to: '김민수' }]);
    expect(takenNames(renamed, saved, '지영')).toEqual(['나', '김민수']);
    expect(takenNames(renamed, saved, '김민수')).toEqual(['나', '지영']);
  });
  it('바꾼 사람을 빼고 원래 이름을 다시 적으면 같은 사람이에요', () => {
    const first = { ...form(['민수', '지영']), ...renameCompanion(form(['민수', '지영']), '민수', '김민수') };
    expect(addToForm({ ...first, companions: ['지영'] }, '민수')).toEqual({ companions: ['지영', '민수'], renames: undefined });
    expect(addToForm(first, '민수')).toEqual({ companions: ['김민수', '지영', '민수'], renames: [{ from: '민수', to: '김민수' }] });
  });
  it('"나"는 동행으로 더하거나 이름을 바꿀 수 없어요', () => {
    expect(addCompanion(['민수'], '나')).toEqual(['민수']);
    expect(savedCompanion(form(['나', '민수']), trip(['나', '민수'], base()), '나')).toBeUndefined();
    const list = base();
    expect(carryPeople(list, before, before, [{ from: '나', to: '지수' }], LATER)).toEqual(list);
  });
});

describe('금액 읽기 (parseAmount)', () => {
  it.each([
    ['1250', 1250], ['1,250', 1250], ['12,500', 12_500], ['1,250,000', 1_250_000], ['12,50', 12.5], ['12,5', 12.5], ['12.50', 12.5], ['0,99', 0.99], ['0,125', 0.125],
    ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['1.250.000', 1_250_000], ['1.250.000,5', 1_250_000.5], ['12,', 12], ['12.', 12], ['.5', 0.5], ['1,2500', 12_500], ['1.250', 1.25],
  ])('유로에서 %s → %d', (text, value) => {
    expect(parseAmount(text, 'EUR')).toBe(value);
  });
  it.each([['50.000', 50_000], ['50,000', 50_000], ['1.250.000', 1_250_000], ['12,50', 1250], ['9.5', 9.5]])('소수점을 쓰지 않는 통화에서 %s → %d', (text, value) => {
    expect(parseAmount(text, 'VND')).toBe(value);
  });
  it('환율(통화 없음): 9,1은 9.1, 1,390은 1390', () => {
    expect([parseAmount('9,1'), parseAmount('1,390'), parseAmount('0,055')]).toEqual([9.1, 1390, 0.055]);
  });
  it('읽을 수 없는 모양은 null', () => {
    expect(['', ',', '1,250,50', '1.2.3', 'abc'].map((text) => parseAmount(text, 'EUR'))).toEqual([null, null, null, null, null]);
  });
});
