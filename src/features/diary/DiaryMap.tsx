import { Suspense, lazy, useMemo, useState } from 'react';
import { MapPinned } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import type { LocalDate } from '@/domain/date';
import type { PhotoMeta, Trip } from '@/domain/types';
import { useOfflineUi } from '@/features/offline/useOfflineUi';
import { Chip, EmptyState, Skeleton } from '@/ui';
import styles from './diary.module.css';

// 타일 지도(Leaflet)는 지도 탭을 열 때만 불러와요
const TileMap = lazy(() => import('@/ui/TileMap'));

type Tone = 'pink' | 'lime' | 'ink';

interface MapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  label?: string;
  tone?: Tone;
}

const TONE_TEXT: Record<Tone, string> = { lime: '계획', pink: '다녀옴', ink: '사진 위치' };

/** 그날(또는 여행 전체)의 계획 장소(연두)·다녀온 곳(분홍)·사진 위치(진한 점) */
export function DiaryMap({ trip, date, photos }: { trip: Trip; date: LocalDate; photos: readonly PhotoMeta[] }) {
  const [scope, setScope] = useState<'day' | 'trip'>('day');
  const [selectedId, setSelectedId] = useState<string | undefined>();

  const listWhenOffline = useOfflineUi();
  const points = useMemo(() => {
    const inScope = (value: string | undefined) => scope === 'trip' || value === date;
    const visitedPlaces = new Set(trip.visits.filter((visit) => inScope(visit.date) && visit.placeId).map((visit) => visit.placeId as string));
    const out: MapPoint[] = [];
    const plannedPlaces = new Set(trip.schedule.filter((item) => inScope(item.date)).map((item) => item.placeId));
    for (const place of trip.places) {
      if (typeof place.lat !== 'number' || typeof place.lng !== 'number') continue;
      const visited = visitedPlaces.has(place.id);
      if (!visited && !plannedPlaces.has(place.id)) continue;
      out.push({ id: `place:${place.id}`, name: place.name, lat: place.lat, lng: place.lng, tone: visited ? 'pink' : 'lime', label: visited ? '다녀옴' : '계획' });
    }
    photos
      .filter((photo) => inScope(photo.date) && typeof photo.lat === 'number' && typeof photo.lng === 'number')
      .slice(0, 300)
      .forEach((photo, index) => out.push({ id: `photo:${photo.id}`, name: `사진 ${index + 1}`, lat: photo.lat as number, lng: photo.lng as number, tone: 'ink', label: '사진' }));
    return out;
  }, [trip, photos, scope, date]);

  const selected = points.find((point) => point.id === selectedId);
  const counts = { lime: 0, pink: 0, ink: 0 } as Record<Tone, number>;
  points.forEach((point) => {
    counts[point.tone ?? 'ink'] += 1;
  });

  return (
    <div className={styles.mapTab}>
      <div className={styles.albumBar}>
        <div className={styles.chipRow} role="group" aria-label="지도 범위">
          <Chip selected={scope === 'day'} onClick={() => setScope('day')}>
            이 날
          </Chip>
          <Chip selected={scope === 'trip'} onClick={() => setScope('trip')}>
            여행 전체
          </Chip>
        </div>
        <ul className={styles.legend} aria-label="지도 범례">
          {(['lime', 'pink', 'ink'] as const).map((tone) => (
            <li key={tone}>
              <span className={styles[`dot_${tone}`]} aria-hidden="true" />
              {TONE_TEXT[tone]} {counts[tone]}
            </li>
          ))}
        </ul>
      </div>
      {points.length === 0 ? (
        <EmptyState icon={MapPinned} title="지도에 놓을 곳이 아직 없어요" body="좌표가 있는 장소를 계획에 담거나, 위치 정보가 있는 사진을 가져오면 여기에 보여요." />
      ) : (
        <div className={styles.mapBox}>
          <ErrorBoundary label="지도를">
            <Suspense fallback={<Skeleton height="100%" />}>
              <TileMap points={points} selectedId={selectedId} onSelect={setSelectedId} listWhenOffline={listWhenOffline} ariaLabel={`${trip.name} ${scope === 'day' ? '이 날' : '전체'} 지도, 표시 ${points.length}곳`} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
      {selected ? (
        <p className={styles.mapSelected} aria-live="polite">
          <Chip variant={selected.tone === 'pink' ? 'pink' : selected.tone === 'lime' ? 'lime' : 'light'}>{TONE_TEXT[selected.tone ?? 'ink']}</Chip>
          {selected.name}
        </p>
      ) : null}
    </div>
  );
}
