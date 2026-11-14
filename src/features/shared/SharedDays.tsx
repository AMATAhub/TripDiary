import { formatDuration, formatTimeKo, formatDayNumber } from '@/domain/date';
import { groupByDay } from '@/domain/share';
import type { SharedItem, SharedItinerary } from '@/domain/types';
import { Card, Chip, RouteMap } from '@/ui';
import styles from './shared.module.css';

function points(items: readonly SharedItem[]) {
  return items.flatMap((item) => (item.lat !== undefined && item.lng !== undefined ? [{ name: item.name, lat: item.lat, lng: item.lng }] : []));
}

/** 일차별 장소 목록과 하루 경로 미리보기. 상세 화면과 공유 전 미리보기가 같이 써요. */
export function SharedDays({ shared }: { shared: Pick<SharedItinerary, 'items' | 'days' | 'title'> }) {
  const groups = groupByDay(shared);
  return (
    <div className={styles.days}>
      {groups.map((group) => {
        const route = points(group.items);
        return (
          <Card key={group.day} as="article" label={formatDayNumber(group.day)} className={styles.day}>
            <div className={styles.dayHead}>
              <h3 className={styles.dayTitle}>{formatDayNumber(group.day)}</h3>
              <span className={styles.dayCount}>{group.items.length > 0 ? `${group.items.length}곳` : '쉬는 날'}</span>
            </div>
            {group.items.length === 0 ? (
              <p className={styles.dayEmpty}>이 날은 정해진 일정이 없어요.</p>
            ) : (
              <ol className={styles.items}>
                {group.items.map((item, index) => (
                  <li key={`${item.name}-${index}`} className={styles.item}>
                    <span className={styles.itemNo} aria-hidden="true">
                      {index + 1}
                    </span>
                    <div>
                      <p className={styles.itemName}>{item.name}</p>
                      <p className={styles.itemMeta}>
                        {item.start ? <span>{formatTimeKo(item.start)}</span> : null}
                        <span>{formatDuration(item.stayMinutes)}</span>
                        <Chip>{item.category}</Chip>
                      </p>
                      {item.note ? <p className={styles.itemNote}>{item.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {route.length > 0 ? (
              <div className={styles.dayMap}>
                <RouteMap points={route} label={`${formatDayNumber(group.day)} 경로: ${route.map((point) => point.name).join(', ')}`} />
              </div>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}
