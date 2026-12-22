import { Suspense, lazy, useMemo, useState } from 'react';
import { Camera, CalendarDays, Earth, Tags } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useNow, useTrips, usePhotos } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { barPercent, formatYearMonth, headline, onlySamples, sortCountries, topTripsByPhotos, tripYears, tripsInYear, yearSeries, yearSeriesWithPlan } from '@/domain/stats';
import { flagEmoji } from '@/domain/countries';
import { countryStatuses, placeCategoryCounts } from '@/domain/trip';
import { Button, Card, CardHead, Chip, LinkButton, Note, PageHeader, SelectField, Skeleton, cx } from '@/ui';
import { useFlag, useSkin } from '@/parts';
import styles from './stats.module.css';

// 세계지도(d3-geo + 지도 데이터)는 통계 화면이 그려진 뒤에 따로 불러와요.
const WorldMap = lazy(() => import('@/ui/WorldMap').then((module) => ({ default: module.WorldMap })));

/** 통계: 이미 담긴 기록에서만 계산해요. 샘플 여행은 빠져요. */
export default function StatsPage() {
  const allTrips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const currentYear = parseDate(dateInTimeZone(now, deviceTimeZone())).y;

  const tripi = useSkin('stats.head') === 'tripi';
  // 새 디자인 본문(조각 stats.body): 시안처럼 숫자 3칸·"전체 ▾" 해 고르기·지도·해마다·나라별
  const tripiBody = useSkin('stats.body') === 'tripi';
  const yearOptions = useMemo(() => tripYears(allTrips), [allTrips]);
  const [pickedYear, setYear] = useState<number | null>(null);
  const year = tripiBody && pickedYear !== null && yearOptions.includes(pickedYear) ? pickedYear : null;
  const trips = useMemo(() => tripsInYear(allTrips, year), [allTrips, year]);
  const [bigMap, setBigMap] = useState(false);
  const numbers = useMemo(() => headline(trips, photos, now), [trips, photos, now]);
  // 새 디자인: 계획한 날(아직 오지 않은 날)도 연두 막대로 함께 (기능 stats.plannedYears)
  const withPlan = useFlag('stats.plannedYears') && tripi;
  // 해마다 막대는 해를 골라도 모든 해를 보여 줘요(고른 해만 진하게)
  const years = useMemo(() => (withPlan ? yearSeriesWithPlan(allTrips, now, currentYear) : yearSeries(allTrips, now, currentYear).map((row) => ({ ...row, planned: 0 }))), [allTrips, now, currentYear, withPlan]);
  const countries = useMemo(() => countryStatuses(trips, now), [trips, now]);
  const countryRows = useMemo(() => sortCountries(countries), [countries]);
  const categories = useMemo(() => placeCategoryCounts(trips).slice(0, 8), [trips]);
  const tripPhotos = useMemo(() => topTripsByPhotos(trips, photos, 5), [trips, photos]);

  const hasReal = allTrips.some((trip) => !trip.isSample && !trip.archived);
  const maxDays = Math.max(0, ...years.map((row) => row.days + row.planned));
  const maxCategory = Math.max(0, ...categories.map((row) => row.count));
  const maxPhotos = Math.max(0, ...tripPhotos.map((row) => row.count));
  const yearsEmpty = maxDays === 0;

  const items: { value: number; label: string }[] = tripiBody
    ? [
        { value: numbers.travelDays, label: '여행한 날' },
        { value: numbers.countriesVisited, label: '다녀온 나라' },
        { value: numbers.placesSaved, label: '담은 장소' },
      ]
    : [
    { value: numbers.travelDays, label: '여행한 날' },
    { value: numbers.countriesVisited, label: '다녀온 나라' },
    { value: numbers.tripsDone, label: '다녀온 여행' },
    { value: numbers.tripsPlanned, label: '계획한 여행' },
    { value: numbers.placesSaved, label: '담은 장소' },
    { value: numbers.photos, label: '사진 수' },
  ];

  const yearPicker =
    tripiBody && yearOptions.length > 0 ? (
      <SelectField
        label="통계 기간"
        hideLabel
        className={styles.yearPick}
        value={year === null ? 'all' : String(year)}
        onChange={(value) => setYear(value === 'all' ? null : Number(value))}
        options={[{ value: 'all', label: '전체' }, ...yearOptions.map((item) => ({ value: String(item), label: `${item}년` }))]}
      />
    ) : null;

  return (
    <>
      <PageHeader title="통계" actions={yearPicker} />
      <div className={styles.stack}>
        {onlySamples(allTrips) ? <Note>샘플 여행은 통계에서 빠져요. 내 여행을 만들면 여기에 쌓여요.</Note> : null}

        {tripi ? (
          // 새 디자인(조각 stats.head): 큰 카드 상자 없이 숫자 여섯 칸 (넓은 화면 한 줄, 폰 3칸 두 줄)
          <section aria-labelledby="stats-numbers" className={styles.headTripi}>
            <h2 className="sr-only" id="stats-numbers">
              한눈에
            </h2>
            <dl className={cx(styles.tiles, tripiBody && styles.tiles3)}>
              {items.map((item) => (
                <div key={item.label} className={styles.tile}>
                  <dt className={styles.tileLabel}>{item.label}</dt>
                  <dd className={styles.tileValue}>{item.value}</dd>
                </div>
              ))}
            </dl>
            {!hasReal ? (
              <div className={styles.invite}>
                <span>첫 여행을 만들면 숫자가 채워져요.</span>
                <LinkButton to="/trips/new" variant="primary" size="sm">
                  첫 여행 만들기
                </LinkButton>
              </div>
            ) : null}
          </section>
        ) : (
          <Card labelledBy="stats-numbers">
            <CardHead icon={Earth} title="한눈에" id="stats-numbers" />
            <dl className={styles.numbers}>
              {items.map((item) => (
                <div key={item.label} className={styles.number}>
                  <dt className={styles.label}>{item.label}</dt>
                  <dd className={styles.big}>{item.value}</dd>
                </div>
              ))}
            </dl>
            {!hasReal ? (
              <div className={styles.invite}>
                <span>첫 여행을 만들면 숫자가 채워져요.</span>
                <LinkButton to="/trips/new" variant="primary" size="sm">
                  첫 여행 만들기
                </LinkButton>
              </div>
            ) : null}
          </Card>
        )}

        {tripiBody ? (
          <div className={cx(styles.cols, styles.tCols)}>
            <div className={styles.col}>
              <Card labelledBy="stats-map" className={styles.oMap}>
                <div className={styles.tHead}>
                  <h2 className={styles.tTitle} id="stats-map">
                    다녀온 나라
                  </h2>
                  <Button variant="quiet" size="sm" className={styles.tLink} aria-pressed={bigMap} onClick={() => setBigMap((value) => !value)}>
                    {bigMap ? '지도 작게' : '지도 크게'}
                  </Button>
                </div>
                <div className={cx(styles.map, bigMap && styles.mapBig)}>
                  <ErrorBoundary label="지도를">
                    <Suspense fallback={<Skeleton height="100%" style={{ background: 'var(--map-sea)' }} />}>
                      <WorldMap countries={countries} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              </Card>

              <Card labelledBy="stats-countries" className={styles.oCountries}>
                <h2 className={styles.tTitle} id="stats-countries">
                  나라별
                </h2>
                {countryRows.length > 0 ? (
                  <ul className={styles.countryList}>
                    {countryRows.map((country) => {
                      const flag = flagEmoji(country.code);
                      return (
                        <li key={country.code || country.name} className={styles.countryRow}>
                          <span className={cx('flag', styles.countryFlag)} aria-hidden="true">
                            {flag}
                          </span>
                          <span className={styles.countryText}>
                            <span className={cx('display', styles.countryName)}>{country.name}</span>
                            <span className={styles.countryMeta}>
                              {formatYearMonth(country.month)} · {country.cities.map((city) => city.name).join(', ')}
                            </span>
                          </span>
                          <Chip variant={country.status === 'visited' ? 'pink' : 'lime'}>{country.status === 'visited' ? '다녀옴' : '계획'}</Chip>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className={styles.empty}>{year === null ? '아직 다녀온 나라가 없어요. 여행을 만들면 지도가 물들어요.' : `${year}년에 다녀온 나라가 없어요.`}</p>
                )}
              </Card>
            </div>

            <div className={styles.col}>
              <Card labelledBy="stats-years" className={styles.oYears}>
                <h2 className={styles.tTitle} id="stats-years">
                  해마다 여행한 날
                </h2>
                <ul className={cx(styles.yBars, yearsEmpty && styles.chartEmpty)}>
                  {years.map((row) => (
                    <li key={row.year} className={cx(styles.yCol, year !== null && row.year !== year && styles.yDim)}>
                      <span className={styles.yStack} aria-hidden="true">
                        {row.planned > 0 ? <span className={cx(styles.yBar, styles.yBarPlan)} style={{ height: `${(barPercent(row.planned, maxDays) / 100) * 120}px` }} /> : null}
                        {row.days > 0 ? <span className={styles.yBar} style={{ height: `${(barPercent(row.days, maxDays) / 100) * 120}px` }} /> : null}
                      </span>
                      <span className={styles.yYear}>{row.year}</span>
                      <strong className={styles.yDays}>{row.planned > 0 && row.days === 0 ? `계획 ${row.planned}일` : row.planned > 0 ? `${row.days}일 + 계획 ${row.planned}일` : `${row.days}일`}</strong>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card labelledBy="stats-categories" className={styles.oCats}>
                <h2 className={styles.tTitle} id="stats-categories">
                  가장 많이 담은 장소 종류
                </h2>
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

              <Card labelledBy="stats-photos" className={styles.oPhotos}>
                <h2 className={styles.tTitle} id="stats-photos">
                  사진을 많이 남긴 여행
                </h2>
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
        ) : (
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
                    <span className={styles.value}>{row.planned > 0 ? (row.days > 0 ? `${row.days}+${row.planned}` : `계획 ${row.planned}`) : row.days}</span>
                    {row.planned > 0 ? <div className={cx(styles.pillar, styles.pillarPlan)} style={{ height: `${(barPercent(row.planned, maxDays) / 100) * 126}px` }} /> : null}
                    {row.days > 0 || row.planned === 0 ? <div className={styles.pillar} style={{ height: `${(barPercent(row.days, maxDays) / 100) * 126}px` }} /> : null}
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
              {withPlan && years.some((row) => row.planned > 0) ? (
                <p className={styles.yearLegend} aria-hidden="true">
                  <span>
                    <i className={styles.swatchDone} /> 다녀온 날
                  </span>
                  <span>
                    <i className={styles.swatchPlan} /> 계획한 날
                  </span>
                </p>
              ) : null}
              <table className="sr-only">
                <caption>연도별 여행 일수</caption>
                <thead>
                  <tr>
                    <th scope="col">연도</th>
                    <th scope="col">여행한 날</th>
                    {withPlan ? <th scope="col">계획한 날</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {years.map((row) => (
                    <tr key={row.year}>
                      <th scope="row">{row.year}년</th>
                      <td>{row.days}일</td>
                      {withPlan ? <td>{row.planned}일</td> : null}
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
        )}
      </div>
    </>
  );
}
