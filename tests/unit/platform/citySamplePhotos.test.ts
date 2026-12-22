import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CITY_SAMPLE_CATALOG, citySamplePhoto } from '@/platform/citySamples';
import { smallSampleRef } from '@/features/shared/cityCover';

const publicPath = (ref: string) => `public${ref.replace(/^asset:/, '')}`;

describe('여행 표지에 쓰는 도시 대표 사진', () => {
  const photos = [...new Set(CITY_SAMPLE_CATALOG.map((sample) => sample.city))].flatMap((city) => {
    const photo = citySamplePhoto(city);
    return photo ? [{ city, ...photo }] : [];
  });

  it('도시마다 작은 표지용 파일(폭 240·720)이 있어요', () => {
    expect(photos.length).toBeGreaterThan(0);
    const missing = photos.flatMap(({ image }) => [smallSampleRef(image, 240), smallSampleRef(image, 720)]).filter((ref) => !existsSync(publicPath(ref)));
    expect(missing).toEqual([]);
  });

  it('작은 파일은 목록에서 여러 장 받아도 가벼워요', () => {
    for (const { image } of photos) {
      expect(statSync(publicPath(smallSampleRef(image, 240))).size).toBeLessThan(30_000);
      expect(statSync(publicPath(smallSampleRef(image, 720))).size).toBeLessThan(160_000);
    }
  });

  it('보유 사진이 아닌 주소는 그대로 둬요', () => {
    expect(smallSampleRef('asset:/img/kyoto-a.webp', 240)).toBe('asset:/img/kyoto-a.webp');
  });
});
