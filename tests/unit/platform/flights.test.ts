import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flightResponseHeaders, handleFlightRequest, parseFlights } from '@/platform/flightData';
import { hasFlightLookup, lookupFlight } from '@/platform/flights';

const NOW = new Date('2026-11-28T00:00:00Z');
const upstream = (body: unknown, status = 200) => vi.fn(async () => ({ status, ok: status >= 200 && status < 300, json: async () => body }));
const params = (number: string, date: string) => new URLSearchParams({ number, date });

describe('항공편 조회 — AeroDataBox 응답 해석 (서버 공통)', () => {
  it('출발·도착이 다 있으면 공항 코드와 각 공항 현지 시각을 돌려줘요', () => {
    const [flight] = parseFlights(
      [
        {
          number: 'KE 703',
          airline: { name: 'Korean Air' },
          departure: { airport: { iata: 'ICN', municipalityName: 'Seoul' }, scheduledTime: { local: '2026-12-14 10:00+09:00' } },
          arrival: { airport: { iata: 'NRT', municipalityName: 'Tokyo' }, scheduledTime: { local: '2026-12-14 12:25+09:00' } },
        },
      ],
      'KE703',
    );
    expect(flight).toMatchObject({ number: 'KE703', from: { code: 'ICN', time: '10:00' }, to: { code: 'NRT', date: '2026-12-14', time: '12:25' } });
  });

  it('도착 공항·시각이 없는 편(제주항공 7C2157 부산→보홀 팡라오)도 출발 정보로 찾은 것으로 봐요', () => {
    const [flight] = parseFlights(
      [
        {
          number: '7C 2157',
          departure: { airport: { iata: 'PUS', municipalityName: 'Busan-si' }, scheduledTime: { local: '2026-12-14 21:05+09:00' } },
          arrival: { airport: { name: 'City of Tagbilaran' }, quality: [] },
        },
      ],
      '7C2157',
    );
    expect(flight).toMatchObject({ number: '7C2157', from: { code: 'PUS', time: '21:05' }, to: { code: '', city: 'City of Tagbilaran', date: '', time: '' } });
  });

  it('출발 시각도 없는 줄·화물편은 빼요', () => {
    expect(parseFlights([{ number: 'XX1', departure: { airport: { iata: 'PUS' } }, arrival: {} }, { number: 'XX2', isCargo: true, departure: { scheduledTime: { local: '2026-12-14 01:00+09:00' } } }], 'XX1')).toEqual([]);
    expect(parseFlights({ not: 'a list' }, 'XX1')).toEqual([]);
  });
});

describe('항공편 조회 서버 함수 (/api/flight) — 키는 서버에서만', () => {
  it('키를 위쪽 API 머리글로만 보내고, 찾은 결과를 30분 캐시해요', async () => {
    const fetchImpl = upstream([{ number: 'KE703', departure: { airport: { iata: 'ICN' }, scheduledTime: { local: '2026-12-14 10:00+09:00' } } }]);
    const result = await handleFlightRequest(params(' ke 703 ', '2026-12-14'), 'server-key', fetchImpl, NOW);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ flights: [{ number: 'KE703', from: { code: 'ICN' } }] });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe('https://aerodatabox.p.rapidapi.com/flights/number/KE703/2026-12-14?withAircraftImage=false&withLocation=false&dateLocalRole=Departure');
    expect(init.headers['X-RapidAPI-Key']).toBe('server-key');
    expect(JSON.stringify(result.body)).not.toContain('server-key');
    expect(flightResponseHeaders(200)['Cache-Control']).toContain('s-maxage=1800');
    expect(flightResponseHeaders(502)['Cache-Control']).toBe('no-store');
  });

  it('틀린 편명·날짜(형식·앞뒤 1년 밖)는 위쪽 API를 부르지 않고 400이에요', async () => {
    const fetchImpl = upstream([]);
    for (const [number, date] of [['hello', '2026-12-14'], ['KE703', '2026/12/14'], ['KE703', '2030-01-01'], ['', '']]) {
      expect((await handleFlightRequest(params(number!, date!), 'k', fetchImpl, NOW)).status).toBe(400);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('키가 없으면 503(켜지 않음), 위쪽 오류는 키·한도·기타로 나눠 알려요', async () => {
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), '  ', upstream([]), NOW)).toEqual({ status: 503, body: { error: 'not-configured' } });
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), 'k', upstream(null, 204), NOW)).toEqual({ status: 200, body: { flights: [] } });
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), 'k', upstream(null, 403), NOW)).toEqual({ status: 502, body: { error: 'key' } });
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), 'k', upstream(null, 429), NOW)).toEqual({ status: 429, body: { error: 'quota' } });
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), 'k', upstream(null, 500), NOW)).toEqual({ status: 502, body: { error: 'upstream' } });
    const broken = vi.fn(async () => {
      throw new Error('network');
    });
    expect(await handleFlightRequest(params('KE703', '2026-12-14'), 'k', broken, NOW)).toEqual({ status: 502, body: { error: 'upstream' } });
  });
});

describe('항공편 조회 — 앱 쪽 (키 없이 /api/flight만 불러요)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('VITE_FLIGHT_ENDPOINT가 없으면 버튼이 없고, 있으면 그 주소로 편명·날짜만 보내요', async () => {
    vi.stubEnv('VITE_FLIGHT_ENDPOINT', '');
    expect(hasFlightLookup()).toBe(false);
    vi.stubEnv('VITE_FLIGHT_ENDPOINT', '/api/flight');
    expect(hasFlightLookup()).toBe(true);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ flights: [{ number: '7C2157', from: { code: 'PUS', city: 'Busan', date: '2026-12-14', time: '21:05' }, to: { code: '', city: '', date: '', time: '' } }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const [flight] = await lookupFlight('7c 2157', '2026-12-14');
    expect(flight?.from.time).toBe('21:05');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/flight?number=7C2157&date=2026-12-14');
    expect(JSON.stringify(init.headers)).not.toMatch(/rapidapi/i);
  });

  it('서버가 알려 준 오류를 사람이 읽을 말로 바꿔요', async () => {
    vi.stubEnv('VITE_FLIGHT_ENDPOINT', '/api/flight');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'quota' }), { status: 429 })));
    await expect(lookupFlight('KE703', '2026-12-14')).rejects.toThrow('이번 달 항공 정보 조회 한도를 다 썼어요');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'not-configured' }), { status: 503 })));
    await expect(lookupFlight('KE703', '2026-12-14')).rejects.toThrow('항공편 조회를 아직 켜지 않았어요');
  });

  it('앱 코드에는 항공 정보 키·위쪽 주소를 쓰는 곳이 없어요 (서버 공통 파일과 서버 함수에만)', () => {
    // 설명 주석은 빼고 실제 코드만 봐요
    const client = readFileSync('src/platform/flights.ts', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(client).not.toMatch(/FLIGHT_API_KEY|X-RapidAPI-Key|aerodatabox\.p\.rapidapi\.com/);
    expect(readFileSync('api/flight.ts', 'utf8')).toContain('process.env.FLIGHT_API_KEY');
  });
});
