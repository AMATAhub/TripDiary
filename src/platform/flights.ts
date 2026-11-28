/**
 * 항공편 조회 (앱 쪽). 편명 + 출발 날짜 → 출발·도착 공항과 각 공항의 현지 시각.
 * - 키는 브라우저에 없어요. 서버 함수 `/api/flight`(api/flight.ts)가 서버 전용 `FLIGHT_API_KEY`로 AeroDataBox를 불러요.
 * - 켜는 법: `VITE_FLIGHT_ENDPOINT=/api/flight`(웹), 네이티브 앱은 전체 주소(https://…/api/flight). 비면 `hasFlightLookup()`이 false라 버튼이 없어요.
 * - 버튼을 눌렀을 때만 한 번 불러요(무료 요금제 월 호출 수 제한, 서버가 같은 편명·날짜를 30분 캐시).
 * - 같은 출처 요청이라 CSP `connect-src 'self'`로 충분해요.
 */
import type { FlightInfo, FlightResponseBody } from './flightData';
import { FLIGHT_CODE, normalizeFlightCode } from './flightData';

export type { FlightInfo, FlightLeg } from './flightData';

function endpoint(): string {
  const value: unknown = import.meta.env?.VITE_FLIGHT_ENDPOINT;
  return typeof value === 'string' ? value.trim() : '';
}

export function hasFlightLookup(): boolean {
  return !!endpoint();
}

const ERROR_MESSAGE: Record<string, string> = {
  invalid: '편명·날짜를 확인해 주세요 (예: 7C2307, 오늘 앞뒤 1년 안)',
  'not-configured': '항공편 조회를 아직 켜지 않았어요. 시각을 직접 적어 주세요',
  key: '항공 정보 키를 확인해 주세요 (구독·키 오류)',
  quota: '이번 달 항공 정보 조회 한도를 다 썼어요',
  upstream: '항공 정보를 불러오지 못했어요. 잠시 뒤 다시 해 주세요',
};

/** 편명·출발 날짜로 찾아요. 출발 시각이 있으면 찾은 것으로 봐요(도착은 비어 있을 수 있어요). 못 찾으면 빈 목록, 키 오류·한도 초과 등은 Error. */
export async function lookupFlight(number: string, date: string, signal?: AbortSignal): Promise<FlightInfo[]> {
  const base = endpoint();
  if (!base) throw new Error('항공편 조회를 아직 켜지 않았어요');
  const code = normalizeFlightCode(number);
  if (!FLIGHT_CODE.test(code)) throw new Error('편명 형식을 확인해 주세요 (예: 7C2307)');
  const url = `${base}${base.includes('?') ? '&' : '?'}number=${encodeURIComponent(code)}&date=${encodeURIComponent(date)}`;
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error('항공 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요', { cause: error });
  }
  let body: FlightResponseBody | null;
  try {
    body = (await response.json()) as FlightResponseBody;
  } catch {
    body = null;
  }
  if (body && 'flights' in body && Array.isArray(body.flights)) return body.flights;
  const reason = body && 'error' in body ? body.error : '';
  throw new Error(ERROR_MESSAGE[reason] ?? `항공 정보를 불러오지 못했어요 (${response.status})`);
}
