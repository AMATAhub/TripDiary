import { blockKindOf, isFlightPlace } from '@/domain/dayPlan';
import type { Place, ScheduleItem, Trip } from '@/domain/types';

/**
 * 하루 일정 한 칸의 종류(색). 24시간 막대와 일정 만들기 시간표가 같은 색을 써요.
 * 색은 plan.module.css의 [data-kind]에 있어요(파스텔).
 */
export type AgendaKind = 'flight' | 'stay' | 'meal' | 'move' | 'sleep' | 'rest' | 'activity';

export const AGENDA_KIND_LABEL: Record<AgendaKind, string> = {
  flight: '항공',
  stay: '숙소',
  meal: '식사',
  move: '이동',
  sleep: '취침',
  rest: '휴식·자유',
  activity: '관광·활동',
};

export function agendaKindOf(place: Pick<Place, 'providerId' | 'category'> | undefined): AgendaKind {
  if (isFlightPlace(place)) return 'flight';
  const block = blockKindOf(place);
  if (block === 'meal') return 'meal';
  if (block === 'move') return 'move';
  if (block === 'sleep') return 'sleep';
  if (block === 'rest' || block === 'free') return 'rest';
  if (place?.category === '숙소') return 'stay';
  if (place?.category === '맛집' || place?.category === '카페') return 'meal';
  return 'activity';
}

/** 항공·숙소·취침은 늘 같은 색, 그 밖의 일정은 하루 안에서 순서대로 서로 다른 파스텔 색을 돌려 써요(일정을 고를 때 한눈에 구분돼요). */
const FIXED_COLOR: Partial<Record<AgendaKind, string>> = { flight: '#f4a9d9', stay: '#c3b1f7', sleep: '#9aa3e6' };
const PALETTE = ['#c9e680', '#9fcdf3', '#f8c08a', '#9fdcc9', '#f7d27a', '#b9c6f5', '#f6b3c4', '#a8e0a0'] as const;

export function itemColors(trip: Pick<Trip, 'places'>, items: readonly ScheduleItem[]): Map<string, string> {
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const colors = new Map<string, string>();
  let next = 0;
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start))) {
    const kind = agendaKindOf(byId.get(item.placeId));
    const fixed = FIXED_COLOR[kind];
    if (fixed) colors.set(item.id, fixed);
    else {
      colors.set(item.id, PALETTE[next % PALETTE.length] ?? PALETTE[0]);
      next += 1;
    }
  }
  return colors;
}