/**
 * 항공편 조회 서버 함수 (Vercel Edge): GET /api/flight?number=7C2157&date=2026-12-14
 * AeroDataBox(RapidAPI) 키는 서버 환경 변수 `FLIGHT_API_KEY`, 2차 조회 AirLabs 노선 시간표 키는 `AIRLABS_API_KEY`에만 있어요
 * (브라우저 번들에 들어가지 않아요). AIRLABS_API_KEY가 없으면 AeroDataBox만 써요.
 * 앱은 `VITE_FLIGHT_ENDPOINT=/api/flight`일 때만 "편명으로 불러오기"를 보여요. 규칙은 src/platform/flightData.ts.
 */
import { flightResponseHeaders, handleFlightRequest } from '../src/platform/flightData';

export const config = { runtime: 'edge' };

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'invalid' }), { status: 405, headers: { ...flightResponseHeaders(405), Allow: 'GET' } });
  }
  const { searchParams } = new URL(request.url);
  const result = await handleFlightRequest(searchParams, process.env.FLIGHT_API_KEY, (input, init) => fetch(input, init), new Date(), process.env.AIRLABS_API_KEY);
  return new Response(JSON.stringify(result.body), { status: result.status, headers: flightResponseHeaders(result.status) });
}
