import { Suspense, lazy, useMemo } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { type LocalDate, formatMonthDay } from '@/domain/date';
import { sortSchedule } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { useOfflineUi } from '@/features/offline/useOfflineUi';
import { Card, CardHead, Chip, Skeleton } from '@/ui';
import type { TileMapPoint } from '@/ui/TileMap';
import styles from './plan.module.css';

const TileMap = lazy(() => import('@/ui/TileMap'));

/**
 * 지도 ↔ 목록 연결. 날짜를 고르면 그날 순서대로 번호와 점선 경로,
 * 아니면 담은 장소 전체(분홍 = 고정·예약, 연두 = 일정 있음, 먹색 = 아직 일정 없음).
 */
export function PlanMap({
  trip,
  date,
  selectedId,
  onSelect,
  focus,
}: {
  trip: Trip;
  date: LocalDate | null;
  selectedId: string | undefined;
  onSelect: (placeId: string) => void;
  /** 장소 찾기에서 펼친 후보(아직 담지 않은 곳). 지도에 임시로 보이고 그 위치로 확대해요. */
  focus?: TileMapPoint;
}) {
  const listWhenOffline = useOfflineUi();
  const points = useMemo<TileMapPoint[]>(() => {
    const byId = new Map(trip.places.map((place) => [place.id, place]));
    if (date) {
      const seen = new Set<string>();
      const out: TileMapPoint[] = [];
      for (const item of sortSchedule(trip.schedule.filter((entry) => entry.date === date))) {
        const place = byId.get(item.placeId);
        if (!place || place.lat === undefined || place.lng === undefined || seen.has(place.id)) continue;
        seen.add(place.id);
        out.push({ id: place.id, name: `${item.start} ${place.name}`, lat: place.lat, lng: place.lng, tone: item.fixed ? 'pink' : 'lime' });
      }
      return out;
    }
    return trip.places
      .filter((place) => place.lat !== undefined && place.lng !== undefined)
      .map((place) => {
        const items = trip.schedule.filter((item) => item.placeId === place.id);
        const fixed = items.some((item) => item.fixed) || !!place.reservedDate;
        return { id: place.id, name: place.name, lat: place.lat as number, lng: place.lng as number, tone: fixed ? 'pink' : items.length > 0 ? 'lime' : 'ink', label: '' } satisfies TileMapPoint;
      });
  }, [trip.places, trip.schedule, date]);
  const missing = trip.places.length - trip.places.filter((place) => place.lat !== undefined).length;

  return (
    <Card labelledBy="plan-map" className={styles.mapCard}>
      <CardHead id="plan-map" icon={MapIcon} title={date ? `${formatMonthDay(date)} 동선` : '담은 장소 지도'} right={<Chip>{points.length}곳</Chip>} />
      <div className={styles.mapBox}>
        <ErrorBoundary label="지도를">
          <Suspense fallback={<Skeleton height="100%" />}>
            <TileMap points={points} route={!!date} selectedId={selectedId} onSelect={onSelect} focus={focus} listWhenOffline={listWhenOffline} ariaLabel={date ? `${formatMonthDay(date)} 일정 지도` : `${trip.name} 담은 장소 지도`} />
          </Suspense>
        </ErrorBoundary>
      </div>
      <ul className={styles.legend} aria-label="지도 범례">
        <li><span className={styles.legendDot} data-tone="pink" aria-hidden="true" />고정·예약</li>
        <li><span className={styles.legendDot} data-tone="lime" aria-hidden="true" />일정 있음</li>
        {!date ? <li><span className={styles.legendDot} data-tone="ink" aria-hidden="true" />일정 없음</li> : null}
        {focus ? <li className={styles.legendNote}>보는 중: {focus.name} (대략 위치)</li> : null}
        {missing > 0 ? <li className={styles.legendNote}>좌표 없는 {missing}곳은 지도에 없어요</li> : null}
      </ul>
    </Card>
  );
}
