import { type CSSProperties, useState } from 'react';
import { ArrowDown, ArrowRight, CalendarClock, Pencil, X } from 'lucide-react';
import { type LocalDate, addDays, eachDate, formatMonthDay, parseDate, weekdayKo } from '@/domain/date';
import { itemDisplayName } from '@/domain/dayPlan';
import { sortItems } from '@/domain/schedule';
import { placeById } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { Button, Chip, Dialog, IconButton, TimePicker } from '@/ui';
import { AGENDA_KIND_LABEL, agendaKindOf, itemColors } from './agendaKind';
import { DayBar } from './DayBar';
import { RenameField } from './RenameField';
import styles from './plan.module.css';

export interface Slot {
  date: LocalDate;
  from: string;
  to: string;
}

const DAY = 24 * 60;
const toMin = (time: string) => (time === '24:00' ? DAY : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
const toTime = (minutes: number) => (minutes >= DAY ? '24:00' : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
const itemEnd = (item: ScheduleItem) => (item.end >= '23:59' ? DAY : toMin(item.end));

/** 고른 시간을 날짜별 구간으로 (완료가 시작보다 이르거나 같으면 다음 날까지 이어져요) */
function slotRanges(slot: Slot): { date: LocalDate; from: number; to: number }[] {
  const from = toMin(slot.from);
  const to = toMin(slot.to);
  if (to > from) return [{ date: slot.date, from, to }];
  return [
    { date: slot.date, from, to: DAY },
    ...(to > 0 ? [{ date: addDays(slot.date, 1), from: 0, to }] : []),
  ];
}

/**
 * 고른 시간과 겹치는 일정 (이미 일정이 있는 시간이면 비어 있지 않아요).
 * 예외: 숙소 일정(체크인·체크아웃)은 겹쳐도 괜찮아요. 숙소를 잡아 두고 다른 일정을 보러 갈 수 있으니까요.
 */
export function slotClashes(trip: Trip, slot: Slot): ScheduleItem[] {
  const ranges = slotRanges(slot);
  return sortItems(
    trip.schedule.filter((item) => placeById(trip, item.placeId)?.category !== '숙소' && ranges.some((range) => item.date === range.date && toMin(item.start) < range.to && itemEnd(item) > range.from)),
  );
}

/** 겹치면 안 되는 그날 일정 구간(분). 숙소(체크인·체크아웃)는 겹쳐도 돼서 빼요. */
export function busyRanges(trip: Trip, items: readonly ScheduleItem[]): { from: number; to: number }[] {
  return items.filter((item) => placeById(trip, item.placeId)?.category !== '숙소').map((item) => ({ from: toMin(item.start), to: Math.max(toMin(item.start), itemEnd(item)) }));
}

/**
 * 손잡이로 끈 시간을 비어 있는 범위 안으로 맞춰요: 끄는 쪽 끝이 다른 일정에 들어가면 그 일정의 경계에서 멈춰요.
 * (완료를 끌면 다음 일정 시작까지, 시작을 끌면 앞 일정 끝까지) 5분보다 짧아지면 null(움직이지 않아요).
 */
export function fitToFree(busy: readonly { from: number; to: number }[], from: number, to: number, edge: 'from' | 'to'): { from: number; to: number } | null {
  let next = { from, to };
  if (edge === 'to') {
    const stops = busy.filter((range) => range.from >= from && range.from < to).map((range) => range.from);
    if (stops.length > 0) next = { from, to: Math.min(...stops) };
  } else {
    const stops = busy.filter((range) => range.to <= to && range.to > from).map((range) => range.to);
    if (stops.length > 0) next = { from: Math.max(...stops), to };
  }
  return next.to - next.from >= 5 ? next : null;
}

/** 하루(0~24시) 중 아직 일정이 없는 시간들 (5분보다 짧은 틈은 빼요) */
export function emptyRanges(items: readonly ScheduleItem[]): { from: number; to: number }[] {
  const busy = items.map((item) => ({ from: toMin(item.start), to: Math.max(toMin(item.start), itemEnd(item)) })).sort((a, b) => a.from - b.from);
  const gaps: { from: number; to: number }[] = [];
  let cursor = 0;
  for (const range of busy) {
    if (range.from - cursor >= 5) gaps.push({ from: cursor, to: range.from });
    cursor = Math.max(cursor, range.to);
  }
  if (DAY - cursor >= 5) gaps.push({ from: cursor, to: DAY });
  return gaps;
}

export const slotText = (slot: Slot) => `${formatMonthDay(slot.date)} ${slot.from}–${toMin(slot.to) <= toMin(slot.from) && slot.to !== '24:00' ? '다음 날 ' : ''}${slot.to}`;

/** "이미 일정이 있는 시간이에요" 팝업 (일정 만들기 ①·② 공통) */
export function ClashDialog({ trip, clashes, onClose }: { trip: Trip; clashes: readonly ScheduleItem[]; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title="이미 일정이 있는 시간이에요"
      actions={
        <Button variant="primary" onClick={onClose}>
          시간 다시 고르기
        </Button>
      }
    >
      <p className={styles.dialogLead}>고른 시간에 아래 일정이 있어요. 회색(빈) 시간으로 시작·완료 시각을 다시 골라 주세요.</p>
      <ul className={styles.clashList}>
        {clashes.map((item) => (
          <li key={item.id}>
            <strong>
              {formatMonthDay(item.date)} {item.start}–{item.end === '23:59' ? '24:00' : item.end}
            </strong>{' '}
            {itemDisplayName(trip, item)}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/**
 * 일정 만들기 ① 시간 정하기: 날짜별 일정과 같은 24시간 막대로 하루를 보여 줘요. 일정이 있는 시간은 색, 아직 없는 시간은 회색이에요.
 * 아래 시작·완료 시각을 눌러 정하면(5분 단위, 완료가 시작보다 이르면 다음 날까지) ② 일정 선택에서 고르는 일정이 그 시간에 들어가요.
 * - 이미 일정이 있는 시간을 고르면 "이미 일정이 있는 시간이에요" 팝업으로 알려요.
 */
export function SlotPicker({
  trip,
  date,
  onDate,
  slot,
  onSlot,
  onPicked,
  onRename,
}: {
  trip: Trip;
  date: LocalDate;
  onDate: (date: LocalDate) => void;
  slot: Slot | null;
  onSlot: (slot: Slot | null) => void;
  /** 시간을 다 정했을 때(또는 "일정 선택하러 가기"): ② 일정 선택으로 옮겨요 */
  onPicked?: () => void;
  /** 시간표의 일정 이름 바꾸기 */
  onRename?: (itemId: string, name: string) => void;
}) {
  const days = eachDate(trip.startDate, trip.endDate);
  const items = sortItems(trip.schedule.filter((item) => item.date === date));
  const colors = itemColors(trip, items);
  const gaps = emptyRanges(items);
  const [clashes, setClashes] = useState<ScheduleItem[] | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const current = slot?.date === date ? slot : null;
  const clashNow = current ? slotClashes(trip, current) : [];
  const dayIndex = days.indexOf(date);
  const nextDay = dayIndex >= 0 && dayIndex < days.length - 1 ? days[dayIndex + 1] : undefined;

  const setTimes = (from: string, to: string) => onSlot({ date, from, to });
  /** 시각을 다 골랐을 때: 겹치면 팝업, 아니면(완료까지 정했으면) ② 로 */
  const check = (goNext: boolean) => {
    if (!current) return;
    const found = slotClashes(trip, current);
    if (found.length > 0) setClashes(found);
    else if (goNext) onPicked?.();
  };
  /** 막대의 회색 빈 곳을 누르면 그 빈 시간 안에서 1시간을 골라요 */
  const pickHour = (hour: number) => {
    const at = hour * 60;
    const gap = gaps.find((range) => range.from <= at + 59 && range.to > at);
    if (!gap) return;
    const from = Math.max(gap.from, at);
    setTimes(toTime(from), toTime(Math.min(gap.to, from + 60)));
  };
  // 다른 날로는 바로 넘어가요 (빈 시간이 남아 있어도 알리지 않아요)
  const chooseDate = (day: LocalDate) => {
    if (day !== date) onDate(day);
  };

  return (
    <section className={styles.slotPicker} aria-labelledby="slot-title">
      <div className={styles.blockHead}>
        <h3 id="slot-title" className={styles.blockTitle}>
          <span className={styles.stepBadge}>1</span> 시간 정하기
        </h3>
      </div>
      <div className={styles.dayChips} role="group" aria-label="시간표 날짜">
        {days.map((day, index) => (
          <Chip key={day} onClick={() => chooseDate(day)} selected={day === date}>
            {index + 1}일 · {parseDate(day).m}.{parseDate(day).d} {weekdayKo(day)}
          </Chip>
        ))}
      </div>
      <DayBar
        trip={trip}
        date={date}
        items={items}
        large
        onPickHour={pickHour}
        onPickChange={(from, to, edge) => {
          if (!current) return;
          // 다른 일정과 겹치게 끌면, 비어 있는 범위 끝(옆 일정의 경계)까지만 가요
          const fitted = fitToFree(busyRanges(trip, items), from, to, edge);
          if (!fitted) return;
          // 끄는 쪽만 바꿔요 (다음 날까지 이어지는 시간의 완료는 시작을 끌어도 그대로예요)
          if (edge === 'from') setTimes(toTime(fitted.from), current.to);
          else setTimes(current.from, toTime(fitted.to));
        }}
        onPickCommit={() => check(false)}
        pick={current ? { from: toMin(current.from), to: toMin(current.to) <= toMin(current.from) ? DAY : toMin(current.to), clash: clashNow.length > 0 } : null}
      />
      {items.length > 0 ? (
        <ol className={styles.slotTable} aria-label={`${formatMonthDay(date)} 시간표`}>
          {items.map((item) => {
            const place = placeById(trip, item.placeId);
            const kind = agendaKindOf(place);
            return (
              <li key={item.id} className={styles.slotRow} data-kind={kind} style={{ '--kind': colors.get(item.id) } as CSSProperties}>
                <span className={styles.slotTime}>
                  {item.start}–{item.end === '23:59' ? '24:00' : item.end}
                </span>
                <span className={styles.slotKind}>{AGENDA_KIND_LABEL[kind]}</span>
                {renamingId === item.id && onRename && place ? (
                  <RenameField
                    value={place.name}
                    label={`${itemDisplayName(trip, item)} 이름`}
                    onSave={(value) => {
                      onRename(item.id, value);
                      setRenamingId(null);
                    }}
                    onCancel={() => setRenamingId(null)}
                  />
                ) : (
                  <span className={styles.slotName}>{itemDisplayName(trip, item)}</span>
                )}
                {onRename && place && renamingId !== item.id ? <IconButton icon={Pencil} size="sm" variant="bare" label={`${itemDisplayName(trip, item)} 이름 바꾸기`} className={styles.renameButton} onClick={() => setRenamingId(item.id)} /> : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      <div className={styles.slotChosen}>
        <div className={styles.slotTimes}>
          <TimePicker
            label="시작 시각"
            value={current ? (current.from === '24:00' ? '00:00' : current.from) : ''}
            onChange={(from) => {
              // 시작을 바꾸면 길이는 그대로 두고 완료도 같이 옮겨요 (처음이면 1시간, 자정을 넘기면 다음 날)
              const length = current ? (toMin(current.to) - toMin(current.from) + DAY) % DAY || DAY : 60;
              const end = toMin(from) + length;
              setTimes(from, end === DAY ? '24:00' : toTime(end % DAY));
            }}
            onDone={() => check(false)}
          />
          <TimePicker
            label="완료 시각"
            value={current ? (current.to === '24:00' ? '00:00' : current.to) : ''}
            onChange={(to) => setTimes(current ? current.from : toTime(Math.max(0, toMin(to) - 60)), to)}
            onDone={() => check(true)}
            hint={!current ? undefined : current.to === '24:00' ? '자정' : toMin(current.to) <= toMin(current.from) ? '다음 날' : undefined}
          />
        </div>
        {current ? (
          <div className={styles.slotStatus} role="status">
            <CalendarClock size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>{slotText(current)}</strong>
              {clashNow.length > 0 ? (
                <>
                  {' '}
                  · <span className={styles.slotClash}>이미 일정이 있는 시간이에요</span>
                </>
              ) : (
                <>을 정했어요. 아래 ② 일정 선택에서 고르거나 새로 추가하면 이 시간에 그대로 들어가요. 막대의 ‹ › 손잡이는 30분씩 움직이고, 5분 단위는 시작·완료 시각에서 고쳐요.</>
              )}
            </span>
          </div>
        ) : (
          <p className={styles.fineNote}>시작·완료 시각을 누르거나 막대의 회색(빈) 곳을 눌러 시간을 정해요. 정하지 않으면 장소만 담아 둬요.</p>
        )}
        <div className={styles.slotActions}>
          {current ? (
            <Button size="sm" variant="quiet" icon={X} onClick={() => onSlot(null)}>
              고르기 취소
            </Button>
          ) : null}
          {nextDay ? (
            <Button size="sm" variant="quiet" icon={ArrowRight} onClick={() => chooseDate(nextDay)}>
              다음 날
            </Button>
          ) : null}
          {current ? (
            <Button size="sm" variant="primary" icon={ArrowDown} onClick={() => check(true)}>
              일정 선택하러 가기
            </Button>
          ) : null}
        </div>
      </div>

      {clashes ? <ClashDialog trip={trip} clashes={clashes} onClose={() => setClashes(null)} /> : null}
    </section>
  );
}
