import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST_RUN_HINTS, LCP_HINT_KEY, hintKey, hintsFor, priorityImagesIn, recordHints, sanitizeHint } from '@/app/lcpHint';
import { sampleKyotoTrip } from '@/data/seed';
import { BANNER_SIZES } from '@/features/diary/TripBanner';
import { NEXT_MEDIA_SIZES } from '@/features/home/NextTripCard';
import { coverSources } from '@/ui/Cover';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), data };
}

const kyoto = { src: '/img/kyoto-b.webp', srcset: '/img/kyoto-b-480.webp 480w, /img/kyoto-b.webp 900w', sizes: '(max-width: 767px) 384px, 480px' };

describe('첫 화면 사진 힌트', () => {
  beforeEach(() => document.body.replaceChildren());

  it('주소 키는 경로와 ?trip=만 봐요', () => {
    expect(hintKey('/', '?debug=1')).toBe('/');
    expect(hintKey('/diary/', '?trip=t1&date=2026-01-01')).toBe('/diary?trip=t1');
  });

  it('/img/ 밖 주소·이상한 srcset·sizes는 버려요', () => {
    expect(sanitizeHint(kyoto)).toEqual(kyoto);
    expect(sanitizeHint({ src: 'https://evil.example/x.webp' })).toBeNull();
    expect(sanitizeHint({ src: '/img/a.webp', srcset: '/img/a.webp 900w, javascript:alert(1) 1w' })).toBeNull();
    expect(sanitizeHint({ src: '/img/a.webp', sizes: '"><script>' })).toBeNull();
    expect(sanitizeHint({ src: 'blob:http://x/1' })).toBeNull();
  });

  it('적은 사진을 다음에 그대로 돌려줘요. 다시 적으면 갈아 끼워요(쌓이지 않아요)', () => {
    const storage = memoryStorage({ 'ttotteona:bg': 'blue' });
    recordHints('/', [kyoto], storage);
    expect(hintsFor('/', storage)).toEqual([kyoto]);
    const other = { src: '/img/kyoto-a.webp' };
    recordHints('/', [other], storage);
    expect(hintsFor('/', storage)).toEqual([other]);
    recordHints('/', [], storage);
    expect(hintsFor('/', storage)).toEqual([]);
  });

  it('깨진 기록은 무시해요', () => {
    expect(hintsFor('/', memoryStorage({ [LCP_HINT_KEY]: '{oops', 'ttotteona:bg': 'blue' }))).toEqual([]);
    expect(hintsFor('/', memoryStorage({ [LCP_HINT_KEY]: JSON.stringify([['/', [{ src: '//evil/x' }]]]), 'ttotteona:bg': 'blue' }))).toEqual([]);
  });

  it('처음 여는 브라우저는 첫 실행 샘플 사진을, 다녀간 적 있는 브라우저는 기록이 없으면 아무것도 받지 않아요', () => {
    expect(hintsFor('/', memoryStorage())).toEqual(FIRST_RUN_HINTS['/']);
    expect(hintsFor('/', memoryStorage({ 'ttotteona:bg': 'sunset' }))).toEqual([]);
    expect(hintsFor('/plan', memoryStorage())).toEqual([]);
  });

  it('첫 실행 힌트는 홈·다이어리가 실제로 그리는 우선순위 사진의 srcset·sizes와 같아요', () => {
    const sample = sampleKyotoTrip('2026-11-15');
    // 홈의 우선순위 사진은 다음 여행 카드의 사진(샘플 여행의 첫 장소 사진) 한 장이에요
    const firstPlace = sample.places.find((place) => place.category !== '숙소');
    const next = coverSources((sample.lodging?.image ?? firstPlace?.image ?? sample.cover ?? '').replace('asset:', ''), 'full', false, NEXT_MEDIA_SIZES);
    expect(FIRST_RUN_HINTS['/']).toEqual([{ src: next.src, srcset: next.srcSet, sizes: next.sizes }]);
    const diary = coverSources((sample.cover ?? '').replace('asset:', ''), 'full', false, BANNER_SIZES);
    expect(FIRST_RUN_HINTS['/diary']).toEqual([{ src: diary.src, srcset: diary.srcSet, sizes: diary.sizes }]);
  });

  it('문서의 우선순위 사진을 읽어요', () => {
    const image = document.createElement('img');
    image.setAttribute('fetchpriority', 'high');
    image.setAttribute('sizes', kyoto.sizes);
    image.setAttribute('srcset', kyoto.srcset);
    image.setAttribute('src', kyoto.src);
    document.body.append(image, document.createElement('img'));
    expect(priorityImagesIn(document)).toEqual([kyoto]);
  });
});
