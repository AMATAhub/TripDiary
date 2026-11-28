/**
 * 사진으로 여행 만들기: 엔진이 사진에서 제안한 기간·여행지(suggestedTrip)를 여행 만들기 폼 값으로 바꿔
 * 기존 여행 만들기 규칙(trip-editor/model: 이름 자동, 시간대, 120일 한도, 스키마 검사)을 그대로 써요.
 */
import type { LocalDate } from '@/domain/date';
import { countryByCode, resolveDestination } from '@/domain/countries';
import type { TripFlow } from '@/domain/photoFlow';
import type { Destination, Trip } from '@/domain/types';
import { type FormErrors, applyDestinations, autoName, emptyForm, parseDestinationInput, parseTrip, validateForm } from '@/features/trip-editor/model';

export type SuggestedTrip = NonNullable<TripFlow['suggestedTrip']>;

export function suggestedDestinations(suggested: SuggestedTrip): Destination[] {
  return suggested.destinations.slice(0, 12).map((item) => {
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
}

export function defaultDraft(suggested: SuggestedTrip): NewTripDraft {
  return { name: autoName(suggestedDestinations(suggested)), city: '' };
}

/** 폼 검사까지 통과하면 Trip, 아니면 필드별 메시지 */
export function tripFromSuggestion(suggested: SuggestedTrip, draft: NewTripDraft, meta: { id: string; nowIso: string; today: LocalDate }): { ok: true; trip: Trip } | { ok: false; errors: FormErrors } {
  let destinations = suggestedDestinations(suggested);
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
