import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';
import { BedDouble, ChevronDown, Plus } from 'lucide-react';
import { type LocalDate, formatMonthDay, formatMonthDayWeek, formatDayNumber } from '@/domain/date';
import { type Conflict } from '@/domain/schedule';
import { staySpans } from '@/domain/dayPlan';
import { placeById } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { Button, IconButton, cx } from '@/ui';
import { daySummary } from './dayCollapse';
import { DayBar, stayText } from './DayBar';
import { ScheduleRow, scheduleItemName } from './ScheduleRow';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

interface DragState {
  id: string;
  pointerId: number;
  startY: number;
  dy: number;
  /** 끌기 시작할 때 각 줄의 세로 중심 */
  mids: number[];
  from: number;
  over: number;
}

/** 앞 일정 이름(일정 사이 "넣기" 버튼을 읽어 줄 때) */
const itemName = (trip: Trip, item: ScheduleItem | undefined) => (item ? scheduleItemName(trip, item, placeById(trip, item.placeId)) : undefined);

/**
 * 하루 일정. 손잡이를 끌어 순서를 바꾸고(포인터), 키보드는 손잡이에서 위·아래 화살표 또는 위로/아래로 버튼을 써요.
 * 고정한 일정은 끌 수 없고 시각도 그대로예요.
 * 내가 정한 일정만 보여요. 아직 정하지 않은 시간은 여기서 채우지 않고 "일정 만들기"에서 시간을 정해 넣어요(날짜 옆 막대에서는 회색).
 */
export function DayTimeline({
  trip,
  date,
  dayNumber,
  items,
  conflicts,
  actions,
  selectedPlaceId,
  onSelect,
  collapsed,
  onToggle,
  onMake,
  onOpen,
  onAdd,
  onInsertAt,
  compact,
}: {
  trip: Trip;
  date: LocalDate;
  dayNumber: number | null;
  items: ScheduleItem[];
  conflicts: Map<string, Conflict[]>;
  actions: PlanActions;
  selectedPlaceId: string | undefined;
  onSelect: (placeId: string) => void;
  /** 접힌 날은 한 줄 요약만 보여요 (일정은 그대로 있어요) */
  collapsed: boolean;
  onToggle: () => void;
  /** 그날로 맞춘 "일정 만들기"로 가요 (하루 막대를 누르거나, 일정이 없는 날의 링크) */
  onMake?: () => void;
  /** 일정 줄을 누르면 팝업을 열어요 */
  onOpen: (id: string) => void;
  /** 담은 장소 창을 열어 이날 빈 시간에 넣어요(플래그 plan.quickAdd). 없으면 버튼을 두지 않아요 */
  onAdd?: () => void;
  /** 폰 좁은 화면: 막대 아래 쓰는 법 안내를 빼요 (막대는 그대로 눌려요) */
  compact?: boolean;
  /** 일정 사이 "넣기": 그날 index번째 자리에 넣어요(플래그 plan.insertBetween) */
  onInsertAt?: (index: number) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const movable = items.filter((item) => !item.fixed);
  const headingId = `day-${date}`;
  const bodyId = `day-body-${date}`;
  // 이날 머무는 숙소 (체크인~체크아웃 사이): 목록 위 한 줄과 접힌 요약에 보여요
  const stays = dayNumber === null ? [] : staySpans(trip, date);

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const list = listRef.current;
    if (!list) return;
    const rows = [...list.querySelectorAll<HTMLElement>(':scope > li[data-item-id]')];
    const mids = rows.map((row) => {
      const rect = row.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    const from = items.findIndex((item) => item.id === id);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    setDrag({ id, pointerId: event.pointerId, startY: event.clientY, dy: 0, mids, from, over: from });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLOListElement>) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = event.clientY - drag.startY;
    const center = (drag.mids[drag.from] ?? 0) + dy;
    let over = 0;
    drag.mids.forEach((mid, index) => {
      if (index !== drag.from && mid < center) over += 1;
    });
    setDrag({ ...drag, dy, over });
  };

  const finish = (event: ReactPointerEvent<HTMLOListElement>, cancel: boolean) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const current = drag;
    setDrag(null);
    if (cancel || current.over === current.from) return;
    const order = items.map((item) => item.id).filter((id) => id !== current.id);
    order.splice(current.over, 0, current.id);
    const fixedIds = new Set(items.filter((item) => item.fixed).map((item) => item.id));
    actions.reorderDay(date, order.filter((id) => !fixedIds.has(id)), current.id);
  };

  const dropMarkFor = (index: number): 'before' | 'after' | null => {
    if (!drag || drag.over === drag.from) return null;
    const others = items.map((_, i) => i).filter((i) => i !== drag.from);
    const target = others[drag.over];
    if (index === target) return 'before';
    if (drag.over === others.length && index === others[others.length - 1]) return 'after';
    return null;
  };

  return (
    <section className={styles.day} aria-labelledby={headingId}>
      <div className={styles.dayHead}>
        <h3 className={styles.dayTitle} id={headingId}>
          {dayNumber ? <span className={styles.dayNumber}>{formatDayNumber(dayNumber)}</span> : <span className={styles.dayNumberOut}>기간 밖</span>}
          {formatMonthDayWeek(date)}
          <span className={styles.dayCount}>{items.length > 0 ? `${items.length}곳` : ''}</span>
        </h3>
        {/* 날짜 옆 24시간 막대: 마우스를 올리면 어떤 일정이 몇 시부터 몇 시까지인지 보이고, 누르면 그날 일정 만들기로 가요 */}
        <DayBar trip={trip} date={date} items={items} onOpenDay={onMake} compact={compact} />
        <IconButton icon={ChevronDown} size="sm" variant="bare" label={`${formatMonthDay(date)} 일정 ${collapsed ? '펴기' : '접기'}`} aria-expanded={!collapsed} aria-controls={bodyId} className={cx(styles.chevron, !collapsed && styles.chevronOpen)} onClick={onToggle} />
      </div>
      {collapsed ? (
        <p className={styles.daySummary}>
          {daySummary(items)}
          {stays.length > 0 ? ` · 숙소 ${stays.map((span) => span.name).join(', ')}` : ''}
        </p>
      ) : null}
      <div id={bodyId} hidden={collapsed}>
        {stays.map((span) => (
          <p key={span.placeId} className={styles.stayLine}>
            <BedDouble size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>{stayText(span).split(' · ')[0]}</strong> · 숙소 · {span.name}
              {span.part === 'in' ? ' · 체크인' : span.part === 'out' ? ' · 체크아웃' : span.part === 'both' ? ' · 당일' : ' · 머무는 중'}
            </span>
          </p>
        ))}
        {items.length === 0 ? (
          <div className={styles.dayEmpty}>
            <p>
              아직 정한 일정이 없어요.{' '}
              {onMake ? (
                <button type="button" className={styles.inlineLink} onClick={onMake}>
                  일정 만들기에서 시간 정하기
                </button>
              ) : null}
            </p>
            {onAdd ? (
              <Button size="sm" icon={Plus} onClick={onAdd} aria-label={`${formatMonthDay(date)}에 장소 넣기`}>
                장소 넣기
              </Button>
            ) : null}
          </div>
        ) : (
          <ol className={cx(styles.timeline, drag && styles.timelineDragging)} aria-label={`${formatMonthDay(date)} 하루 목록`} ref={listRef} onPointerMove={onPointerMove} onPointerUp={(event) => finish(event, false)} onPointerCancel={(event) => finish(event, true)}>
            {items.map((item) => {
              const index = items.findIndex((candidate) => candidate.id === item.id);
              const movableIndex = movable.findIndex((candidate) => candidate.id === item.id);
              const place = placeById(trip, item.placeId);
              return (
                <ScheduleRow
                  key={item.id}
                  trip={trip}
                  item={item}
                  place={place}
                  conflicts={conflicts.get(item.id) ?? []}
                  actions={actions}
                  selected={!!place && place.id === selectedPlaceId}
                  onSelect={onSelect}
                  canUp={!item.fixed && movableIndex > 0}
                  canDown={!item.fixed && movableIndex >= 0 && movableIndex < movable.length - 1}
                  dragging={drag?.id === item.id}
                  dragOffset={drag?.id === item.id ? drag.dy : 0}
                  dropMark={dropMarkFor(index)}
                  onHandlePointerDown={onHandlePointerDown}
                  onOpen={onOpen}
                  previousName={index > 0 ? itemName(trip, items[index - 1]) : undefined}
                  onInsertBefore={onInsertAt && index > 0 ? () => onInsertAt(index) : undefined}
                />
              );
            })}
          </ol>
        )}
        {items.length > 0 && onAdd ? (
          <button type="button" className={styles.dayAdd} onClick={onAdd}>
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            {dayNumber ? formatDayNumber(dayNumber) : formatMonthDay(date)}에 장소 넣기
          </button>
        ) : null}
      </div>
    </section>
  );
}
