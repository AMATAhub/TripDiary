/**
 * 여행 만들기·수정 화면의 순수 로직 (React 없음).
 * 범위 선택 reducer, 달력 키보드 이동, 폼 ↔ Trip 변환, 검증, 기간 밖 기록 세기, 임시저장 직렬화.
 */
import {
  type LocalDate,
  addDays,
  addMonths,
  countDays,
  formatDate,
  isValidDate,
  isValidTimeZone,
  parseDate,
  startOfMonth,
  weekday,
} from '@/domain/date';
import { CITIES, countryByCode, findCity, findCountry, resolveDestination } from '@/domain/countries';
import { ME, type PersonRename, carryPeople, expensePeople, travelers } from '@/domain/expenses';
import { type Destination, LIMITS, type Trip, tripSchema } from '@/domain/types';

// ───────────────────────── 날짜 범위 선택 ─────────────────────────

export interface DateRange {
  start: LocalDate;
  end: LocalDate;
}

export interface RangeSelection extends DateRange {
  /** true면 시작일만 누른 상태: 다음에 누르는 날이 종료일이 돼요 */
  picking: boolean;
}

export interface RangeResult {
  range: RangeSelection;
  /** 최대 일수를 넘겨서 종료일을 잘랐는지 */
  clamped: boolean;
}

/** 두 날짜로 범위를 만들어요. 거꾸로 골라도 순서를 바로잡고, 최대 일수를 넘으면 끝을 잘라요. */
export function normalizeRange(a: LocalDate, b: LocalDate, maxDays: number = LIMITS.maxTripDays): { range: DateRange; clamped: boolean } {
  const reversed = a > b;
  const start = reversed ? b : a;
  let end = reversed ? a : b;
  let clamped = false;
  if (countDays(start, end) > maxDays) {
    clamped = true;
    end = addDays(start, maxDays - 1);
  }
  return { range: { start, end }, clamped };
}

/** 드래그 중 앵커와 현재 날짜로 범위를 만들어요. 앵커가 뒤쪽이면 앵커를 끝으로 고정해요. */
export function dragRange(anchor: LocalDate, current: LocalDate, maxDays: number = LIMITS.maxTripDays): RangeResult {
  if (current >= anchor) {
    const { range, clamped } = normalizeRange(anchor, current, maxDays);
    return { range: { ...range, picking: false }, clamped };
  }
  // 앵커보다 앞으로 끌면 앵커가 끝, 최대 일수를 넘으면 시작을 잘라요
  let start = current;
  let clamped = false;
  if (countDays(start, anchor) > maxDays) {
    clamped = true;
    start = addDays(anchor, -(maxDays - 1));
  }
  return { range: { start, end: anchor, picking: false }, clamped };
}

/**
 * 날짜를 눌렀을 때: 선택 중이 아니면 시작일을 새로 잡고(당일 범위), 선택 중이면 종료일로 마무리해요.
 * 시작일보다 앞 날짜를 누르면 둘을 바꿔요. 같은 날을 다시 누르면 당일 여행이에요.
 */
export function pickDate(state: RangeSelection, date: LocalDate, maxDays: number = LIMITS.maxTripDays): RangeResult {
  if (!state.picking) return { range: { start: date, end: date, picking: true }, clamped: false };
  const { range, clamped } = normalizeRange(state.start, date, maxDays);
  return { range: { ...range, picking: false }, clamped };
}

/** 시작일만 눌러 둔 상태에서 마우스·키보드가 가리키는 날까지 미리 보여 줄 범위 */
export function previewRange(state: RangeSelection, hover: LocalDate | null, maxDays: number = LIMITS.maxTripDays): DateRange {
  if (!state.picking || !hover) return { start: state.start, end: state.end };
  return normalizeRange(state.start, hover, maxDays).range;
}

export type CalendarKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

/** 달력에서 키를 눌렀을 때 포커스가 옮겨 갈 날짜 (Shift+PageUp/Down은 1년) */
export function moveFocus(date: LocalDate, key: CalendarKey, shift = false): LocalDate {
  switch (key) {
    case 'ArrowLeft':
      return addDays(date, -1);
    case 'ArrowRight':
      return addDays(date, 1);
    case 'ArrowUp':
      return addDays(date, -7);
    case 'ArrowDown':
      return addDays(date, 7);
    case 'Home':
      return addDays(date, -weekday(date));
    case 'End':
      return addDays(date, 6 - weekday(date));
    case 'PageUp':
      return addMonths(date, shift ? -12 : -1);
    case 'PageDown':
      return addMonths(date, shift ? 12 : 1);
  }
}

/** 보이는 첫 달(1일)과 개수 안에 날짜가 들어 있는지 */
export function isMonthVisible(date: LocalDate, firstMonth: LocalDate, count: number): boolean {
  const first = startOfMonth(firstMonth);
  const last = addMonths(first, count - 1);
  const month = startOfMonth(date);
  return month >= first && month <= last;
}

/** 날짜가 보이게 첫 달을 조정해요. 이미 보이면 그대로. */
export function revealMonth(date: LocalDate, firstMonth: LocalDate, count: number): LocalDate {
  if (isMonthVisible(date, firstMonth, count)) return startOfMonth(firstMonth);
  return startOfMonth(date) < startOfMonth(firstMonth) ? startOfMonth(date) : addMonths(startOfMonth(date), -(count - 1));
}

/** 달력 한 달의 주 목록. 빈 칸은 null. */
export function monthWeeks(firstOfMonth: LocalDate): (LocalDate | null)[][] {
  const { y, m } = parseDate(startOfMonth(firstOfMonth));
  const lead = weekday(formatDate({ y, m, d: 1 }));
  const total = countDays(formatDate({ y, m, d: 1 }), addDays(addMonths(formatDate({ y, m, d: 1 }), 1), -1));
  const cells: (LocalDate | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: total }, (_, i) => formatDate({ y, m, d: i + 1 }))];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (LocalDate | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// ───────────────────────── 목적지 ─────────────────────────

/**
 * "교토", "일본 교토", "Kyoto"처럼 입력한 글을 목적지 하나로 바꿔요.
 * 사전에 없는 곳은 입력한 글 그대로 도시로 받아요(지도 색칠만 빠져요).
 */
export function parseDestinationInput(raw: string): Destination | null {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  if (findCity(text)) return toDestination(resolveDestination(text));
  const country = findCountry(text);
  if (country) return { city: country.ko, country: country.ko, countryCode: country.code };
  const parts = text.split(' ');
  if (parts.length > 1) {
    const head = findCountry(parts[0] ?? '');
    const rest = parts.slice(1).join(' ');
    if (head) return toDestination(resolveDestination(rest, head.ko));
  }
  return toDestination(resolveDestination(text));
}

function toDestination(resolved: ReturnType<typeof resolveDestination>): Destination {
  const dest: Destination = { city: resolved.city.slice(0, LIMITS.city), country: resolved.country.slice(0, LIMITS.city), countryCode: resolved.countryCode };
  if (resolved.lat !== undefined && resolved.lng !== undefined) {
    dest.lat = resolved.lat;
    dest.lng = resolved.lng;
  }
  return dest;
}

export const MAX_DESTINATIONS = 12;

/** 목적지를 더해요. 같은 도시는 한 번만, 최대 12곳. */
export function addDestination(list: readonly Destination[], dest: Destination | null): Destination[] {
  if (!dest || list.length >= MAX_DESTINATIONS) return [...list];
  if (list.some((item) => item.city === dest.city)) return [...list];
  return [...list, dest];
}

/** 첫 목적지의 시간대 (도시 사전 → 같은 나라의 도시 → 없음) */
export function timezoneForDestinations(list: readonly Destination[]): string | undefined {
  const first = list[0];
  if (!first) return undefined;
  const city = findCity(first.city);
  if (city) return city.timezone;
  if (first.countryCode) return CITIES.find((entry) => entry.countryCode === first.countryCode)?.timezone;
  return undefined;
}

/** 시간대 선택지: 사전의 시간대 + 지금 값 */
export function timezoneOptions(current: string): { value: string; label: string }[] {
  const zones = new Map<string, string>();
  for (const city of CITIES) {
    const label = countryByCode(city.countryCode)?.ko ?? '';
    const prev = zones.get(city.timezone);
    if (!prev) zones.set(city.timezone, `${city.ko}${label && label !== city.ko ? ` · ${label}` : ''}`);
    else if (!prev.includes(city.ko) && prev.split(', ').length < 3) zones.set(city.timezone, `${prev}, ${city.ko}`);
  }
  if (current && !zones.has(current)) zones.set(current, current);
  return [...zones.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([value, label]) => ({ value, label: label === value ? value : `${value} (${label})` }));
}

// ───────────────────────── 폼 ─────────────────────────

export interface TripForm {
  name: string;
  /** 사용자가 이름을 직접 고쳤는지 (아니면 도시 이름으로 채워 줘요) */
  nameTouched: boolean;
  destinations: Destination[];
  startDate: LocalDate;
  endDate: LocalDate;
  timezone: string;
  tzTouched: boolean;
  companionStyle: string;
  themes: string[];
  companions: string[];
  /** 수정에서 이름을 바꾼 동행(저장할 때 경비의 이름도 바꿔요). 없으면 바꾸지 않은 거예요 */
  renames?: PersonRename[];
  /** 숫자만 */
  budget: string;
  lodging: string;
  dayStart: string;
  dayEnd: string;
  /** '' = 자동 그림, asset:/img/…, photo:<id> */
  cover: string;
}

export type FormField = 'name' | 'destinations' | 'dates' | 'timezone' | 'budget' | 'lodging' | 'companions' | 'form';

/** 세부 설정(접힌 영역)에 있는 필드 */
export const DETAIL_FIELDS: readonly FormField[] = ['timezone', 'budget', 'lodging', 'companions'];

export const FIELD_ORDER: readonly FormField[] = ['destinations', 'name', 'dates', 'timezone', 'budget', 'lodging', 'companions', 'form'];

export function defaultDates(today: LocalDate): DateRange {
  return { start: addDays(today, 8), end: addDays(today, 10) };
}

export function emptyForm(today: LocalDate): TripForm {
  const { start, end } = defaultDates(today);
  return {
    name: '',
    nameTouched: false,
    destinations: [],
    startDate: start,
    endDate: end,
    timezone: 'Asia/Seoul',
    tzTouched: false,
    companionStyle: '',
    themes: [],
    companions: [],
    budget: '',
    lodging: '',
    dayStart: '09:00',
    dayEnd: '21:00',
    cover: '',
  };
}

export function autoName(destinations: readonly Destination[]): string {
  const first = destinations[0];
  return first ? `${first.city} 여행`.slice(0, LIMITS.tripName) : '';
}

/** 주소의 ?city=&start=&end= 로 새 여행 폼을 미리 채워요. 잘못된 값은 무시해요. */
export function prefillForm(base: TripForm, query: { city?: string | null; start?: string | null; end?: string | null }): TripForm {
  let form = { ...base };
  const dest = query.city ? parseDestinationInput(query.city) : null;
  if (dest) form = applyDestinations(form, [dest]);
  if (query.start && isValidDate(query.start)) {
    const end = query.end && isValidDate(query.end) && query.end >= query.start ? query.end : query.start;
    const { range } = normalizeRange(query.start, end);
    form = { ...form, startDate: range.start, endDate: range.end };
  }
  return form;
}

/** 목적지를 바꾸면서 자동값(이름·시간대)을 함께 맞춰요. 사용자가 직접 고친 값은 건드리지 않아요. */
export function applyDestinations(form: TripForm, destinations: Destination[]): TripForm {
  const next: TripForm = { ...form, destinations };
  if (!form.nameTouched) next.name = autoName(destinations);
  if (!form.tzTouched) {
    const tz = timezoneForDestinations(destinations);
    if (tz) next.timezone = tz;
  }
  return next;
}

export function formFromTrip(trip: Trip): TripForm {
  return {
    name: trip.name,
    nameTouched: true,
    destinations: trip.destinations.map((dest) => ({ ...dest })),
    startDate: trip.startDate,
    endDate: trip.endDate,
    timezone: trip.timezone,
    tzTouched: true,
    companionStyle: trip.companionStyle,
    themes: [...trip.themes],
    companions: trip.companions.map((companion) => companion.name),
    budget: trip.budget !== undefined ? String(trip.budget) : '',
    lodging: trip.lodging?.name ?? '',
    dayStart: trip.dayStart,
    dayEnd: trip.dayEnd,
    cover: trip.cover ?? '',
  };
}

/** 숫자만 남겨요. 앞의 0은 지워요. */
export function sanitizeBudget(value: string): string {
  const digits = value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digits.slice(0, 10);
}

export const MAX_COMPANIONS = 12;

export function cleanCompanion(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 20).trim();
}

export function addCompanion(list: readonly string[], raw: string): string[] {
  const name = cleanCompanion(raw);
  if (!name || name === ME || list.includes(name) || list.length >= MAX_COMPANIONS) return [...list];
  return [...list, name];
}

/** 동행 이름 바꾸기. 원래 이름은 저장된 여행의 이름을 기억해요(여러 번 바꿔도 한 번으로). */
export function renameCompanion(form: TripForm, name: string, to: string): Pick<TripForm, 'companions' | 'renames'> {
  const past = form.renames ?? [];
  const from = past.find((item) => item.to === name)?.from ?? name;
  const renames = [...past.filter((item) => item.from !== from), ...(from === to ? [] : [{ from, to }])];
  return { companions: form.companions.map((item) => (item === name ? to : item)), renames: renames.length > 0 ? renames : undefined };
}

/** 저장된 여행에서 이 동행의 이름 (이번에 새로 넣은 사람이면 undefined) */
export function savedCompanion(form: TripForm, trip: Trip, name: string): string | undefined {
  if (name === ME) return undefined;
  const from = form.renames?.find((item) => item.to === name)?.from ?? (form.renames?.some((item) => item.from === name) ? undefined : name);
  return trip.companions.some((companion) => companion.name === from) ? from : undefined;
}

/**
 * name을 새 이름으로 바꿀 때 쓸 수 없는 이름: 지금 동행과, 뺀 뒤에도 경비에 몫이 남은 사람(같은 이름이면 두 사람의 돈이 합쳐져요).
 * 이번에 다른 이름으로 바꿔서 비게 된 이름은 쓸 수 있어요.
 */
export function takenNames(form: TripForm, trip: Trip, name: string): string[] {
  const own = savedCompanion(form, trip, name);
  const freed = new Set((form.renames ?? []).map((item) => item.from));
  return [...new Set([ME, ...form.companions.filter((item) => item !== name), ...expensePeople(trip).filter((item) => item !== own && !freed.has(item))])];
}

/** 동행 더하기. 이름을 바꾼 사람을 뺀 뒤 원래 이름을 다시 적었으면 이름 바꾸기도 없던 일로 해요(같은 사람이에요). */
export function addToForm(form: TripForm, raw: string): Pick<TripForm, 'companions' | 'renames'> {
  const companions = addCompanion(form.companions, raw);
  const name = cleanCompanion(raw);
  const renames = form.renames?.filter((item) => !(item.from === name && companions.includes(name) && !companions.includes(item.to)));
  return { companions, renames: renames?.length ? renames : undefined };
}

/** 폼 값으로 Trip을 만들어요. 수정이면 장소·일정·방문·메모·사진 등은 그대로 이어받아요. */
export function formToTrip(form: TripForm, existing: Trip | null, meta: { id: string; nowIso: string }): Trip {
  const name = form.name.trim();
  const budget = form.budget === '' ? undefined : Number(form.budget);
  const lodgingName = form.lodging.trim();
  const base: Trip = existing ?? {
    id: meta.id,
    name,
    destinations: [],
    startDate: form.startDate,
    endDate: form.endDate,
    timezone: form.timezone,
    companionStyle: '',
    themes: [],
    companions: [],
    dayStart: form.dayStart,
    dayEnd: form.dayEnd,
    archived: false,
    isSample: false,
    places: [],
    schedule: [],
    visits: [],
    notes: [],
    rev: 0,
    createdAt: meta.nowIso,
    updatedAt: meta.nowIso,
  };
  const trip: Trip = {
    ...base,
    name,
    destinations: form.destinations.map((dest) => ({ ...dest })),
    startDate: form.startDate,
    endDate: form.endDate,
    timezone: form.timezone,
    companionStyle: form.companionStyle,
    themes: [...form.themes],
    companions: form.companions.map((companion) => ({ name: companion })),
    dayStart: form.dayStart,
    dayEnd: form.dayEnd,
    updatedAt: meta.nowIso,
  };
  if (existing?.expenses) trip.expenses = carryPeople(existing.expenses, travelers(existing), travelers(trip), form.renames ?? [], meta.nowIso);
  if (form.cover) trip.cover = form.cover;
  else delete trip.cover;
  if (budget !== undefined && Number.isFinite(budget)) trip.budget = budget;
  else delete trip.budget;
  if (lodgingName) trip.lodging = { name: lodgingName, ...(base.lodging?.image ? { image: base.lodging.image } : {}) };
  else delete trip.lodging;
  return trip;
}

export type FormErrors = Partial<Record<FormField, string>>;

/** 입력값 검사. 메시지는 해요체로, 무엇을 고치면 되는지 말해요. */
export function validateForm(form: TripForm, opts: { picking?: boolean } = {}): FormErrors {
  const errors: FormErrors = {};
  const name = form.name.trim();
  if (!name) errors.name = '여행 이름을 입력해 주세요.';
  else if (name.length > LIMITS.tripName) errors.name = `여행 이름은 ${LIMITS.tripName}자까지 쓸 수 있어요.`;

  if (form.destinations.length === 0) errors.destinations = '가는 나라나 도시를 하나 이상 넣어 주세요.';
  else if (form.destinations.some((dest) => !dest.city.trim())) errors.destinations = '도시 이름이 비어 있어요.';

  if (!isValidDate(form.startDate) || !isValidDate(form.endDate)) errors.dates = '여행 날짜를 달력에서 골라 주세요.';
  else if (form.endDate < form.startDate) errors.dates = '돌아오는 날은 떠나는 날 이후로 정해 주세요.';
  else if (countDays(form.startDate, form.endDate) > LIMITS.maxTripDays) errors.dates = `한 여행은 최대 ${LIMITS.maxTripDays}일까지예요. 나누어 만들어 주세요.`;
  else if (opts.picking) errors.dates = '돌아오는 날을 눌러 주세요. 하루만 다녀오면 같은 날을 한 번 더 누르면 돼요.';

  if (!isValidTimeZone(form.timezone)) errors.timezone = '시간대를 목록에서 골라 주세요. 예: Asia/Seoul, Asia/Tokyo';

  if (form.budget !== '' && (!/^\d+$/.test(form.budget) || Number(form.budget) > 1_000_000_000)) errors.budget = '예산은 10억 원 이하의 숫자로 적어 주세요.';

  if (form.lodging.trim().length > LIMITS.placeName) errors.lodging = `숙소 이름은 ${LIMITS.placeName}자까지 쓸 수 있어요.`;

  // 하루 시작·마무리는 더 이상 고르지 않아요(소유자 결정 2026-12-10). 저장된 값은 그대로 넘겨요.

  return errors;
}

/** 폼 검사를 통과한 뒤 tripSchema로 한 번 더 확인해요 (스키마가 단일 기준). 통과하면 Trip, 아니면 필드별 메시지. */
export function parseTrip(form: TripForm, existing: Trip | null, meta: { id: string; nowIso: string }): { ok: true; trip: Trip } | { ok: false; errors: FormErrors } {
  const trip = formToTrip(form, existing, meta);
  const result = tripSchema.safeParse(trip);
  if (result.success) return { ok: true, trip };
  const errors: FormErrors = {};
  for (const issue of result.error.issues) {
    const head = issue.path[0];
    const field: FormField =
      head === 'name' ? 'name'
      : head === 'destinations' ? 'destinations'
      : head === 'startDate' || head === 'endDate' ? 'dates'
      : head === 'timezone' ? 'timezone'
      : head === 'budget' ? 'budget'
      : head === 'lodging' ? 'lodging'
      : head === 'dayStart' || head === 'dayEnd' ? 'form'
      : head === 'companions' ? 'companions'
      : 'form';
    errors[field] ??= field === 'form' ? '입력한 내용을 저장할 수 없어요. 항목을 다시 확인해 주세요.' : '입력한 값을 확인해 주세요.';
  }
  return { ok: false, errors };
}

/** 첫 번째로 잘못된 필드 */
export function firstInvalid(errors: FormErrors): FormField | null {
  return FIELD_ORDER.find((field) => errors[field]) ?? null;
}

// ───────────────────────── 기간 변경 경고 ─────────────────────────

export interface OutsideCounts {
  schedule: number;
  visits: number;
  notes: number;
  total: number;
}

/** 새 기간 밖에 있는 일정·방문·하루 메모 수. 이 기록들은 지우지 않아요. */
export function outsideRangeCounts(trip: Pick<Trip, 'schedule' | 'visits' | 'notes'>, start: LocalDate, end: LocalDate): OutsideCounts {
  const outside = (date: LocalDate) => date < start || date > end;
  const schedule = trip.schedule.filter((item) => outside(item.date)).length;
  const visits = trip.visits.filter((visit) => outside(visit.date)).length;
  const notes = trip.notes.filter((note) => note.text.trim() !== '' && outside(note.date)).length;
  return { schedule, visits, notes, total: schedule + visits + notes };
}

export function outsideMessage(counts: OutsideCounts): string {
  const parts = [
    counts.schedule > 0 ? `일정 ${counts.schedule}개` : '',
    counts.visits > 0 ? `방문 기록 ${counts.visits}개` : '',
    counts.notes > 0 ? `하루 메모 ${counts.notes}개` : '',
  ].filter(Boolean);
  return `${parts.join(', ')}가 새 기간 밖에 있어요. 지우지는 않고 그대로 둬요. 저장한 뒤 일정·다이어리에서 날짜를 확인해 주세요.`;
}

// ───────────────────────── 임시저장 ─────────────────────────

export const DRAFT_VERSION = 2;

export function draftKey(id: string | null): string {
  return `ttotteona:trip-form:v2:${id ?? 'new'}`;
}

export interface Draft {
  version: typeof DRAFT_VERSION;
  form: TripForm;
  /** 수정일 때: 임시저장을 시작한 시점의 여행 updatedAt. 그 사이 바뀌었으면 버려요. */
  base: string | null;
}

export function serializeDraft(form: TripForm, base: string | null): string {
  const draft: Draft = { version: DRAFT_VERSION, form, base };
  return JSON.stringify(draft);
}

const isStr = (value: unknown): value is string => typeof value === 'string';
const isStrArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isStr);

const isRenames = (value: unknown): value is PersonRename[] => Array.isArray(value) && value.length > 0 && value.length <= MAX_COMPANIONS * 2 && value.every((item: Partial<PersonRename> | null) => !!item && isStr(item.from) && isStr(item.to) && !!item.to.trim() && item.to.length <= 20);

/** 저장된 글에서 폼을 되살려요. 모양이 맞지 않으면 null. */
export function parseDraft(raw: string | null, base: string | null): TripForm | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return null;
    const draft = data as Partial<Draft>;
    if (draft.version !== DRAFT_VERSION || (draft.base ?? null) !== base) return null;
    const form = draft.form as Partial<TripForm> | undefined;
    if (!form || typeof form !== 'object') return null;
    if (!isStr(form.name) || !isStr(form.startDate) || !isStr(form.endDate) || !isValidDate(form.startDate) || !isValidDate(form.endDate)) return null;
    if (!isStr(form.timezone) || !isStr(form.budget) || !isStr(form.lodging) || !isStr(form.dayStart) || !isStr(form.dayEnd) || !isStr(form.cover) || !isStr(form.companionStyle)) return null;
    if (!isStrArray(form.themes) || !isStrArray(form.companions) || !Array.isArray(form.destinations)) return null;
    const destinations: Destination[] = [];
    for (const raw of form.destinations as unknown[]) {
      const dest = raw as Partial<Destination> | null;
      if (!dest || !isStr(dest.city) || !dest.city.trim()) return null;
      const entry: Destination = { city: dest.city.slice(0, LIMITS.city), country: isStr(dest.country) ? dest.country.slice(0, LIMITS.city) : '', countryCode: isStr(dest.countryCode) ? dest.countryCode.slice(0, 3) : '' };
      if (typeof dest.lat === 'number' && typeof dest.lng === 'number') {
        entry.lat = dest.lat;
        entry.lng = dest.lng;
      }
      destinations.push(entry);
    }
    return {
      name: form.name,
      nameTouched: form.nameTouched === true,
      destinations: destinations.slice(0, MAX_DESTINATIONS),
      startDate: form.startDate,
      endDate: form.endDate,
      timezone: form.timezone,
      tzTouched: form.tzTouched === true,
      companionStyle: form.companionStyle,
      themes: form.themes.slice(0, 8),
      companions: form.companions.slice(0, MAX_COMPANIONS),
      ...(isRenames(form.renames) ? { renames: form.renames } : {}),
      budget: sanitizeBudget(form.budget),
      lodging: form.lodging,
      dayStart: form.dayStart,
      dayEnd: form.dayEnd,
      cover: form.cover,
    };
  } catch {
    return null;
  }
}

export function formsEqual(a: TripForm, b: TripForm): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** "도쿄 시간(UTC+9)" 같은 한 줄. 시간대 이름은 목적지 도시를 먼저 쓰고, 없으면 같은 시간대의 도시, 그것도 없으면 시간대 ID예요. */
export function timezoneSummary(timezone: string, destinations: readonly Destination[], date: LocalDate): string {
  let offset = '';
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date(`${date}T12:00:00Z`))
      .find((item) => item.type === 'timeZoneName')?.value;
    if (part) offset = part === 'GMT' ? 'UTC+0' : part.replace('GMT', 'UTC');
  } catch {
    /* 알 수 없는 시간대면 이름만 보여요 */
  }
  const fromDestination = destinations.find((dest) => findCity(dest.city)?.timezone === timezone)?.city;
  const name = fromDestination ?? CITIES.find((city) => city.timezone === timezone)?.ko ?? timezone;
  return `${name} 시간${offset ? `(${offset})` : ''}`;
}
