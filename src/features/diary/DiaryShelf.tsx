import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Camera, ChevronDown, Compass, ImagePlus, NotebookPen, PenLine, Plus, Route, Search, X } from 'lucide-react';
import { usePhotos } from '@/data/hooks';
import { formatDayNumber, formatRange } from '@/domain/date';
import { planVsActual, planVsActualLabel, shelfCoverRef, tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, EmptyState, Icon, IconButton, LinkButton, PageHeader, PillTabs, type StatItem, StatStrip, cx } from '@/ui';
import { useTripActions } from '@/features/trips/actions';
import { useOpenPhotoFlow } from '@/features/photoflow/PhotoFlowHost';
import { SHELF_SEARCH_MIN, type ShelfEntry, buildDiaryShelf, filterShelf, shelfSize } from './model';
import { ShelfMenu } from './ShelfMenu';
import { BANNER_SIZES } from './TripBanner';
import styles from './shelf.module.css';
import { useFlag, useSkin } from '@/parts';

/** 책 표지 카드의 사진 너비: 모바일 2열, 데스크톱 약 220px */
const COVER_SIZES = '(max-width: 767px) calc(50vw - 30px), 240px';

/** 표지 칸: 떠나기 전 · 다녀온 여행 · 보관한 여행 (기록을 얼마나 했는지로 나누지 않아요: 채우고 말고는 사용자 마음이에요) */
type Tone = 'upcoming' | 'past' | 'archived';

function rangeText(entry: ShelfEntry): string {
  const year = entry.trip.startDate.slice(0, 4);
  const range = formatRange(entry.trip.startDate, entry.trip.endDate);
  return year === entry.today.slice(0, 4) ? range : `${year}년 ${range}`;
}

function cityText(trip: Trip): string {
  return trip.destinations.map((destination) => destination.city).join(' · ');
}

function Counts({ entry }: { entry: ShelfEntry }) {
  return (
    <span className={styles.counts}>
      <span>
        <Icon icon={Camera} size={13} />
        사진 {entry.photoCount}
      </span>
      <span>
        <Icon icon={NotebookPen} size={13} />
        감상 {entry.noteCount}
      </span>
    </span>
  );
}

/** 큰 표지 안 사진 줄에 보여 줄 수 */
const MEMORY_PHOTOS = 4;

/** 큰 표지(가장 최근 다녀온 여행) 안: 마지막 감상 한 줄 + 사진 4장 (플래그 diary.memories) */
function Memories({ trip, photos }: { trip: Trip; photos: readonly PhotoMeta[] }) {
  const note = useMemo(
    () =>
      [...trip.notes]
        .filter((entry) => entry.text.trim() !== '')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
    [trip.notes],
  );
  const strip = useMemo(
    () =>
      photos
        .filter((photo) => photo.tripId === trip.id)
        .sort((a, b) => (a.takenAt ?? a.date ?? '').localeCompare(b.takenAt ?? b.date ?? ''))
        .slice(0, MEMORY_PHOTOS),
    [photos, trip.id],
  );
  if (!note && strip.length === 0) return null;
  return (
    <div className={styles.memories}>
      {note ? <p className={styles.memoryNote}>“{note.text.trim()}”</p> : null}
      {strip.length > 0 ? (
        <span className={styles.memoryStrip} aria-hidden="true">
          {strip.map((photo) => (
            <Cover key={photo.id} src={`photo:${photo.id}`} seed={photo.id} variant="thumb" className={styles.memoryThumb} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

interface CardActions {
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
}

function ShelfCard({ entry, photos, tone, priority, feature, memories, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; tone: Tone; priority: boolean; /** 칸의 첫 표지를 크게 (최근 다녀온 여행) */ feature?: boolean; /** 큰 표지 안에 감상·사진 줄 */ memories?: boolean } & CardActions) {
  const { trip } = entry;
  // "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3): 지난 여행 카드는 이제 책장에 있어요
  const plan = useMemo(() => planVsActualLabel(planVsActual(trip, photos)), [trip, photos]);
  // 사진이 있으면 책장을 열 때마다 그중 한 장을 표지로 (고른 표지가 있으면 그대로)
  const [roll] = useState(Math.random);
  return (
    <li className={cx(styles.item, feature && styles.itemFeature)}>
      <Link to={`/diary?trip=${trip.id}`} className={cx(styles.book, styles[`tone_${tone}`])}>
        <div className={styles.bookCover}>
          <Cover src={shelfCoverRef(trip, photos, roll)} seed={trip.name} className={styles.coverImg} sizes={priority || feature ? BANNER_SIZES : COVER_SIZES} priority={priority} />
          <div className={styles.coverScrim} aria-hidden="true" />
          {/* 링크 이름이 여행 이름으로 시작하도록 글을 칩보다 먼저 둬요 (칩은 위치로 위에 떠요) */}
          <div className={styles.coverText}>
            <h3 className={`display ${styles.bookName}`}>
              {trip.name}
              <span className="sr-only"> 다이어리</span>
            </h3>
            <p className={styles.bookMeta}>{cityText(trip)}</p>
          </div>
          <div className={styles.coverChips}>
            {trip.isSample ? <Chip variant="photo">샘플 여행</Chip> : null}
          </div>
        </div>
        <div className={styles.bookBody}>
          <p className={styles.bookDates}>{rangeText(entry)}</p>
          {plan ? <p className={styles.bookPlan}>{plan}</p> : null}
          {feature && memories ? <Memories trip={trip} photos={photos} /> : null}
          {/* 표지 전체가 다이어리를 여는 링크예요: 따로 "이어서 쓰기" 단추를 두지 않아요 */}
          <div className={styles.bookFoot}>
            <Counts entry={entry} />
          </div>
        </div>
      </Link>
      <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
    </li>
  );
}

/** 여행 중: 가장 크게, "오늘 기록하기" 버튼과 함께 */
function OngoingCard({ entry, photos, priority }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; priority: boolean }) {
  const { trip } = entry;
  const day = tripDayNumber(trip, entry.today);
  const titleId = useId();
  const [roll] = useState(Math.random);
  return (
    <article className={styles.hero} aria-labelledby={titleId}>
      <Link to={`/diary?trip=${trip.id}`} className={styles.heroCover} tabIndex={-1} aria-hidden="true">
        <Cover src={shelfCoverRef(trip, photos, roll)} seed={trip.name} className={styles.coverImg} sizes={BANNER_SIZES} priority={priority} />
      </Link>
      <div className={styles.heroBody}>
        <div className={styles.heroChips}>
          <Chip variant="pink">여행 중{day ? ` · ${formatDayNumber(day)}` : ''}</Chip>
          {trip.isSample ? <Chip variant="dashed">샘플 여행</Chip> : null}
        </div>
        <h3 className={styles.heroTitle} id={titleId}>
          <Link to={`/diary?trip=${trip.id}`} className={`display ${styles.heroName}`}>
            {trip.name}
            <span className="sr-only"> 다이어리</span>
          </Link>
        </h3>
        <p className={styles.heroMeta}>
          {cityText(trip)} · {rangeText(entry)}
        </p>
        <div className={styles.heroProgress}>
          <Counts entry={entry} />
        </div>
        <LinkButton to={`/diary?trip=${trip.id}&date=${entry.today}`} variant="primary" icon={PenLine} className={styles.heroCta}>
          오늘 기록하기
        </LinkButton>
      </div>
    </article>
  );
}

function Shelf({ id, title, entries, photos, tone, priorityId, collapsible, open, onToggle, feature, memories, onArchive, onRemove }: {
  id: string;
  /** 첫 표지를 칸 너비 전체로 크게 */
  feature?: boolean;
  /** 큰 표지 안에 마지막 감상·사진 줄 */
  memories?: boolean;
  title: string;
  entries: readonly ShelfEntry[];
  photos: readonly PhotoMeta[];
  tone: Tone;
  priorityId: string | undefined;
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
} & CardActions) {
  const listId = `${id}-list`;
  const shown = !collapsible || open;
  const label = (
    <>
      <span>{title}</span>
      <span className={styles.count}>{entries.length}</span>
    </>
  );
  return (
    <Card labelledBy={id} className={styles.section}>
      <h2 className={styles.sectionTitle} id={id}>
        {collapsible ? (
          <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={listId} onClick={onToggle}>
            {label}
            <Icon icon={ChevronDown} size={16} className={cx(styles.chevron, open && styles.chevronOpen)} />
          </button>
        ) : (
          label
        )}
      </h2>
      <ul className={styles.grid} id={listId} hidden={!shown}>
        {shown ? entries.map((entry, index) => <ShelfCard key={entry.trip.id} entry={entry} photos={photos} tone={tone} priority={entry.trip.id === priorityId} feature={feature && index === 0} memories={memories} onArchive={onArchive} onRemove={onRemove} />) : null}
      </ul>
    </Card>
  );
}

/** 다녀온 여행이 하나도 없을 때: 지난 여행 기록하기 · 사진으로 시작하기 (예정 여행만 있으면 내 여행으로 안내) */
function StartCard({ hasTrips, hasUpcoming }: { hasTrips: boolean; hasUpcoming: boolean }) {
  return (
    <Card variant="strong" className={styles.start} label="다이어리 시작하기">
      <EmptyState
        icon={NotebookPen}
        title={hasUpcoming ? '여행이 시작되면 다이어리가 열려요' : hasTrips ? '다녀온 여행이 아직 없어요' : '아직 다이어리가 비어 있어요'}
        body={
          hasUpcoming
            ? '다이어리는 여행이 시작되는 날부터 써요. 떠나기 전 준비와 기대되는 점은 내 여행에서 적어 둘 수 있어요. 이미 다녀온 여행이 있다면 지금 남겨도 좋아요.'
            : '다녀온 여행을 등록하면 사진이나 일정 없이도 감상을 남길 수 있어요. 사진으로 시작하면 여행 날짜와 도시를 먼저 정한 뒤 사진을 가져와요.'
        }
        actions={
          <>
            {hasUpcoming ? (
              <LinkButton to="/trips?filter=upcoming" variant="primary" size="sm" icon={Compass}>
                내 여행에서 준비하기
              </LinkButton>
            ) : null}
            <LinkButton to="/trips/new?intent=memory" variant={hasUpcoming ? 'ghost' : 'primary'} size="sm" icon={Plus}>
              지난 여행 기록하기
            </LinkButton>
            <LinkButton to="/trips/new?intent=photos" size="sm" icon={ImagePlus}>
              사진으로 시작하기
            </LinkButton>
          </>
        }
      />
    </Card>
  );
}

/** 책장 맨 위 얇은 줄: 여행을 만들지 않고 사진부터 골라 기간·여행지·흐름을 제안받아요 (누르면 바로 사진 고르기로) */
function PhotoTripBar() {
  const openPhotoFlow = useOpenPhotoFlow();
  return (
    <div className={styles.photoBar}>
      <p className={styles.photoBarText}>
        <Icon icon={Route} size={16} className={styles.photoBarIcon} />
        <span>사진만 있어도 기간과 여행지, 다닌 흐름을 만들어 드려요.</span>
      </p>
      <Button variant="primary" size="sm" icon={ImagePlus} onClick={() => openPhotoFlow(undefined, undefined, true)}>
        사진으로 여행 만들기
      </Button>
    </div>
  );
}

/** 책장 검색 (표지가 6개보다 많을 때만): 내 여행 검색과 같은 규칙 */
function ShelfSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className={styles.search}>
      <Search size={16} strokeWidth={1.5} aria-hidden="true" className={styles.searchIcon} />
      <input
        type="search"
        className={styles.searchInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="여행 이름이나 도시로 찾기"
        aria-label="다이어리 검색"
        autoComplete="off"
        enterKeyHint="search"
      />
      {value ? <IconButton icon={X} label="다이어리 검색 지우기" size="sm" variant="bare" onClick={() => onChange('')} /> : null}
    </div>
  );
}

/**
 * 내 다이어리 (/diary): 지난 여행의 집. 여행마다 표지 한 장.
 * 여행 중 → 떠나기 전 → 다녀온 여행 → 보관한 여행(접힘).
 * 새 디자인(조각 diary.shelf): 숫자 요약 → 여행 중 → 다녀온 여행(가장 최근은 크게) → 떠나기 전 → 보관한 여행. 기록을 며칠 했는지로 나누거나 재촉하지 않아요.
 * 지난 여행의 수정·공유·보관·삭제는 표지의 "더 보기" 메뉴에서 해요(내 여행과 같은 동작·되돌리기 토스트).
 */
export function DiaryShelf({ trips, now }: { trips: readonly Trip[]; now: Date }) {
  const photos = usePhotos();
  const actions = useTripActions();
  const [params] = useSearchParams();
  const full = useMemo(() => buildDiaryShelf(trips, photos, now), [trips, photos, now]);
  // 예전 주소 /trips?filter=past&q= 로 왔으면 그 검색어로 시작해요
  const [text, setText] = useState(() => params.get('q') ?? '');
  const query = useDeferredValue(text);
  const searchable = shelfSize(full) >= SHELF_SEARCH_MIN || text !== '';
  const searching = searchable && query.trim() !== '';
  const shelf = useMemo(() => (searching ? filterShelf(full, query) : full), [full, query, searching]);
  const lived = full.ongoing.length + full.tidy.length + full.complete.length;
  const found = shelfSize(shelf);
  const [archivedOpen, setArchivedOpen] = useState(false);
  // 검색 중에는 보관한 여행도 펼쳐서 보여요
  const archivedShown = archivedOpen || searching;
  // 다녀온 여행: 기록을 얼마나 했든 한 칸에 최근 순으로
  const past = useMemo(() => [...shelf.tidy, ...shelf.complete].sort((a, b) => b.trip.endDate.localeCompare(a.trip.endDate) || a.trip.name.localeCompare(b.trip.name)), [shelf.tidy, shelf.complete]);
  const priorityId = (shelf.ongoing[0] ?? past[0])?.trip.id;
  const card = { onArchive: actions.toggleArchive, onRemove: actions.remove };
  // 옛/새 디자인(조각 id diary.shelf): 새 디자인은 숫자 요약, 다녀온 여행 먼저, 가장 최근 여행은 넓게
  const tripi = useSkin('diary.shelf') === 'tripi';
  const showSummary = useFlag('diary.summary') && tripi;
  // 숫자 요약: 다녀온 여행 · 사진 · 감상 · 떠나기 전 (검색과 상관없이 전체)
  const summary = useMemo<StatItem[]>(() => {
    const livedEntries = [...full.ongoing, ...full.tidy, ...full.complete];
    return [
      { label: '다녀온 여행', value: full.tidy.length + full.complete.length, unit: '권' },
      { label: '사진', value: livedEntries.reduce((sum, entry) => sum + entry.photoCount, 0), unit: '장' },
      { label: '감상', value: livedEntries.reduce((sum, entry) => sum + entry.noteCount, 0), unit: '개' },
      { label: '떠나기 전', value: full.upcoming.length, unit: '개' },
    ];
  }, [full]);

  const showMemories = useFlag('diary.memories') && tripi;
  const pastShelf = past.length > 0 ? <Shelf id="shelf-past" title="다녀온 여행" entries={past} photos={photos} tone="past" priorityId={priorityId} feature={tripi && !searching} memories={showMemories} {...card} /> : null;
  const upcomingShelf = full.upcoming.length > 0 && !searching ? <Shelf id="shelf-upcoming" title="떠나기 전" entries={full.upcoming} photos={photos} tone="upcoming" priorityId={priorityId} {...card} /> : null;
  // 다녀온·떠나기 전 전환(플래그 diary.tabs): 두 칸이 다 있을 때만, 한 번에 한 칸씩
  const tabbed = useFlag('diary.tabs') && tripi && !!pastShelf && !!upcomingShelf;
  const [view, setView] = useState<'past' | 'upcoming'>('past');

  return (
    <div className={styles.page}>
      <PageHeader
        title="내 다이어리"
        actions={
          lived > 0 ? (
            <LinkButton to="/trips/new?intent=memory" size="sm" icon={Plus}>
              지난 여행 기록하기
            </LinkButton>
          ) : null
        }
      />
      {lived > 0 && showSummary ? <StatStrip label="다이어리 요약" items={summary} className={styles.summary} /> : null}
      <PhotoTripBar />
      {searchable ? (
        <div className={styles.toolbar}>
          <ShelfSearch value={text} onChange={setText} />
          <p className={styles.found} role="status">
            {searching ? `“${query.trim()}” 검색 결과 ${found}개` : `다이어리 ${found}권`}
          </p>
        </div>
      ) : null}
      {lived === 0 && full.upcoming.length === 0 && !searching ? <StartCard hasTrips={trips.length > 0} hasUpcoming={false} /> : null}
      {searching && found === 0 ? (
        <Card className={styles.start} label="검색 결과">
          <EmptyState icon={Search} title="찾는 다이어리가 보이지 않아요" body="다른 이름이나 도시로 찾아보세요. 떠나기 전 여행은 내 여행에서 찾을 수 있어요." actions={<Button onClick={() => setText('')}>검색 지우기</Button>} />
        </Card>
      ) : null}
      {shelf.ongoing.length > 0 ? (
        <Card labelledBy="shelf-ongoing" variant="strong" className={styles.section}>
          <h2 className={styles.sectionTitle} id="shelf-ongoing">
            <span>여행 중</span>
          </h2>
          <div className={styles.heroList}>
            {shelf.ongoing.map((entry) => (
              <OngoingCard key={entry.trip.id} entry={entry} photos={photos} priority={entry.trip.id === priorityId} />
            ))}
          </div>
        </Card>
      ) : null}
      {tabbed ? (
        <>
          <PillTabs<'past' | 'upcoming'>
            label="다이어리 칸"
            value={view}
            onChange={setView}
            className={styles.tabs}
            items={[
              { value: 'past', label: `다녀온 여행 ${past.length}` },
              { value: 'upcoming', label: `떠나기 전 ${full.upcoming.length}` },
            ]}
          />
          <div role="tabpanel" aria-label={view === 'past' ? '다녀온 여행' : '떠나기 전'} className={styles.tabPanel}>
            {view === 'past' ? pastShelf : upcomingShelf}
          </div>
        </>
      ) : (
        <>
          {/* 새 디자인: 다이어리는 추억의 집이라 다녀온 여행을 먼저, 가장 최근 여행은 크게 */}
          {tripi && pastShelf}
          {/* 떠나기 전 여행도 만들자마자 다이어리를 열어 항공편·준비물·기대되는 점을 적어요 */}
          {upcomingShelf}
          {tripi ? null : pastShelf}
        </>
      )}
      {shelf.archived.length > 0 ? (
        <Shelf id="shelf-archived" title="보관한 여행" entries={shelf.archived} photos={photos} tone="archived" priorityId={priorityId} collapsible open={archivedShown} onToggle={() => setArchivedOpen((value) => !value)} {...card} />
      ) : null}
    </div>
  );
}
