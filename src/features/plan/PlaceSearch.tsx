import { useEffect, useMemo, useState } from 'react';
import { Check, PenLine, Plus, Search } from 'lucide-react';
import { PLACE_CATEGORIES, type PlaceCategory, type Trip } from '@/domain/types';
import { type PlaceCandidate, getPlaceProvider, isSaved } from '@/platform/places';
import { Button, Chip, Cover, EmptyState, IconButton, Note, TextField, cx } from '@/ui';
import { ManualPlaceForm } from './ManualPlaceForm';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

const CATEGORIES = PLACE_CATEGORIES.filter((category) => category !== '숙소');
/** 여행지에서 이보다 멀면 "이 도시의 장소 검색은 준비 중"으로 봐요 */
const COVERAGE_KM = 80;

/** 장소 검색(PlaceProvider) + 분류 칩 + 직접 입력 */
export function PlaceSearch({ trip, actions, onAdded }: { trip: Trip; actions: PlanActions; onAdded: (placeId: string) => void }) {
  const provider = getPlaceProvider();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PlaceCategory | null>(null);
  const [results, setResults] = useState<PlaceCandidate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showFar, setShowFar] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const destination = trip.destinations[0];
  const near = useMemo(() => (destination?.lat !== undefined && destination.lng !== undefined ? { lat: destination.lat, lng: destination.lng } : undefined), [destination?.lat, destination?.lng]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      provider.search(query, { near, category: category ?? undefined, signal: controller.signal }).then(
        (found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          setFailed(false);
        },
        (error: unknown) => {
          if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return;
          setFailed(true);
        },
      );
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [provider, query, category, near]);

  const nearby = (results ?? []).filter((candidate) => !near || candidate.distanceKm === undefined || candidate.distanceKm <= COVERAGE_KM);
  const far = (results ?? []).filter((candidate) => !nearby.includes(candidate));
  const outOfCoverage = !!near && nearby.length === 0 && far.length > 0;
  const shown = outOfCoverage && showFar ? far : nearby;
  const city = destination?.city ?? '이 도시';

  return (
    <section className={styles.searchBlock} aria-labelledby="plan-search-title">
      <div className={styles.blockHead}>
        <h3 id="plan-search-title" className={styles.blockTitle}>
          장소 찾기
        </h3>
        <Button size="sm" variant={manualOpen ? 'quiet' : 'ghost'} icon={PenLine} onClick={() => setManualOpen((open) => !open)} aria-expanded={manualOpen}>
          직접 입력
        </Button>
      </div>
      {manualOpen ? (
        <ManualPlaceForm
          trip={trip}
          onSubmit={(candidate) => {
            const place = actions.addCandidate(candidate);
            if (place) {
              setManualOpen(false);
              onAdded(place.id);
            }
          }}
          onCancel={() => setManualOpen(false)}
        />
      ) : null}
      <div className={styles.searchRow}>
        <Search size={16} strokeWidth={1.5} aria-hidden="true" className={styles.searchIcon} />
        <TextField label="장소 검색" hideLabel placeholder={`${provider.label}에서 이름·분류로 찾기`} value={query} onChange={setQuery} type="search" className={styles.searchField} />
      </div>
      <div className={styles.chipRow} role="group" aria-label="분류">
        <Chip onClick={() => setCategory(null)} selected={category === null}>
          전체
        </Chip>
        {CATEGORIES.map((item) => (
          <Chip key={item} onClick={() => setCategory(category === item ? null : item)} selected={category === item}>
            {item}
          </Chip>
        ))}
      </div>
      {provider.sample ? (
        <p className={styles.fineNote}>
          <Chip variant="warn">샘플 정보</Chip> {provider.label} 장소 · 영업시간은 체험용이라 실제와 다를 수 있어요.
        </p>
      ) : null}
      {failed ? <Note tone="error">장소를 찾지 못했어요. 담아 둔 장소는 그대로예요. 직접 입력으로 담을 수 있어요.</Note> : null}
      {outOfCoverage ? (
        <Note>
          {city} 장소 검색은 아직 준비 중이에요. 직접 입력으로 담을 수 있어요.{' '}
          <button type="button" className={styles.inlineLink} onClick={() => setShowFar((value) => !value)} aria-expanded={showFar}>
            {showFar ? '샘플 장소 접기' : `${provider.label} 장소 보기`}
          </button>
        </Note>
      ) : null}
      {results && shown.length === 0 && !outOfCoverage ? (
        <EmptyState
          title={category ? `${category} 분류에 맞는 장소가 없어요` : '검색 결과가 없어요'}
          body="다른 검색어를 입력하거나 직접 입력으로 담아 보세요."
          actions={
            category ? (
              <Button size="sm" onClick={() => setCategory(null)}>
                전체 분류 보기
              </Button>
            ) : (
              <Button size="sm" icon={PenLine} onClick={() => setManualOpen(true)}>
                직접 입력
              </Button>
            )
          }
        />
      ) : null}
      {shown.length > 0 ? (
        <ul className={styles.results} aria-label="검색 결과">
          {shown.map((candidate) => {
            const saved = isSaved(candidate, trip.places);
            return (
              <li key={candidate.providerId} className={styles.resultRow}>
                <div className={styles.resultThumb} aria-hidden="true">
                  <Cover src={candidate.image} seed={candidate.name} />
                </div>
                <div className={styles.resultText}>
                  <span className={styles.resultName}>{candidate.name}</span>
                  <span className={styles.resultMeta}>
                    {candidate.city} · {candidate.category}
                    {candidate.source === 'sample' ? ' · 샘플 정보' : ''}
                  </span>
                </div>
                {saved ? (
                  <IconButton icon={Check} label={`${candidate.name} 이미 담은 장소`} className={cx(styles.resultAdd, styles.resultAdded)} onClick={() => onAdded(saved.id)} />
                ) : (
                  <IconButton
                    icon={Plus}
                    label={`${candidate.name} 가고 싶은 곳에 담기`}
                    className={styles.resultAdd}
                    onClick={() => {
                      const place = actions.addCandidate(candidate);
                      if (place) onAdded(place.id);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
