import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Image as ImageIcon, MapPin, MapPinned, Plus, Search, X } from 'lucide-react';
import { type CommonItem, searchCommonItems } from '@/domain/commonItems';
import { PLACE_CATEGORIES, type PlaceCategory, type Trip } from '@/domain/types';
import { samplePhoto } from '@/platform/citySamples';
import { type PlaceCandidate, getPlaceProvider, isSaved } from '@/platform/places';
import { Button, Chip, Cover, EmptyState, IconButton, Note, TextField, cx } from '@/ui';
import { ManualPlaceForm } from './ManualPlaceForm';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

const CATEGORIES = PLACE_CATEGORIES.filter((category) => category !== '숙소');

/** 사진 칸: 샘플 사진(위키미디어 공용)이 있으면 출처와 함께 보여 주고, 없으면 빈 칸이에요. */
function PhotoSlot({ candidate }: { candidate: PlaceCandidate }) {
  const photo = samplePhoto(candidate.providerId);
  const [failed, setFailed] = useState(false);
  return (
    <figure className={styles.photoFigure}>
      <div className={styles.photoSlot}>
        {photo && !failed ? (
          <img src={photo.file} alt={`${candidate.name} 사진`} loading="lazy" onError={() => setFailed(true)} />
        ) : (
          <span className={styles.photoEmpty}>
            <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
            사진 준비 중
          </span>
        )}
      </div>
      {photo && !failed ? (
        <figcaption className={styles.photoCredit}>
          사진: {photo.author} ·{' '}
          {photo.licenseUrl ? (
            <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">
              {photo.license}
            </a>
          ) : (
            photo.license
          )}
          {photo.source ? (
            <>
              {' · '}
              <a href={photo.source} target="_blank" rel="noopener noreferrer">
                위키미디어 공용
              </a>
            </>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

function PlaceDetail({ id, candidate }: { id: string; candidate: PlaceCandidate }) {
  const hours = candidate.openTime && candidate.closeTime ? `${candidate.openTime}–${candidate.closeTime}` : '시간 확인 필요';
  return (
    <div id={id} className={styles.placeDetail}>
      <PhotoSlot candidate={candidate} />
      <div className={styles.placeDetailText}>
        {candidate.summary ? <p className={styles.placeSummary}>{candidate.summary}</p> : null}
        <dl className={styles.placeFacts}>
          {candidate.bestSeason ? (
            <>
              <dt>좋은 시기</dt>
              <dd>{candidate.bestSeason}</dd>
            </>
          ) : null}
          {candidate.bestTime ? (
            <>
              <dt>좋은 시간</dt>
              <dd>{candidate.bestTime}</dd>
            </>
          ) : null}
          <dt>운영(샘플)</dt>
          <dd>
            {hours} · 머무는 시간 약 {candidate.stayMinutes}분
          </dd>
          {candidate.address ? (
            <>
              <dt>대략 위치</dt>
              <dd>
                <MapPin size={13} strokeWidth={1.5} aria-hidden="true" /> {candidate.address}
              </dd>
            </>
          ) : null}
        </dl>
        {candidate.activities && candidate.activities.length > 0 ? (
          <ul className={styles.placeActivities} aria-label="하면 좋은 활동">
            {candidate.activities.map((activity) => (
              <li key={activity}>{activity}</li>
            ))}
          </ul>
        ) : null}
        {candidate.note ? <p className={styles.placeNote}>{candidate.note}</p> : null}
      </div>
    </div>
  );
}
/** 여행지에서 이보다 멀면 "이 도시의 장소 검색은 준비 중"으로 봐요 */
const COVERAGE_KM = 80;

/**
 * 장소 검색(PlaceProvider) + 분류 칩 + 지도 검색. 검색창 하나로 샘플 장소·공용 일정·지도(구글 Places 또는 OpenStreetMap)를 찾아요.
 * 검색어를 적으면 "‘검색어’ 지도에서 찾기"가 나오고, 누르면 그 이름으로 지도에서 찾아 담는 칸이 펼쳐져요.
 * 결과를 누르면 자세히(사진 칸·시기·시간·활동)가 펼쳐지고 지도에서 위치를 보여 줘요.
 */
export function PlaceSearch({
  trip,
  actions,
  onAdded,
  previewId,
  onPreview,
  stepTitle = '일정 선택',
  slotLabel = null,
  onCommon,
  onCustom,
}: {
  trip: Trip;
  actions: PlanActions;
  onAdded: (placeId: string) => void;
  previewId?: string;
  onPreview?: (candidate: PlaceCandidate | null) => void;
  /** 일정 만들기 ② 단계 제목 */
  stepTitle?: string;
  /** ① 에서 고른 시간 ("12월 15일 01:00–07:00"), 없으면 null */
  slotLabel?: string | null;
  /** 공용 일정(취침·식사·이동…)을 고른 시간에 넣어요. false를 돌려주면(넣지 못함) 검색어를 남겨 둬요 */
  onCommon?: (item: CommonItem) => void | boolean;
  /** 검색어 그대로 새 일정을 고른 시간에 넣어요 ("이 일정 추가하기"). false면 검색어를 남겨 둬요 */
  onCustom?: (name: string) => void | boolean;
}) {
  const provider = getPlaceProvider();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PlaceCategory | null>(null);
  const [results, setResults] = useState<PlaceCandidate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showFar, setShowFar] = useState(false);
  /** 지도에서 찾을 이름 (null이면 지도 검색 칸을 닫아 둬요). 같은 이름으로 다시 눌러도 새로 찾게 번호를 붙여요. */
  const [mapQuery, setMapQuery] = useState<{ name: string; n: number } | null>(null);
  const openMap = (name: string) => {
    const typed = name.trim().slice(0, 80);
    if (typed) setMapQuery((prev) => ({ name: typed, n: (prev?.n ?? 0) + 1 }));
  };
  const closeMap = () => setMapQuery(null);
  const searchRow = useRef<HTMLDivElement>(null);
  /** 검색칸을 비워요 (지우기 단추, 일정에 넣은 뒤) */
  const clear = (focus = false) => {
    setQuery('');
    closeMap();
    if (focus) searchRow.current?.querySelector<HTMLInputElement>('input')?.focus();
  };
  // 넣거나 담은 뒤에는 검색칸을 비워 다음 일정을 바로 적을 수 있게 해요
  const added = (placeId: string) => {
    onAdded(placeId);
    clear();
  };
  const pickCommon = onCommon
    ? (item: CommonItem) => {
        if (onCommon(item) !== false) clear();
      }
    : undefined;
  const pickCustom = onCustom
    ? (name: string) => {
        if (onCustom(name) !== false) clear();
      }
    : undefined;
  const typed = query.trim();
  // 샘플 장소 목록은 기본으로 접어 둬요 (실제 검색 제공자면 늘 펼쳐요)
  const [sampleOpen, setSampleOpen] = useState(false);
  const listOpen = !provider.sample || sampleOpen;
  /**
   * 검색칸에서 Enter: 적은 이름과 똑같은 공용 일정이 있으면 그걸, 없으면 "이 일정 추가하기"를 눌러요.
   * (한글 조합 중 Enter는 TextField가 거르니 글자를 다 쓴 뒤의 Enter만 와요)
   */
  const addTyped = () => {
    const typed = query.trim();
    if (!typed) return;
    const same = searchCommonItems(typed).find((item) => item.name.replace(/\s+/g, '') === typed.replace(/\s+/g, ''));
    if (same && pickCommon) pickCommon(same);
    else pickCustom?.(typed);
  };
  const destination = trip.destinations[0];
  const near = useMemo(() => (destination?.lat !== undefined && destination.lng !== undefined ? { lat: destination.lat, lng: destination.lng } : undefined), [destination?.lat, destination?.lng]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      provider
        .search(query, {
          near,
          category: category ?? undefined,
          signal: controller.signal,
        })
        .then(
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
  // 가까운 샘플이 있으면 그 도시 이름으로("보홀 샘플"), 없으면 제공자 이름
  const nearbyCity = nearby.find((candidate) => candidate.source === 'sample')?.city;
  const label = provider.sample && nearbyCity ? `${nearbyCity} 샘플` : provider.label;
  const farLabel = provider.label === '샘플' ? '다른 도시 샘플' : provider.label;

  return (
    <section className={styles.searchBlock} aria-labelledby="plan-search-title">
      <div className={styles.blockHead}>
        <h3 id="plan-search-title" className={styles.blockTitle}>
          <span className={styles.stepBadge}>2</span> {stepTitle}
        </h3>
      </div>
      <div className={styles.searchRow} ref={searchRow}>
        <Search size={16} strokeWidth={1.5} aria-hidden="true" className={styles.searchIcon} />
        <TextField
          label="장소 검색"
          hideLabel
          placeholder="일정 추가하기"
          value={query}
          onChange={setQuery}
          onEnter={onCommon || onCustom ? addTyped : () => openMap(query)}
          type="search"
          className={styles.searchField}
        />
        {query ? <IconButton icon={X} label="검색어 지우기" variant="bare" className={styles.searchClear} onClick={() => clear(true)} /> : null}
      </div>
      {typed && !mapQuery ? (
        <Button size="sm" variant="ghost" icon={MapPinned} className={styles.mapSearch} onClick={() => openMap(query)}>
          ‘{typed.slice(0, 40)}’ 지도에서 찾기
        </Button>
      ) : null}
      {mapQuery ? (
        <ManualPlaceForm
          key={mapQuery.n}
          trip={trip}
          initialName={mapQuery.name}
          onSubmit={(candidate, stay) => {
            const place = actions.addCandidate(candidate);
            if (place && stay) actions.addStay(place.id, stay);
            if (place) {
              added(place.id);
            }
          }}
          onCancel={closeMap}
          onPreview={onPreview}
        />
      ) : null}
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
      {onCommon ? <CommonPicks query={query} slotLabel={slotLabel} onCommon={pickCommon ?? onCommon} onCustom={pickCustom} /> : null}
      {failed ? <Note tone="error">장소를 찾지 못했어요. 담아 둔 장소는 그대로예요. 검색창에 이름을 적고 지도에서 찾아 담을 수 있어요.</Note> : null}
      {outOfCoverage ? (
        // "준비 중" 안내는 샘플 정보를 접어 둬도 보여요. 다른 도시 샘플을 보면 샘플 정보도 같이 펴요.
        <Note>
          {city} 장소 정보는 아직 준비 중이에요. 검색창에 이름을 적고 지도에서 찾아 담을 수 있어요.{' '}
          <button
            type="button"
            className={styles.inlineLink}
            onClick={() => {
              setShowFar((value) => !value);
              if (!showFar) setSampleOpen(true);
            }}
            aria-expanded={showFar}
          >
            {showFar ? '샘플 장소 접기' : `${farLabel} 장소 보기`}
          </button>
        </Note>
      ) : null}
      {provider.sample ? (
        // 샘플 정보(체험용 장소 목록)도 공용 일정처럼 기본은 접혀 있어요. 오른쪽 화살표 머리줄을 눌러 열어요.
        <div className={styles.commonPicks}>
          <button type="button" className={styles.commonToggle} aria-expanded={sampleOpen} aria-controls={sampleOpen ? 'sample-places' : undefined} onClick={() => setSampleOpen((value) => !value)}>
            <span className={styles.commonHead}>
              <Chip variant="warn">샘플 정보</Chip> {label} 장소
              {results ? ` · ${query.trim() || category ? '맞는 장소 ' : ''}${shown.length}곳` : ''}
            </span>
            <ChevronDown size={18} aria-hidden="true" className={cx(styles.commonChevron, sampleOpen && styles.commonChevronOpen)} />
          </button>
          {sampleOpen ? (
            <p id="sample-places" className={styles.fineNote}>
              영업시간과 위치는 체험용이라 실제와 다를 수 있어요. 장소를 누르면 자세히 보고 지도에서 위치를 확인할 수 있어요.
            </p>
          ) : null}
        </div>
      ) : null}
      {!listOpen ? null : (
        <>
          {results && shown.length === 0 && !outOfCoverage ? (
            <EmptyState
              title={category ? `${category} 분류에 맞는 장소가 없어요` : '검색 결과가 없어요'}
              body={typed ? '다른 검색어를 입력하거나 위의 지도에서 찾기로 담아 보세요.' : '검색창에 장소 이름을 적으면 지도에서도 찾을 수 있어요.'}
              actions={
                category ? (
                  <Button size="sm" onClick={() => setCategory(null)}>
                    전체 분류 보기
                  </Button>
                ) : undefined
              }
            />
          ) : null}
          {shown.length > 0 ? (
            <ul className={styles.results} aria-label="검색 결과">
              {shown.map((candidate) => {
                const saved = isSaved(candidate, trip.places);
                const open = previewId === candidate.providerId;
                const detailId = `place-detail-${candidate.providerId}`;
                return (
                  <li key={candidate.providerId} className={cx(styles.resultRow, open && styles.resultRowOpen)}>
                    <div className={styles.resultThumb} aria-hidden="true">
                      <Cover src={candidate.image} seed={candidate.name} />
                    </div>
                    <button
                      type="button"
                      className={styles.resultText}
                      aria-expanded={open}
                      aria-controls={open ? detailId : undefined}
                      title={candidate.lat !== undefined ? '자세히 보고 지도에서 위치 확인' : '자세히 보기'}
                      onClick={() => onPreview?.(open ? null : candidate)}
                    >
                      <span className={styles.resultName}>{candidate.name}</span>
                      <span className={styles.resultMeta}>
                        {candidate.city} · {candidate.category}
                        {candidate.bestTime ? ` · ${candidate.bestTime}` : ''}
                        {candidate.source === 'sample' ? ' · 샘플 정보' : ''}
                      </span>
                    </button>
                    {saved ? (
                      <IconButton icon={Check} label={`${candidate.name} 이미 담은 장소`} className={cx(styles.resultAdd, styles.resultAdded)} onClick={() => added(saved.id)} />
                    ) : (
                      <IconButton
                        icon={Plus}
                        label={`${candidate.name} 가고 싶은 곳에 담기`}
                        className={styles.resultAdd}
                        onClick={() => {
                          const place = actions.addCandidate(candidate);
                          if (place) added(place.id);
                        }}
                      />
                    )}
                    {open ? <PlaceDetail id={detailId} candidate={candidate} /> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * 공용 일정(어느 여행지에서나: 취침·식사·이동·여행 준비…)과 "이 일정 추가하기".
 * 검색어가 없으면 모두, 있으면 이름·다른 말이 맞는 것만 보여 줘요. 검색어와 똑같은 공용 일정이 없으면 그 글자 그대로 새 일정을 추가할 수 있어요.
 * 둘 다 ① 에서 고른 시간에 들어가요(고른 시간이 없으면 먼저 고르라고 알려 줘요).
 */
function CommonPicks({ query, slotLabel, onCommon, onCustom }: { query: string; slotLabel: string | null; onCommon: (item: CommonItem) => void; onCustom?: (name: string) => void }) {
  // 기본은 접혀 있어요. 오른쪽 화살표(머리줄)를 눌러 열고 닫아요. 검색어가 있으면 맞는 개수만 알려 줘요.
  const [open, setOpen] = useState(false);
  const items = searchCommonItems(query);
  const typed = query.trim();
  const exact = items.some((item) => item.name.replace(/\s+/g, '') === typed.replace(/\s+/g, ''));
  const listId = 'common-picks-list';
  return (
    <section className={styles.commonPicks} aria-label="공용 일정">
      <button type="button" className={styles.commonToggle} aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((value) => !value)}>
        <span className={styles.commonHead}>
          <strong>공용 일정</strong> 어느 여행지에서나 쓰는 일정이에요
          {typed ? ` · 맞는 일정 ${items.length}개` : ` · ${items.length}개`}
          {open ? (slotLabel ? ` · 누르면 ${slotLabel}에 들어가요` : ' · ① 에서 빈 시간을 먼저 골라 주세요') : ''}
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cx(styles.commonChevron, open && styles.commonChevronOpen)} />
      </button>
      {open && items.length > 0 ? (
        <div id={listId} className={styles.commonChips} role="group" aria-label="공용 일정 고르기">
          {items.map((item) => (
            <button key={item.key} type="button" className={styles.commonChip} data-kind={item.kind === 'free' ? 'rest' : item.kind} title={item.hint} onClick={() => onCommon(item)}>
              <span className={styles.commonDot} aria-hidden="true" />
              {item.name}
            </button>
          ))}
        </div>
      ) : null}
      {typed && !exact && onCustom ? (
        <Button size="sm" variant="primary" icon={Plus} className={styles.customAdd} onClick={() => onCustom(typed)}>
          ‘{typed.slice(0, 40)}’ 이 일정 추가하기
        </Button>
      ) : null}
    </section>
  );
}
