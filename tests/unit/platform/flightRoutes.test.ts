/**
 * 항공편 조회 2차: AeroDataBox에 없는 공항(보홀 팡라오 TAG)이 낀 편은 AirLabs 노선 시간표로 도착·출발을 채워요.
 * (시각은 시험용 값이에요.)
 */
import { describe, expect, it, vi } from 'vitest';
import { handleFlightRequest, mergeFlights, parseRoutes } from '@/platform/flightData';

const NOW = new Date('2026-12-10T00:00:00Z');
const params = (number: string, date: string) => new URLSearchParams({ number, date });

// 부산 21:05(UTC 12:05) 출발 → 보홀 다음 날 00:50(UTC 16:50) 도착, 월·금 운항
const OUTBOUND = { flight_iata: '7C2157', dep_iata: 'PUS', dep_time: '21:05', dep_time_utc: '12:05', arr_iata: 'TAG', arr_time: '00:50', arr_time_utc: '16:50', duration: 285, days: ['mon', 'fri'] };
// 보홀 01:50(UTC 17:50) 출발 → 부산 07:05(UTC 22:05) 도착, 화·토 운항
const RETURN = { flight_iata: '7C2158', dep_iata: 'TAG', dep_time: '01:50', dep_time_utc: '17:50', arr_iata: 'PUS', arr_time: '07:05', arr_time_utc: '22:05', duration: 255, days: ['tue', 'sat'] };

type Call = [string, { headers?: Record<string, string> } | undefined];

/** 주소로 1차(AeroDataBox)·2차(AirLabs) 응답을 나눠 줘요 */
function fakeFetch(aero: { status: number; body?: unknown }, routes: { status: number; body?: unknown }) {
  return vi.fn(async (url: string) => {
    const reply = url.startsWith('https://airlabs.co/') ? routes : aero;
    return { status: reply.status, ok: reply.status >= 200 && reply.status < 300, json: async () => reply.body };
  });
}

describe('AirLabs 노선 시간표 해석', () => {
  it('운항 요일이 맞는 날만, 자정을 넘기면 도착 날짜가 다음 날이에요', () => {
    // 2026-12-14는 월요일
    expect(parseRoutes([OUTBOUND], '7C2157', '2026-12-14')).toEqual([
      { number: '7C2157', from: { code: 'PUS', city: '', date: '2026-12-14', time: '21:05', terminal: undefined }, to: { code: 'TAG', city: '', date: '2026-12-15', time: '00:50', terminal: undefined } },
    ]);
    // 화요일에는 뜨지 않아요
    expect(parseRoutes([OUTBOUND], '7C2157', '2026-12-15')).toEqual([]);
    // 같은 날 도착
    expect(parseRoutes([RETURN], '7C2158', '2026-12-19')[0]?.to).toMatchObject({ code: 'PUS', date: '2026-12-19', time: '07:05' });
  });

  it('다른 편명·시각이 빠진 줄·이상한 응답은 건너뛰어요', () => {
    expect(parseRoutes([{ ...OUTBOUND, flight_iata: '7C2159' }], '7C2157', '2026-12-14')).toEqual([]);
    expect(parseRoutes([{ ...OUTBOUND, arr_time: undefined }], '7C2157', '2026-12-14')).toEqual([]);
    expect(parseRoutes(null, '7C2157', '2026-12-14')).toEqual([]);
    expect(parseRoutes({ error: 'x' }, '7C2157', '2026-12-14')).toEqual([]);
  });

  it('UTC 시각이 없으면 도착 시각이 출발보다 이르면 다음 날로 봐요', () => {
    const row = { ...OUTBOUND, dep_time_utc: undefined, arr_time_utc: undefined };
    expect(parseRoutes([row], '7C2157', '2026-12-14')[0]?.to.date).toBe('2026-12-15');
  });

  it('1차에서 도착이 빈 편은 2차로 채우고, 1차의 공항 이름은 그대로 둬요', () => {
    const primary = [{ number: '7C2157', airline: 'Jeju Air', from: { code: 'PUS', city: 'Busan-si', date: '2026-12-14', time: '21:05' }, to: { code: '', city: 'City of Tagbilaran', date: '', time: '' } }];
    const merged = mergeFlights(primary, parseRoutes([OUTBOUND], '7C2157', '2026-12-14'));
    expect(merged[0]).toMatchObject({ airline: 'Jeju Air', from: { city: 'Busan-si' }, to: { code: 'TAG', city: 'City of Tagbilaran', date: '2026-12-15', time: '00:50' } });
  });
});

describe('서버 조회 — 받지 않는 요청', () => {
  it('number·date 말고 다른 값이 붙으면 400이고 위쪽 API를 부르지 않아요(캐시를 피해 호출 수를 쓰지 못하게)', async () => {
    const fetchImpl = vi.fn();
    const result = await handleFlightRequest(new URLSearchParams({ number: 'KE703', date: '2026-12-14', x: '1' }), 'k', fetchImpl as never, new Date('2026-12-10T00:00:00Z'), 'r');
    expect(result).toEqual({ status: 400, body: { error: 'invalid' } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('서버 조회 — AeroDataBox 다음에 AirLabs', () => {
  const aeroNoArrival = [{ number: '7C 2157', airline: { name: 'Jeju Air' }, departure: { airport: { iata: 'PUS', municipalityName: 'Busan-si' }, scheduledTime: { local: '2026-12-14 21:05+09:00' } }, arrival: { airport: { name: 'City of Tagbilaran' } } }];

  it('도착이 빈 편(부산→보홀)은 AirLabs로 도착 날짜·시각을 채워요. 키는 주소에만 담고 응답에는 없어요', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: aeroNoArrival }, { status: 200, body: { response: [OUTBOUND] } });
    const result = await handleFlightRequest(params('7c2157', '2026-12-14'), 'aero-key', fetchImpl, NOW, 'labs-key');
    expect(result).toMatchObject({ status: 200, body: { flights: [{ number: '7C2157', from: { code: 'PUS', time: '21:05' }, to: { code: 'TAG', date: '2026-12-15', time: '00:50' } }] } });
    const calls = fetchImpl.mock.calls as unknown as Call[];
    expect(calls).toHaveLength(2);
    expect(calls[1]![0]).toBe('https://airlabs.co/api/v9/routes?flight_iata=7C2157&api_key=labs-key');
    expect(JSON.stringify(result.body)).not.toContain('labs-key');
  });

  it('AeroDataBox에 아예 없는 편(보홀 출발 7C2158)은 AirLabs 결과를 그대로 써요', async () => {
    const fetchImpl = fakeFetch({ status: 204 }, { status: 200, body: { response: [RETURN] } });
    const result = await handleFlightRequest(params('7C2158', '2026-12-19'), 'aero-key', fetchImpl, NOW, 'labs-key');
    expect(result).toMatchObject({ status: 200, body: { flights: [{ from: { code: 'TAG', date: '2026-12-19', time: '01:50' }, to: { code: 'PUS', date: '2026-12-19', time: '07:05' } }] } });
  });

  it('AeroDataBox에 다 있으면 AirLabs를 부르지 않아요(호출 수 아끼기)', async () => {
    const full = [{ number: 'KE703', departure: { airport: { iata: 'ICN' }, scheduledTime: { local: '2026-12-14 10:00+09:00' } }, arrival: { airport: { iata: 'NRT' }, scheduledTime: { local: '2026-12-14 12:30+09:00' } } }];
    const fetchImpl = fakeFetch({ status: 200, body: full }, { status: 200, body: { response: [] } });
    await handleFlightRequest(params('KE703', '2026-12-14'), 'aero-key', fetchImpl, NOW, 'labs-key');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('AirLabs가 실패해도 AeroDataBox 결과(출발만)는 그대로 돌려줘요', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: aeroNoArrival }, { status: 500 });
    const result = await handleFlightRequest(params('7C2157', '2026-12-14'), 'aero-key', fetchImpl, NOW, 'labs-key');
    expect(result).toMatchObject({ status: 200, body: { flights: [{ from: { code: 'PUS' }, to: { date: '', time: '' } }] } });
  });

  it('AeroDataBox 한도 초과여도 AirLabs에서 찾으면 그걸 쓰고, 못 찾으면 한도 오류를 알려요', async () => {
    expect(await handleFlightRequest(params('7C2158', '2026-12-19'), 'aero-key', fakeFetch({ status: 429 }, { status: 200, body: { response: [RETURN] } }), NOW, 'labs-key')).toMatchObject({ status: 200 });
    expect(await handleFlightRequest(params('7C2158', '2026-12-19'), 'aero-key', fakeFetch({ status: 429 }, { status: 200, body: { response: [] } }), NOW, 'labs-key')).toEqual({ status: 429, body: { error: 'quota' } });
  });

  it('AirLabs 키가 없으면 지금처럼 AeroDataBox만 불러요. 둘 다 없으면 꺼져 있어요', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: aeroNoArrival }, { status: 200, body: { response: [OUTBOUND] } });
    await handleFlightRequest(params('7C2157', '2026-12-14'), 'aero-key', fetchImpl, NOW);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await handleFlightRequest(params('7C2157', '2026-12-14'), '', fetchImpl, NOW, ' ')).toEqual({ status: 503, body: { error: 'not-configured' } });
  });
});
