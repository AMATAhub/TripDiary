import { Fragment } from 'react';
import { CalendarRange, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { type LocalDate, eachDate, formatRangeShort, parseDate, weekdayKo } from '@/domain/date';
import { type Conflict, sortItems } from '@/domain/schedule';
import { tripDayNumber } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { PresenceScope } from '@/features/collab-presence';
import { Button, Chip, LinkButton } from '@/ui';
import { DayTimeline } from './DayTimeline';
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
  collapse: DayCollapse;
}

export function ScheduleTab({ trip, date, onDate, conflicts, actions, selectedPlaceId, onSelect, onRecommend, onGoPlaces, collapse }: Props) {
  const days = eachDate(trip.startDate, trip.endDate);
  const shownDays = date ? [date] : days;
  const outside = sortItems(trip.schedule.filter((item) => item.date < trip.startDate || item.date > trip.endDate));

  const outsideDates = [...new Set(outside.map((item) => item.date))];
  const allDates = [...shownDays, ...(date ? [] : outsideDates)];

  // 날짜가 중심이에요: 내가 정한 일정만 보여요. 빈 시간은 "일정 만들기"에서 정해요.
  return (
    <div className={styles.scheduleTab}>
      <TripFrame trip={trip} actions={actions} onFindStay={onGoPlaces} />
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
          {allDates.length > 1 && trip.schedule.length > 0 ? (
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
                onMake={onGoPlaces}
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
        </PresenceScope>
      }
    </div>
  );
}
