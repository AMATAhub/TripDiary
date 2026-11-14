import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Earth } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { whenNearViewportAndSettled } from '@/app/idle';
import { useNow, useTrips } from '@/data/hooks';
import { countryStatuses, travelStats } from '@/domain/trip';
import { Card, CardHead, Skeleton } from '@/ui';
import styles from './home.module.css';

// 세계지도(d3-geo + 지도 데이터)는 홈이 그려진 뒤에 따로 불러와요.
const WorldMap = lazy(() => import('@/ui/WorldMap').then((module) => ({ default: module.WorldMap })));

/**
 * 지도 칸이 화면 가까이 오고 첫 화면(사진·글자)이 다 그려진 뒤에야 지도 코드를 불러와요.
 * 그 전에는 같은 크기의 바다색 판을 보여 줘서 자리가 바뀌지 않아요.
 */
function useDeferredMap() {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || ready) return;
    return whenNearViewportAndSettled(element, () => setReady(true));
  }, [ready]);
  return { ref, ready };
}

const mapPlaceholder = <Skeleton height="100%" style={{ background: 'var(--map-sea)' }} />;

/** ⑤ 지도: 통계 3쌍 + 벡터 세계지도 (분홍 = 다녀옴, 연두 해칭 = 계획). 샘플 여행은 빠져요. */
export function MapCard() {
  const trips = useTrips();
  const now = useNow();
  const stats = useMemo(() => travelStats(trips, now), [trips, now]);
  const countries = useMemo(() => countryStatuses(trips, now), [trips, now]);
  const [focus, setFocus] = useState('');
  const focusCode = countries.some((country) => country.code === focus) ? focus : '';
  const deferred = useDeferredMap();

  return (
    <Card labelledBy="home-map">
      <CardHead
        icon={Earth}
        title="지도"
        id="home-map"
        right={
          <select className={styles.yearSelect} aria-label="지도에 보일 나라" value={focusCode} onChange={(event) => setFocus(event.target.value)}>
            <option value="">모든 나라</option>
            {countries
              .filter((country) => country.code)
              .map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
          </select>
        }
      />
      <div className={styles.mapBody}>
        <dl className={styles.mapStats}>
          <div>
            <dd className={styles.statNumber}>{stats.travelDays}</dd>
            <dt className={styles.statLabel}>여행한 날</dt>
          </div>
          <div>
            <dd className={styles.statNumber}>{stats.countriesVisited}</dd>
            <dt className={styles.statLabel}>다녀온 나라</dt>
          </div>
          <div>
            <dd className={styles.statNumber}>{stats.tripsPlanned}</dd>
            <dt className={styles.statLabel}>계획한 여행</dt>
          </div>
        </dl>
        <div className={styles.mapCanvas} ref={deferred.ref}>
          {deferred.ready ? (
            <ErrorBoundary label="지도를">
              <Suspense fallback={mapPlaceholder}>
                <WorldMap countries={countries} focusCode={focusCode || undefined} />
              </Suspense>
            </ErrorBoundary>
          ) : (
            mapPlaceholder
          )}
        </div>
      </div>
    </Card>
  );
}
