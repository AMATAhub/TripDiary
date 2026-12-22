import { type SyntheticEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { openPriorityGateWhenSettled, priorityImagesSettled, subscribePriorityImages } from '@/app/idle';
import { hintKey, priorityImagesIn, recordHints } from '@/app/lcpHint';
import { useImageUrl } from '@/data/hooks';
import { cx } from './primitives';
import styles from './ui.module.css';

function hash(seed: string): number {
  let h = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    h ^= seed.charCodeAt(index);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PALETTES = [
  { sky: ['#bfe3f7', '#fbd9ee'], sun: '#fff3c9', far: '#8cc3dc', mid: '#5aa3bf', near: '#2f7d98' },
  { sky: ['#ffd9c9', '#f9c4e4'], sun: '#fff0d2', far: '#d49ab8', mid: '#a86e9a', near: '#6f4777' },
  { sky: ['#cdeccd', '#bfe3f7'], sun: '#fdf6cf', far: '#9fcf9a', mid: '#6aae78', near: '#3d8363' },
  { sky: ['#c9d8f7', '#e9d4f5'], sun: '#fff', far: '#9fb0dc', mid: '#7286bd', near: '#48598f' },
  { sky: ['#fbe6b8', '#f8c9c0'], sun: '#fffbe6', far: '#e3a98a', mid: '#c27d6a', near: '#8d5450' },
  { sky: ['#bfe9e6', '#d7f0c8'], sun: '#fffbe0', far: '#86cfc4', mid: '#4faaa0', near: '#2c7f7b' },
] as const;

/**
 * 사진이 없는 여행·장소에 쓰는 자체 제작 풍경 그림.
 * 이름(seed)이 같으면 항상 같은 그림이 나와요. 외부 이미지를 쓰지 않아요.
 */
export function CoverArt({ seed, className }: { seed: string; className?: string }) {
  const h = hash(seed || 'ttotteona');
  const palette = PALETTES[h % PALETTES.length] ?? PALETTES[0];
  const sunX = 60 + ((h >> 4) % 200);
  const sunY = 40 + ((h >> 9) % 50);
  const ridge = (offset: number, base: number, amp: number) => {
    const points: string[] = [`M0 200`, `L0 ${base}`];
    for (let x = 0; x <= 320; x += 40) {
      const wave = Math.sin((x + offset) / 46) * amp + Math.sin((x + offset * 2) / 23) * (amp / 3);
      points.push(`L${x} ${(base - wave).toFixed(1)}`);
    }
    points.push('L320 200 Z');
    return points.join(' ');
  };
  const id = `cover-${h.toString(36)}`;
  return (
    <svg className={cx(styles.coverImg, className)} viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.sky[0]} />
          <stop offset="1" stopColor={palette.sky[1]} />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill={`url(#${id})`} />
      <circle cx={sunX} cy={sunY} r="22" fill={palette.sun} opacity="0.9" />
      <path d={ridge(h % 97, 118, 18)} fill={palette.far} />
      <path d={ridge((h >> 3) % 131, 146, 14)} fill={palette.mid} />
      <path d={ridge((h >> 6) % 173, 176, 10)} fill={palette.near} />
    </svg>
  );
}

/** 크기 변형(`-480.webp`, `-720.webp`, `-thumb.webp` 160px)을 같이 둔 정적 사진. 원본은 900px이에요. */
const RESPONSIVE_ASSETS = new Set(['/img/kyoto-a.webp', '/img/kyoto-b.webp']);

interface ImageSources {
  src: string;
  srcSet?: string;
  sizes?: string;
}

/**
 * 정적 사진이면 크기별 후보(srcset)를 붙여요. 브라우저가 화면에 그려지는 크기에 맞는 파일을 골라요.
 * - lazy 이미지는 `sizes="auto"`(그려진 너비) — 지원하지 않는 브라우저는 뒤의 100vw(지금까지와 같은 큰 파일)로 골라요.
 * - eager 이미지는 auto를 쓸 수 없어서 부르는 쪽이 `sizes`를 줘요(없으면 100vw).
 *   object-fit: cover라 세로로 긴 칸은 "높이 × 1.5(사진 비율)"를 너비로 적어야 흐려지지 않아요.
 */
export function coverSources(url: string, variant: 'full' | 'thumb', lazy: boolean, sizes?: string): ImageSources {
  if (!RESPONSIVE_ASSETS.has(url)) return { src: url };
  const base = url.slice(0, -'.webp'.length);
  const candidates = [`${base}-480.webp 480w`, `${base}-720.webp 720w`, `${url} 900w`];
  if (variant === 'thumb') candidates.unshift(`${base}-thumb.webp 160w`);
  const fallback = sizes ?? '100vw';
  return { src: url, srcSet: candidates.join(', '), sizes: lazy ? `auto, ${fallback}` : fallback };
}

function rememberPriorityImages(image: HTMLImageElement): void {
  // 화면을 옮긴 뒤에 끝난 로드는 다른 주소의 사진이에요.
  if (!image.isConnected) return;
  recordHints(hintKey(window.location.pathname, window.location.search), priorityImagesIn(image.ownerDocument));
}

interface CoverProps {
  /** asset:/img/…, photo:<id>, art:<seed> 또는 없음 */
  src?: string;
  /** 사진이 없을 때 그림을 만드는 씨앗 (여행·장소 이름) */
  seed: string;
  alt?: string;
  variant?: 'full' | 'thumb';
  className?: string;
  eager?: boolean;
  /** 첫 화면의 가장 큰 사진(LCP 후보): 바로, 높은 우선순위로 받아요. eager를 포함해요. 화면마다 한두 장만. */
  priority?: boolean;
  /** eager·priority일 때 그려질 너비 (예: "(max-width: 767px) 270px, 250px"). lazy는 브라우저가 재요. */
  sizes?: string;
}

/** 여행·장소 대표 이미지. 사진이 없거나 불러오지 못하면 그림으로 대신해요 (빈 회색 판 금지). */
export function Cover({ src, seed, alt = '', variant = 'full', className, eager, priority, sizes }: CoverProps) {
  const { url, loading } = useImageUrl(src, variant);
  const artSeed = src?.startsWith('art:') ? src.slice(4) : seed;
  const lazy = !eager && !priority;
  // lazy 사진은 첫 화면 사진(priority)을 다 칠한 뒤에 요청해요(src/app/idle.ts). 그 전에는 빈 판(사진 자리)만 둬요.
  const settled = useSyncExternalStore(subscribePriorityImages, priorityImagesSettled, () => true);
  useEffect(() => {
    if (lazy) openPriorityGateWhenSettled();
  }, [lazy]);
  const waiting = lazy && !settled && !!url;
  // 정적 사진을 못 받으면(오프라인 등) 깨진 그림 표시 대신 자체 그림을 그리고, 연결되면 다시 받아요.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = !!url && brokenUrl === url;
  useEffect(() => {
    if (!broken) return;
    const retry = () => setBrokenUrl(null);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [broken]);
  const sources = url && !waiting && !broken ? coverSources(url, variant, lazy, sizes) : null;
  // 첫 화면 사진(priority)을 받으면 다음에 열 때 앱 코드보다 먼저 받을 수 있게 적어 둬요(src/app/lcpHint.ts).
  const onLoad = priority && sources ? (event: SyntheticEvent<HTMLImageElement>) => rememberPriorityImages(event.currentTarget) : undefined;
  return (
    <span className={cx(styles.cover, loading && styles.coverLoading, className)}>
      {sources ? (
        // loading·sizes·srcset을 src보다 먼저 둬요(속성 순서대로 설정돼서, 반대면 큰 파일을 먼저 받기 시작해요).
        <img
          className={styles.coverImg}
          loading={lazy ? 'lazy' : 'eager'}
          fetchPriority={priority ? 'high' : undefined}
          decoding={priority ? undefined : 'async'}
          sizes={sources.sizes}
          srcSet={sources.srcSet}
          src={sources.src}
          alt={alt}
          onLoad={onLoad}
          onError={url?.startsWith('/') ? () => setBrokenUrl(url) : undefined}
        />
      ) : loading || waiting ? null : (
        <CoverArt seed={artSeed} />
      )}
    </span>
  );
}
