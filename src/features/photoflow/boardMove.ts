/**
 * 흐름 이동(FlowMove) → 그림 여행 지도(TravelBoardMap)의 이동 스티커·읽기 글.
 * 미리보기("여행 흐름 지도")와 다이어리("사진 동선")가 같이 써요.
 */
import { type LocalDate, formatDayNumber, formatMonthDay } from '@/domain/date';
import { type LatLng, haversineKm } from '@/domain/geo';
import { type FlowMove, moveMode } from '@/domain/photoFlow';
import type { BoardMove } from '@/ui/TravelBoardMap';
import { moveText } from './flowEdit';

const kmText = (km: number) => (km >= 10 ? Math.round(km) : Math.round(km * 10) / 10);

/**
 * i번째 → i+1번째 이동.
 * - 같은 날: 추정한 수단 스티커 + "약 1.8 km · 2시간 · 걸어서(추정)"
 * - 날이 바뀜: 비행이 아니면 밤(초승달) 스티커 + "하룻밤 지나 다음 날로 이어져요"
 * - 날이 바뀌는데 이동 기록이 없으면: 두 곳의 자리로 봐서 비행이면(엔진과 같은 규칙: 아주 멀거나 바다를 건넘) 비행(추정), 아니면 밤
 */
export function boardMove(move: Pick<FlowMove, 'km' | 'minutes' | 'mode' | 'approx'> | undefined, dayChange: boolean, between?: { from: LatLng; to: LatLng }): BoardMove | undefined {
  if (move) {
    if (dayChange && move.mode !== 'flight') {
      return { mode: 'night', text: `하룻밤 지나 다음 날로 이어져요${move.km >= 1 && !move.approx ? ` · 약 ${kmText(move.km)} km` : ''}` };
    }
    return { mode: move.mode, text: moveText(move) };
  }
  if (!dayChange) return undefined;
  const km = between ? haversineKm(between.from, between.to) : 0;
  if (between && moveMode(km, 0, between.from, between.to) === 'flight') {
    return { mode: 'flight', text: `약 ${Math.round(km)} km · 비행(추정)` };
  }
  return { mode: 'night', text: '하룻밤 지나 다음 날로 이어져요' };
}

/** 도장 글: 여행 몇째 날이면 "2일 차" + "11월 21일", 여행 전이면 날짜만 */
export function boardDayLabel(firstDate: LocalDate | undefined, date: LocalDate): { dayLabel: string; daySub?: string } {
  const days = firstDate ? Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${firstDate}T00:00:00Z`)) / 86_400_000) + 1 : 0;
  return days >= 1 ? { dayLabel: formatDayNumber(days), daySub: formatMonthDay(date) } : { dayLabel: formatMonthDay(date) };
}
