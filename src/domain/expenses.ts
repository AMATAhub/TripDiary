/**
 * 여행 경비 (순수 함수, React·저장소 없음).
 * - 금액은 건마다 통화를 적고, 원화 합계는 사용자가 적은 환율(trip.expenseRates: 1단위 = 몇 원)로 바꿔요.
 *   환율이 없는 통화는 원화 합계에서 빼고 "환율 필요"로 알려요(추측 환율을 쓰지 않아요).
 * - 나누기: split이 비면 여행 인원 모두(나 + 동행). 한 건을 똑같이 나눠요.
 *   이름으로 적어 둔 사람은 동행에서 빠져도 그 경비에서는 빼지 않아요. 동행 이름을 바꾸거나 뺄 때는 carryPeople로 경비도 맞춰요.
 * - 정산: 사람마다 (낸 돈 − 부담할 돈)을 구하고, 받을 사람·줄 사람을 큰 금액부터 짝지어 송금 횟수를 줄여요.
 */
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory, type Trip } from './types';

export const ME = '나';

/** 자주 쓰는 통화 (선택 목록 순서) */
export const CURRENCIES = ['KRW', 'JPY', 'USD', 'EUR', 'CNY', 'TWD', 'HKD', 'MOP', 'THB', 'VND', 'PHP', 'SGD', 'MYR', 'IDR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'CZK', 'HUF', 'NOK', 'ISK', 'TRY', 'MNT', 'KZT', 'UZS'] as const;

/** 소수점 없이 쓰는 통화 */
const NO_DECIMALS = new Set(['KRW', 'JPY', 'VND', 'IDR', 'HUF', 'ISK', 'MNT', 'KZT', 'UZS', 'TWD']);

const COUNTRY_CURRENCY: Record<string, string> = {
  대한민국: 'KRW', 한국: 'KRW', 일본: 'JPY', 미국: 'USD', 중국: 'CNY', 대만: 'TWD', 홍콩: 'HKD', 마카오: 'MOP', 태국: 'THB', 베트남: 'VND', 필리핀: 'PHP',
  싱가포르: 'SGD', 말레이시아: 'MYR', 인도네시아: 'IDR', 영국: 'GBP', 호주: 'AUD', 뉴질랜드: 'NZD', 캐나다: 'CAD', 스위스: 'CHF', 체코: 'CZK', 헝가리: 'HUF',
  노르웨이: 'NOK', 아이슬란드: 'ISK', 튀르키예: 'TRY', 터키: 'TRY', 몽골: 'MNT', 카자흐스탄: 'KZT', 우즈베키스탄: 'UZS',
  프랑스: 'EUR', 이탈리아: 'EUR', 스페인: 'EUR', 독일: 'EUR', 포르투갈: 'EUR', 네덜란드: 'EUR', 오스트리아: 'EUR', 크로아티아: 'EUR', 그리스: 'EUR', 벨기에: 'EUR',
};

/** 여행지 나라로 짐작한 현지 통화 (모르면 KRW) */
export function localCurrency(trip: Pick<Trip, 'destinations'>): string {
  for (const destination of trip.destinations) {
    const hit = destination.country ? COUNTRY_CURRENCY[destination.country] : undefined;
    if (hit) return hit;
  }
  return 'KRW';
}

/** 새 경비의 기본 통화: 이 여행에서 마지막으로 쓴 통화 → 현지 통화 */
export function defaultCurrency(trip: Trip): string {
  const last = [...(trip.expenses ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return last?.currency ?? localCurrency(trip);
}

export function formatMoney(amount: number, currency: string): string {
  const digits = NO_DECIMALS.has(currency) ? 0 : 2;
  const text = amount.toLocaleString('ko-KR', { minimumFractionDigits: 0, maximumFractionDigits: digits });
  return currency === 'KRW' ? `${text}원` : `${text} ${currency}`;
}

export function formatWon(amount: number): string {
  return `${Math.round(amount).toLocaleString('ko-KR')}원`;
}

/** 원화로 (환율이 없으면 null) */
export function toKrw(amount: number, currency: string, rates: Trip['expenseRates']): number | null {
  if (currency === 'KRW') return amount;
  const rate = rates?.[currency];
  return rate ? amount * rate : null;
}

/** 여행 인원: 나 + 동행 이름 (겹치는 이름은 한 번) */
export function travelers(trip: Pick<Trip, 'companions'>): string[] {
  return [...new Set([ME, ...trip.companions.map((companion) => companion.name.trim()).filter(Boolean)])];
}

/** 이 경비를 나눌 사람 (적어 둔 이름은 지금 동행이 아니어도 그대로) */
export function shareOf(expense: Pick<Expense, 'split'>, people: readonly string[]): string[] {
  return expense.split.length > 0 ? [...new Set(expense.split)] : [...people];
}

/** 정산에 나오는 사람: 여행 인원 + 경비에 이름이 남아 있는 사람 */
export function expensePeople(trip: Pick<Trip, 'companions' | 'expenses'>): string[] {
  return [...new Set([...travelers(trip), ...(trip.expenses ?? []).flatMap((expense) => [expense.payer, ...expense.split])])];
}

/** 이 사람이 냈거나 나누는 경비 수 */
export function expensesWith(trip: Pick<Trip, 'companions' | 'expenses'>, name: string): number {
  const people = travelers(trip);
  return (trip.expenses ?? []).filter((expense) => expense.payer === name || shareOf(expense, people).includes(name)).length;
}

export interface PersonRename {
  from: string;
  to: string;
}

/**
 * 동행을 고친 뒤에도 이미 적은 경비의 정산이 그대로이게 맞춰요. 바뀐 경비만 새로 만들어요.
 * - 이름을 바꾸면 낸 사람·나눈 사람 이름도 바꿔요.
 * - "나"는 이름이 아니라 이 기기의 사용자라서 바꾸지 않아요.
 * - 동행을 빼면 "모두"로 나눈 경비에 그때 사람들의 이름을 적어 둬요(남은 사람끼리 다시 나누지 않게).
 */
export function carryPeople(expenses: readonly Expense[], before: readonly string[], after: readonly string[], renames: readonly PersonRename[], stamp: string): Expense[] {
  const names = new Map(renames.filter(({ from, to }) => from !== ME && to !== ME).map(({ from, to }) => [from, to]));
  const now = (name: string) => names.get(name) ?? name;
  const then = [...new Set(before.map(now))];
  const removed = then.some((name) => !after.includes(name));
  return expenses.map((expense) => {
    const payer = now(expense.payer);
    const split = expense.split.length > 0 ? [...new Set(expense.split.map(now))] : removed ? then : expense.split;
    const same = payer === expense.payer && split.length === expense.split.length && split.every((name, index) => name === expense.split[index]);
    return same ? expense : { ...expense, payer, split, updatedAt: stamp };
  });
}

/**
 * 적은 금액 읽기. 읽을 수 없으면 null.
 * - 쉼표 뒤가 세 자리면 천 단위("1,250" = 1250), 한두 자리면 소수점("12,50" = 12.5, 유럽 영수증).
 * - 쉼표와 점이 함께 있으면 뒤에 나온 쪽이 소수점("1.250,50" = "1,250.50").
 * - 소수점을 쓰지 않는 통화(원·엔·동 등)는 "50.000"도 천 단위로 읽어요.
 */
export function parseAmount(text: string, currency?: string): number | null {
  const raw = text.replace(/\s/g, '');
  if (!/^[\d.,]*\d[\d.,]*$/.test(raw)) return null;
  const whole = currency !== undefined && NO_DECIMALS.has(currency);
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  const point = Math.max(comma, dot);
  if (point < 0) return Number(raw);
  const mark = raw[point] as string;
  const tail = raw.length - point - 1;
  const repeated = raw.indexOf(mark) !== point;
  const both = comma >= 0 && dot >= 0;
  let decimal: boolean;
  if (both) decimal = !repeated;
  else if (repeated) decimal = false;
  else if (mark === ',') decimal = !whole && ((tail > 0 && tail < 3) || /^0,\d/.test(raw));
  else decimal = !(whole && tail === 3 && !raw.startsWith('0'));
  // "1,250,50"처럼 어느 쪽인지 알 수 없는 모양은 짐작하지 않아요
  if (!decimal && repeated && tail > 0 && tail < 3) return null;
  const head = decimal ? raw.slice(0, point) : raw;
  const value = Number(`${head.replace(/[.,]/g, '') || '0'}${decimal ? `.${raw.slice(point + 1) || '0'}` : ''}`);
  return Number.isFinite(value) ? value : null;
}

/** 환율이 필요한데 없는 통화 */
export function missingRates(trip: Trip): string[] {
  const used = new Set((trip.expenses ?? []).map((expense) => expense.currency));
  return [...used].filter((currency) => currency !== 'KRW' && !trip.expenseRates?.[currency]).sort();
}

export interface CategoryTotal {
  category: ExpenseCategory;
  krw: number;
  count: number;
  ratio: number;
}

/** 분류별 원화 합계 (금액 큰 순). 환율 없는 경비는 빼요. */
export function categoryTotals(trip: Trip): { rows: CategoryTotal[]; totalKrw: number; skipped: number } {
  const sums = new Map<ExpenseCategory, { krw: number; count: number }>();
  let skipped = 0;
  for (const expense of trip.expenses ?? []) {
    const krw = toKrw(expense.amount, expense.currency, trip.expenseRates);
    if (krw === null) {
      skipped += 1;
      continue;
    }
    const current = sums.get(expense.category) ?? { krw: 0, count: 0 };
    sums.set(expense.category, { krw: current.krw + krw, count: current.count + 1 });
  }
  const totalKrw = [...sums.values()].reduce((sum, row) => sum + row.krw, 0);
  const rows = EXPENSE_CATEGORIES.filter((category) => sums.has(category))
    .map((category) => ({ category, ...sums.get(category)!, ratio: totalKrw > 0 ? sums.get(category)!.krw / totalKrw : 0 }))
    .sort((a, b) => b.krw - a.krw);
  return { rows, totalKrw, skipped };
}

export interface ExpensePace {
  /** 지금까지 쓴 돈 전체 (원화, 환율 있는 것만) */
  totalKrw: number;
  /** 오늘 쓴 돈 */
  todayKrw: number;
  /** 여행 첫날부터 오늘까지 지난 날 수 (오늘 포함, 여행 기간 안으로 맞춤) */
  daysSoFar: number;
  /** 오늘을 포함해 남은 날 수 (여행이 끝났으면 0) */
  daysLeft: number;
  /** 현지에서 하루 평균 (여행 준비 분류는 빼요: 항공권·예약처럼 떠나기 전에 낸 돈) */
  dailyAvgKrw: number;
  /** 예산이 있으면 남은 예산(넘으면 음수)과, 남은 날에 하루 쓸 수 있는 돈 */
  budgetLeftKrw?: number;
  perDayLeftKrw?: number;
}

/** 여행 중 경비 관리: 쓴 돈·오늘 쓴 돈·하루 평균, 예산이 있으면 남은 날 하루 쓸 수 있는 돈 */
export function expensePace(trip: Trip, today: string): ExpensePace {
  const dayIndex = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${trip.startDate}T00:00:00Z`)) / 86_400_000);
  const lastIndex = dayIndex(trip.endDate);
  const todayIndex = Math.min(lastIndex, Math.max(0, dayIndex(today)));
  const daysSoFar = todayIndex + 1;
  const daysLeft = today > trip.endDate ? 0 : lastIndex - Math.max(0, dayIndex(today)) + 1;
  let totalKrw = 0;
  let todayKrw = 0;
  let localKrw = 0;
  for (const expense of trip.expenses ?? []) {
    const krw = toKrw(expense.amount, expense.currency, trip.expenseRates);
    if (krw === null) continue;
    totalKrw += krw;
    if (expense.date === today) todayKrw += krw;
    if (expense.category !== '여행 준비') localKrw += krw;
  }
  const pace: ExpensePace = { totalKrw, todayKrw, daysSoFar, daysLeft, dailyAvgKrw: localKrw / daysSoFar };
  if (trip.budget) {
    pace.budgetLeftKrw = trip.budget - totalKrw;
    // 오늘 이미 쓴 돈은 오늘 몫에서 빠지도록, 오늘 쓰기 전 남은 예산을 남은 날로 나눠요
    if (daysLeft > 0) pace.perDayLeftKrw = Math.max(0, (pace.budgetLeftKrw + todayKrw) / daysLeft);
  }
  return pace;
}

export const TIME_SLOTS = [
  { id: 'dawn', label: '새벽', from: '00:00', to: '06:00' },
  { id: 'morning', label: '오전', from: '06:00', to: '12:00' },
  { id: 'afternoon', label: '오후', from: '12:00', to: '18:00' },
  { id: 'evening', label: '저녁', from: '18:00', to: '24:00' },
] as const;
export type TimeSlotId = (typeof TIME_SLOTS)[number]['id'] | 'none';

export function timeSlotOf(time: string | undefined): TimeSlotId {
  if (!time) return 'none';
  return TIME_SLOTS.find((slot) => time >= slot.from && time < slot.to)?.id ?? 'none';
}

export interface ExpenseDay {
  date: string;
  items: Expense[];
  /** 원화 합계 (환율 있는 것만) */
  krw: number;
  /** 시간대별 원화 소계 */
  slots: Partial<Record<TimeSlotId, number>>;
}

/** 날짜별(오래된 날부터) · 하루 안에서는 시각순(시각 없는 것은 뒤) */
export function expenseDays(trip: Trip): ExpenseDay[] {
  const byDate = new Map<string, Expense[]>();
  for (const expense of trip.expenses ?? []) byDate.set(expense.date, [...(byDate.get(expense.date) ?? []), expense]);
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => {
      const sorted = [...items].sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt));
      const slots: Partial<Record<TimeSlotId, number>> = {};
      let krw = 0;
      for (const item of sorted) {
        const value = toKrw(item.amount, item.currency, trip.expenseRates);
        if (value === null) continue;
        krw += value;
        const slot = timeSlotOf(item.time);
        slots[slot] = (slots[slot] ?? 0) + value;
      }
      return { date, items: sorted, krw, slots };
    });
}

export interface PersonBalance {
  name: string;
  paid: number;
  owed: number;
  /** + 받을 돈, − 줄 돈 */
  net: number;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

export interface Settlement {
  /** 'KRW'(환율로 합친 원화) 또는 환율이 없어 따로 정산한 통화 */
  currency: string;
  balances: PersonBalance[];
  transfers: Transfer[];
}

function settle(currency: string, entries: readonly { amount: number; payer: string; share: string[] }[], people: readonly string[]): Settlement {
  const everyone = [...new Set([...people, ...entries.flatMap((entry) => [entry.payer, ...entry.share])])];
  const paid = new Map(everyone.map((name) => [name, 0]));
  const owed = new Map(everyone.map((name) => [name, 0]));
  for (const entry of entries) {
    paid.set(entry.payer, paid.get(entry.payer)! + entry.amount);
    const each = entry.amount / entry.share.length;
    for (const name of entry.share) owed.set(name, (owed.get(name) ?? 0) + each);
  }
  const balances = [...paid.keys()].map((name) => ({ name, paid: paid.get(name)!, owed: owed.get(name) ?? 0, net: paid.get(name)! - (owed.get(name) ?? 0) }));
  // 작은 끝수(1원·0.01) 차이는 정산하지 않아요
  const epsilon = NO_DECIMALS.has(currency) ? 1 : 0.01;
  const receivers = balances.filter((row) => row.net > epsilon).map((row) => ({ name: row.name, left: row.net })).sort((a, b) => b.left - a.left);
  const payers = balances.filter((row) => row.net < -epsilon).map((row) => ({ name: row.name, left: -row.net })).sort((a, b) => b.left - a.left);
  const transfers: Transfer[] = [];
  let r = 0;
  let p = 0;
  while (r < receivers.length && p < payers.length) {
    const amount = Math.min(receivers[r]!.left, payers[p]!.left);
    if (amount > epsilon) transfers.push({ from: payers[p]!.name, to: receivers[r]!.name, amount: NO_DECIMALS.has(currency) ? Math.round(amount) : Math.round(amount * 100) / 100 });
    receivers[r]!.left -= amount;
    payers[p]!.left -= amount;
    if (receivers[r]!.left <= epsilon) r += 1;
    if (payers[p]!.left <= epsilon) p += 1;
  }
  return { currency, balances, transfers };
}

/**
 * 정산. 모든 통화에 환율이 있으면 원화 하나로 합쳐 정산하고,
 * 아니면 환율 있는 것(원화)과 환율 없는 통화를 따로 정산해요.
 */
export function settlements(trip: Trip): Settlement[] {
  const people = travelers(trip);
  const krwEntries: { amount: number; payer: string; share: string[] }[] = [];
  const raw = new Map<string, { amount: number; payer: string; share: string[] }[]>();
  for (const expense of trip.expenses ?? []) {
    const share = shareOf(expense, people);
    const krw = toKrw(expense.amount, expense.currency, trip.expenseRates);
    if (krw !== null) krwEntries.push({ amount: krw, payer: expense.payer, share });
    else raw.set(expense.currency, [...(raw.get(expense.currency) ?? []), { amount: expense.amount, payer: expense.payer, share }]);
  }
  const out: Settlement[] = [];
  if (krwEntries.length > 0) out.push(settle('KRW', krwEntries, people));
  for (const [currency, entries] of [...raw.entries()].sort(([a], [b]) => a.localeCompare(b))) out.push(settle(currency, entries, people));
  return out;
}
