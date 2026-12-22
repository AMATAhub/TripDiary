import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatMonthDay } from '@/domain/date';
import { itemDisplayName, staySpans } from '@/domain/dayPlan';
import { placeById } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { useSkin } from '@/parts';
import { cx } from '@/ui';
import { AGENDA_KIND_LABEL, agendaKindOf, itemColors } from './agendaKind';
import { usePhoneWidth } from './usePhoneWidth';
import styles from './plan.module.css';

const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const DAY = 24 * 60;
/** 손잡이로 옮기는 단위(분): 30분씩 딱딱 맞춰요. 5분 단위 미세 조정은 아래 시작·완료 시각에서 해요. */
const STEP = 30;
/** 칸을 통째로 끌 때의 단위(분): 맞추기 쉽게 30분 눈금에 붙어요 (5분 단위는 시작·완료 칸에서) */
const MOVE_STEP = 30;

/** 일정 만들기에서 정하는 중인 시간(오늘 몫, 분). clash면 이미 일정이 있는 시간과 겹쳐요. */
export interface BarPick {
  from: number;
  to: number;
  clash: boolean;
}

/**
 * 하루 24시간 막대. 일정마다 종류별 색으로 칠하고, 아직 일정이 없는 시간은 회색이에요.
 * 칸에 마우스를 올리거나(포커스) 누르면 아래에 "21:05–23:59 · 항공 · ✈ 7C2157 …"처럼 무엇이 몇 시부터 몇 시까지인지 보여요.
 * 날짜별 일정에서는 보기 전용이에요. 일정 만들기에서는 크게(large) 보여 주고, 정하는 중인 시간(pick)을 겹쳐 칠하며,
 * 회색(빈) 곳을 누르면 그 시각부터 고를 수 있어요(onPickHour).
 */
export function DayBar({
  trip,
  date,
  items,
  pick,
  onPickHour,
  onPickItem,
  onPickChange,
  onPickCommit,
  onOpenDay,
  large,
  compact = false,
}: {
  trip: Trip;
  date: string;
  items: readonly ScheduleItem[];
  pick?: BarPick | null;
  onPickHour?: (hour: number) => void;
  /** 일정 칸을 누르면 그 일정의 시간을 다시 골라요 (일정 만들기에서만, 고정된 일정도) */
  onPickItem?: (itemId: string) => void;
  /**
   * 고른 칸 양 끝의 좌우 화살표 손잡이를 끌거나 화살표 키로 옮길 때('from'·'to'),
   * 또는 고른 칸 가운데를 잡고 통째로 끌 때('move', 길이는 그대로·30분 단위)
   */
  onPickChange?: (from: number, to: number, edge: 'from' | 'to' | 'move') => void;
  /** 손잡이를 놓았을 때 (겹치는지 확인해요) */
  onPickCommit?: () => void;
  /** 날짜별 일정에서: 막대 전체가 버튼이 되어, 누르면 그날 일정 만들기로 가요 (칸은 마우스를 올리면 설명만 보여요) */
  onOpenDay?: () => void;
  large?: boolean;
  /** 폰 좁은 화면: 고른 칸이 없으면 안내 줄을 비워요(일정 줄이 첫 화면에 보이게). 여행지에 머무는 숙소는 그대로 알려요 */
  compact?: boolean;
}) {
  const [active, setActive] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // 폰 안내 문구는 새 디자인에서만 바꿔요(옛 디자인은 예전 글 그대로)
  const planSkin = useSkin('plan.summary');
  const narrow = usePhoneWidth();
  const phone = narrow && planSkin === 'tripi';
  const [dragging, setDragging] = useState<'from' | 'to' | 'move' | null>(null);
  // 손잡이를 잡은 곳과 칸 끝 사이 거리(px): 끌 때 칸 끝이 튀지 않게 빼 줘요
  const grabOffset = useRef(0);
  // 칸 통째로 끌기: 잡은 곳의 x(px)와 그때의 시작·길이(분)
  const moveStart = useRef<{ x: number; from: number; length: number } | null>(null);
  const moveProps = {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!pick || !onPickChange || (event.button !== 0 && event.pointerType === 'mouse')) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      moveStart.current = { x: event.clientX, from: pick.from, length: pick.to - pick.from };
      setDragging('move');
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      // 끄는 중인지는 ref로 봐요: 누른 직후 다시 그리기 전에 빠르게 움직여도 놓치지 않게
      const start = moveStart.current;
      const rect = trackRef.current?.getBoundingClientRect();
      if (!start || !rect || rect.width <= 0 || !onPickChange) return;
      // 포인터가 움직인 만큼(분) 옮기고 30분 눈금에 맞춰요. 길이는 그대로, 0~24시 밖으로는 안 나가요.
      const shifted = start.from + ((event.clientX - start.x) / rect.width) * DAY;
      const from = Math.min(DAY - start.length, Math.max(0, Math.round(shifted / MOVE_STEP) * MOVE_STEP));
      if (from !== pick?.from) onPickChange(from, from + start.length, 'move');
    },
    onPointerUp: () => {
      if (!moveStart.current) return;
      moveStart.current = null;
      setDragging(null);
      onPickCommit?.();
    },
    onPointerCancel: () => {
      moveStart.current = null;
      setDragging(null);
    },
    onClick: (event: ReactMouseEvent) => event.stopPropagation(),
  };
  /** 포인터 위치 → 분 (5분 단위, 0~24시) */
  const minuteAt = (clientX: number): number | null => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return null;
    const raw = ((clientX - rect.left) / rect.width) * DAY;
    return Math.min(DAY, Math.max(0, Math.round(raw / STEP) * STEP));
  };
  const moveEdge = (edge: 'from' | 'to', minute: number) => {
    if (!pick || !onPickChange) return;
    if (edge === 'from') onPickChange(Math.min(minute, pick.to - STEP), pick.to, edge);
    else onPickChange(pick.from, Math.max(minute, pick.from + STEP), edge);
  };
  const handleProps = (edge: 'from' | 'to') => ({
    onPointerDown: (event: ReactPointerEvent<HTMLSpanElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect = trackRef.current?.getBoundingClientRect();
      grabOffset.current = rect && pick ? event.clientX - (rect.left + (rect.width * (edge === 'from' ? pick.from : pick.to)) / DAY) : 0;
      event.currentTarget.focus({ preventScroll: true });
      setDragging(edge);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLSpanElement>) => {
      if (dragging !== edge) return;
      const minute = minuteAt(event.clientX - grabOffset.current);
      if (minute !== null) moveEdge(edge, minute);
    },
    onPointerUp: () => {
      if (dragging !== edge) return;
      setDragging(null);
      onPickCommit?.();
    },
    onPointerCancel: () => setDragging(null),
    onClick: (event: ReactMouseEvent) => event.stopPropagation(),
    onKeyDown: (event: ReactKeyboardEvent<HTMLSpanElement>) => {
      if (!pick) return;
      const delta = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -120, PageUp: 120 }[event.key];
      if (delta === undefined) return;
      event.preventDefault();
      // 30분 눈금에 맞춰 옮겨요 (13:20에서 ← 는 13:00, → 는 13:30)
      const value = edge === 'from' ? pick.from : pick.to;
      const snapped = delta < 0 ? Math.ceil(value / STEP) * STEP + delta : Math.floor(value / STEP) * STEP + delta;
      moveEdge(edge, Math.min(DAY, Math.max(0, snapped)));
    },
  });
  const colors = itemColors(trip, items);
  const segments = items
    .map((item) => {
      const place = placeById(trip, item.placeId);
      const start = toMin(item.start);
      const end = item.end >= '23:59' ? DAY : Math.max(start + 15, toMin(item.end));
      const kind = agendaKindOf(place);
      return { id: item.id, start, end, kind, text: `${item.start}–${item.end === '23:59' ? '24:00' : item.end} · ${AGENDA_KIND_LABEL[kind]} · ${itemDisplayName(trip, item)}` };
    })
    .sort((a, b) => a.start - b.start);
  // 머무는 숙소는 막대 아래 얇은 줄로 보여요 (일정 칸은 그대로 회색이라 그 시간에 다른 일정을 넣을 수 있어요)
  const stays = staySpans(trip, date).map((span) => ({ ...span, id: `stay-${span.placeId}`, text: stayText(span) }));
  const shown = segments.find((segment) => segment.id === active) ?? stays.find((span) => span.id === active);
  const ticks = large ? [3, 6, 9, 12, 15, 18, 21] : [6, 12, 18];
  const scale = large ? [0, 3, 6, 9, 12, 15, 18, 21, 24] : [0, 6, 12, 18, 24];
  // 폰에는 마우스가 없어서 "올리면" 대신 누르는 것만 알려 줘요
  const hint = onOpenDay
    ? phone
      ? '막대를 누르면 이날 일정 만들기로 가요'
      : '칸에 마우스를 올리면 일정이 보여요 · 막대를 누르면 이날 일정 만들기로 가요'
    : `${phone ? '칸을 누르면' : '칸에 마우스를 올리거나 누르면'} 일정이 보여요${large ? ' · 회색은 아직 일정이 없는 시간이에요' : ''}`;
  const emptyHint = large ? '아직 일정이 없어요 · 회색은 아직 일정이 없는 시간이에요' : '아직 일정이 없어요';
  const stayHint = stays.length > 0 ? `숙소 ${stays.map((span) => span.name).join(', ')}에 머무는 날이에요 · 아직 다른 일정은 없어요` : null;
  const caption = shown ? shown.text : compact ? (segments.length === 0 ? stayHint : null) : segments.length > 0 ? hint : (stayHint ?? emptyHint);
  const onTrack = (event: ReactMouseEvent<HTMLDivElement>) => {
    // 일정 칸(버튼)이 아닌 회색 빈 곳을 눌렀을 때만
    if (!onPickHour || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    onPickHour(Math.min(23, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 24))));
  };
  return (
    <div className={cx(styles.dayBar, large && styles.dayBarLarge)}>
      {/* 키보드·화면 읽기는 아래 시작·완료 시각으로 정해요. 막대의 빈 곳 누르기는 마우스·터치 지름길이에요. */}
      <div className={styles.dayBarTrackWrap}>
        {onOpenDay ? (
          // 막대 전체를 한 버튼으로: 안에 다른 버튼을 두지 않아요(칸은 마우스를 올리면 설명만)
          <button
            type="button"
            className={cx(styles.dayBarTrack, styles.dayBarTrackOpen)}
            aria-label={`${formatMonthDay(date)} 일정 만들기로 가기${segments.length > 0 ? ` · ${segments.map((segment) => segment.text).join(', ')}` : ''}`}
            title="눌러서 이날 일정 만들기"
            onMouseLeave={() => setActive(null)}
            onClick={onOpenDay}
          >
            {ticks.map((hour) => (
              <span key={hour} className={styles.dayBarTick} style={{ left: `${(hour / 24) * 100}%` }} aria-hidden="true" />
            ))}
            {segments.map((segment) => (
              <span
                key={segment.id}
                aria-hidden="true"
                className={cx(styles.dayBarSeg, segment.id === active && styles.dayBarSegActive)}
                data-kind={segment.kind}
                style={{ left: `${(segment.start / DAY) * 100}%`, width: `${((segment.end - segment.start) / DAY) * 100}%`, '--kind': colors.get(segment.id) } as CSSProperties}
                onMouseEnter={() => setActive(segment.id)}
              />
            ))}
          </button>
        ) : (
        <div ref={trackRef} className={cx(styles.dayBarTrack, onPickHour && styles.dayBarTrackPickable)} role="group" aria-label={`${formatMonthDay(date)} 24시간 일정 막대`} onMouseLeave={() => setActive(null)} onClick={onTrack}>
          {ticks.map((hour) => (
            <span key={hour} className={styles.dayBarTick} style={{ left: `${(hour / 24) * 100}%` }} aria-hidden="true" />
          ))}
          {segments.map((segment) => (
            <button
              key={segment.id}
              type="button"
              className={cx(styles.dayBarSeg, segment.id === active && styles.dayBarSegActive)}
              data-kind={segment.kind}
              style={{ left: `${(segment.start / DAY) * 100}%`, width: `${((segment.end - segment.start) / DAY) * 100}%`, '--kind': colors.get(segment.id) } as CSSProperties}
              aria-label={segment.text}
              aria-pressed={segment.id === active}
              onMouseEnter={() => setActive(segment.id)}
              onFocus={() => setActive(segment.id)}
              title={onPickItem ? '눌러서 시간 다시 고르기' : undefined}
              onClick={() => {
                if (onPickItem) onPickItem(segment.id);
                else setActive((current) => (current === segment.id ? null : segment.id));
              }}
            />
          ))}
        </div>
        )}
        {pick && pick.to > pick.from ? (
          // 고른 칸은 막대 위에 겹쳐 그려요(막대 밖으로 손잡이가 나오도록 막대와 따로). 양 끝 좌우 화살표 손잡이를 끌어 시각을 바꿔요.
          // 가운데를 잡고 끌면 길이 그대로 통째로 옮겨요(마우스·터치 지름길. 키보드는 손잡이·시작·완료 칸으로).
          <div
            className={cx(styles.dayBarPick, onPickChange && styles.dayBarPickMovable, pick.clash && styles.dayBarPickClash, dragging && styles.dayBarPickDragging, dragging === 'move' && styles.dayBarPickMoving)}
            style={{ left: `${(pick.from / DAY) * 100}%`, width: `${((pick.to - pick.from) / DAY) * 100}%` }}
            data-testid="day-bar-pick"
            title={onPickChange ? '끌어서 시간 옮기기' : undefined}
            {...(onPickChange ? moveProps : {})}
          >
            {onPickChange
              ? (['from', 'to'] as const).map((edge) => {
                  const value = edge === 'from' ? pick.from : pick.to;
                  return (
                    <span
                      key={edge}
                      role="slider"
                      tabIndex={0}
                      className={cx(styles.dayBarHandle, edge === 'from' ? styles.dayBarHandleFrom : styles.dayBarHandleTo, dragging === edge && styles.dayBarHandleActive)}
                      aria-label={edge === 'from' ? '시작 시각 끌어서 바꾸기' : '완료 시각 끌어서 바꾸기'}
                      aria-valuemin={0}
                      aria-valuemax={DAY}
                      aria-valuenow={value}
                      aria-valuetext={clock(value)}
                      {...handleProps(edge)}
                    >
                      {/* 누르는 곳은 24px로 넉넉하게, 보이는 상자는 작게 */}
                      <span className={styles.dayBarGrip} aria-hidden="true">
                        {edge === 'from' ? <ChevronLeft size={12} strokeWidth={2.6} /> : <ChevronRight size={12} strokeWidth={2.6} />}
                      </span>
                    </span>
                  );
                })
              : null}
          </div>
        ) : null}
      </div>
      {stays.length > 0 ? (
        <div className={styles.dayBarStays} role="group" aria-label={`${formatMonthDay(date)} 머무는 숙소`}>
          {stays.map((span) => (
            <button
              key={span.id}
              type="button"
              className={cx(styles.dayBarStay, span.id === active && styles.dayBarSegActive)}
              style={{ left: `${(span.from / DAY) * 100}%`, width: `${((span.to - span.from) / DAY) * 100}%` }}
              aria-label={span.text}
              aria-pressed={span.id === active}
              onMouseEnter={() => setActive(span.id)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(span.id)}
              onClick={() => setActive((current) => (current === span.id ? null : span.id))}
            />
          ))}
        </div>
      ) : null}
      <div className={styles.dayBarScale} aria-hidden="true">
        {/* 숫자를 눈금과 같은 위치(%)에 두고 가운데를 맞춰요 (양 끝 0·24는 막대 안쪽으로 붙여요) */}
        {scale.map((hour) => (
          <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
            {hour}
          </span>
        ))}
      </div>
      {caption === null ? null : (
        <p className={styles.dayBarCaption} aria-live="polite">
          {caption}
        </p>
      )}
    </div>
  );
}

const clock = (minutes: number) => (minutes >= DAY ? '24:00' : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);

/** "15:00–24:00 · 숙소 · 헤난알로나 (체크인)" */
export function stayText(span: { from: number; to: number; name: string; part: 'in' | 'out' | 'both' | 'stay' }): string {
  const part = span.part === 'in' ? ' (체크인)' : span.part === 'out' ? ' (체크아웃)' : span.part === 'both' ? ' (당일)' : ' (머무는 중)';
  return `${clock(span.from)}–${clock(span.to)} · 숙소 · ${span.name}${part}`;
}
