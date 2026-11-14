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

interface CoverProps {
  /** asset:/img/…, photo:<id>, art:<seed> 또는 없음 */
  src?: string;
  /** 사진이 없을 때 그림을 만드는 씨앗 (여행·장소 이름) */
  seed: string;
  alt?: string;
  variant?: 'full' | 'thumb';
  className?: string;
  eager?: boolean;
}

/** 여행·장소 대표 이미지. 사진이 없거나 불러오지 못하면 그림으로 대신해요 (빈 회색 판 금지). */
export function Cover({ src, seed, alt = '', variant = 'full', className, eager }: CoverProps) {
  const { url, loading } = useImageUrl(src, variant);
  const artSeed = src?.startsWith('art:') ? src.slice(4) : seed;
  return (
    <span className={cx(styles.cover, loading && styles.coverLoading, className)}>
      {url ? <img className={styles.coverImg} src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" /> : loading ? null : <CoverArt seed={artSeed} />}
    </span>
  );
}
