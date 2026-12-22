import { useEffect, useState } from 'react';
import type { Trip } from '@/domain/types';
import { useFlag } from '@/parts';

export type SamplePhoto = { image: string; name: string; credit: { author: string; license: string } | null };

type Finder = (city: string) => SamplePhoto | null;

/** 한 번 불러온 샘플 목록의 찾기 함수. 다음 화면부터는 처음 그릴 때 바로 사진을 써요(그림 → 사진으로 깜빡이지 않게). */
let finder: Finder | null = null;

/**
 * 여행에 사진이 없을 때 쓰는 여행지 샘플 사진(일정 샘플 장소 사진). 샘플 목록은 커서 필요할 때만 따로 불러요(첫 화면 코드에 넣지 않아요).
 */
export function useCitySamplePhoto(city: string | undefined, needed: boolean): SamplePhoto | null {
  const [ready, setReady] = useState<Finder | null>(() => finder);
  const wanted = needed && !!city;
  useEffect(() => {
    if (!wanted || ready) return undefined;
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ citySamplePhoto }) => {
        finder = citySamplePhoto;
        if (alive) setReady(() => citySamplePhoto);
      },
      // 못 불러오면(오프라인 등) 자체 그림 그대로예요
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [wanted, ready]);
  return wanted && ready ? ready(city) : null;
}

/**
 * 목록·표지에 쓰는 작은 파일(`public/img/places/small/<이름>-<폭>.webp`). 원본은 한 장에 수백 KB라 폰 목록에는 무거워요.
 * 도시 대표 사진만 만들어 둬요(tests/unit/platform/citySamplePhotos.test.ts가 빠진 파일을 알려 줘요).
 */
export function smallSampleRef(image: string, width: 240 | 720): string {
  return image.replace(/^asset:\/img\/places\/([\w-]+)\.jpg$/, `asset:/img/places/small/$1-${width}.webp`);
}

/** 샘플 사진 출처(마우스를 올리면 보여요): "샘플 사진: 에펠탑 · 이름 (CC BY 2.0, 위키미디어 공용)" */
export function sampleCreditText(sample: SamplePhoto): string {
  return `샘플 사진: ${sample.name}${sample.credit ? ` · ${sample.credit.author} (${sample.credit.license}, 위키미디어 공용)` : ''}`;
}

/**
 * (새 디자인, 플래그 trip.cityCover) 여행 표지: 내가 고른 표지·내 사진이 없으면 여행지 사진으로 채워요.
 * 화면에서만 바꿔 보여 주고 여행 기록(trip.cover)에는 저장하지 않아요. 도시 사진도 없으면 지금처럼 자체 그림이에요.
 * 다이어리는 내 사진으로 오해할 수 있어서 쓰지 않아요.
 */
export function useTripCover(trip: Pick<Trip, 'destinations'> | null, own: string | undefined, size: 'thumb' | 'large' = 'thumb'): { src: string | undefined; sample: SamplePhoto | null } {
  const on = useFlag('trip.cityCover');
  const sample = useCitySamplePhoto(trip?.destinations[0]?.city, on && !!trip && !own);
  if (own || !sample) return { src: own, sample: null };
  return { src: smallSampleRef(sample.image, size === 'thumb' ? 240 : 720), sample };
}
