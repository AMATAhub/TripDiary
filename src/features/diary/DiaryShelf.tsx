import { useDeferredValue, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Camera, ChevronDown, Compass, ImagePlus, NotebookPen, PenLine, Plus, Route, Search, X } from 'lucide-react';
import { usePhotos } from '@/data/hooks';
import { formatDayNumber, formatRange } from '@/domain/date';
import { planVsActual, planVsActualLabel, shelfCoverRef, tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, EmptyState, Icon, IconButton, LinkButton, PageHeader, cx } from '@/ui';
import { useTripActions } from '@/features/trips/actions';
import { useOpenPhotoFlow } from '@/features/photoflow/PhotoFlowHost';
import { SHELF_SEARCH_MIN, type ShelfEntry, buildDiaryShelf, filterShelf, shelfProgressText, shelfSize } from './model';
import { ShelfMenu } from './ShelfMenu';
import { BANNER_SIZES } from './TripBanner';
import styles from './shelf.module.css';

/** 책 표지 카드의 사진 너비: 모바일 2열, 데스크톱 약 220px */
const COVER_SIZES = '(max-width: 767px) calc(50vw - 30px), 240px';

type Tone = 'upcoming' | 'tidy' | 'complete' | 'archived';

const CTA: Record<Tone, string> = { upcoming: '열기', tidy: '이어서 쓰기', complete: '다시 보기', archived: '열어 보기' };

function rangeText(entry: ShelfEntry): string {
  const year = entry.trip.startDate.slice(0, 4);
  const range = formatRange(entry.trip.startDate, entry.trip.endDate);
  return year === entry.today.slice(0, 4) ? range : `${year}년 ${range}`;
}

function cityText(trip: Trip): string {
  return trip.destinations.map((destination) => destination.city).join(' · ');
}

/** 기록한 날 막대 (숫자는 바로 옆 글자로도 보여요) */
function Progress({ entry }: { entry: ShelfEntry }) {
  const ratio = entry.days > 0 ? Math.min(1, entry.recordedDays / entry.days) : 0;
  return (
    <span className={styles.progress} aria-hidden="true">
      <span className={styles.progressFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
    </span>
  );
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

interface CardActions {
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
}

function ShelfCard({ entry, photos, tone, priority, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; tone: Tone; priority: boolean } & CardActions) {
  const { trip } = entry;
  // "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3): 지난 여행 카드는 이제 책장에 있어요
  const plan = useMemo(() => planVsActualLabel(planVsActual(trip, photos)), [trip, photos]);
  // 사진이 있으면 책장을 열 때마다 그중 한 장을 표지로 (고른 표지가 있으면 그대로)
  const [roll] = useState(Math.random);
  return (
    <li className={styles.item}>
      <Link to={`/diary?trip=${trip.id}`} className={cx(styles.book, styles[`tone_${tone}`])}>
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
            {tone === 'complete' ? <Chip variant="pink">완성</Chip> : null}
            {trip.isSample ? <Chip variant="photo">샘플 여행</Chip> : null}
          </div>
        </div>
        <div className={styles.bookBody}>
          <p className={styles.bookDates}>{rangeText(entry)}</p>
          <Progress entry={entry} />
          <p className={styles.bookProgress}>{shelfProgressText(entry)}</p>
          {plan ? <p className={styles.bookPlan}>{plan}</p> : null}
          <div className={styles.bookFoot}>
            <Counts entry={entry} />
            <span className={styles.cta}>
              {CTA[tone]}
              <span aria-hidden="true"> ›</span>
            </span>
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
          <Progress entry={entry} />
          <span className={styles.bookProgress}>{shelfProgressText(entry)}</span>
          <Counts entry={entry} />
        </div>
        <LinkButton to={`/diary?trip=${trip.id}&date=${entry.today}`} variant="primary" icon={PenLine} className={styles.heroCta}>
          오늘 기록하기
        </LinkButton>
      </div>
    </article>
  );
}

function Shelf({ id, title, entries, photos, tone, priorityId, collapsible, open, onToggle, onArchive, onRemove }: {
  id: string;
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
        {shown ? entries.map((entry) => <ShelfCard key={entry.trip.id} entry={entry} photos={photos} tone={tone} priority={entry.trip.id === priorityId} onArchive={onArchive} onRemove={onRemove} />) : null}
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

/** 책장 맨 위: 여행을 만들지 않고 사진부터 골라 기간·여행지·흐름을 제안받아요 */
function PhotoTripCard() {
  const openPhotoFlow = useOpenPhotoFlow();
  return (
    <Card className={styles.photoTrip} labelledBy="shelf-photo-trip">
      <span className={styles.photoTripIcon} aria-hidden="true">
        <Icon icon={Route} size={20} />
      </span>
      <div className={styles.photoTripText}>
        <h2 className={styles.photoTripTitle} id="shelf-photo-trip">
          사진으로 여행 만들기
        </h2>
        <p className={styles.photoTripBody}>사진의 촬영 시각·위치로 기간과 여행지, 다닌 흐름을 먼저 보여 드려요.</p>
      </div>
      <Button variant="primary" size="sm" icon={ImagePlus} onClick={() => openPhotoFlow()}>
        사진 고르기
      </Button>
    </Card>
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
 * 여행 중 → 정리할 여행 → 완성한 다이어리 → 보관한 여행(접힘). 떠나기 전 준비는 내 여행에서 해요.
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
  const priorityId = (shelf.ongoing[0] ?? shelf.tidy[0] ?? shelf.complete[0])?.trip.id;
  const card = { onArchive: actions.toggleArchive, onRemove: actions.remove };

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
      <PhotoTripCard />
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
      {/* 떠나기 전 여행도 만들자마자 다이어리를 열어 항공편·준비물·기대되는 점을 적어요 (여행 중 다음 칸) */}
      {full.upcoming.length > 0 && !searching ? <Shelf id="shelf-upcoming" title="떠나기 전" entries={full.upcoming} photos={photos} tone="upcoming" priorityId={priorityId} {...card} /> : null}
      {shelf.tidy.length > 0 ? <Shelf id="shelf-tidy" title="정리할 여행" entries={shelf.tidy} photos={photos} tone="tidy" priorityId={priorityId} {...card} /> : null}
      {shelf.complete.length > 0 ? <Shelf id="shelf-complete" title="완성한 다이어리" entries={shelf.complete} photos={photos} tone="complete" priorityId={priorityId} {...card} /> : null}
      {shelf.archived.length > 0 ? (
        <Shelf id="shelf-archived" title="보관한 여행" entries={shelf.archived} photos={photos} tone="archived" priorityId={priorityId} collapsible open={archivedShown} onToggle={() => setArchivedOpen((value) => !value)} {...card} />
      ) : null}
    </div>
  );
}
