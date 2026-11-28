/**
 * 항공편 조회 (AeroDataBox · RapidAPI). 편명 + 출발 날짜 → 출발·도착 공항과 각 공항의 현지 시각.
 * - 키: `.env.local`의 `VITE_FLIGHT_API_KEY`. 없으면 `hasFlightLookup()`이 false라 화면에 버튼이 나오지 않아요.
 * - 버튼을 눌렀을 때만 한 번 불러요(무료 요금제 월 호출 수 제한).
 * - 키는 브라우저에 들어가는 값이라, 공개 배포 때는 서버 함수로 옮겨요.
 * - 배포 CSP connect-src에 https://aerodatabox.p.rapidapi.com이 있어야 해요.
 */

const HOST = 'aerodatabox.p.rapidapi.com';

function apiKey(): string | undefined {
  const value: unknown = (import.meta.env as Record<string, unknown> | undefined)?.VITE_FLIGHT_API_KEY;
  return typeof value === 'string' && value.trim() && !value.includes('여기에') ? value.trim() : undefined;
}

export function hasFlightLookup(): boolean {
  return !!apiKey();
}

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

interface ApiLeg {
  airport?: { iata?: string; name?: string; municipalityName?: string };
  scheduledTime?: { local?: string };
  revisedTime?: { local?: string };
  terminal?: string;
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

/** 편명·출발 날짜로 찾아요. 출발 시각이 있으면 찾은 것으로 봐요(도착은 비어 있을 수 있어요). 못 찾으면 빈 목록, 키 오류·한도 초과 등은 Error. */
export async function lookupFlight(number: string, date: string, signal?: AbortSignal): Promise<FlightInfo[]> {
  const key = apiKey();
  if (!key) throw new Error('항공 정보 키가 없어요');
  const code = number.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(code)) throw new Error('편명 형식을 확인해 주세요 (예: 7C2307)');
  const url = `https://${HOST}/flights/number/${encodeURIComponent(code)}/${date}?withAircraftImage=false&withLocation=false&dateLocalRole=Departure`;
  const response = await fetch(url, { signal, headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': HOST } });
  if (response.status === 204 || response.status === 404) return [];
  if (response.status === 401 || response.status === 403) throw new Error('항공 정보 키를 확인해 주세요 (구독·키 오류)');
  if (response.status === 429) throw new Error('이번 달 항공 정보 조회 한도를 다 썼어요');
  if (!response.ok) throw new Error(`항공 정보를 불러오지 못했어요 (${response.status})`);
  const rows = (await response.json()) as unknown;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row: { number?: string; airline?: { name?: string }; status?: string; isCargo?: boolean; departure?: ApiLeg; arrival?: ApiLeg }): FlightInfo | null => {
      const from = legOf(row.departure);
      const to = arrivalOf(row.arrival);
      if (row.isCargo || !from) return null;
      return { number: (row.number ?? code).replace(/\s+/g, ''), airline: row.airline?.name, status: row.status, from, to };
    })
    .filter((row): row is FlightInfo => row !== null);
}
