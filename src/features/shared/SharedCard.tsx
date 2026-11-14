import { Link } from 'react-router';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { sharedPlace } from '@/domain/share';
import type { SharedItinerary } from '@/domain/types';
import { Chip, Cover, IconButton } from '@/ui';
import styles from './shared.module.css';

interface SharedCardProps {
  shared: SharedItinerary;
  saved: boolean;
  onToggleSaved: (token: string) => void;
}

/** 탐색 목록의 공유 일정 카드: 커버, 도시, 제목, 스타일, 작성자, 복사 수. 카드 전체가 상세로 가는 링크예요. */
export function SharedCard({ shared, saved, onToggleSaved }: SharedCardProps) {
  const first = shared.destinations[0];
  return (
    <article className={styles.card}>
      <div className={styles.cardCover}>
        <Cover src={shared.cover} seed={shared.title} />
        <IconButton
          className={styles.cardSave}
          variant="photo"
          size="sm"
          icon={saved ? BookmarkCheck : Bookmark}
          label={saved ? `${shared.title} 저장 해제` : `${shared.title} 저장`}
          aria-pressed={saved}
          onClick={() => onToggleSaved(shared.token)}
        />
        <div className={styles.cardFlags}>
          <Chip variant="photo">{shared.days}일</Chip>
          {shared.isSample ? <Chip variant="photo">샘플</Chip> : null}
        </div>
      </div>
      <div className={styles.cardBody}>
        <div>
          <p className={`display ${styles.cardPlace}`}>{first?.city ?? sharedPlace(shared)}</p>
          <p className={styles.cardCountry}>
            {first?.country ? `${first.country} · ` : ''}
            {Number(shared.month.slice(5, 7))}월에 다녀왔어요
          </p>
        </div>
        <h3 className={`display ${styles.cardTitle}`}>
          <Link className={styles.cardTitleLink} to={`/shared/${encodeURIComponent(shared.token)}`}>
            {shared.title}
          </Link>
        </h3>
        {shared.themes.length > 0 ? (
          <div className={styles.chips}>
            {shared.themes.slice(0, 3).map((theme) => (
              <Chip key={theme}>{theme}</Chip>
            ))}
          </div>
        ) : null}
        <div className={styles.cardFoot}>
          <span className={`display ${styles.author}`}>{shared.author.name}</span>
          <span className={styles.copies}>복사 {shared.copies.toLocaleString('ko-KR')}</span>
        </div>
      </div>
    </article>
  );
}
