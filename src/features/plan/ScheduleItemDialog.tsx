import { Suspense, lazy, useMemo } from 'react';
import { ArrowDown, ArrowUp, MapPin, Minus, Pin, PinOff, Plus, Trash2 } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { type LocalDate, eachDate, formatDayNumber, formatDuration, formatMonthDayWeek, timeToMinutes } from '@/domain/date';
import { fieldPath } from '@/data/hooks';
import { displayTravel, pushSummary, setItemTime, travelModes } from '@/domain/schedule';
import { sortSchedule } from '@/domain/trip';
import type { Place, ScheduleItem, Trip } from '@/domain/types';
import { PresenceCell } from '@/features/collab-presence';
import { useOfflineUi } from '@/features/offline/useOfflineUi';
import { Button, Chip, Dialog, Icon, SelectField, Skeleton } from '@/ui';
import type { TileMapPoint } from '@/ui/TileMap';
import { useFlag, useSkin } from '@/parts';
import { CopyButton } from './CopyButton';
import { MemoField, NumberDraftField, TextDraftField, TimeField } from './fields';
import type { PlanActions } from './usePlanActions';
import { TravelModes } from './TravelModes';
import styles from './plan.module.css';

const TileMap = lazy(() => import('@/ui/TileMap'));

interface Props {
  trip: Trip;
  item: ScheduleItem;
  place: Place | undefined;
  /** "선사이드 호텔 체크인"처럼 화면에 보이는 이름 */
  name: string;
  actions: PlanActions;
  canUp: boolean;
  canDown: boolean;
  onClose: () => void;
}

/**
 * 일정 한 개 팝업: 그날 동선 지도(이 장소 강조) · 자세한 정보 · 고치기(이름·시각·머무는 시간·날짜·이동 시간·고정·순서·메모·지우기).
 * 칸은 벗어날 때(또는 Enter) 바로 저장돼요 — 줄에서 고치던 것과 같아요.
 */
export function ScheduleItemDialog({ trip, item, place, name, actions, canUp, canDown, onClose }: Props) {
  const planSkin = useSkin('plan.summary');
  const travel = displayTravel(trip, item);
  const duration = timeToMinutes(item.end) - timeToMinutes(item.start);
  const reserved = !!place && place.reservedDate === item.date && place.reservedTime === item.start;
  const dates = eachDate(trip.startDate, trip.endDate);
  // 그날 동선(순서대로)과 이 장소를 함께 보여 줘요
  const points = useMemo<TileMapPoint[]>(() => {
    const byId = new Map(trip.places.map((entry) => [entry.id, entry]));
    const seen = new Set<string>();
    const out: TileMapPoint[] = [];
    for (const entry of sortSchedule(trip.schedule.filter((row) => row.date === item.date))) {
      const spot = byId.get(entry.placeId);
      if (!spot || spot.lat === undefined || spot.lng === undefined || seen.has(spot.id)) continue;
      seen.add(spot.id);
      out.push({ id: spot.id, name: `${entry.start} ${spot.name}`, lat: spot.lat, lng: spot.lng, tone: entry.fixed ? 'pink' : 'lime' });
    }
    return out;
  }, [trip.places, trip.schedule, item.date]);
  const nudge = useFlag('plan.timeNudge') && planSkin === 'tripi';
  const offlineUi = useOfflineUi();
  const modesOn = useFlag('plan.travelModes') && planSkin === 'tripi';
  const modes = useMemo(() => (modesOn ? travelModes(trip, item) : null), [modesOn, trip, item]);
  const hasSpot = !!place && place.lat !== undefined && place.lng !== undefined;

  return (
    <Dialog
      open
      onClose={onClose}
      title={name}
      wide
      actions={
        <>
          <Button
            variant="danger"
            icon={Trash2}
            onClick={() => {
              onClose();
              actions.removeItem(item.id, name);
            }}
          >
            일정 지우기
          </Button>
          <Button variant="primary" onClick={onClose}>
            닫기
          </Button>
        </>
      }
    >
      <div className={styles.itemDialog}>
        <div className={styles.itemDialogMap}>
          {hasSpot ? (
            <ErrorBoundary label="지도를">
              <Suspense fallback={<Skeleton height="100%" />}>
                <TileMap points={points} route selectedId={place?.id} listWhenOffline={offlineUi} ariaLabel={`${formatMonthDayWeek(item.date)} 동선 지도, ${name} 강조`} />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <p className={styles.itemDialogNoMap}>
              <Icon icon={MapPin} size={16} /> 이 장소는 좌표가 없어 지도에 없어요. 일정 만들기에서 장소를 찾아 연결해 주세요.
            </p>
          )}
        </div>

        <dl className={styles.itemFacts}>
          <div>
            <dt>시간</dt>
            <dd>
              {formatMonthDayWeek(item.date)} {item.start}–{item.end} ({formatDuration(duration)})
            </dd>
          </div>
          <div>
            <dt>종류</dt>
            <dd>{place?.category ?? '장소 확인 필요'}</dd>
          </div>
          {place?.address ? (
            <div>
              <dt>주소</dt>
              <dd className={styles.itemAddress}>
                {place.address}
                {offlineUi ? <CopyButton text={place.address} label="복사" what="주소" /> : null}
              </dd>
            </div>
          ) : null}
          {travel && travel.minutes !== null ? (
            <div>
              <dt>앞 일정에서</dt>
              <dd>
                이동 {travel.minutes}분 {travel.source === 'user' ? '(직접 입력)' : '(직선거리 추정)'}
              </dd>
            </div>
          ) : null}
        </dl>
        <div className={styles.rowChips}>
          {item.fixed ? <Chip variant="pink" icon={Pin}>고정</Chip> : <Chip variant="lime">계획</Chip>}
          {reserved ? <Chip variant="pink">예약 시각</Chip> : null}
          {!item.fixed && item.timeSource === 'user' ? (
            <Chip onClick={() => actions.releaseTime(item.id)} ariaLabel={`${name}: 직접 정한 시각이에요. 눌러서 추천에 맡기기`} title="추천 일정이 옮기지 않아요. 누르면 추천에 맡겨요.">
              직접 정한 시각
            </Chip>
          ) : null}
          {place?.source === 'sample' ? <Chip variant="warn">샘플 정보</Chip> : null}
        </div>

        <section className={styles.itemEdit} aria-label="일정 고치기">
          <p className={styles.fineNote}>
            여행지 현지 시각이에요. 칸을 벗어나면 바로 저장돼요. {item.fixed ? '고정한 일정은 추천이 옮기지 않아요.' : '다시 추천하면 바뀔 수 있어요(미리 보여 드려요).'}
          </p>
          {place ? (
            <PresenceCell path={fieldPath('schedule', item.id, 'name')}>
              <TextDraftField label="이름" value={place.name} maxLength={80} onCommit={(value) => value && actions.renameItem(item.id, value)} />
            </PresenceCell>
          ) : null}
          <div className={styles.fieldRow3}>
            <PresenceCell path={fieldPath('schedule', item.id, 'time')}>
              <TimeField label="시작" value={item.start} onCommit={(value) => (value ? actions.setTime(item.id, { start: value }) : false)} />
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
          {nudge ? <StayNudge trip={trip} item={item} duration={duration} onStay={(minutes) => (minutes < duration ? actions.shortenStay(item.id, minutes) : actions.setTime(item.id, { stayMinutes: minutes }))} /> : null}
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
          {modes ? <TravelModes item={item} options={modes} onPick={(minutes) => actions.setTravel(item.id, minutes)} /> : null}
          <div className={styles.itemTools}>
            <Button size="sm" icon={item.fixed ? PinOff : Pin} aria-pressed={item.fixed} onClick={() => actions.setFixed(item.id, !item.fixed)}>
              {item.fixed ? '고정 풀기' : '고정'}
            </Button>
            <Button size="sm" variant="quiet" icon={ArrowUp} disabled={!canUp} onClick={() => actions.moveItem(item.id, 'up')}>
              앞으로
            </Button>
            <Button size="sm" variant="quiet" icon={ArrowDown} disabled={!canDown} onClick={() => actions.moveItem(item.id, 'down')}>
              뒤로
            </Button>
          </div>
          {place ? (
            <PresenceCell path={fieldPath('places', place.id, 'note')}>
              <MemoField label="메모" value={place.note} onCommit={(value) => actions.updatePlace(place.id, { note: value })} />
            </PresenceCell>
          ) : null}
        </section>
      </div>
    </Dialog>
  );
}

const NUDGE = 30;

/** 머무는 시간을 30분씩: 누르기 전에 뒤 일정이 실제로 어떻게 되는지 알려 줘요(뒤 일정은 밀기만 하고 당기지 않아요). */
function StayNudge({ trip, item, duration, onStay }: { trip: Trip; item: ScheduleItem; duration: number; onStay: (minutes: number) => void }) {
  const longer = useMemo(() => setItemTime(trip, item.id, { stayMinutes: duration + NUDGE }), [trip, item.id, duration]);
  const { pushed, maxDelay } = pushSummary(longer, item.id);
  const note = longer.error
    ? '더 늘리면 다음 날로 넘어가요. 시작 시각을 앞당겨 주세요.'
    : pushed > 0
      ? `늘리면 뒤 일정 ${pushed}개가 최대 ${formatDuration(maxDelay)} 밀려요. 줄여도 뒤 일정은 그대로예요.`
      : '늘리거나 줄여도 뒤 일정은 그대로예요.';
  return (
    <div className={styles.stayNudge} role="group" aria-label="머무는 시간 30분씩 바꾸기">
      <Button size="sm" icon={Minus} disabled={duration - NUDGE < 5} onClick={() => onStay(duration - NUDGE)}>
        30분 줄이기
      </Button>
      <Button size="sm" icon={Plus} disabled={!!longer.error} onClick={() => onStay(duration + NUDGE)}>
        30분 늘리기
      </Button>
      <p className={styles.fineNote} aria-live="polite">
        {note}
      </p>
    </div>
  );
}
