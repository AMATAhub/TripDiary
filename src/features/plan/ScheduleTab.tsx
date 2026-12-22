import { Fragment, type ReactNode, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronsDownUp, ChevronsUpDown, Plane } from 'lucide-react';
import { type LocalDate, eachDate, formatRangeShort, parseDate, weekdayKo } from '@/domain/date';
import { type Conflict, sortItems } from '@/domain/schedule';
import { placeById, tripDayNumber } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { PresenceScope } from '@/features/collab-presence';
import { isFlightPlace, stayDatesOf } from '@/domain/dayPlan';
import { Button, Chip, IconButton, LinkButton, cx } from '@/ui';
import { DayTimeline } from './DayTimeline';
import { ScheduleItemDialog } from './ScheduleItemDialog';
import { scheduleItemName } from './ScheduleRow';
import { TripFrame } from './TripFrame';
import type { DayCollapse } from './dayCollapse';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

interface Props {
  trip: Trip;
  date: LocalDate | null;
  onDate: (date: LocalDate | null) => void;
  conflicts: Map<string, Conflict[]>;
  actions: PlanActions;
  selectedPlaceId: string | undefined;
  onSelect: (placeId: string) => void;
  onRecommend: () => void;
  onGoPlaces: () => void;
  /** 하루 막대·빈 날 링크: 그날로 맞춘 일정 만들기로 가요 */
  onMakeDay: (date: LocalDate) => void;
  collapse: DayCollapse;
  /** 담은 장소 창을 열어요. index가 null이면 그날 빈 시간에. 없으면 예전처럼 버튼을 두지 않아요 */
  onAddDay?: (date: LocalDate) => void;
  onInsertAt?: (date: LocalDate, index: number) => void;
  /** 폰 좁은 화면(플래그 plan.compactPhone): 여행 뼈대는 접고, 도구(다시 추천·접기)는 날짜 아래 한 줄로 */
  compact?: boolean;
  /** compact일 때 도구 줄에 넣는 "다시 추천" 버튼 */
  recommendButton?: ReactNode;
}

export function ScheduleTab({ trip, date, onDate, conflicts, actions, selectedPlaceId, onSelect, onRecommend, onGoPlaces, onMakeDay, collapse, onAddDay, onInsertAt, compact = false, recommendButton }: Props) {
  const days = eachDate(trip.startDate, trip.endDate);
  const shownDays = date ? [date] : days;
  const outside = sortItems(trip.schedule.filter((item) => item.date < trip.startDate || item.date > trip.endDate));

  const outsideDates = [...new Set(outside.map((item) => item.date))];
  const allDates = [...shownDays, ...(date ? [] : outsideDates)];

  // 폰 좁은 화면: 여행 뼈대는 접어 둬요. 체크인 날짜를 아직 안 정한 숙소가 있으면 할 일이라 펴 둬요
  const flights = trip.places.filter((place) => isFlightPlace(place)).length;
  const stays = trip.places.filter((place) => place.category === '숙소');
  const [frameOpen, setFrameOpen] = useState(() => stays.some((place) => !stayDatesOf(trip, place.id)));
  const frameCount = flights + stays.length;
  const foldable = allDates.length > 1 && trip.schedule.length > 0;

  // 열린 일정 팝업. 줄이 아니라 여기서 들고 있어서, 팝업에서 날짜를 옮겨 줄이 다른 날 목록으로 가도 팝업이 그대로예요.
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = openId ? trip.schedule.find((item) => item.id === openId) : undefined;
  // 일정이 사라지면(지우기·다른 멤버가 지움) 팝업도 닫아요
  if (openId && !opened) setOpenId(null);
  const closeItem = () => {
    const id = openId;
    setOpenId(null);
    // 닫은 뒤 그 일정 줄(지금 보이는 버튼)로 포커스를 돌려줘요. 줄이 다른 날로 옮겨 새로 그려졌어도 찾아가요.
    if (id)
      requestAnimationFrame(() => {
        const row = document.getElementById(`item-${id}`);
        if (!row || row.contains(document.activeElement)) return;
        const button = [...row.querySelectorAll<HTMLElement>('[aria-haspopup="dialog"]')].find((element) => element.getClientRects().length > 0);
        button?.focus();
      });
  };
  const openedDialog = (() => {
    if (!opened) return null;
    const place = placeById(trip, opened.placeId);
    const movable = sortItems(trip.schedule.filter((item) => item.date === opened.date && !item.fixed));
    const index = movable.findIndex((item) => item.id === opened.id);
    return (
      <ScheduleItemDialog
        trip={trip}
        item={opened}
        place={place}
        name={scheduleItemName(trip, opened, place)}
        actions={actions}
        canUp={!opened.fixed && index > 0}
        canDown={!opened.fixed && index >= 0 && index < movable.length - 1}
        onClose={closeItem}
      />
    );
  })();

  // 날짜가 중심이에요: 내가 정한 일정만 보여요. 빈 시간은 "일정 만들기"에서 정해요.
  return (
    <div className={cx(styles.scheduleTab, compact && styles.scheduleTabCompact)}>
      {compact ? null : <TripFrame trip={trip} actions={actions} onFindStay={onGoPlaces} />}
      <div className={styles.dayChips} role="group" aria-label="날짜 고르기">
        <Chip onClick={() => onDate(null)} selected={date === null} icon={CalendarRange}>
          전체 {formatRangeShort(trip.startDate, trip.endDate)}
        </Chip>
        {days.map((day, index) => {
          const count = trip.schedule.filter((item) => item.date === day).length;
          return (
            <Chip key={day} onClick={() => onDate(day)} selected={date === day}>
              {index + 1}일 · {parseDate(day).m}.{parseDate(day).d} {weekdayKo(day)}
              {count > 0 ? (
                <span className={styles.chipCount} aria-hidden="true">
                  {count}
                </span>
              ) : null}
              <span className="sr-only">{count > 0 ? `, 일정 ${count}개` : ', 일정 없음'}</span>
            </Chip>
          );
        })}
      </div>

      {compact ? (
        <div className={styles.compactTools}>
          <button type="button" className={cx(styles.compactFrame, frameOpen && styles.compactFrameOpen)} aria-expanded={frameOpen} aria-controls={frameOpen ? 'trip-frame-panel' : undefined} onClick={() => setFrameOpen((open) => !open)}>
            <Plane size={16} strokeWidth={1.7} aria-hidden="true" />
            여행 뼈대
            {frameCount > 0 ? (
              <span className={styles.chipCount}>
                <span aria-hidden="true">{frameCount}</span>
                <span className="sr-only">항공편·숙소 {frameCount}개</span>
              </span>
            ) : null}
            <ChevronDown size={16} aria-hidden="true" className={cx(styles.chevron, frameOpen && styles.chevronOpen)} />
          </button>
          {recommendButton}
          {foldable ? (
            <div className={styles.compactFold} role="group" aria-label="날짜별 일정 접기">
              <IconButton icon={ChevronsDownUp} variant="bare" label="모두 접기" onClick={() => collapse.setAll(allDates, true)} />
              <IconButton icon={ChevronsUpDown} variant="bare" label="모두 펴기" onClick={() => collapse.setAll(allDates, false)} />
            </div>
          ) : null}
        </div>
      ) : null}
      {compact && frameOpen ? (
        <div id="trip-frame-panel">
          <TripFrame trip={trip} actions={actions} onFindStay={onGoPlaces} />
        </div>
      ) : null}

      {trip.schedule.length === 0 ? (
        <p className={styles.fineNote}>
          아직 일정이 없어요. <strong>일정 만들기</strong>에서 시간을 정해 일정을 넣거나, 장소를 담은 뒤{' '}
          <button type="button" className={styles.inlineLink} onClick={trip.places.length > 0 ? onRecommend : onGoPlaces}>
            {trip.places.length > 0 ? '추천 일정 만들기' : '장소 담으러 가기'}
          </button>
          로 한 번에 만들 수 있어요.
        </p>
      ) : null}
      {
        // 같이 쓰는 여행이면 일정 줄·칸에 다른 멤버의 편집 중 표시를 붙여요
        <PresenceScope tripId={trip.id}>
          {foldable && !compact ? (
            <div className={styles.dayBulk} role="group" aria-label="날짜별 일정 접기">
              <Button size="sm" variant="quiet" icon={ChevronsDownUp} onClick={() => collapse.setAll(allDates, true)}>
                모두 접기
              </Button>
              <Button size="sm" variant="quiet" icon={ChevronsUpDown} onClick={() => collapse.setAll(allDates, false)}>
                모두 펴기
              </Button>
            </div>
          ) : null}
          {shownDays.map((day) => (
            <Fragment key={day}>
              <DayTimeline
                trip={trip}
                date={day}
                dayNumber={tripDayNumber(trip, day)}
                items={sortItems(trip.schedule.filter((item) => item.date === day))}
                conflicts={conflicts}
                actions={actions}
                selectedPlaceId={selectedPlaceId}
                onSelect={onSelect}
                collapsed={collapse.isCollapsed(day)}
                onToggle={() => collapse.toggle(day)}
                onMake={() => onMakeDay(day)}
                onOpen={setOpenId}
                compact={compact}
                onAdd={onAddDay ? () => onAddDay(day) : undefined}
                onInsertAt={onInsertAt ? (index) => onInsertAt(day, index) : undefined}
              />
            </Fragment>
          ))}
          {!date && outside.length > 0
            ? outsideDates.map((day) => (
                <DayTimeline
                  key={day}
                  trip={trip}
                  date={day}
                  dayNumber={null}
                  items={outside.filter((item) => item.date === day)}
                  conflicts={conflicts}
                  actions={actions}
                  selectedPlaceId={selectedPlaceId}
                  onSelect={onSelect}
                  collapsed={collapse.isCollapsed(day)}
                  onToggle={() => collapse.toggle(day)}
                  onOpen={setOpenId}
                />
              ))
            : null}
          {date ? (
            <div className={styles.diaryLink}>
              <LinkButton size="sm" variant="quiet" to={`/diary?trip=${trip.id}&date=${date}`}>
                이날 다이어리 열기
              </LinkButton>
            </div>
          ) : null}
          {openedDialog}
        </PresenceScope>
      }
    </div>
  );
}
