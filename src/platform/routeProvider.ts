/**
 * 이동 시간 조회 지점 — 실제 경로 서비스를 붙일 때 바꾸는 곳은 여기 한 곳뿐이에요.
 * 기본 구현은 직선거리 추정(`estimateTravelMinutes`)이고, 추정할 수 없으면 만들어 내지 않고 "알 수 없음"(null)을 돌려줘요.
 * (`PlaceProvider.route`는 장소 검색 서비스가 경로도 줄 때 쓰는 선택 메서드예요.)
 */
import { type LatLng, estimateTravelMinutes } from '@/domain/geo';

export interface RouteLookup {
  /** 알 수 없으면 null. 시간을 지어내지 않아요. */
  minutes: number | null;
  /** estimate = 직선거리 추정(화면에 "추정"으로 표시), provider = 경로 서비스가 계산 */
  source: 'estimate' | 'provider';
}

export interface RouteProvider {
  id: string;
  /** 화면에 보일 이름 */
  label: string;
  travelTime(from: LatLng | undefined, to: LatLng | undefined, options?: { signal?: AbortSignal }): Promise<RouteLookup>;
}

/** 지금 쓰는 직선거리 추정. 좌표가 없거나 추정할 수 없으면 minutes가 null이에요. */
export const estimateRouteProvider: RouteProvider = {
  id: 'estimate',
  label: '직선거리 추정',
  travelTime(from, to) {
    if (!from || !to) return Promise.resolve({ minutes: null, source: 'estimate' });
    // estimateTravelMinutes가 추정 불가를 null로 돌려주는 계약에도, 숫자만 돌려주는 계약에도 맞아요.
    const minutes: unknown = estimateTravelMinutes(from, to);
    return Promise.resolve({ minutes: typeof minutes === 'number' && Number.isFinite(minutes) ? minutes : null, source: 'estimate' });
  },
};

let current: RouteProvider = estimateRouteProvider;

export function getRouteProvider(): RouteProvider {
  return current;
}

/** 경로 서비스를 붙일 때(또는 테스트에서) 바꿔 끼워요. 인자 없이 부르면 기본 추정으로 돌아가요. */
export function setRouteProvider(provider: RouteProvider = estimateRouteProvider): void {
  current = provider;
}
