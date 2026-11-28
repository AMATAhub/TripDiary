import { describe, expect, it } from 'vitest';
import type { Place } from '@/domain/types';
import { type PlaceCandidate, candidateToPlace, isSaved } from '@/platform/places';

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
