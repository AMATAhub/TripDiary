import { afterEach, describe, expect, it } from 'vitest';
import { estimateRouteProvider, getRouteProvider, setRouteProvider } from '@/platform/routeProvider';
import { SHARED_SCHEMA_VERSION } from '@/domain/types';
import { parseShared } from '@/domain/share';
import { SAMPLE_SHARED } from '@/data/sampleShared';

describe('P-14 RouteProvider', () => {
  afterEach(() => setRouteProvider());

  it('좌표가 없으면 시간을 지어내지 않고 null이에요', async () => {
    expect(await estimateRouteProvider.travelTime(undefined, { lat: 35, lng: 135 })).toEqual({ minutes: null, source: 'estimate' });
    expect(await estimateRouteProvider.travelTime({ lat: 35, lng: 135 }, undefined)).toEqual({ minutes: null, source: 'estimate' });
  });

  it('좌표가 있으면 직선거리 추정 분을 돌려줘요', async () => {
    const result = await estimateRouteProvider.travelTime({ lat: 35.0116, lng: 135.7681 }, { lat: 34.9949, lng: 135.785 });
    expect(result.source).toBe('estimate');
    expect(result.minutes).toBeGreaterThan(0);
  });

  it('제공자를 바꿔 끼우고 되돌릴 수 있어요', async () => {
    setRouteProvider({ id: 'fake', label: '시험', travelTime: () => Promise.resolve({ minutes: 7, source: 'provider' }) });
    expect(await getRouteProvider().travelTime({ lat: 0, lng: 0 }, { lat: 1, lng: 1 })).toEqual({ minutes: 7, source: 'provider' });
    setRouteProvider();
    expect(getRouteProvider()).toBe(estimateRouteProvider);
  });
});

describe('P-14 공유 payload schemaVersion', () => {
  const sample = SAMPLE_SHARED[0]!;
  it('버전이 없는 옛 공유본은 1로 읽어요', () => {
    const { schemaVersion: _drop, ...legacy } = sample;
    void _drop;
    expect(parseShared(legacy)?.schemaVersion).toBe(SHARED_SCHEMA_VERSION);
  });
  it('올바르지 않은 버전은 거절해요', () => {
    for (const bad of [0, -1, 1.5, '1', 1000]) expect(parseShared({ ...sample, schemaVersion: bad })).toBeNull();
  });
});
