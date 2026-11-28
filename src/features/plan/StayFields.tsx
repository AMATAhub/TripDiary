import { eachDate, parseDate, weekdayKo } from '@/domain/date';
import { type StayDates, overlappingStays } from '@/domain/dayPlan';
import type { Trip } from '@/domain/types';
import { Note, SelectField, TextField } from '@/ui';
import styles from './plan.module.css';

/** 체크아웃이 체크인보다 이르면 알려 줘요 (같은 날이면 체크아웃 시각이 더 늦어야 해요) */
export function stayError(stay: StayDates): string | undefined {
  if (stay.outDate < stay.inDate) return '체크아웃 날짜는 체크인 날짜와 같거나 뒤여야 해요.';
  if (stay.outDate === stay.inDate && stay.checkOut <= stay.checkIn) return '같은 날이면 체크아웃 시각이 체크인보다 늦어야 해요.';
  return undefined;
}

/**
 * 숙소 체크인·체크아웃: 날짜(여행 기간 중 하루)와 시각을 따로 골라요.
 * 여행 중 숙소를 여러 곳 쓰면(예: 4일 중 하루만 리조트) 숙소마다 머무는 날짜를 다르게 넣어요. 다른 숙소와 밤이 겹치면 알려 줘요.
 */
export function StayFields({ trip, value, onChange, placeId }: { trip: Trip; value: StayDates; onChange: (value: StayDates) => void; placeId?: string }) {
  const days = eachDate(trip.startDate, trip.endDate);
  const options = days.map((day, index) => ({ value: day, label: `${parseDate(day).m}/${parseDate(day).d} (${weekdayKo(day)}) · ${index + 1}일 차` }));
  const error = stayError(value);
  const overlaps = error ? [] : overlappingStays(trip, value.inDate, value.outDate, placeId);
  const nights = Math.round((Date.parse(`${value.outDate}T00:00:00Z`) - Date.parse(`${value.inDate}T00:00:00Z`)) / 86_400_000);
  return (
    <div className={styles.stayFields}>
      <div className={styles.fieldRow}>
        <SelectField label="체크인 날짜" value={value.inDate} onChange={(inDate) => onChange({ ...value, inDate, outDate: value.outDate < inDate ? inDate : value.outDate })} options={options} />
        <TextField label="체크인 시각" type="time" value={value.checkIn} onChange={(checkIn) => onChange({ ...value, checkIn })} />
      </div>
      <div className={styles.fieldRow}>
        <SelectField label="체크아웃 날짜" value={value.outDate} onChange={(outDate) => onChange({ ...value, outDate })} options={options} />
        <TextField label="체크아웃 시각" type="time" value={value.checkOut} onChange={(checkOut) => onChange({ ...value, checkOut })} />
      </div>
      {error ? (
        <Note tone="error">{error}</Note>
      ) : (
        <p className={styles.fineNote}>{nights > 0 ? `${nights}박 · ` : '당일 · '}체크인 날과 체크아웃 날에 고정 일정으로 들어가요.</p>
      )}
      {overlaps.length > 0 ? <Note tone="warn">{overlaps.join(', ')}와(과) 머무는 밤이 겹쳐요. 날짜를 확인해 주세요.</Note> : null}
    </div>
  );
}
