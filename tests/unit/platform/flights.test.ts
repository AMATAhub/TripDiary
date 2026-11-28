import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupFlight } from '@/platform/flights';

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('항공편 조회 (AeroDataBox 응답 해석)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('출발·도착이 다 있으면 공항 코드와 각 공항 현지 시각을 돌려줘요', async () => {
    vi.stubEnv('VITE_FLIGHT_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      reply([
        {
          number: 'KE 703',
          airline: { name: 'Korean Air' },
          departure: { airport: { iata: 'ICN', municipalityName: 'Seoul' }, scheduledTime: { local: '2026-12-14 10:00+09:00' } },
          arrival: { airport: { iata: 'NRT', municipalityName: 'Tokyo' }, scheduledTime: { local: '2026-12-14 12:25+09:00' } },
        },
      ]),
    );
    const [flight] = await lookupFlight('ke703', '2026-12-14');
    expect(flight).toMatchObject({ number: 'KE703', from: { code: 'ICN', time: '10:00' }, to: { code: 'NRT', date: '2026-12-14', time: '12:25' } });
  });

  it('도착 공항·시각이 없는 편(제주항공 7C2157 부산→보홀 팡라오)도 출발 정보로 찾은 것으로 봐요', async () => {
    vi.stubEnv('VITE_FLIGHT_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      reply([
        {
          number: '7C 2157',
          airline: { name: 'Jeju Air' },
          departure: { airport: { iata: 'PUS', municipalityName: 'Busan-si' }, scheduledTime: { local: '2026-12-14 21:05+09:00' } },
          arrival: { airport: { name: 'City of Tagbilaran' }, quality: [] },
        },
      ]),
    );
    const [flight] = await lookupFlight('7C2157', '2026-12-14');
    expect(flight).toMatchObject({ number: '7C2157', from: { code: 'PUS', time: '21:05' }, to: { code: '', city: 'City of Tagbilaran', date: '', time: '' } });
  });

  it('출발 시각도 없는 줄·화물편은 빼요', async () => {
    vi.stubEnv('VITE_FLIGHT_API_KEY', 'test-key');
    vi.stubGlobal('fetch', reply([{ number: 'XX1', departure: { airport: { iata: 'PUS' } }, arrival: {} }, { number: 'XX2', isCargo: true, departure: { scheduledTime: { local: '2026-12-14 01:00+09:00' } } }]));
    expect(await lookupFlight('XX1', '2026-12-14')).toEqual([]);
  });
});
