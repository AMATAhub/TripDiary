/**
 * 사진으로 여행 만들기: 엔진이 사진에서 제안한 기간·여행지(suggestedTrip)를 여행 만들기 폼 값으로 바꿔
 * 기존 여행 만들기 규칙(trip-editor/model: 이름 자동, 시간대, 120일 한도, 스키마 검사)을 그대로 써요.
 */
import { type LocalDate, countDays, eachDate, isValidDate } from '@/domain/date';
import { countryByCode, resolveDestination } from '@/domain/countries';
import type { TripFlow } from '@/domain/photoFlow';
import { type Destination, LIMITS, type Trip } from '@/domain/types';
import { type FormErrors, applyDestinations, autoName, emptyForm, parseDestinationInput, parseTrip, validateForm } from '@/features/trip-editor/model';

export type SuggestedTrip = NonNullable<TripFlow['suggestedTrip']>;

/** 사용자가 빼지 않은 제안 여행지 (다 빼면 하나는 남아야 해서 빼기를 무시해요) */
export function keptSuggestions(suggested: SuggestedTrip, removed: readonly string[] = []): SuggestedTrip['destinations'] {
  const all = suggested.destinations.slice(0, 12);
  const kept = all.filter((item) => !removed.includes(item.name));
  return kept.length > 0 ? kept : all;
}

/** 제안 여행지 → 여행 여행지 (사용자가 뺀 곳 제외) */
export function suggestedDestinations(suggested: SuggestedTrip, removed: readonly string[] = []): Destination[] {
  return keptSuggestions(suggested, removed).map((item) => {
    const known = resolveDestination(item.name);
    return {
      city: (known.city || item.name).slice(0, 40),
      country: countryByCode(item.countryCode)?.ko ?? known.country,
      countryCode: item.countryCode || known.countryCode,
      lat: item.lat,
      lng: item.lng,
    };
  });
}

export interface NewTripDraft {
  name: string;
  /** 제안에 여행지가 없을 때 사용자가 적은 도시 */
  city: string;
  /** 제안에서 뺀 여행지 이름 (집·출발지처럼 여행지가 아닌 곳) */
  removed: string[];
}

export function defaultDraft(suggested: SuggestedTrip): NewTripDraft {
  return { name: autoName(suggestedDestinations(suggested)), city: '', removed: [] };
}

/**
 * 출발지일 수 있는 제안 여행지: 여행지가 둘 이상이고, 처음 나온 도시가 사진이 가장 많은 주 여행지가 아니면 그 도시 이름.
 * (집에서 공항까지 찍은 사진이 첫 여행지로 들어오기 쉬워요)
 */
export function possibleOrigin(suggested: SuggestedTrip, removed: readonly string[] = []): string | undefined {
  const kept = keptSuggestions(suggested, removed);
  const first = kept[0];
  if (!first || kept.length < 2) return undefined;
  const top = Math.max(...kept.map((item) => item.photos));
  return first.photos < top ? first.name : undefined;
}

/** 제안 여행지 하나 빼기 (하나는 남겨요). 이름을 직접 바꾸지 않았으면 남은 여행지로 이름도 다시 지어요 */
export function removeSuggested(suggested: SuggestedTrip, draft: NewTripDraft, name: string): NewTripDraft {
  const before = keptSuggestions(suggested, draft.removed);
  if (before.length <= 1 || !before.some((item) => item.name === name)) return draft;
  const removed = [...draft.removed, name];
  const autoBefore = autoName(suggestedDestinations(suggested, draft.removed));
  const renamed = draft.name.trim() === '' || draft.name === autoBefore;
  return { ...draft, removed, name: renamed ? autoName(suggestedDestinations(suggested, removed)) : draft.name };
}

/** 폼 검사까지 통과하면 Trip, 아니면 필드별 메시지 */
export function tripFromSuggestion(suggested: SuggestedTrip, draft: NewTripDraft, meta: { id: string; nowIso: string; today: LocalDate }): { ok: true; trip: Trip } | { ok: false; errors: FormErrors } {
  let destinations = suggestedDestinations(suggested, draft.removed);
  if (destinations.length === 0) {
    const typed = parseDestinationInput(draft.city);
    destinations = typed ? [typed] : [];
  }
  let form = applyDestinations({ ...emptyForm(meta.today), startDate: suggested.startDate, endDate: suggested.endDate }, destinations);
  form = { ...form, name: draft.name.trim() || autoName(destinations), nameTouched: true, timezone: suggested.timezone || form.timezone, tzTouched: true };
  const errors = validateForm(form);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return parseTrip(form, null, { id: meta.id, nowIso: meta.nowIso });
}

/**
 * 촬영 시각이 없어 사진으로 기간을 찾지 못했을 때: 사용자가 직접 정하는 여행 기간·도시·이름.
 * 고른 사진은 그대로 두고, 이 값으로 여행 만들기 규칙(trip-editor/model)을 똑같이 거쳐 여행을 만들어요.
 */
export interface ManualTripDraft {
  name: string;
  /** 사용자가 이름을 직접 고쳤는지 (아니면 도시로 "OO 여행"을 채워요) */
  nameTouched: boolean;
  city: string;
  startDate: LocalDate | '';
  endDate: LocalDate | '';
}

export function emptyManualDraft(): ManualTripDraft {
  return { name: '', nameTouched: false, city: '', startDate: '', endDate: '' };
}

/** 도시를 바꾸면 이름을 직접 고치기 전까지 "OO 여행"으로 채워요 */
export function setManualCity(draft: ManualTripDraft, city: string): ManualTripDraft {
  if (draft.nameTouched) return { ...draft, city };
  const dest = parseDestinationInput(city);
  return { ...draft, city, name: dest ? autoName([dest]) : '' };
}

/** 정한 기간의 날짜들 (기간이 아직 맞지 않으면 빈 목록) */
export function manualDates(draft: Pick<ManualTripDraft, 'startDate' | 'endDate'>): LocalDate[] {
  const { startDate, endDate } = draft;
  if (!startDate || !endDate || !isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) return [];
  if (countDays(startDate, endDate) > LIMITS.maxTripDays) return [];
  return eachDate(startDate, endDate);
}

/** 직접 정한 값 → Trip (폼 검사까지 통과해야 해요) */
export function tripFromManual(draft: ManualTripDraft, meta: { id: string; nowIso: string; today: LocalDate }): { ok: true; trip: Trip } | { ok: false; errors: FormErrors } {
  const dest = parseDestinationInput(draft.city);
  let form = applyDestinations({ ...emptyForm(meta.today), startDate: draft.startDate as LocalDate, endDate: draft.endDate as LocalDate }, dest ? [dest] : []);
  form = { ...form, name: draft.name.trim() || autoName(dest ? [dest] : []), nameTouched: true };
  const errors = validateForm(form);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return parseTrip(form, null, { id: meta.id, nowIso: meta.nowIso });
}
