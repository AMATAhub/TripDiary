import { type PointerEvent as ReactPointerEvent, type KeyboardEvent, useState } from 'react';
import { ArrowDown, ArrowUp, Clock3, GripVertical, Lock, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { type LocalDate, eachDate, formatDuration, formatMonthDayWeek, timeToMinutes, formatDayNumber } from '@/domain/date';
import { fieldPath } from '@/data/hooks';
import { stayRoleOf } from '@/domain/dayPlan';
import { type Conflict, displayTravel } from '@/domain/schedule';
import type { Place, ScheduleItem, Trip } from '@/domain/types';
import { PresenceCell, usePresenceRow } from '@/features/collab-presence';
import { Button, Chip, Icon, IconButton, SelectField, cx } from '@/ui';
import { NumberDraftField, TimeField } from './fields';
import { RenameField } from './RenameField';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

interface Props {
  trip: Trip;
  item: ScheduleItem;
  place: Place | undefined;
  /** 확인할 점(겹침 등). 일정 줄에는 문구를 보여 주지 않아요 — 위 "확인할 점" 칸에서 모아 봐요. */
  conflicts: readonly Conflict[];
  actions: PlanActions;
  selected: boolean;
  onSelect: (placeId: string) => void;
  canUp: boolean;
  canDown: boolean;
  dragging: boolean;
  dropMark: 'before' | 'after' | null;
  dragOffset: number;
  onHandlePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
}

/** 일정 한 줄: 시각 · 장소 · 이동 시간(직접 입력/추정) · 고정 · 위로/아래로 · 끌어 놓기 · 수정 · 지우기 */
export function ScheduleRow({ trip, item, place, actions, selected, onSelect, canUp, canDown, dragging, dropMark, dragOffset, onHandlePointerDown }: Props) {
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // 숙소 일정은 "선사이드 호텔 체크아웃"처럼 체크인·체크아웃을 붙여요
  const role = stayRoleOf(trip, item);
  const name = place ? (role ? `${place.name} ${role}` : place.name) : '장소 없는 일정';
  const travel = displayTravel(trip, item);
  const duration = timeToMinutes(item.end) - timeToMinutes(item.start);
  const reserved = !!place && place.reservedDate === item.date && place.reservedTime === item.start;
  const editId = `item-edit-${item.id}`;
  const dates = eachDate(trip.startDate, trip.endDate);
  // 같이 쓰는 여행: 다른 멤버가 이 일정의 칸(이름·시각)을 고치는 중이면 칸이 열려 있을 때는 칸에, 닫혀 있으면 줄에 표시해요
  const presence = usePresenceRow<HTMLLIElement>(fieldPath('schedule', item.id));

  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && canUp) {
      event.preventDefault();
      actions.moveItem(item.id, 'up');
    } else if (event.key === 'ArrowDown' && canDown) {
      event.preventDefault();
      actions.moveItem(item.id, 'down');
    }
  };

  return (
    <li
      ref={presence.ref}
      id={`item-${item.id}`}
      data-item-id={item.id}
      className={cx(styles.row, item.fixed && styles.rowFixed, selected && styles.rowSelected, dragging && styles.rowDragging, dropMark === 'before' && styles.dropBefore, dropMark === 'after' && styles.dropAfter, presence.className)}
      style={dragging || presence.style ? { ...presence.style, ...(dragging ? { transform: `translateY(${dragOffset}px)` } : null) } : undefined}
      {...presence.props}
    >
      {presence.overlay}
      {presence.description}
      {/* 추정할 수 없는 이동(좌표 없음·너무 멂)은 시간을 지어내지 않고 줄도 비워 둬요(PRD AC-ID3-1). 직접 넣으려면 시간·날짜 수정에서 입력해요. */}
      {travel && travel.minutes !== null ? (
        <div className={styles.travel}>
          <span className={styles.travelLine} aria-hidden="true" />
          <span>이동 {travel.minutes}분</span>
          {travel.source === 'user' ? (
            <Chip variant="light" title="직접 입력한 이동 시간이에요.">직접 입력</Chip>
          ) : (
            <>
              <Chip variant="dashed" title="두 장소의 직선거리로 어림한 시간이에요. 실제 길찾기·교통 결과가 아니에요.">추정</Chip>
              <span className={styles.fineNote}>직선거리 기준</span>
            </>
          )}
        </div>
      ) : null}
      <div className={styles.rowMain}>
        {item.fixed ? (
          <span className={styles.handleLocked} title="고정한 일정은 옮기지 않아요">
            <Icon icon={Lock} size={15} />
            <span className="sr-only">고정한 일정</span>
          </span>
        ) : (
          <button type="button" className={styles.handle} aria-label={`${name} 순서 바꾸기. 위아래 화살표 키로 옮겨요`} onPointerDown={(event) => onHandlePointerDown(event, item.id)} onKeyDown={onHandleKey}>
            <Icon icon={GripVertical} size={16} />
          </button>
        )}
        <div className={styles.rowTime}>
          <span className={styles.rowStart}>{item.start}</span>
          <span className={styles.rowEnd}>~ {item.end}</span>
        </div>
        <div className={styles.rowText}>
          {renaming && place ? (
            // 숙소는 장소 이름만 고쳐요(체크인·체크아웃은 그대로 붙어요)
            <RenameField
              value={place.name}
              label={`${name} 이름`}
              presencePath={fieldPath('schedule', item.id, 'name')}
              onSave={(value) => {
                actions.renameItem(item.id, value);
                setRenaming(false);
              }}
              onCancel={() => setRenaming(false)}
            />
          ) : (
            <span className={styles.rowNameLine}>
              <button type="button" className={styles.rowName} onClick={() => place && onSelect(place.id)} aria-pressed={selected}>
                {name}
              </button>
              {place ? <IconButton icon={Pencil} size="sm" variant="bare" label={`${name} 이름 바꾸기`} className={styles.renameButton} onClick={() => setRenaming(true)} /> : null}
            </span>
          )}
          <div className={styles.rowChips}>
            <span className={styles.rowMeta}>
              {place?.category ?? '장소 확인 필요'} · {formatDuration(duration)}
            </span>
            {item.fixed ? <Chip variant="pink" icon={Pin}>고정</Chip> : <Chip variant="lime">계획</Chip>}
            {reserved ? <Chip variant="pink">예약 시각</Chip> : null}
            {!item.fixed && item.timeSource === 'user' ? (
              <Chip onClick={() => actions.releaseTime(item.id)} ariaLabel={`${name}: 직접 정한 시각이에요. 눌러서 추천에 맡기기`} title="추천 일정이 옮기지 않아요. 누르면 추천에 맡겨요.">
                직접 정한 시각
              </Chip>
            ) : null}
            {place?.source === 'sample' ? <Chip variant="warn">샘플 정보</Chip> : null}
          </div>
        </div>
        <div className={styles.rowActions}>
          <IconButton icon={ArrowUp} size="sm" variant="bare" label={`${name} 위로`} disabled={!canUp} onClick={() => actions.moveItem(item.id, 'up')} />
          <IconButton icon={ArrowDown} size="sm" variant="bare" label={`${name} 아래로`} disabled={!canDown} onClick={() => actions.moveItem(item.id, 'down')} />
          <IconButton icon={item.fixed ? PinOff : Pin} size="sm" variant="bare" label={item.fixed ? `${name} 고정 풀기` : `${name} 고정`} aria-pressed={item.fixed} onClick={() => actions.setFixed(item.id, !item.fixed)} />
          <IconButton icon={Clock3} size="sm" variant="bare" label={`${name} 시간·날짜 수정`} aria-expanded={editing} aria-controls={editId} onClick={() => setEditing((value) => !value)} />
          <IconButton icon={Trash2} size="sm" variant="bare" label={`${name} 일정 지우기`} onClick={() => actions.removeItem(item.id, name)} />
        </div>
      </div>
      {editing ? (
        <div id={editId} className={styles.rowEditor}>
          <p className={styles.fineNote}>
            여행지 현지 시각이에요. {item.fixed ? '고정한 일정은 추천이 옮기지 않아요.' : '다시 추천하면 바뀔 수 있어요(미리 보여 드려요).'}
          </p>
          <div className={styles.fieldRow3}>
            <PresenceCell path={fieldPath('schedule', item.id, 'time')}>
              <TimeField label="시작" value={item.start} onCommit={(value) => value && actions.setTime(item.id, { start: value })} />
            </PresenceCell>
            <PresenceCell path={fieldPath('schedule', item.id, 'time')}>
              <NumberDraftField label="머무는 시간" suffix="분" value={duration} min={5} max={720} step={5} onCommit={(value) => actions.setTime(item.id, { stayMinutes: value })} />
            </PresenceCell>
            <PresenceCell path={fieldPath('schedule', item.id, 'date')}>
              <SelectField
                label="날짜"
                value={item.date}
                onChange={(value) => actions.moveToDate(item.id, value as LocalDate)}
                options={[
                  ...(dates.includes(item.date) ? [] : [{ value: item.date, label: `${item.date} (여행 기간 밖)` }]),
                  ...dates.map((value, index) => ({ value, label: `${formatDayNumber(index + 1)} · ${formatMonthDayWeek(value)}` })),
                ]}
              />
            </PresenceCell>
          </div>
          <div className={styles.travelEdit}>
            <PresenceCell path={fieldPath('schedule', item.id, 'travel')}>
              <NumberDraftField
                label="앞 일정에서 이동 시간"
                suffix="분"
                value={travel?.minutes ?? item.travelMinutes}
                min={0}
                max={600}
                step={5}
                hint={item.travelSource === 'user' ? '직접 입력한 값이에요.' : travel?.minutes === null ? '추정할 수 없어요. 직접 입력해 주세요.' : '직선거리 추정이에요. 바꾸면 직접 입력으로 저장해요.'}
                onCommit={(value) => actions.setTravel(item.id, value)}
              />
            </PresenceCell>
            {item.travelSource === 'user' ? (
              <Button size="sm" variant="quiet" onClick={() => actions.setTravel(item.id, null)}>
                추정으로 되돌리기
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}
