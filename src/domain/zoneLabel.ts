/** 시간대를 사람이 읽는 말로 (순수 함수). "Asia/Tokyo"나 "Etc/GMT-9" 같은 컴퓨터용 이름을 화면에 그대로 보이지 않게 해요 */
import { CITIES, findCity } from './countries';
import { type LocalDate, isValidTimeZone, zoneOffsetMinutes } from './date';

const noon = (date: LocalDate) => new Date(`${date}T12:00:00Z`);

/** 그날 두 시간대의 시각이 같은지 (모르는 시간대면 false) */
export function sameOffset(a: string, b: string, date: LocalDate): boolean {
  return isValidTimeZone(a) && isValidTimeZone(b) && zoneOffsetMinutes(noon(date), a) === zoneOffsetMinutes(noon(date), b);
}

/** 사진의 시차만 알 때 쓰는 이름 (Etc/GMT-9, UTC): 어느 나라인지는 몰라요 */
export function isOffsetZone(timezone: string): boolean {
  return timezone === 'UTC' || timezone.startsWith('Etc/');
}

function offsetText(timezone: string, date: LocalDate): string {
  if (!isValidTimeZone(timezone)) return '';
  const minutes = zoneOffsetMinutes(noon(date), timezone);
  const abs = Math.abs(minutes);
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`;
}

/**
 * "도쿄 시간(UTC+9)" 같은 한 줄. 여행지 도시 → 같은 시간대의 도시 → 시간대 ID 순으로 이름을 찾아요.
 * 시차만 아는 시간대는 시각이 같은 여행지 도시가 있으면 그 이름으로, 없으면 도시를 지어내지 않고 "UTC+9"로 보여요.
 */
export function zoneLabel(timezone: string, destinations: readonly { city: string }[], date: LocalDate): string {
  const offset = offsetText(timezone, date);
  const bare = isOffsetZone(timezone);
  const fromDestination = destinations.find(({ city }) => {
    const zone = findCity(city)?.timezone;
    return !!zone && (zone === timezone || (bare && sameOffset(zone, timezone, date)));
  })?.city;
  if (bare && !fromDestination) return offset || timezone;
  const name = fromDestination ?? CITIES.find((city) => city.timezone === timezone)?.ko ?? timezone;
  return `${name} 시간${offset ? `(${offset})` : ''}`;
}
