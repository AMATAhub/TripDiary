import { Plus } from 'lucide-react';
import { useNow } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { pickGuide } from '@/domain/destinations';
import { Nothing, skinned } from '@/parts';
import { LinkButton, PhotoCover, StatusPill } from '@/ui';
import styles from './explore.module.css';

/** (새 디자인) 탐색 맨 위: 이번 달 추천 도시 하나를 사진 표지로, 바로 여행 만들기 */
function ExploreHeadTripi() {
  const now = useNow();
  const today = parseDate(dateInTimeZone(now, deviceTimeZone()));
  const guide = pickGuide(today.m, today.d);
  if (!guide) return null;
  return (
    <PhotoCover
      className={styles.head}
      src={guide.image}
      seed={guide.city}
      title={`${guide.city}, ${guide.country}`}
      sub={guide.summary}
      size="md"
      badge={<StatusPill tone="lime">{`${today.m}월 추천`}</StatusPill>}
      stats={[
        { label: '추천 일정', value: guide.days, unit: '일' },
        { label: '분위기', value: guide.tags[0] ?? '-' },
        { label: '가기 좋은 달', value: guide.bestMonths.length, unit: '달' },
      ]}
    >
      <LinkButton to={`/trips/new?city=${encodeURIComponent(guide.city)}`} variant="primary" size="sm" icon={Plus} className={styles.headCta}>
        이곳으로 여행 만들기
      </LinkButton>
    </PhotoCover>
  );
}

/** 탐색 위쪽: 옛 디자인은 없음 (조각 id explore.head) */
export const ExploreHead = skinned('explore.head', { classic: Nothing, tripi: ExploreHeadTripi });
