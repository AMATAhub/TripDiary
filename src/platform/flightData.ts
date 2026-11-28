/**
 * 항공편 조회 공통 부분 (AeroDataBox · RapidAPI) — 서버 함수(`api/flight.ts`)와 개발 서버(vite.config.ts)가 같이 써요.
 * 브라우저 코드에서 부르지 않아요(키를 다루는 곳). React·import.meta·process.env를 쓰지 않고, 키는 부르는 쪽이 넘겨줘요.
 *
 * 요청: GET /api/flight?number=7C2157&date=2026-12-14
 * 응답: 200 { flights: FlightInfo[] } (못 찾으면 빈 목록) · 400 { error: 'invalid' } · 503 { error: 'not-configured' }
 *       502 { error: 'key' | 'upstream' } · 429 { error: 'quota' }
 */

export const AERODATABOX_HOST = 'aerodatabox.p.rapidapi.com';

/** 편명 (예: 7C2307, KE703) */
export const FLIGHT_CODE = /^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface FlightLeg {
  /** IATA (ICN). 항공 정보에 없는 공항이면 빈 문자열 */
  code: string;
  /** 도시 (Seoul) */
  city: string;
  /** YYYY-MM-DD (그 공항 현지). 도착 정보가 없으면 빈 문자열 */
  date: string;
  /** HH:mm (그 공항 현지). 도착 정보가 없으면 빈 문자열 */
  time: string;
  terminal?: string;
}

export interface FlightInfo {
  number: string;
  airline?: string;
  status?: string;
  from: FlightLeg;
  to: FlightLeg;
}

export type FlightError = 'invalid' | 'not-configured' | 'key' | 'quota' | 'upstream';
export type FlightResponseBody = { flights: FlightInfo[] } | { error: FlightError };

interface ApiLeg {
  airport?: { iata?: string; name?: string; municipalityName?: string };
  scheduledTime?: { local?: string };
  revisedTime?: { local?: string };
  terminal?: string;
}

interface ApiRow {
  number?: string;
  airline?: { name?: string };
  status?: string;
  isCargo?: boolean;
  departure?: ApiLeg;
  arrival?: ApiLeg;
}

function legOf(leg: ApiLeg | undefined): FlightLeg | null {
  const local = leg?.scheduledTime?.local ?? leg?.revisedTime?.local;
  const match = local ? /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(local) : null;
  if (!leg || !match) return null;
  return { code: leg.airport?.iata ?? '', city: leg.airport?.municipalityName ?? leg.airport?.name ?? '', date: match[1]!, time: match[2]!, terminal: leg.terminal };
}

/**
 * 도착 쪽은 공항·시각이 항공 정보에 없을 수 있어요(예: 새로 연 보홀 팡라오 TAG — 제주항공 7C2157은 출발만 나와요).
 * 그때는 공항 이름만 담고 날짜·시각은 비워서 돌려줘요. 화면이 도착 시각은 직접 적게 해요.
 */
function arrivalOf(leg: ApiLeg | undefined): FlightLeg {
  return legOf(leg) ?? { code: leg?.airport?.iata ?? '', city: leg?.airport?.municipalityName ?? leg?.airport?.name ?? '', date: '', time: '' };
}

/** 편명 다듬기: 대문자, 빈칸 없이 */
export function normalizeFlightCode(number: string): string {
  return number.trim().toUpperCase().replace(/\s+/g, '');
}

/** AeroDataBox 응답 → 찾은 항공편 (출발 시각이 있으면 찾은 것으로 봐요. 화물편은 빼요) */
export function parseFlights(rows: unknown, code: string): FlightInfo[] {
  if (!Array.isArray(rows)) return [];
  return (rows as ApiRow[])
    .map((row): FlightInfo | null => {
      const from = legOf(row?.departure);
      if (!row || row.isCargo || !from) return null;
      return { number: (row.number ?? code).replace(/\s+/g, ''), airline: row.airline?.name, status: row.status, from, to: arrivalOf(row.arrival) };
    })
    .filter((row): row is FlightInfo => row !== null);
}

type FetchLike = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;

/**
 * 서버에서 한 번 조회해요. 키가 없으면 503, 입력이 틀리면 400(위쪽 API를 부르지 않아요).
 * 날짜는 오늘 기준 앞뒤 1년 안만 받아요(무료 요금제 호출 수를 아껴요).
 */
export async function handleFlightRequest(params: URLSearchParams, key: string | undefined, fetchImpl: FetchLike, now: Date = new Date()): Promise<{ status: number; body: FlightResponseBody }> {
  const code = normalizeFlightCode(params.get('number') ?? '');
  const date = (params.get('date') ?? '').trim();
  const day = Date.parse(`${date}T00:00:00Z`);
  const year = 366 * 24 * 60 * 60 * 1000;
  if (!FLIGHT_CODE.test(code) || !DATE.test(date) || Number.isNaN(day) || Math.abs(day - now.getTime()) > year) return { status: 400, body: { error: 'invalid' } };
  const secret = key?.trim();
  if (!secret) return { status: 503, body: { error: 'not-configured' } };
  const url = `https://${AERODATABOX_HOST}/flights/number/${encodeURIComponent(code)}/${date}?withAircraftImage=false&withLocation=false&dateLocalRole=Departure`;
  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await fetchImpl(url, { headers: { 'X-RapidAPI-Key': secret, 'X-RapidAPI-Host': AERODATABOX_HOST } });
  } catch {
    return { status: 502, body: { error: 'upstream' } };
  }
  if (response.status === 204 || response.status === 404) return { status: 200, body: { flights: [] } };
  if (response.status === 401 || response.status === 403) return { status: 502, body: { error: 'key' } };
  if (response.status === 429) return { status: 429, body: { error: 'quota' } };
  if (!response.ok) return { status: 502, body: { error: 'upstream' } };
  let rows: unknown;
  try {
    rows = await response.json();
  } catch {
    return { status: 502, body: { error: 'upstream' } };
  }
  return { status: 200, body: { flights: parseFlights(rows, code) } };
}

/** 응답 머리글: 찾은 결과는 CDN에 30분 캐시해요(같은 편명·날짜를 여러 번 불러도 위쪽 API는 한 번만) */
export function flightResponseHeaders(status: number): Record<string, string> {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': status === 200 ? 'public, max-age=0, s-maxage=1800' : 'no-store',
  };
}
