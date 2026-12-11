import { Suspense, lazy, useMemo } from 'react';
import { Camera, CalendarDays, Earth, Tags } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useNow, useTrips, usePhotos } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { barPercent, formatYearMonth, headline, onlySamples, sortCountries, topTripsByPhotos, yearSeries } from '@/domain/stats';
import { countryStatuses, placeCategoryCounts } from '@/domain/trip';
import { Card, CardHead, Chip, LinkButton, Note, PageHeader, Skeleton, StatStrip, cx } from '@/ui';
import { useSkin } from '@/parts';
import styles from './stats.module.css';

// 세계지도(d3-geo + 지도 데이터)는 통계 화면이 그려진 뒤에 따로 불러와요.
const WorldMap = lazy(() => import('@/ui/WorldMap').then((module) => ({ default: module.WorldMap })));

/** 통계: 이미 담긴 기록에서만 계산해요. 샘플 여행은 빠져요. */
export default function StatsPage() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const currentYear = parseDate(dateInTimeZone(now, deviceTimeZone())).y;

  const numbers = useMemo(() => headline(trips, photos, now), [trips, photos, now]);
  const years = useMemo(() => yearSeries(trips, now, currentYear), [trips, now, currentYear]);
  const countries = useMemo(() => countryStatuses(trips, now), [trips, now]);
  const countryRows = useMemo(() => sortCountries(countries), [countries]);
  const categories = useMemo(() => placeCategoryCounts(trips).slice(0, 8), [trips]);
  const tripPhotos = useMemo(() => topTripsByPhotos(trips, photos, 5), [trips, photos]);

  const tripi = useSkin('stats.head') === 'tripi';
  const hasReal = trips.some((trip) => !trip.isSample && !trip.archived);
  const maxDays = Math.max(0, ...years.map((row) => row.days));
  const maxCategory = Math.max(0, ...categories.map((row) => row.count));
  const maxPhotos = Math.max(0, ...tripPhotos.map((row) => row.count));
  const yearsEmpty = maxDays === 0;

  const items: { value: number; label: string }[] = [
    { value: numbers.travelDays, label: '여행한 날' },
    { value: numbers.countriesVisited, label: '다녀온 나라' },
    { value: numbers.tripsDone, label: '다녀온 여행' },
    { value: numbers.tripsPlanned, label: '계획한 여행' },
    { value: numbers.placesSaved, label: '담은 장소' },
    { value: numbers.photos, label: '사진 수' },
  ];

  return (
    <>
      <PageHeader title="통계" />
      <div className={styles.stack}>
        {onlySamples(trips) ? <Note>샘플 여행은 통계에서 빠져요. 내 여행을 만들면 여기에 쌓여요.</Note> : null}

        <Card labelledBy="stats-numbers">
          <CardHead icon={Earth} title="한눈에" id="stats-numbers" />
          {tripi ? (
            // 새 디자인(조각 stats.head): 큰 숫자 세 칸 두 줄
            <div className={styles.numbersTripi}>
              <StatStrip variant="plain" items={items.slice(0, 3)} />
              <StatStrip variant="plain" items={items.slice(3)} />
            </div>
          ) : (
            <dl className={styles.numbers}>
              {items.map((item) => (
                <div key={item.label} className={styles.number}>
                  <dt className={styles.label}>{item.label}</dt>
                  <dd className={styles.big}>{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {!hasReal ? (
            <div className={styles.invite}>
              <span>첫 여행을 만들면 숫자가 채워져요.</span>
              <LinkButton to="/trips/new" variant="primary" size="sm">
                첫 여행 만들기
              </LinkButton>
            </div>
          ) : null}
        </Card>

        <div className={styles.cols}>
          <div className={styles.col}>
            <Card labelledBy="stats-map">
              <CardHead icon={Earth} title="다녀온 나라 지도" id="stats-map" />
              <div className={styles.map}>
                <ErrorBoundary label="지도를">
                  <Suspense fallback={<Skeleton height="100%" style={{ background: 'var(--map-sea)' }} />}>
                    <WorldMap countries={countries} />
                  </Suspense>
                </ErrorBoundary>
              </div>
              {countryRows.length > 0 ? (
                <ul className={styles.countries} aria-label="나라별 여행 상태" tabIndex={0}>
                  {countryRows.map((country) => (
                    <li key={country.code || country.name} className={styles.country}>
                      <Chip variant={country.status === 'visited' ? 'pink' : 'lime'}>{country.status === 'visited' ? '다녀옴' : '계획'}</Chip>
                      <span className={cx('display', styles.countryName)}>{country.name}</span>
                      <span className={styles.countryMeta}>
                        {formatYearMonth(country.month)} · {country.cities.map((city) => city.name).join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>아직 다녀온 나라가 없어요. 여행을 만들면 지도가 물들어요.</p>
              )}
            </Card>
          </div>

          <div className={styles.col}>
            <Card labelledBy="stats-years">
              <CardHead icon={CalendarDays} title="연도별 여행 일수" id="stats-years" />
              <div className={cx(styles.chart, yearsEmpty && styles.chartEmpty)} aria-hidden="true">
                {years.map((row) => (
                  <div key={row.year} className={styles.column}>
                    <span className={styles.value}>{row.days}</span>
                    <div className={styles.pillar} style={{ height: `${(barPercent(row.days, maxDays) / 100) * 126}px` }} />
                  </div>
                ))}
              </div>
              <div className={styles.axis} aria-hidden="true">
                {years.map((row) => (
                  <span key={row.year} className={styles.axisLabel}>
                    {row.year}
                  </span>
                ))}
              </div>
              <table className="sr-only">
                <caption>연도별 여행 일수</caption>
                <thead>
                  <tr>
                    <th scope="col">연도</th>
                    <th scope="col">여행한 날</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((row) => (
                    <tr key={row.year}>
                      <th scope="row">{row.year}년</th>
                      <td>{row.days}일</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card labelledBy="stats-categories">
              <CardHead icon={Tags} title="가장 많이 담은 장소 종류" id="stats-categories" />
              {categories.length > 0 ? (
                <ul className={styles.bars}>
                  {categories.map((row) => (
                    <li key={row.category} className={styles.barRow}>
                      <span className={styles.barName}>{row.category}</span>
                      <span className={styles.track} aria-hidden="true">
                        <span className={styles.fill} style={{ display: 'block', width: `${barPercent(row.count, maxCategory)}%` }} />
                      </span>
                      <span className={styles.barCount}>{row.count}곳</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>장소를 담으면 종류별로 모아 보여요.</p>
              )}
            </Card>

            <Card labelledBy="stats-photos">
              <CardHead icon={Camera} title="사진을 많이 남긴 여행" id="stats-photos" />
              {tripPhotos.length > 0 ? (
                <ul className={styles.bars}>
                  {tripPhotos.map((row) => (
                    <li key={row.tripId} className={styles.barRow}>
                      <span className={cx('display', styles.barName)}>{row.name}</span>
                      <span className={styles.track} aria-hidden="true">
                        <span className={cx(styles.fill, styles.fillPink)} style={{ display: 'block', width: `${barPercent(row.count, maxPhotos)}%` }} />
                      </span>
                      <span className={styles.barCount}>{row.count}장</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>사진을 가져오면 여행별로 모아 보여요.</p>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
