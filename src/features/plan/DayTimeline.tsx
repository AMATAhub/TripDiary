import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { type LocalDate, formatMonthDay, formatMonthDayWeek, formatDayNumber } from '@/domain/date';
import { type Conflict } from '@/domain/schedule';
import { placeById } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { IconButton, cx } from '@/ui';
import { daySummary } from './dayCollapse';
import { ScheduleRow } from './ScheduleRow';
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

/**
 * 하루 일정. 손잡이를 끌어 순서를 바꾸고(포인터), 키보드는 손잡이에서 위·아래 화살표 또는 위로/아래로 버튼을 써요.
 * 고정한 일정은 끌 수 없고 시각도 그대로예요.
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
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const movable = items.filter((item) => !item.fixed);
  const headingId = `day-${date}`;
  const bodyId = `day-body-${date}`;

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const list = listRef.current;
    if (!list) return;
    const rows = [...list.querySelectorAll<HTMLElement>(':scope > li')];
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
        <IconButton icon={ChevronDown} size="sm" variant="bare" label={`${formatMonthDay(date)} 일정 ${collapsed ? '펴기' : '접기'}`} aria-expanded={!collapsed} aria-controls={bodyId} className={cx(styles.chevron, !collapsed && styles.chevronOpen)} onClick={onToggle} />
      </div>
      {collapsed ? <p className={styles.daySummary}>{daySummary(items)}</p> : null}
      <div id={bodyId} hidden={collapsed}>
        {items.length === 0 ? (
          <p className={styles.dayEmpty}>이날은 아직 비어 있어요. 담은 장소에서 "일정에 넣기"를 눌러 보세요.</p>
        ) : (
          <ol className={cx(styles.timeline, drag && styles.timelineDragging)} ref={listRef} onPointerMove={onPointerMove} onPointerUp={(event) => finish(event, false)} onPointerCancel={(event) => finish(event, true)}>
            {items.map((item, index) => {
              const movableIndex = movable.findIndex((entry) => entry.id === item.id);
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
                />
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
