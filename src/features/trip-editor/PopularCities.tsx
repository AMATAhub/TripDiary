import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { flagEmoji } from '@/domain/countries';
import { DESTINATION_GUIDES, guidesForMonth } from '@/domain/destinations';
import type { Destination } from '@/domain/types';
import { Cover, cx } from '@/ui';
import { MAX_DESTINATIONS, addDestination, parseDestinationInput } from './model';
import styles from './editor.module.css';

interface Props {
  /** 이 달에 가기 좋은 곳을 먼저 보여요 (1~12) */
  month: number;
  destinations: Destination[];
  onChange: (destinations: Destination[]) => void;
  /** (플래그 editor.flagChips) 나라 이름 앞에 국기 */
  flags?: boolean;
}

const SHOWN = 6;

/** 나라·도시 입력 아래 인기 도시 사진 칸: 누르면 여행지에 넣고, 다시 누르면 빼요 */
export function PopularCities({ month, destinations, onChange, flags = false }: Props) {
  const guides = useMemo(() => {
    const first = guidesForMonth(month);
    const rest = DESTINATION_GUIDES.filter((guide) => !first.includes(guide));
    return [...first, ...rest].slice(0, SHOWN);
  }, [month]);
  const full = destinations.length >= MAX_DESTINATIONS;
  // 도시 대표 사진은 샘플 장소 목록에서 골라요. 목록이 커서 이 칸이 보일 때만 따로 불러요
  const [photos, setPhotos] = useState<Record<string, { image: string; credit: string }>>({});
  useEffect(() => {
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ citySamplePhoto }) => {
        if (!alive) return;
        const found: Record<string, { image: string; credit: string }> = {};
        for (const guide of guides) {
          const sample = citySamplePhoto(guide.city);
          if (sample) found[guide.city] = { image: sample.image, credit: sample.credit ? ` · 사진: ${sample.credit.author} (${sample.credit.license}, 위키미디어 공용)` : '' };
        }
        setPhotos(found);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [guides]);

  return (
    <div className={styles.popular}>
      <p className={styles.groupLabel} id="tf-popular">
        {month}월에 가기 좋은 곳
      </p>
      <ul className={styles.popularGrid} aria-labelledby="tf-popular">
        {guides.map((guide) => {
          const picked = destinations.some((dest) => dest.city === guide.city);
          const photo = guide.image ? { image: guide.image, credit: '' } : photos[guide.city];
          return (
            <li key={guide.id}>
              <button
                type="button"
                className={styles.popularTile}
                aria-pressed={picked}
                disabled={!picked && full}
                title={`${guide.summary}${photo?.credit ?? ''}`}
                onClick={() => onChange(picked ? destinations.filter((dest) => dest.city !== guide.city) : addDestination(destinations, parseDestinationInput(guide.city)))}
              >
                <Cover src={photo?.image} seed={guide.city} variant="thumb" className={styles.popularImg} />
                <span className={styles.popularScrim} aria-hidden="true" />
                <span className={styles.popularText}>
                  <strong>{guide.city}</strong>
                  <span>
                    {flags && flagEmoji(guide.countryCode) ? (
                      <span className={cx('flag', styles.popularFlag)} aria-hidden="true">
                        {flagEmoji(guide.countryCode)}
                      </span>
                    ) : null}
                    {guide.country} · {guide.days}일 추천
                  </span>
                </span>
                {picked ? (
                  <span className={styles.popularCheck} aria-hidden="true">
                    <Check size={14} strokeWidth={2.5} />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
