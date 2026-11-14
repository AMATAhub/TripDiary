import { CalendarRange, MapPin, Sparkles } from 'lucide-react';
import { type LocalDate, eachDate, formatRangeShort, parseDate, weekdayKo } from '@/domain/date';
import { type Conflict, sortItems } from '@/domain/schedule';
import { tripDayNumber } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Chip, EmptyState, LinkButton } from '@/ui';
import { DayTimeline } from './DayTimeline';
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
}

export function ScheduleTab({ trip, date, onDate, conflicts, actions, selectedPlaceId, onSelect, onRecommend, onGoPlaces }: Props) {
  const days = eachDate(trip.startDate, trip.endDate);
  const shownDays = date ? [date] : days;
  const outside = sortItems(trip.schedule.filter((item) => item.date < trip.startDate || item.date > trip.endDate));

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
            />
          ))}
          {!date && outside.length > 0
            ? [...new Set(outside.map((item) => item.date))].map((day) => (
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
