import { CalendarRange, ChevronsDownUp, ChevronsUpDown, MapPin, Sparkles } from 'lucide-react';
import { type LocalDate, eachDate, formatRangeShort, parseDate, weekdayKo } from '@/domain/date';
import { type Conflict, sortItems } from '@/domain/schedule';
import { tripDayNumber } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Chip, EmptyState, LinkButton } from '@/ui';
import { DayTimeline } from './DayTimeline';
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

  if (trip.places.length === 0) {
    return (
      <EmptyState
        icon={MapPin}
        title="먼저 가고 싶은 곳을 담아 주세요"
        body="장소를 담으면 추천 일정을 만들거나 날짜와 시간을 직접 정할 수 있어요."
        actions={
          <Button variant="primary" onClick={onGoPlaces}>
            장소 담으러 가기
          </Button>
        }
      />
    );
  }

  return (
    <div className={styles.scheduleTab}>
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
        <EmptyState
          icon={Sparkles}
          title="아직 일정이 없어요"
          body="추천 일정을 만들어 미리 본 뒤 적용하거나, 담은 장소에서 '일정에 넣기'로 직접 정할 수 있어요."
          actions={
            <>
              <Button variant="primary" icon={Sparkles} onClick={onRecommend}>
                추천 일정 만들기
              </Button>
              <Button onClick={onGoPlaces}>담은 장소 보기</Button>
            </>
          }
        />
      ) : (
        <>
          {allDates.length > 1 ? (
            <div className={styles.dayBulk} role="group" aria-label="날짜별 일정 접기">
              <Button size="sm" variant="quiet" icon={ChevronsDownUp} disabled={allDates.every((day) => collapse.isCollapsed(day))} onClick={() => collapse.setAll(allDates, true)}>
                모두 접기
              </Button>
              <Button size="sm" variant="quiet" icon={ChevronsUpDown} disabled={allDates.every((day) => !collapse.isCollapsed(day))} onClick={() => collapse.setAll(allDates, false)}>
                모두 펴기
              </Button>
            </div>
          ) : null}
          {shownDays.map((day) => (
            <DayTimeline
              key={day}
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
            />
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
        </>
      )}
    </div>
  );
}
