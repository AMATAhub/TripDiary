/**
 * 사진으로 여행 만들기: 엔진이 사진에서 제안한 기간·여행지(suggestedTrip)를 여행 만들기 폼 값으로 바꿔
 * 기존 여행 만들기 규칙(trip-editor/model: 이름 자동, 시간대, 120일 한도, 스키마 검사)을 그대로 써요.
 */
import type { LocalDate } from '@/domain/date';
import { countryByCode, resolveDestination } from '@/domain/countries';
import { isOffsetZone, sameOffset } from '@/domain/zoneLabel';
import type { TripFlow } from '@/domain/photoFlow';
import type { Destination, Trip } from '@/domain/types';
import { type FormErrors, applyDestinations, autoName, emptyForm, parseDestinationInput, parseTrip, timezoneForDestinations, validateForm } from '@/features/trip-editor/model';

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

/**
 * 새 여행의 시간대. 사진 위치로 찾은 시간대는 그대로 써요. 시차만 알면(Etc/GMT-9) 적은 도시의 시간대로 바꾸되,
 * 사진의 시차와 다르면 사진 쪽을 지켜요(사진의 날짜·시각이 달라지지 않게).
 */
export function draftTimezone(suggested: SuggestedTrip, draft: NewTripDraft): string {
  if (suggested.timezone && !isOffsetZone(suggested.timezone)) return suggested.timezone;
  const zone = timezoneForDestinations(draftDestinations(suggested, draft));
  if (!suggested.timezone) return zone ?? '';
  return zone && sameOffset(zone, suggested.timezone, suggested.startDate) ? zone : suggested.timezone;
}

/** 여행에 넣을 여행지: 사진으로 찾은 곳, 없으면 적은 도시 */
export function draftDestinations(suggested: SuggestedTrip, draft: NewTripDraft): Destination[] {
  const found = suggestedDestinations(suggested, draft.removed);
  if (found.length > 0) return found;
  const typed = parseDestinationInput(draft.city);
  return typed ? [typed] : [];
}

/** 폼 검사까지 통과하면 Trip, 아니면 필드별 메시지 */
export function tripFromSuggestion(suggested: SuggestedTrip, draft: NewTripDraft, meta: { id: string; nowIso: string; today: LocalDate }): { ok: true; trip: Trip } | { ok: false; errors: FormErrors } {
  const destinations = draftDestinations(suggested, draft);
  let form = applyDestinations({ ...emptyForm(meta.today), startDate: suggested.startDate, endDate: suggested.endDate }, destinations);
  form = { ...form, name: draft.name.trim() || autoName(destinations), nameTouched: true, timezone: draftTimezone(suggested, draft) || form.timezone, tzTouched: true };
  const errors = validateForm(form);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return parseTrip(form, null, { id: meta.id, nowIso: meta.nowIso });
}
