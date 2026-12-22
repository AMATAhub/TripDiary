/**
 * 항공편 조회 공통 부분 — 서버 함수(`api/flight.ts`)와 개발 서버(vite.config.ts)가 같이 써요.
 * 1차: AeroDataBox(RapidAPI) 날짜별 운항. 2차(키가 있을 때만): AirLabs 노선 시간표(Routes) — 편명별 출발·도착 현지 시각·비행시간·운항 요일.
 *   AeroDataBox에 없는 공항(예: 보홀 팡라오 TAG)이 낀 편은 1차에서 도착이 비거나 아예 없어서, 2차 시간표로 채워요.
 * 브라우저 코드에서 부르지 않아요(키를 다루는 곳). React·import.meta·process.env를 쓰지 않고, 키는 부르는 쪽이 넘겨줘요.
 *
 * 요청: GET /api/flight?number=7C2157&date=2026-12-14
 * 응답: 200 { flights: FlightInfo[] } (못 찾으면 빈 목록) · 400 { error: 'invalid' } · 503 { error: 'not-configured' }
 *       502 { error: 'key' | 'upstream' } · 429 { error: 'quota' }
 */

export const AERODATABOX_HOST = 'aerodatabox.p.rapidapi.com';
export const AIRLABS_HOST = 'airlabs.co';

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

interface RouteRow {
  flight_iata?: string;
  airline_iata?: string;
  dep_iata?: string;
  dep_time?: string;
  dep_time_utc?: string;
  dep_terminals?: string[];
  arr_iata?: string;
  arr_time?: string;
  arr_time_utc?: string;
  arr_terminals?: string[];
  duration?: number;
  days?: string[];
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function minutesOf(time: string | undefined): number | null {
  const match = time ? /^(\d{2}):(\d{2})/.exec(time) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** 현지 − UTC (분). -12h ~ +14h 안으로 맞춰요 */
function zoneOffset(local: number, utc: number): number {
  let diff = (((local - utc) % 1440) + 1440) % 1440;
  if (diff > 840) diff -= 1440;
  return diff;
}

function addDaysIso(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/**
 * AirLabs 노선 시간표 → 그 날짜(출발 공항 현지)에 뜨는 편. 운항 요일이 맞는 줄만 써요.
 * 도착 날짜는 두 공항의 UTC 차이와 비행시간으로 계산해요(자정을 넘기면 다음 날).
 */
export function parseRoutes(rows: unknown, code: string, date: string): FlightInfo[] {
  if (!Array.isArray(rows) || !DATE.test(date)) return [];
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  const out: FlightInfo[] = [];
  for (const row of rows as RouteRow[]) {
    if (!row || (row.flight_iata && normalizeFlightCode(row.flight_iata) !== code)) continue;
    if (Array.isArray(row.days) && row.days.length > 0 && !row.days.map((day) => day.toLowerCase()).includes(weekday)) continue;
    const depLocal = minutesOf(row.dep_time);
    const arrLocal = minutesOf(row.arr_time);
    if (depLocal === null || arrLocal === null || !row.dep_iata || !row.arr_iata) continue;
    const depUtc = minutesOf(row.dep_time_utc);
    const arrUtc = minutesOf(row.arr_time_utc);
    let shift = 0;
    if (depUtc !== null && arrUtc !== null) {
      const duration = typeof row.duration === 'number' && row.duration > 0 ? row.duration : (arrUtc - depUtc + 1440) % 1440;
      shift = Math.floor((depLocal - zoneOffset(depLocal, depUtc) + duration + zoneOffset(arrLocal, arrUtc)) / 1440);
    } else if (arrLocal < depLocal) {
      shift = 1;
    }
    out.push({
      number: code,
      from: { code: row.dep_iata, city: '', date, time: row.dep_time!.slice(0, 5), terminal: row.dep_terminals?.[0] },
      to: { code: row.arr_iata, city: '', date: addDaysIso(date, shift), time: row.arr_time!.slice(0, 5), terminal: row.arr_terminals?.[0] },
    });
  }
  return out;
}

/** 1차 결과의 빈칸(도착 공항·날짜·시각)을 2차 시간표로 채워요. 1차에 없으면 2차를 그대로 써요. */
export function mergeFlights(primary: FlightInfo[], routes: FlightInfo[]): FlightInfo[] {
  if (routes.length === 0) return primary;
  if (primary.length === 0) return routes;
  return primary.map((flight) => {
    if (flight.to.date && flight.to.time) return flight;
    const match = routes.find((route) => (!flight.from.code || route.from.code === flight.from.code) && route.from.time === flight.from.time) ?? routes.find((route) => !flight.from.code || route.from.code === flight.from.code);
    if (!match) return flight;
    return { ...flight, to: { ...flight.to, code: flight.to.code || match.to.code, date: match.to.date, time: match.to.time, terminal: flight.to.terminal ?? match.to.terminal } };
  });
}

type FetchLike = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;

/**
 * 서버에서 한 번 조회해요. 키가 없으면 503, 입력이 틀리면 400(위쪽 API를 부르지 않아요).
 * 날짜는 오늘 기준 앞뒤 1년 안만 받아요(무료 요금제 호출 수를 아껴요).
 * number·date 말고 다른 값이 붙으면 받지 않아요: 주소만 바꿔 CDN 캐시를 피해 가며 위쪽 API를 계속 부르지 못하게요.
 * routesKey(AirLabs)가 있으면, 1차에서 못 찾았거나 도착이 빈 편만 2차 시간표로 한 번 더 찾아요(한 번 조회에 최대 2번 호출).
 */
export async function handleFlightRequest(params: URLSearchParams, key: string | undefined, fetchImpl: FetchLike, now: Date = new Date(), routesKey?: string): Promise<{ status: number; body: FlightResponseBody }> {
  const code = normalizeFlightCode(params.get('number') ?? '');
  const date = (params.get('date') ?? '').trim();
  const day = Date.parse(`${date}T00:00:00Z`);
  const year = 366 * 24 * 60 * 60 * 1000;
  if ([...params.keys()].some((name) => name !== 'number' && name !== 'date')) return { status: 400, body: { error: 'invalid' } };
  if (!FLIGHT_CODE.test(code) || !DATE.test(date) || Number.isNaN(day) || Math.abs(day - now.getTime()) > year) return { status: 400, body: { error: 'invalid' } };
  const secret = key?.trim();
  const routesSecret = routesKey?.trim();
  if (!secret && !routesSecret) return { status: 503, body: { error: 'not-configured' } };
  const primary = secret ? await askAeroDataBox(code, date, secret, fetchImpl) : { status: 200, body: { flights: [] } as FlightResponseBody };
  if (!routesSecret) return primary;
  const found = 'flights' in primary.body ? primary.body.flights : [];
  if (found.length > 0 && found.every((flight) => flight.to.date && flight.to.time)) return primary;
  const routes = await askAirLabsRoutes(code, date, routesSecret, fetchImpl);
  // 1차가 오류(한도·키)여도 2차에서 찾았으면 그걸 써요
  if (!('flights' in primary.body)) return routes.length > 0 ? { status: 200, body: { flights: routes } } : primary;
  return { status: 200, body: { flights: mergeFlights(found, routes) } };
}

/** 2차: AirLabs 노선 시간표. 실패해도 1차 결과는 그대로 두려고 빈 목록을 돌려줘요. */
async function askAirLabsRoutes(code: string, date: string, secret: string, fetchImpl: FetchLike): Promise<FlightInfo[]> {
  try {
    const response = await fetchImpl(`https://${AIRLABS_HOST}/api/v9/routes?flight_iata=${encodeURIComponent(code)}&api_key=${encodeURIComponent(secret)}`);
    if (!response.ok) return [];
    const body = (await response.json()) as { response?: unknown } | null;
    return parseRoutes(body?.response, code, date);
  } catch {
    return [];
  }
}

/** 1차: AeroDataBox 날짜별 운항 */
async function askAeroDataBox(code: string, date: string, secret: string, fetchImpl: FetchLike): Promise<{ status: number; body: FlightResponseBody }> {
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
