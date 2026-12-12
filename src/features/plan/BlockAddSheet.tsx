import { useState } from 'react';
import { MapPin, Plus, Search } from 'lucide-react';
import { type LocalDate, eachDate, formatDuration, formatMonthDayWeek, parseDate, weekdayKo } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { sortItems } from '@/domain/schedule';
import type { Place, Trip } from '@/domain/types';
import { Button, Chip, Dialog, Icon, TextField } from '@/ui';
import { blockName } from './DayBlocks';
import styles from './plan.module.css';

export interface InsertTarget {
  date: LocalDate;
  /** 그날 몇 번째 자리에 넣을지 (0 = 맨 앞, 일정 수 = 맨 끝) */
  index: number;
}

/** 블록 일정에 넣을 수 있는 담은 장소: 항공·빠른 채우기 같은 뼈대와 숙소(체크인·체크아웃으로 들어가요)는 빼요 */
export function insertablePlaces(trip: Trip): Place[] {
  return trip.places.filter((place) => !isFramePlace(place) && place.category !== '숙소');
}

/**
 * 블록 일정의 "장소 넣기" 창: 담은 장소를 한 번 누르면 고른 자리에 들어가요.
 * 아직 일정에 없는 장소가 위에 오고, 이미 넣은 장소는 "일정 N번"으로 알려요(같은 곳을 또 넣을 수도 있어요).
 * 담은 장소에 없으면 "새 장소 찾기"로 일정 만들기의 장소 찾기에 가요.
 */
export function BlockAddSheet({ trip, target, onTarget, onPick, onClose, onFindNew }: { trip: Trip; target: InsertTarget | null; onTarget: (target: InsertTarget) => void; onPick: (placeId: string, target: InsertTarget) => void; onClose: () => void; onFindNew: () => void }) {
  const [query, setQuery] = useState('');
  const open = target !== null;
  const date = target?.date ?? trip.startDate;
  const dayItems = sortItems(trip.schedule.filter((item) => item.date === date));
  const index = Math.min(target?.index ?? dayItems.length, dayItems.length);
  const nextName = blockName(trip, dayItems[index]);
  const where = dayItems.length === 0 ? '첫 일정으로' : index >= dayItems.length ? '맨 끝에' : index === 0 ? `맨 앞(${nextName} 앞)에` : `${nextName} 앞에`;
  const days = eachDate(trip.startDate, trip.endDate);

  const counts = new Map<string, number>();
  for (const item of trip.schedule) counts.set(item.placeId, (counts.get(item.placeId) ?? 0) + 1);
  const needle = query.trim().toLocaleLowerCase('ko');
  const all = insertablePlaces(trip);
  const shown = all
    .filter((place) => !needle || place.name.toLocaleLowerCase('ko').includes(needle) || (place.category ?? '').includes(needle))
    .map((place, order) => ({ place, order, count: counts.get(place.id) ?? 0 }))
    .sort((a, b) => Number(a.count > 0) - Number(b.count > 0) || a.order - b.order);

  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="장소 넣기"
      actions={
        <>
          <Button icon={Search} onClick={() => {
            setQuery('');
            onFindNew();
          }}>
            새 장소 찾기
          </Button>
          <Button variant="quiet" onClick={close}>
            닫기
          </Button>
        </>
      }
    >
      <p className={styles.sheetWhere}>
        <strong>{formatMonthDayWeek(date)}</strong> {where} 들어가요. 시각은 앞뒤 일정에 맞춰 자동으로 정해요.
      </p>
      {days.length > 1 ? (
        <div className={styles.sheetDays} role="group" aria-label="넣을 날짜">
          {days.map((day, order) => (
            <Chip key={day} selected={day === date} onClick={() => onTarget({ date: day, index: trip.schedule.filter((item) => item.date === day).length })}>
              {order + 1}일 · {parseDate(day).m}.{parseDate(day).d} {weekdayKo(day)}
            </Chip>
          ))}
        </div>
      ) : null}
      {all.length > 0 ? <TextField label="담은 장소에서 찾기" hideLabel type="search" placeholder="담은 장소에서 찾기" value={query} onChange={setQuery} className={styles.sheetSearch} /> : null}
      {all.length === 0 ? (
        <p className={styles.sheetEmpty}>아직 담은 장소가 없어요. 아래 "새 장소 찾기"로 가고 싶은 곳을 먼저 담아 주세요.</p>
      ) : shown.length === 0 ? (
        <p className={styles.sheetEmpty}>"{query.trim()}"와 맞는 담은 장소가 없어요. "새 장소 찾기"에서 찾아 담을 수 있어요.</p>
      ) : (
        <ul className={styles.sheetList} aria-label="담은 장소">
          {shown.map(({ place, count }) => (
            <li key={place.id}>
              <button
                type="button"
                className={styles.sheetPlace}
                onClick={() => {
                  setQuery('');
                  onPick(place.id, { date, index });
                }}
              >
                <span className={styles.sheetPlaceText}>
                  <span className={styles.sheetPlaceName}>{place.name}</span>
                  <span className={styles.sheetPlaceMeta}>
                    {place.category} · {formatDuration(place.stayMinutes)}
                    {place.openTime && place.closeTime ? ` · ${place.openTime}–${place.closeTime}` : ''}
                    {count > 0 ? ` · 일정 ${count}번` : ''}
                  </span>
                </span>
                <span className={styles.sheetPlaceAdd} aria-hidden="true">
                  <Icon icon={Plus} size={18} />
                </span>
                <span className="sr-only">넣기</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.sheetHint}>
        <Icon icon={MapPin} size={13} /> 더 자세한 시각은 블록을 누른 뒤 "자세히"에서 직접 정할 수 있어요.
      </p>
    </Dialog>
  );
}
