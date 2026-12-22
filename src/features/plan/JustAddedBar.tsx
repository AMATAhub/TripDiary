import { useState } from 'react';
import { CalendarPlus, Check, X } from 'lucide-react';
import { type LocalDate, eachDate, formatDayNumber, formatMonthDay, weekdayKo } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { josa } from '@/domain/schedule';
import type { Trip } from '@/domain/types';
import { Button, IconButton, SelectField } from '@/ui';
import styles from './plan.module.css';

/**
 * 장소를 담은 직후, 검색칸 바로 아래에 보여요: "담은 장소 N개 · 일정 M개"를 나눠 세고,
 * 고른 날짜를 적은 '일정에 넣기'로 그 자리에서 바로 날짜별 일정에 넣어요(담기와 일정 넣기는 다른 일이에요).
 */
export function JustAddedBar({ trip, placeId, date, onDate, onAdd, onClose, quiet = false }: { trip: Trip; placeId: string; date: LocalDate; onDate: (date: LocalDate) => void; onAdd: (placeId: string, date: LocalDate) => void; onClose: () => void; quiet?: boolean }) {
  const [added, setAdded] = useState<LocalDate | null>(null);
  const place = trip.places.find((entry) => entry.id === placeId);
  if (!place) return null;
  const placeCount = trip.places.filter((entry) => !isFramePlace(entry)).length;
  const scheduleCount = trip.schedule.length;
  const inSchedule = trip.schedule.filter((item) => item.placeId === placeId);
  const dates = eachDate(trip.startDate, trip.endDate);
  const dayLabel = `${formatMonthDay(date)} ${weekdayKo(date)}`;
  return (
    <section className={styles.justAdded} aria-labelledby="plan-just-added">
      <div className={styles.justAddedHead}>
        <p id="plan-just-added" className={styles.justAddedTitle}>
          <Check size={16} aria-hidden="true" /> {josa(place.name, '을/를')} 담았어요
        </p>
        <IconButton icon={X} size="sm" variant="bare" label="담은 장소 안내 닫기" onClick={onClose} />
      </div>
      <p className={styles.justAddedCounts} aria-live="polite">
        담은 장소 {placeCount}개 · 일정 {scheduleCount}개
      </p>
      {inSchedule.length > 0 && added ? (
        <p className={styles.justAddedDone}>
          {formatMonthDay(added)} 일정에 넣었어요. 날짜별 일정 탭에서 볼 수 있어요.
        </p>
      ) : (
        <div className={styles.justAddedRow}>
          <SelectField
            label={`${place.name} 넣을 날짜`}
            hideLabel
            value={date}
            onChange={(value) => onDate(value)}
            options={dates.map((value, index) => ({ value, label: `${formatDayNumber(index + 1)} · ${formatMonthDay(value)} ${weekdayKo(value)}` }))}
            className={styles.quickSelect}
          />
          <Button
            size="sm"
            variant={quiet ? 'ghost' : 'primary'}
            icon={CalendarPlus}
            onClick={() => {
              onAdd(placeId, date);
              setAdded(date);
            }}
          >
            {dayLabel} 일정에 넣기
          </Button>
        </div>
      )}
    </section>
  );
}
