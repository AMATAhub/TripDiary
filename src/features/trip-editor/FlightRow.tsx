import { useState } from 'react';
import { ChevronRight, Plane } from 'lucide-react';
import { formatMonthDay } from '@/domain/date';
import { flightEntries, flightInputOf, flightLegs, type FlightInput } from '@/domain/dayPlan';
import { placeSchema, type Place, type Trip } from '@/domain/types';
import { RoundTripDialog, type FlightLegSave } from '@/features/plan/RoundTripDialog';
import { usePlanActions } from '@/features/plan/usePlanActions';
import { getNow } from '@/platform/clock';
import { cx } from '@/ui';
import styles from './editor.module.css';

/** 한 편을 짧게: "12월 14일 06:30 7C2307" (편명을 모르면 출발 날짜·시각만) */
function legText(place: Place | undefined): string {
  const input = place ? flightInputOf(place) : null;
  if (!input) return '없음';
  return `${formatMonthDay(input.depDate)} ${input.depTime}${input.number ? ` ${input.number}` : ''}`;
}

/** 저장할 항공편을 기존 목록에 반영해요 (고친 편은 바꾸고, 비운 편은 빼요) */
export function applyFlightLegs(places: readonly Place[], legs: readonly FlightLegSave[], stamp: string): Place[] {
  const removeIds = new Set(legs.flatMap((leg) => (leg.replaceId ? [leg.replaceId] : [])));
  const added = legs.flatMap((leg) => (leg.input ? [flightEntries(leg.input, stamp).place] : []));
  return [...places.filter((place) => !removeIds.has(place.id)), ...added];
}

/** 새 여행을 저장할 때 미리 적어 둔 항공편을 장소·일정으로 넣어요 (여행 기간 밖의 부분은 일정에서 빼요) */
export function withPendingFlights(trip: Trip, pending: readonly Place[], stamp: string): Trip {
  const entries = pending.flatMap((place) => {
    const input = flightInputOf(place);
    return input ? [flightEntries(input, stamp)] : [];
  });
  if (entries.length === 0) return trip;
  return {
    ...trip,
    places: [...trip.places, ...entries.map((entry) => entry.place)],
    schedule: [...trip.schedule, ...entries.flatMap((entry) => entry.items).filter((item) => item.date >= trip.startDate && item.date <= trip.endDate)],
  };
}

/** 임시저장한 항공편을 읽어요. 모양이 맞는 항공편 장소만 받아요(망가진 값은 버려요). */
export function parsePendingFlights(raw: string | null): Place[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry) => {
      const parsed = placeSchema.safeParse(entry);
      return parsed.success && flightInputOf(parsed.data) ? [parsed.data] : [];
    }).slice(0, 4);
  } catch {
    return [];
  }
}

/** 가는 편·오는 편 출발 날짜로 여행 기간을 짐작해요 (둘 다 있을 때만) */
export function datesFromFlights(places: readonly Place[], range: { startDate: string; endDate: string }): { start: string; end: string } | null {
  const legs = flightLegs(places, range);
  const out: FlightInput | null = legs.out ? flightInputOf(legs.out) : null;
  const back: FlightInput | null = legs.back ? flightInputOf(legs.back) : null;
  if (!out || !back || back.depDate < out.depDate) return null;
  return { start: out.depDate, end: back.depDate };
}

/**
 * 여행 만들기·고치기의 항공편 한 줄. 누르면 왕복 항공편 팝업(편명 조회 포함)이 떠요.
 * - 새 여행: 팝업에서 적은 항공편은 여행을 저장할 때 함께 들어가요(onPending).
 * - 있는 여행: 팝업에서 저장하면 바로 일정에 들어가요(되돌리기 알림).
 * draft: 팝업이 쓸 여행 모양(이름·여행지·기간). 새 여행은 지금 폼 값으로 만들어요.
 * compact: (새 디자인) 이름표 없이 "나중에 넣어도 돼요 · 지금 넣기" 한 줄로 보여요.
 */
export function FlightRow({ draft, existing, pending, onPending, dateRange, compact = false }: { draft: Trip; existing: boolean; pending: readonly Place[]; onPending: (places: Place[]) => void; dateRange?: { start: string; end: string }; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const actions = usePlanActions(draft.id);
  const places = existing ? draft.places : pending;
  const legs = flightLegs(places, draft);
  const any = Boolean(legs.out || legs.back);
  const summary = any ? `가는 편 ${legText(legs.out)} · 오는 편 ${legText(legs.back)}` : '항공편 등록하기';
  return (
    <div className={styles.flightField}>
      {compact ? null : (
        <span className={styles.flightLabel} aria-hidden="true">
          항공편 <span className={styles.optional}>(선택)</span>
        </span>
      )}
      {compact ? (
        // (새 디자인) 한 줄로 줄인 모양: "항공편은 나중에 넣어도 돼요 · 지금 넣기"
        <button type="button" className={cx(styles.flightRow, styles.flightCompact)} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Plane size={16} strokeWidth={1.6} aria-hidden="true" />
          {/* 보이는 글자가 그대로 버튼 이름이 돼요(이름표 불일치 없음) */}
          <span className={any ? styles.flightSummary : styles.flightEmpty}>
            {any ? `항공편 ${summary}` : '항공편은 나중에 넣어도 돼요'}
          </span>
          <span className={styles.flightNow}>
            {any ? '고치기' : '지금 넣기'}
          </span>
        </button>
      ) : (
        <button type="button" className={styles.flightRow} aria-haspopup="dialog" aria-label={any ? `항공편 ${summary}, 고치기` : summary} onClick={() => setOpen(true)}>
          <Plane size={16} strokeWidth={1.6} aria-hidden="true" />
          <span aria-hidden="true" className={any ? styles.flightSummary : styles.flightEmpty}>
            {summary}
          </span>
          <ChevronRight size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
      )}
      {open ? (
        <RoundTripDialog
          trip={{ ...draft, places: [...places] }}
          onClose={() => setOpen(false)}
          dateRange={dateRange}
          saveLabel={existing ? '일정에 넣기' : '저장'}
          onSave={(saved) => {
            if (existing) actions.saveFlights(saved);
            else onPending(applyFlightLegs(pending, saved, getNow().toISOString()));
          }}
        />
      ) : null}
    </div>
  );
}
