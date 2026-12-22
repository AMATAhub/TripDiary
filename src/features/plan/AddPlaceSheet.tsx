import { useMemo, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { type LocalDate, eachDate, formatDayNumber, formatDuration, formatMonthDayWeek, parseDate, weekdayKo } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { type PlacePreview, previewPlaceAt, sortItems } from '@/domain/schedule';
import { placeById, tripDayNumber } from '@/domain/trip';
import type { Place, ScheduleItem, Trip } from '@/domain/types';
import { Button, Chip, Cover, Dialog, Icon, SelectField, TextField, cx } from '@/ui';
import { scheduleItemName } from './ScheduleRow';
import styles from './plan.module.css';

export interface AddTarget {
  date: LocalDate;
  /** 그날 몇 번째 자리에 넣을지(0 = 맨 앞, 일정 수 = 맨 뒤). null이면 첫 빈 시간에 알아서 */
  index: number | null;
}

/** 이 창에서 넣을 수 있는 담은 장소: 항공·빠른 채우기 같은 뼈대와 숙소(체크인·체크아웃으로 들어가요)는 빼요 */
export function insertablePlaces(trip: Trip): Place[] {
  return trip.places.filter((place) => !isFramePlace(place) && place.category !== '숙소');
}

const AUTO = 'auto';
/** 이 시간 안에 같은 줄을 다시 누르면 두 번 누르기로 봐요 */
const DOUBLE_TAP_MS = 600;

/** 넣기 전에 알려 주는 한 줄: 실제로 넣어 본 결과라 지어내지 않아요 */
function previewText(preview: PlacePreview, index: number | null): { text: string; tone: 'ok' | 'push' | 'warn' } {
  if (index === null) {
    return preview.fits ? { text: `${preview.start}에 들어가요`, tone: 'ok' } : { text: `빈 시간이 없어 마지막 일정 뒤 ${preview.start}에 들어가요`, tone: 'warn' };
  }
  const push = preview.pushed > 0 ? `뒤 일정 ${preview.pushed}개가 최대 ${formatDuration(preview.maxDelay)} 밀려요` : '';
  if (!preview.fits) return { text: `${preview.start}부터 · 겹치거나 너무 늦은 시간이에요${push ? ` · ${push}` : ''}`, tone: 'warn' };
  return push ? { text: `${preview.start}부터 · ${push}`, tone: 'push' } : { text: `딱 맞아요 · ${preview.start}–${preview.end}`, tone: 'ok' };
}

/**
 * 담은 장소를 날짜별 일정에서 바로 넣는 창. 탭을 옮기지 않아요.
 * - "일정 추가"·빈 날 버튼: 한 번 누르면 그날 첫 빈 시간에 들어가고, 창은 그대로라 이어서 넣어요.
 * - 일정 사이 "넣기": 그 자리에 들어가고 창이 닫혀요. 장소마다 뒤 일정이 얼마나 밀리는지 먼저 보여 줘요.
 * 되돌리기는 알림에서 해요. 담은 장소에 없으면 "새 장소 찾기"로 일정 만들기의 장소 찾기에 가요.
 */
export function AddPlaceSheet({
  trip,
  target,
  closeOnPick,
  canPlaceAt,
  onAdd,
  onClose,
  onFindNew,
}: {
  trip: Trip;
  target: AddTarget;
  closeOnPick: boolean;
  /** 넣을 자리를 고를 수 있어요(플래그 plan.insertBetween) */
  canPlaceAt: boolean;
  onAdd: (placeId: string, target: AddTarget) => ScheduleItem | undefined;
  /** last는 이 창에서 마지막에 넣은 일정이에요 */
  onClose: (last?: ScheduleItem) => void;
  onFindNew: (date: LocalDate) => void;
}) {
  const [date, setDate] = useState(target.date);
  const [index, setIndex] = useState(target.index);
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<ScheduleItem[]>([]);
  // 넣을 때마다 줄이 자리를 옮기지 않게, 창을 열 때 일정에 없던 장소를 위에 두고 순서를 그대로 둬요
  const [scheduledAtOpen] = useState(() => new Set(trip.schedule.map((item) => item.placeId)));

  const days = eachDate(trip.startDate, trip.endDate);
  const dayItems = useMemo(() => sortItems(trip.schedule.filter((item) => item.date === date)), [trip.schedule, date]);
  const at = index === null ? null : Math.min(index, dayItems.length);
  const nameOf = (item: ScheduleItem | undefined) => (item ? scheduleItemName(trip, item, placeById(trip, item.placeId)) : '');

  const all = useMemo(() => insertablePlaces(trip), [trip]);
  const needle = query.trim().toLocaleLowerCase('ko');
  const shown = all
    .filter((place) => !needle || place.name.toLocaleLowerCase('ko').includes(needle) || place.category.includes(needle))
    .sort((a, b) => Number(scheduledAtOpen.has(a.id)) - Number(scheduledAtOpen.has(b.id)));
  const previews = useMemo(() => new Map(all.map((place) => [place.id, previewPlaceAt(trip, place.id, date, at)])), [trip, all, date, at]);

  // 빠르게 두 번 누르면 같은 장소가 두 번 들어가서, 같은 줄은 잠깐 뒤에 다시 받아요
  const lastPick = useRef<{ placeId: string; at: number } | null>(null);
  const pick = (placeId: string) => {
    const tapped = performance.now();
    if (lastPick.current?.placeId === placeId && tapped - lastPick.current.at < DOUBLE_TAP_MS) return;
    lastPick.current = { placeId, at: tapped };
    const item = onAdd(placeId, { date, index: at });
    if (!item) return;
    if (closeOnPick) {
      onClose(item);
      return;
    }
    setAdded((list) => [...list, item]);
    // 자리를 골라 이어서 넣으면 방금 넣은 일정 다음 자리로 옮겨요
    if (at !== null) setIndex(dayItems.filter((entry) => entry.start < item.start).length + 1);
  };
  const lastAdded = () => added.filter((item) => trip.schedule.some((entry) => entry.id === item.id)).at(-1);

  return (
    <Dialog
      open
      onClose={() => onClose(lastAdded())}
      title="장소 넣기"
      actions={
        <>
          <Button icon={Search} onClick={() => onFindNew(date)}>
            새 장소 찾기
          </Button>
          <Button variant="quiet" onClick={() => onClose(lastAdded())}>
            닫기
          </Button>
        </>
      }
    >
      <div className={styles.addSheet}>
        {days.length > 1 ? (
          <div className={styles.addSheetDays} role="group" aria-label="넣을 날짜">
            {days.map((day, order) => (
              <Chip
                key={day}
                selected={day === date}
                onClick={() => {
                  setDate(day);
                  setIndex(null);
                }}
              >
                {order + 1}일 · {parseDate(day).m}.{parseDate(day).d} {weekdayKo(day)}
              </Chip>
            ))}
          </div>
        ) : null}
        {canPlaceAt && dayItems.length > 0 ? (
          <SelectField
            label="넣을 자리"
            value={at === null ? AUTO : String(at)}
            onChange={(value) => setIndex(value === AUTO ? null : Number(value))}
            options={[
              { value: AUTO, label: '빈 시간에 알아서' },
              { value: '0', label: `맨 앞 (${nameOf(dayItems[0])} 앞)` },
              ...dayItems.map((item, order) => ({ value: String(order + 1), label: order === dayItems.length - 1 ? `맨 뒤 (${nameOf(item)} 뒤)` : `${nameOf(item)} 뒤` })),
            ]}
          />
        ) : null}
        <p className={styles.addSheetWhere}>
          <strong>{formatMonthDayWeek(date)}</strong> {dayItems.length === 0 ? '첫 일정으로 들어가요.' : at === null ? '빈 시간에 들어가요.' : '고른 자리에 들어가요. 뒤 일정은 필요한 만큼만 밀려요.'}
        </p>
        {all.length > 5 ? <TextField label="담은 장소에서 찾기" hideLabel type="search" placeholder="담은 장소에서 찾기" value={query} onChange={setQuery} /> : null}
        {all.length === 0 ? (
          <p className={styles.addSheetEmpty}>아직 담은 장소가 없어요. 아래 “새 장소 찾기”로 가고 싶은 곳을 먼저 담아 주세요.</p>
        ) : shown.length === 0 ? (
          <p className={styles.addSheetEmpty}>“{query.trim()}”에 맞는 담은 장소가 없어요. “새 장소 찾기”에서 찾아 담을 수 있어요.</p>
        ) : (
          <ul className={styles.addSheetList} aria-label="담은 장소">
            {shown.map((place) => {
              const items = sortItems(trip.schedule.filter((item) => item.placeId === place.id));
              const fresh = items.findLast((item) => added.some((entry) => entry.id === item.id));
              const first = items[0];
              const preview = previews.get(place.id);
              const hint = preview ? previewText(preview, at) : null;
              return (
                <li key={place.id}>
                  <button type="button" className={cx(styles.addSheetPlace, fresh && styles.addSheetPlaceDone)} onClick={() => pick(place.id)}>
                    <Cover src={place.image} seed={place.name} variant="thumb" className={styles.rowThumb} />
                    <span className={styles.addSheetText}>
                      <span className={styles.addSheetName}>{place.name}</span>
                      <span className={styles.addSheetMeta}>
                        {place.category} · {formatDuration(place.stayMinutes)}
                        {first && !fresh ? ` · ${dayLabel(trip, first)}에 있음${items.length > 1 ? ` 외 ${items.length - 1}` : ''}` : ''}
                      </span>
                      {fresh ? (
                        <span className={styles.addSheetDone}>
                          <Icon icon={Check} size={13} /> {dayLabel(trip, fresh)}에 넣었어요
                        </span>
                      ) : hint ? (
                        <span className={styles.addSheetHint} data-tone={hint.tone}>
                          {hint.text}
                        </span>
                      ) : null}
                    </span>
                    <span className={styles.addSheetPlus} aria-hidden="true">
                      <Icon icon={Plus} size={18} />
                    </span>
                    <span className="sr-only">{items.length > 0 ? '한 번 더 넣기' : '넣기'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** "2일 15:20" (기간 밖이면 날짜로) */
function dayLabel(trip: Trip, item: ScheduleItem): string {
  const day = tripDayNumber(trip, item.date);
  return `${day ? formatDayNumber(day, true) : `${parseDate(item.date).m}.${parseDate(item.date).d}`} ${item.start}`;
}
