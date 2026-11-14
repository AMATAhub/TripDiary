import { Suspense, lazy, useMemo, useState } from 'react';
import { Earth } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useNow, useTrips } from '@/data/hooks';
import { countryStatuses, travelStats } from '@/domain/trip';
import { Card, CardHead, Skeleton } from '@/ui';
import styles from './home.module.css';

// 세계지도(d3-geo + 지도 데이터)는 홈이 그려진 뒤에 따로 불러와요.
const WorldMap = lazy(() => import('@/ui/WorldMap').then((module) => ({ default: module.WorldMap })));

/** ⑤ 지도: 통계 3쌍 + 벡터 세계지도 (분홍 = 다녀옴, 연두 해칭 = 계획). 샘플 여행은 빠져요. */
export function MapCard() {
  const trips = useTrips();
  const now = useNow();
  const stats = useMemo(() => travelStats(trips, now), [trips, now]);
  const countries = useMemo(() => countryStatuses(trips, now), [trips, now]);
  const [focus, setFocus] = useState('');
  const focusCode = countries.some((country) => country.code === focus) ? focus : '';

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
        <div className={styles.mapCanvas}>
          <ErrorBoundary label="지도를">
            <Suspense fallback={<Skeleton height="100%" style={{ background: 'var(--map-sea)' }} />}>
              <WorldMap countries={countries} focusCode={focusCode || undefined} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    </Card>
  );
}
