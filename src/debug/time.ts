import { type LocalDate, type LocalTime, zonedNow } from '@/domain/date';

/** 어떤 시간대의 벽시계 날짜·시각이 가리키는 순간. 일광절약시간 경계에서도 가장 가까운 순간을 돌려줘요. */
export function wallClockToInstant(date: LocalDate, time: LocalTime, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const target = Date.UTC(y, m - 1, d, hh, mm);
  let guess = target;
  for (let step = 0; step < 3; step += 1) {
    const zoned = zonedNow(new Date(guess), timeZone);
    const [zy, zm, zd] = zoned.date.split('-').map(Number) as [number, number, number];
    const [zh, zmin] = zoned.time.split(':').map(Number) as [number, number];
    const shown = Date.UTC(zy, zm - 1, zd, zh, zmin);
    const diff = target - shown;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

/** datetime-local 입력값(YYYY-MM-DDTHH:mm)으로 */
export function toDatetimeLocal(instant: Date, timeZone: string): string {
  const { date, time } = zonedNow(instant, timeZone);
  return `${date}T${time}`;
}
