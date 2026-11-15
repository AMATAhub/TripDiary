import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type LocalDate, addMonths, formatFullDate, parseDate, startOfMonth, weekdayKo } from '@/domain/date';
import { LIMITS } from '@/domain/types';
import { IconButton, cx } from '@/ui';
import {
  type CalendarKey,
  type RangeSelection,
  dragRange,
  isMonthVisible,
  monthWeeks,
  moveFocus,
  pickDate,
  previewRange,
  revealMonth,
} from './model';
import styles from './editor.module.css';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const NAV_KEYS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** 화면 폭에 따라 한 달/두 달 */
function useMonthCount(): 1 | 2 {
  const query = '(max-width: 650px)';
  const [narrow, setNarrow] = useState(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow ? 1 : 2;
}

interface Props {
  value: RangeSelection;
  onChange: (value: RangeSelection) => void;
  today: LocalDate;
  /** 상태 안내(최대 일수 초과 등)를 위로 알려요 */
  onClamp?: () => void;
  describedBy?: string;
  invalid?: boolean;
  /** 아직 날짜를 고르지 않았어요. 기본 범위를 칠하지 않아요. */
  empty?: boolean;
}

/**
 * 두 달 범위 달력.
 * 선택: 시작일 → 종료일 클릭 / 포인터 드래그(마우스·터치) / 키보드(방향키 이동, Enter·Space 선택, PageUp·PageDown 달 이동, Esc 선택 중단).
 */
export function RangeCalendar({ value, onChange, today, onClamp, describedBy, invalid, empty }: Props) {
  const monthCount = useMonthCount();
  const [view, setView] = useState<LocalDate>(() => startOfMonth(value.start));
  const [focusDate, setFocusDate] = useState<LocalDate>(value.start);
  const [hover, setHover] = useState<LocalDate | null>(null);
  const [dragging, setDragging] = useState<{ anchor: LocalDate; current: LocalDate; moved: boolean } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);
  const dragRef = useRef<{ anchor: LocalDate; current: LocalDate; moved: boolean; pointerId: number } | null>(null);

  const first = isMonthVisible(focusDate, view, monthCount) ? view : revealMonth(focusDate, view, monthCount);
  const shown = useMemo(() => Array.from({ length: monthCount }, (_, index) => addMonths(first, index)), [first, monthCount]);

  // 보이는 달 안에 있는 날로 탭 순서를 잡아요 (롤링 tabindex)
  const tabDate = isMonthVisible(focusDate, first, monthCount) ? focusDate : isMonthVisible(value.start, first, monthCount) ? value.start : first;

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focusDate}"]`)?.focus();
  }, [focusDate, first]);

  const live = dragging && dragging.moved ? dragRange(dragging.anchor, dragging.current).range : null;
  const shownRange = live ? { start: live.start, end: live.end } : empty ? { start: '9999-12-31', end: '0000-01-01' } : previewRange(value, value.picking ? (hover ?? focusDate) : null);
  const picking = value.picking && !live;

  const apply = (result: { range: RangeSelection; clamped: boolean }) => {
    onChange(result.range);
    if (result.clamped) onClamp?.();
  };

  const moveView = (delta: number) => {
    setView(addMonths(first, delta));
    // 포커스한 날이 새 화면 밖이면 같은 상대 위치의 날로 옮겨요
    setFocusDate((current) => (isMonthVisible(current, addMonths(first, delta), monthCount) ? current : addMonths(current, delta)));
  };

  const dateFromPoint = (x: number, y: number): LocalDate | null => {
    const element = document.elementFromPoint(x, y);
    const cell = element?.closest<HTMLElement>('[data-date]');
    return cell?.dataset.date ?? null;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    const date = cell?.dataset.date;
    if (!date) return;
    dragRef.current = { anchor: date, current: date, moved: false, pointerId: event.pointerId };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 일부 환경에서는 포인터 캡처가 안 돼요. 드래그는 그대로 동작해요. */
    }
    setFocusDate(date);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const date = dateFromPoint(event.clientX, event.clientY);
    if (!drag) {
      if (value.picking && event.pointerType === 'mouse') setHover(date);
      return;
    }
    if (event.pointerId !== drag.pointerId || !date) return;
    if (date !== drag.current || drag.moved) {
      drag.current = date;
      drag.moved = drag.moved || date !== drag.anchor;
      setDragging({ anchor: drag.anchor, current: date, moved: drag.moved });
    }
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    setDragging(null);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* 이미 풀렸어요 */
    }
    if (cancelled) return;
    const date = dateFromPoint(event.clientX, event.clientY) ?? drag.current;
    if (drag.moved || date !== drag.anchor) apply(dragRange(drag.anchor, date));
    else apply(pickDate(value, drag.anchor));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && value.picking) {
      event.preventDefault();
      onChange({ ...value, picking: false });
      return;
    }
    if (!NAV_KEYS.has(event.key)) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    const from = target?.dataset.date;
    if (!from) return;
    event.preventDefault();
    const next = moveFocus(from, event.key as CalendarKey, event.shiftKey);
    wantFocus.current = true;
    setFocusDate(next);
    setView(revealMonth(next, first, monthCount));
  };

  const onDayClick = (event: React.MouseEvent<HTMLButtonElement>, date: LocalDate) => {
    // 포인터로 누른 것은 pointerup에서 처리했어요. 키보드(Enter·Space)만 여기서 처리해요.
    if (event.detail !== 0) return;
    apply(pickDate(value, date));
  };

  return (
    <div className={cx(styles.calendar, invalid && styles.calendarInvalid)}>
      <div className={styles.calNav}>
        <IconButton icon={ChevronLeft} label="이전 달" size="sm" variant="bare" onClick={() => moveView(-1)} />
        <p className={styles.calHint} id={describedBy}>
          {picking ? '돌아오는 날을 눌러 주세요. 같은 날을 다시 누르면 당일 여행이에요.' : '떠나는 날과 돌아오는 날을 차례로 누르거나, 날짜 위를 끌어서 고르세요.'}
        </p>
        <IconButton icon={ChevronRight} label="다음 달" size="sm" variant="bare" onClick={() => moveView(1)} />
      </div>
      <div
        ref={gridRef}
        className={cx(styles.months, monthCount === 1 && styles.monthsOne)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        {shown.map((month) => {
          const { y, m } = parseDate(month);
          return (
            <div key={month} className={styles.month}>
              <p className={styles.monthTitle} id={`cal-${month}`}>
                {y}년 {m}월
              </p>
              <table className={styles.weeks} role="grid" aria-labelledby={`cal-${month}`}>
                <thead>
                  <tr>
                    {WEEKDAYS.map((label) => (
                      <th key={label} scope="col" className={styles.weekday} abbr={`${label}요일`}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthWeeks(month).map((week, rowIndex) => (
                    <tr key={rowIndex}>
                      {week.map((date, columnIndex) => {
                        if (!date) return <td key={columnIndex} className={styles.dayEmpty} />;
                        const inRange = date >= shownRange.start && date <= shownRange.end;
                        const isStart = date === shownRange.start;
                        const isEnd = date === shownRange.end;
                        const day = parseDate(date).d;
                        const role = isStart && isEnd ? '당일' : isStart ? '출발' : isEnd ? '도착' : '';
                        return (
                          <td
                            key={date}
                            className={cx(styles.dayCell, inRange && styles.inRange, isStart && styles.rangeStart, isEnd && styles.rangeEnd, columnIndex === 0 && styles.weekFirst, columnIndex === 6 && styles.weekLast)}
                            role="gridcell"
                            aria-selected={inRange}
                          >
                            <button
                              type="button"
                              className={cx(styles.day, (isStart || isEnd) && styles.dayEdge, date === today && styles.dayToday)}
                              data-date={date}
                              tabIndex={date === tabDate ? 0 : -1}
                              aria-label={`${day} ${weekdayKo(date)}요일, ${formatFullDate(date)}${role ? `, ${role}` : ''}${date === today ? ', 오늘' : ''}`}
                              aria-current={date === today ? 'date' : undefined}
                              onClick={(event) => onDayClick(event, date)}
                              onFocus={() => setFocusDate(date)}
                            >
                              {day}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      <p className="sr-only" role="status">
        {empty ? '아직 고른 날짜가 없어요.' : `${formatFullDate(value.start)}부터 ${formatFullDate(value.end)}까지${picking ? ', 돌아오는 날을 고르는 중' : ' 선택됨'}`}
      </p>
      <p className={styles.calFoot}>
        최대 {LIMITS.maxTripDays}일까지 고를 수 있어요.
      </p>
    </div>
  );
}
