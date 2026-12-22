import { useDeferredValue, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Camera, ChevronDown, Compass, ImagePlus, NotebookPen, PenLine, Plus, Route, Search, X } from 'lucide-react';
import { usePhotos } from '@/data/hooks';
import { formatDayNumber, formatRange } from '@/domain/date';
import { planVsActual, planVsActualLabel, shelfCoverRef, tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, EmptyState, Icon, IconButton, LinkButton, PageHeader, PillTabs, cx } from '@/ui';
import { useTripActions } from '@/features/trips/actions';
import { PhotoCloudCard } from '@/features/photocloud/PhotoCloudCard';
import { useOpenPhotoFlow } from '@/features/photoflow/PhotoFlowHost';
import { SHELF_SEARCH_MIN, type ShelfEntry, buildDiaryShelf, filterShelf, shelfSize } from './model';
import { ShelfMenu } from './ShelfMenu';
import { RecordPastButton } from './RecordPastButton';
import { FeatureTrip, HitLine, PastLayout, PastMore, ShelfHeadTripi, SoonCard, entryHref } from './ShelfTripi';
import { BANNER_SIZES } from './TripBanner';
import styles from './shelf.module.css';
import { useFlag, useSkin } from '@/parts';
import { ScrapShelf } from './scrap/ScrapShelf';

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

/** 사진·감상 수. quiet(새 디자인)면 0인 수는 빼요 */
function Counts({ entry, quiet }: { entry: ShelfEntry; quiet?: boolean }) {
  const photos = !quiet || entry.photoCount > 0;
  const notes = !quiet || entry.noteCount > 0;
  if (!photos && !notes) return null;
  return (
    <span className={styles.counts}>
      {photos ? (
        <span>
          <Icon icon={Camera} size={13} />
          사진 {entry.photoCount}
        </span>
      ) : null}
      {notes ? (
        <span>
          <Icon icon={NotebookPen} size={13} />
          감상 {entry.noteCount}
        </span>
      ) : null}
    </span>
  );
}

interface CardActions {
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
}

function ShelfCard({ entry, photos, tone, priority, quiet, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; tone: Tone; priority: boolean; /** 새 디자인: 0인 사진·감상 수는 빼고, 기록한 날 수를 보여요 */ quiet?: boolean } & CardActions) {
  const { trip } = entry;
  // "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3): 지난 여행 카드는 이제 책장에 있어요
  const plan = useMemo(() => planVsActualLabel(planVsActual(trip, photos)), [trip, photos]);
  // 사진이 있으면 책장을 열 때마다 그중 한 장을 표지로 (고른 표지가 있으면 그대로)
  const [roll] = useState(Math.random);
  return (
    <li className={styles.item}>
      <Link to={entryHref(entry)} className={cx(styles.book, styles[`tone_${tone}`])}>
        <div className={styles.bookCover}>
          <Cover src={shelfCoverRef(trip, photos, roll)} seed={trip.name} className={styles.coverImg} sizes={priority ? BANNER_SIZES : COVER_SIZES} priority={priority} />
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
          {entry.hit ? <HitLine hit={entry.hit} /> : null}
          {/* 완성 근거(새 디자인): 감상·방문·사진 중 하나라도 남긴 날을 세요(글만 있어도 기록한 날) */}
          {quiet && tone !== 'upcoming' && entry.days > 0 ? (
            <p className={styles.bookRecorded}>
              {entry.recordedDays >= entry.days ? <span className={styles.bookDone}>기록 완성</span> : null}
              {entry.days}일 중 {entry.recordedDays}일 기록
            </p>
          ) : null}
          {/* 표지 전체가 다이어리를 여는 링크예요: 따로 "이어서 쓰기" 단추를 두지 않아요 */}
          <div className={styles.bookFoot}>
            <Counts entry={entry} quiet={quiet} />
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
          <Link to={entryHref(entry)} className={`display ${styles.heroName}`}>
            {trip.name}
            <span className="sr-only"> 다이어리</span>
          </Link>
        </h3>
        <p className={styles.heroMeta}>
          {cityText(trip)} · {rangeText(entry)}
        </p>
        {entry.hit ? <HitLine hit={entry.hit} /> : null}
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

function Shelf({ id, title, entries, photos, tone, priorityId, collapsible, open, onToggle, quiet, onArchive, onRemove }: {
  id: string;
  /** 새 디자인: 0인 사진·감상 수는 빼고, 기록한 날 수를 보여요 */
  quiet?: boolean;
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
        {shown ? entries.map((entry) => <ShelfCard key={entry.trip.id} entry={entry} photos={photos} tone={tone} priority={entry.trip.id === priorityId} quiet={quiet} onArchive={onArchive} onRemove={onRemove} />) : null}
      </ul>
    </Card>
  );
}

/** 다녀온 여행이 하나도 없을 때: 지난 여행 기록하기 · 사진으로 시작하기 (예정 여행만 있으면 내 여행으로 안내) */
function StartCard({ hasTrips, hasUpcoming, oneRecord }: { hasTrips: boolean; hasUpcoming: boolean; /** 새 디자인: 기록 시작 버튼 하나(사진으로·직접 적기는 누른 뒤 골라요) */ oneRecord: boolean }) {
  return (
    <Card variant="strong" className={styles.start} label="다이어리 시작하기">
      <EmptyState
        icon={NotebookPen}
        title={hasUpcoming ? '여행이 시작되면 다이어리가 열려요' : hasTrips ? '다녀온 여행이 아직 없어요' : '아직 다이어리가 비어 있어요'}
        body={
          hasUpcoming
            ? '다이어리는 여행이 시작되는 날부터 써요. 떠나기 전 준비와 기대되는 점은 내 여행에서 적어 둘 수 있어요. 이미 다녀온 여행이 있다면 지금 남겨도 좋아요.'
            : '다녀온 여행을 등록하면 사진이나 일정 없이도 감상을 남길 수 있어요. ' + (oneRecord ? '사진을 고르면 기간과 여행지를 채워 드려요.' : '사진으로 시작하면 여행 날짜와 도시를 먼저 정한 뒤 사진을 가져와요.')
        }
        actions={
          <>
            {hasUpcoming ? (
              <LinkButton to="/trips?filter=upcoming" variant="primary" size="sm" icon={Compass}>
                내 여행에서 준비하기
              </LinkButton>
            ) : null}
            {oneRecord ? (
              <RecordPastButton variant={hasUpcoming ? 'ghost' : 'primary'} />
            ) : (
              <>
                <LinkButton to="/trips/new?intent=memory" variant={hasUpcoming ? 'ghost' : 'primary'} size="sm" icon={Plus}>
                  지난 여행 기록하기
                </LinkButton>
                <LinkButton to="/trips/new?intent=photos" size="sm" icon={ImagePlus}>
                  사진으로 시작하기
                </LinkButton>
              </>
            )}
          </>
        }
      />
    </Card>
  );
}

/** 책장 맨 위 얇은 줄(옛 디자인): 여행을 만들지 않고 사진부터 골라 기간·여행지·흐름을 제안받아요 (누르면 바로 사진 고르기로) */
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

/** 책장 검색: 여행 이름·도시와 다이어리 안의 글(감상·방문·사진 메모·일정에 넣은 곳) */
function ShelfSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className={styles.search}>
      <Search size={16} strokeWidth={1.5} aria-hidden="true" className={styles.searchIcon} />
      <input
        type="search"
        className={styles.searchInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="여행·감상·장소 찾기"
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
 * 옛 디자인: 여행 중 → 떠나기 전 → 다녀온 여행 → 보관한 여행(접힘).
 * 새 디자인(조각 diary.shelf): 머리말 한 줄(전환·안내) → 여행 중 → 다녀온 여행(가장 최근은 큰 사진 표지 + 감상·사진 줄, 나머지는 작은 카드, 옆에 곧 기록할 여행) | 떠나기 전 → 보관한 여행.
 * 다꾸 다이어리(플래그 diary.scrapbook): 다녀온 여행 자리에 펼친 책 한 권과 책장(scrap/ScrapShelf).
 * 기록을 며칠 했는지로 나누거나 재촉하지 않아요.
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
  // 옛/새 디자인(조각 id diary.shelf): 새 디자인은 다녀온 여행 먼저, 가장 최근 여행은 큰 사진 표지
  const tripi = useSkin('diary.shelf') === 'tripi';
  // 새 디자인은 다이어리가 한 권만 있어도 검색창을 둬요
  const searchable = shelfSize(full) >= (tripi ? 1 : SHELF_SEARCH_MIN) || text !== '';
  const searching = searchable && query.trim() !== '';
  const shelf = useMemo(() => (searching ? filterShelf(full, query, photos) : full), [full, query, photos, searching]);
  const lived = full.ongoing.length + full.tidy.length + full.complete.length;
  const found = shelfSize(shelf);
  const [archivedOpen, setArchivedOpen] = useState(false);
  // 검색 중에는 보관한 여행도 펼쳐서 보여요
  const archivedShown = archivedOpen || searching;
  // 다녀온 여행: 기록을 얼마나 했든 한 칸에 최근 순으로
  const past = useMemo(() => [...shelf.tidy, ...shelf.complete].sort((a, b) => b.trip.endDate.localeCompare(a.trip.endDate) || a.trip.name.localeCompare(b.trip.name)), [shelf.tidy, shelf.complete]);
  const priorityId = (shelf.ongoing[0] ?? past[0])?.trip.id;
  const card = { onArchive: actions.toggleArchive, onRemove: actions.remove };
  const showMemories = useFlag('diary.memories') && tripi;
  // 다녀온 여행만(플래그 diary.pastOnly): 새 디자인 다이어리는 추억만, 떠나기 전 여행은 내 여행에서 준비해요
  const pastOnly = useFlag('diary.pastOnly') && tripi;
  const showStart = lived === 0 && (pastOnly || full.upcoming.length === 0) && !searching;
  // 다꾸 다이어리(플래그 diary.scrapbook): 펼친 책 한 권과 책장. 여행 중 여행의 책도 같은 책장에 있어요
  const scrap = useFlag('diary.scrapbook') && pastOnly;
  const books = useMemo(() => (scrap ? [...shelf.ongoing, ...past] : []), [scrap, shelf.ongoing, past]);
  const upcomingShelf = full.upcoming.length > 0 && !searching && !pastOnly ? <Shelf id="shelf-upcoming" title="떠나기 전" entries={full.upcoming} photos={photos} tone="upcoming" priorityId={priorityId} quiet={tripi} {...card} /> : null;
  // 다녀온·떠나기 전 전환(플래그 diary.tabs): 두 칸이 다 있을 때만, 한 번에 한 칸씩
  const tabbed = useFlag('diary.tabs') && tripi && past.length > 0 && !!upcomingShelf;
  const [view, setView] = useState<'past' | 'upcoming'>('past');
  const tabsRef = useRef<HTMLDivElement>(null);
  // "곧 기록할 여행"의 "떠나기 전 N": 떠나기 전 칸으로 바꾸고 포커스는 그 전환 버튼으로 (누른 버튼이 사라져요)
  const showUpcoming = () => {
    setView('upcoming');
    requestAnimationFrame(() => tabsRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus());
  };

  const upcomingLink =
    pastOnly && !showStart && !searching && full.upcoming.length > 0 ? (
      <LinkButton to="/trips?filter=upcoming" variant="ghost" size="sm" icon={Compass}>
        {`떠나기 전 여행 ${full.upcoming.length}개는 내 여행에 있어요`}
      </LinkButton>
    ) : null;

  let pastShelf = null;
  if (scrap) {
    if (books.length > 0) pastShelf = <ScrapShelf entries={books} photos={photos} searching={searching} upcoming={upcomingLink} {...card} />;
  } else if (past.length > 0 && !tripi) {
    pastShelf = <Shelf id="shelf-past" title="다녀온 여행" entries={past} photos={photos} tone="past" priorityId={priorityId} {...card} />;
  } else if (past.length > 0) {
    // 새 디자인: 가장 최근 다녀온 여행은 큰 표지(검색 중에는 찾은 여행을 모두 작은 카드로), 옆에 나머지와 곧 기록할 여행
    const [first, ...others] = past;
    const lead = !searching && first ? <FeatureTrip entry={first} photos={photos} memories={showMemories} priority={first.trip.id === priorityId} {...card} /> : null;
    const rest = searching ? past : others;
    const soon = tabbed ? <SoonCard entries={full.upcoming} photos={photos} onShowAll={showUpcoming} /> : null;
    const side =
      rest.length > 0 || soon ? (
        <>
          {rest.length > 0 ? <PastMore entries={rest} photos={photos} {...card} /> : null}
          {soon}
        </>
      ) : null;
    pastShelf = <PastLayout count={past.length} lead={lead} side={side} />;
  }

  const tabs = tabbed ? (
    <div ref={tabsRef} className={styles.tabsWrap}>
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
    </div>
  ) : null;

  return (
    <div className={styles.page}>
      {tripi ? (
        <ShelfHeadTripi tabs={tabs} search={searchable ? <ShelfSearch value={text} onChange={setText} /> : null} showRecord={!showStart} />
      ) : (
        <>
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
          <PhotoTripBar />
        </>
      )}
      {searchable ? (
        <div className={cx(styles.toolbar, tripi && !searching && styles.toolbarQuiet)}>
          {tripi ? null : <ShelfSearch value={text} onChange={setText} />}
          <p className={styles.found} role="status">
            {searching ? `“${query.trim()}” 검색 결과 ${found}개` : tripi ? '' : `다이어리 ${found}권`}
          </p>
        </div>
      ) : null}
      <PhotoCloudCard />
      {showStart ? <StartCard hasTrips={trips.length > 0} hasUpcoming={pastOnly && full.upcoming.length > 0} oneRecord={tripi} /> : null}
      {searching && found === 0 ? (
        <Card className={styles.start} label="검색 결과">
          <EmptyState icon={Search} title="찾는 다이어리가 보이지 않아요" body="다른 낱말로 찾아보세요. 여행 이름·도시·감상·다녀온 곳·사진 메모에서 찾아요. 떠나기 전 여행은 내 여행에서 찾을 수 있어요." actions={<Button onClick={() => setText('')}>검색 지우기</Button>} />
        </Card>
      ) : null}
      {shelf.ongoing.length > 0 && !(scrap && searching) ? (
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
        <div role="tabpanel" aria-label={view === 'past' ? '다녀온 여행' : '떠나기 전'} className={styles.tabPanel}>
          {view === 'past' ? pastShelf : upcomingShelf}
        </div>
      ) : (
        <>
          {/* 새 디자인: 다이어리는 추억의 집이라 다녀온 여행을 먼저 */}
          {tripi && pastShelf}
          {/* 떠나기 전 여행도 만들자마자 다이어리를 열어 항공편·준비물·기대되는 점을 적어요 */}
          {upcomingShelf}
          {tripi ? null : pastShelf}
        </>
      )}
      {upcomingLink && !(scrap && books.length > 0) ? <p className={styles.upcomingNote}>{upcomingLink}</p> : null}
      {shelf.archived.length > 0 ? (
        <Shelf id="shelf-archived" title="보관한 여행" entries={shelf.archived} photos={photos} tone="archived" priorityId={priorityId} quiet={tripi} collapsible open={archivedShown} onToggle={() => setArchivedOpen((value) => !value)} {...card} />
      ) : null}
    </div>
  );
}
