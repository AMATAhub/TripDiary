import { type CSSProperties, useState } from 'react';
import { ArrowDown, ArrowUp, BedDouble, ChevronDown, Minus, Pin, Plus, SquarePen, TriangleAlert, X } from 'lucide-react';
import { formatDayNumber, formatDuration, formatMonthDay, formatMonthDayWeek, timeToMinutes } from '@/domain/date';
import { displayTravel } from '@/domain/schedule';
import { staySpans } from '@/domain/dayPlan';
import { placeById } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { Button, Icon, IconButton, cx } from '@/ui';
import { daySummary } from './dayCollapse';
import { stayText } from './DayBar';
import { itemColors } from './agendaKind';
import { scheduleItemName } from './ScheduleRow';
import type { DayViewProps } from './DayTimeline';
import styles from './plan.module.css';

/** 블록 높이: 머무는 시간에 비례하지만 폰 한 화면을 넘지 않게 눌러요(최소는 글 두 줄) */
export function blockHeight(minutes: number): number {
  return Math.round(Math.min(200, Math.max(68, 44 + minutes * 0.5)));
}

const STEP = 30;
const LAST = 23 * 60 + 59;

/**
 * 하루 일정(새 디자인, 조각 plan.day): 일정 하나가 머무는 시간만큼 높이의 블록이에요.
 * 블록 사이 +로 그 자리에 장소를 끼워 넣고(시각은 앞뒤 일정에 맞춰 자동), 블록을 누르면 ±30분·위아래·빼기가 펼쳐져요.
 * 자세한 수정(이름·시각 직접 입력·날짜·메모·고정)은 "자세히"에서 원래 팝업을 열어요.
 */
export function DayBlocks({ trip, date, dayNumber, items, conflicts, actions, collapsed, onToggle, onMake, onOpen, onInsert }: DayViewProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const headingId = `day-${date}`;
  const bodyId = `day-body-${date}`;
  const stays = dayNumber === null ? [] : staySpans(trip, date);
  const colors = itemColors(trip, items);
  const movable = items.filter((item) => !item.fixed);
  const label = formatMonthDay(date);

  return (
    <section className={cx(styles.day, styles.blockDay)} aria-labelledby={headingId}>
      <div className={styles.dayHead}>
        <h3 className={styles.dayTitle} id={headingId}>
          {dayNumber ? <span className={styles.dayNumber}>{formatDayNumber(dayNumber)}</span> : <span className={styles.dayNumberOut}>기간 밖</span>}
          {formatMonthDayWeek(date)}
          <span className={styles.dayCount}>{items.length > 0 ? `${items.length}곳 · ${items[0]?.start}–${items[items.length - 1]?.end}` : ''}</span>
        </h3>
        <IconButton icon={ChevronDown} size="sm" variant="bare" label={`${label} 일정 ${collapsed ? '펴기' : '접기'}`} aria-expanded={!collapsed} aria-controls={bodyId} className={cx(styles.chevron, !collapsed && styles.chevronOpen)} onClick={onToggle} />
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
          <div className={styles.blockEmpty}>
            <p className={styles.blockEmptyTitle}>이 날은 아직 비어 있어요</p>
            <p className={styles.blockEmptyBody}>장소를 하나씩 넣으면 시각은 순서대로 자동으로 맞춰요.</p>
            <div className={styles.blockEmptyActions}>
              {onInsert ? (
                <Button icon={Plus} onClick={() => onInsert(0)}>
                  장소 넣기
                </Button>
              ) : null}
              {onMake ? (
                <button type="button" className={styles.inlineLink} onClick={onMake}>
                  시간부터 정하기
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <ol className={styles.blockList} aria-label={`${label} 하루 블록`}>
            {items.map((item, index) => {
              const place = placeById(trip, item.placeId);
              const name = scheduleItemName(trip, item, place);
              const prev = items[index - 1];
              const travel = prev ? displayTravel(trip, item) : null;
              const free = prev ? timeToMinutes(item.start) - timeToMinutes(prev.end) - (travel?.minutes ?? 0) : 0;
              const duration = Math.max(0, timeToMinutes(item.end) - timeToMinutes(item.start));
              const issues = conflicts.get(item.id) ?? [];
              const open = openId === item.id;
              const movableIndex = movable.findIndex((candidate) => candidate.id === item.id);
              const canUp = !item.fixed && movableIndex > 0;
              const canDown = !item.fixed && movableIndex >= 0 && movableIndex < movable.length - 1;
              const style = { '--kind': colors.get(item.id) ?? 'var(--lime)', '--block-h': `${blockHeight(duration)}px` } as CSSProperties;
              return (
                <li key={item.id} id={`item-${item.id}`} data-item-id={item.id} className={styles.blockItem}>
                  <div className={styles.blockGap}>
                    <span className={styles.blockGapLine} aria-hidden="true" />
                    <span className={styles.blockGapText}>
                      {prev
                        ? travel && travel.minutes !== null
                          ? `이동 ${travel.minutes}분${travel.source === 'user' ? '' : ' · 추정'}${free >= STEP ? ` · 여유 ${formatDuration(free)}` : ''}`
                          : free >= STEP
                            ? `여유 ${formatDuration(free)}`
                            : '이어서'
                        : `하루 시작 ${item.start}`}
                    </span>
                    {onInsert ? <IconButton icon={Plus} size="sm" label={`${name} 앞에 장소 넣기`} className={styles.blockInsert} onClick={() => onInsert(index)} /> : null}
                  </div>
                  <div className={cx(styles.block, item.fixed && styles.blockFixed, open && styles.blockOpen, issues.length > 0 && styles.blockWarn)} style={style}>
                    <button type="button" className={styles.blockMain} aria-expanded={open} aria-controls={`block-tools-${item.id}`} onClick={() => setOpenId(open ? null : item.id)}>
                      <span className={styles.blockTime}>
                        <span className={styles.blockStart}>{item.start}</span>
                        <span className={styles.blockEnd}>{item.end}</span>
                      </span>
                      <span className={styles.blockText}>
                        <span className={styles.blockName}>{name}</span>
                        <span className={styles.blockChips}>
                          <span className={styles.blockChip}>{place?.category ?? '장소 확인 필요'}</span>
                          <span className={styles.blockChip}>{formatDuration(duration)}</span>
                          {item.fixed ? (
                            <span className={cx(styles.blockChip, styles.blockChipFixed)}>
                              <Icon icon={Pin} size={12} /> 고정
                            </span>
                          ) : null}
                        </span>
                        {issues.length > 0 ? (
                          <span className={styles.blockIssue}>
                            <Icon icon={TriangleAlert} size={13} />
                            {issues[0]?.message}
                            {issues.length > 1 ? ` 외 ${issues.length - 1}개` : ''}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    {open ? (
                      <div id={`block-tools-${item.id}`} className={styles.blockTools} role="group" aria-label={`${name} 바꾸기`}>
                        <Button size="sm" icon={Minus} disabled={duration <= STEP} onClick={() => actions.setTime(item.id, { stayMinutes: duration - STEP })} aria-label={`${name} 30분 줄이기`}>
                          30분
                        </Button>
                        <Button size="sm" icon={Plus} disabled={timeToMinutes(item.start) + duration + STEP > LAST} onClick={() => actions.setTime(item.id, { stayMinutes: duration + STEP })} aria-label={`${name} 30분 늘리기`}>
                          30분
                        </Button>
                        <IconButton icon={ArrowUp} size="sm" label={`${name} 위로 옮기기`} disabled={!canUp} onClick={() => actions.moveItem(item.id, 'up')} />
                        <IconButton icon={ArrowDown} size="sm" label={`${name} 아래로 옮기기`} disabled={!canDown} onClick={() => actions.moveItem(item.id, 'down')} />
                        <IconButton icon={SquarePen} size="sm" label={`${name} 자세히 보기·고치기`} aria-haspopup="dialog" onClick={() => onOpen(item.id)} />
                        <IconButton
                          icon={X}
                          size="sm"
                          label={`${name} 일정에서 빼기`}
                          className={styles.blockRemove}
                          onClick={() => {
                            setOpenId(null);
                            actions.removeItem(item.id, name);
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {items.length > 0 && onInsert ? (
          <button type="button" className={styles.blockAddEnd} onClick={() => onInsert(items.length)}>
            <Icon icon={Plus} size={16} /> 맨 끝에 장소 넣기
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** 블록 하나의 이름(시트 안내 문구용) */
export function blockName(trip: Trip, item: ScheduleItem | undefined): string | null {
  if (!item) return null;
  return scheduleItemName(trip, item, placeById(trip, item.placeId));
}

