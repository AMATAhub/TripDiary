import { useEffect, useState } from 'react';
import { DESTINATION_GUIDES } from '@/domain/destinations';
import { countDays, deviceTimeZone, formatDday, formatRangeShort, zoneOffsetMinutes } from '@/domain/date';
import type { Destination } from '@/domain/types';
import { PhotoCover, StatusPill } from '@/ui';
import styles from './editor.module.css';

interface Props {
  name: string;
  destinations: readonly Destination[];
  startDate: string;
  endDate: string;
  /** 기간을 다 골랐어요(출발·도착) */
  datesReady: boolean;
  timezone: string;
  /** 직접 고른 대표 이미지(없으면 도시 사진) */
  cover: string;
  today: string;
}

/** 첫 도시의 대표 사진: 인기 도시 사진이 있으면 그것, 없으면 샘플 장소 사진(목록이 커서 필요할 때만 불러요) */
function useCityPhoto(city: string | undefined): string | undefined {
  const guideImage = city ? DESTINATION_GUIDES.find((guide) => guide.city === city)?.image : undefined;
  const [sample, setSample] = useState<{ city: string; image: string } | null>(null);
  useEffect(() => {
    if (!city || guideImage) return undefined;
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ citySamplePhoto }) => {
        const found = citySamplePhoto(city);
        if (alive && found) setSample({ city, image: found.image });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [city, guideImage]);
  return guideImage ?? (sample && sample.city === city ? sample.image : undefined);
}

/** 여행자 시간과 여행지 시간의 차이를 짧게: "-8시간", "+1시간 30분", 같으면 "없음" */
function shortDifference(home: string, destination: string, date: string): string | null {
  try {
    const at = new Date(`${date}T12:00:00Z`);
    const diff = zoneOffsetMinutes(at, destination) - zoneOffsetMinutes(at, home);
    if (diff === 0) return '없음';
    const hours = Math.floor(Math.abs(diff) / 60);
    const minutes = Math.abs(diff) % 60;
    return `${diff > 0 ? '+' : '-'}${[hours ? `${hours}시간` : '', minutes ? `${minutes}분` : ''].filter(Boolean).join(' ')}`;
  } catch {
    return null;
  }
}

/**
 * (새 디자인, 넓은 화면) 오른쪽 "이렇게 만들어져요" 미리보기: 고른 도시 사진 표지 + 손글씨 여행 이름 + D-day,
 * 아래 기간·도시·시차. 고른 값이 없으면 빈칸 대신 "미정"으로 보여요(지어내지 않아요).
 */
export function TripPreview({ name, destinations, startDate, endDate, datesReady, timezone, cover, today }: Props) {
  const first = destinations[0];
  const photo = useCityPhoto(first?.city);
  const title = name.trim() || '이름 없는 여행';
  const dday = datesReady ? formatDday(today, startDate) : null;
  const nights = countDays(startDate, endDate) - 1;
  // 시차는 여행지를 골랐을 때만(시간대가 도시에서 정해져요)
  const difference = first ? shortDifference(deviceTimeZone(), timezone, startDate) : null;
  const more = destinations.length > 1 ? ` 외 ${destinations.length - 1}곳` : '';

  return (
    <section className={styles.preview} aria-labelledby="tf-preview-title">
      <h2 className={styles.previewLabel} id="tf-preview-title">
        이렇게 만들어져요
      </h2>
      <div className={styles.previewCard}>
        <PhotoCover
          src={cover || photo}
          seed={first?.city ?? title}
          title={title}
          headingLevel={3}
          size="md"
          sizes="420px"
          badge={dday ? <StatusPill tone="lime">{dday}</StatusPill> : null}
          className={styles.previewCover}
        />
        <dl className={styles.previewStats}>
          <div>
            <dt>{datesReady ? (nights <= 0 ? '당일' : `${nights}박 ${nights + 1}일`) : '기간'}</dt>
            <dd>{datesReady ? formatRangeShort(startDate, endDate) : '미정'}</dd>
          </div>
          <div>
            <dt>{first?.country && first.country !== first.city ? first.country : '도시'}</dt>
            <dd>{first ? `${first.city}${more}` : '미정'}</dd>
          </div>
          {difference ? (
            <div>
              <dt>시차</dt>
              <dd>{difference}</dd>
            </div>
          ) : null}
        </dl>
      </div>
    </section>
  );
}
