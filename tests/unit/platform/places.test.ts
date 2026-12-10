import { describe, expect, it } from 'vitest';
import { FLIGHT_PREFIX, blockPlace } from '@/domain/dayPlan';
import type { Place } from '@/domain/types';
import { type PlaceCandidate, candidateToPlace, isSaved, manualCandidate } from '@/platform/places';

const STAMP = '2026-11-15T00:00:00.000Z';
const bamboo: PlaceCandidate = { providerId: 'sample:bamboo', name: '아라시야마 대나무숲', city: '교토', lat: 35.0094, lng: 135.6668, category: '문화', stayMinutes: 60, source: 'sample' };
// 공급자 id 없이 담긴 장소(직접 입력·예전 기록)로 이름·좌표 규칙을 확인해요
const saved = (patch: Partial<PlaceCandidate> = {}): Place => candidateToPlace({ ...bamboo, providerId: 'manual:x', name: '아라시야마 대나무 숲', ...patch }, STAMP, 'pl_1');

describe('isSaved (중복 담기 막기)', () => {
  it('띄어쓰기만 다르면 같은 장소', () => {
    expect(isSaved(bamboo, [saved()])?.id).toBe('pl_1');
  });
  it('문장부호·전각 차이도 무시', () => {
    expect(isSaved({ ...bamboo, name: '아라시야마·대나무숲' }, [saved()])?.id).toBe('pl_1');
  });
  it('이름이 같아도 150m보다 멀면 다른 장소', () => {
    expect(isSaved({ ...bamboo, lat: 35.0194 }, [saved()])).toBeUndefined();
  });
  it('가까우면(약 100m) 같은 장소', () => {
    expect(isSaved({ ...bamboo, lat: 35.0103 }, [saved()])?.id).toBe('pl_1');
  });
  it('좌표가 한쪽이라도 없으면 이름만 봐요', () => {
    expect(isSaved({ ...bamboo, lat: undefined, lng: undefined }, [saved()])?.id).toBe('pl_1');
    expect(isSaved(bamboo, [saved({ lat: undefined, lng: undefined })])?.id).toBe('pl_1');
  });
  it('다른 이름은 다른 장소', () => {
    expect(isSaved({ ...bamboo, name: '금각사' }, [saved()])).toBeUndefined();
  });
  it('공급자 id가 둘 다 있으면 id가 먼저: 같으면 이름이 달라도 같은 장소, 다르면 이름이 같아도 다른 장소', () => {
    const withId = (providerId: string, name: string) => ({ ...saved({ name }), providerId }) as Place;
    expect(isSaved(bamboo, [withId('sample:bamboo', '내가 붙인 이름')])?.id).toBe('pl_1');
    expect(isSaved(bamboo, [withId('sample:other', '아라시야마 대나무숲')])).toBeUndefined();
  });
  it('목록에서 담으면 공급자 id를 저장하고, 직접 입력 id는 저장하지 않아요', () => {
    expect(candidateToPlace(bamboo, STAMP, 'pl_2').providerId).toBe('sample:bamboo');
    expect(saved().providerId).toBeUndefined();
  });
  it('직접 입력 후보는 공급자 id가 있는 담은 장소와도 이름으로 비교해요', () => {
    const fromList = candidateToPlace(bamboo, STAMP, 'pl_3');
    expect(isSaved({ ...bamboo, providerId: 'manual:아라시야마 대나무숲' }, [fromList])?.id).toBe('pl_3');
  });
});

describe('isSaved: 일정 뼈대용 장소는 담은 장소가 아니에요', () => {
  // 지도 검색 칸에서 "헤난"을 찾아 숙소로 넣으려는 후보
  const henann = manualCandidate({ name: '헤난', city: '보홀', category: '숙소', lat: 9.5494, lng: 123.7745, address: 'Alona Beach Rd, Panglao' });
  // "‘헤난’ 이 일정 추가하기"로 생긴 장소: 좌표가 없고 "담은 장소" 목록에 안 보여요. 일정을 지워도 장소는 남아요.
  const typedItem = blockPlace([], 'free', STAMP, '헤난');

  it('직접 적은 일정과 이름이 같아도 담을 수 있어요', () => {
    expect(isSaved(henann, [typedItem])).toBeUndefined();
  });
  it('위치를 붙인 직접 적은 일정(같은 이름·같은 좌표)도 담은 장소로 보지 않아요', () => {
    expect(isSaved(henann, [{ ...typedItem, lat: 9.5494, lng: 123.7745 }])).toBeUndefined();
  });
  it('기본 빠른 채우기(식사)·항공편과 이름이 같아도 담을 수 있어요', () => {
    expect(isSaved(manualCandidate({ name: '식사', city: '보홀' }), [blockPlace([], 'meal', STAMP)])).toBeUndefined();
    const flight: Place = { ...typedItem, id: 'pl_flight', name: '7C2307', providerId: `${FLIGHT_PREFIX}7C2307` };
    expect(isSaved(manualCandidate({ name: '7C2307', city: '보홀' }), [flight])).toBeUndefined();
  });
  it('같은 이름의 진짜 담은 장소가 함께 있으면 그 장소를 찾아요', () => {
    const real = candidateToPlace(henann, STAMP, 'pl_real');
    expect(isSaved(henann, [typedItem, real])?.id).toBe('pl_real');
  });
});
