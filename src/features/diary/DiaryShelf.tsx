import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Camera, ChevronDown, ImagePlus, NotebookPen, PenLine, Plus } from 'lucide-react';
import { usePhotos } from '@/data/hooks';
import { formatDayNumber, formatRange } from '@/domain/date';
import { tripCoverRef, tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Card, Chip, Cover, EmptyState, Icon, LinkButton, PageHeader, cx } from '@/ui';
import { type ShelfEntry, buildDiaryShelf, shelfProgressText } from './model';
import { BANNER_SIZES } from './TripBanner';
import styles from './shelf.module.css';

/** 책 표지 카드의 사진 너비: 모바일 2열, 데스크톱 약 220px */
const COVER_SIZES = '(max-width: 767px) calc(50vw - 30px), 240px';

type Tone = 'tidy' | 'complete' | 'upcoming' | 'archived';

const CTA: Record<Tone, string> = { tidy: '이어서 쓰기', complete: '다시 보기', upcoming: '미리 적기', archived: '열어 보기' };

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

function ShelfCard({ entry, photos, tone, priority }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; tone: Tone; priority: boolean }) {
  const { trip } = entry;
  return (
    <li className={styles.item}>
      <Link to={`/diary?trip=${trip.id}`} className={cx(styles.book, styles[`tone_${tone}`])}>
        <div className={styles.bookCover}>
          <Cover src={tripCoverRef(trip, photos)} seed={trip.name} className={styles.coverImg} sizes={priority ? BANNER_SIZES : COVER_SIZES} priority={priority} />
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
          <div className={styles.bookFoot}>
            <Counts entry={entry} />
            <span className={styles.cta}>
              {CTA[tone]}
              <span aria-hidden="true"> ›</span>
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}

/** 여행 중: 가장 크게, "오늘 기록하기" 버튼과 함께 */
function OngoingCard({ entry, photos, priority }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; priority: boolean }) {
  const { trip } = entry;
  const day = tripDayNumber(trip, entry.today);
  const titleId = useId();
  return (
    <article className={styles.hero} aria-labelledby={titleId}>
      <Link to={`/diary?trip=${trip.id}`} className={styles.heroCover} tabIndex={-1} aria-hidden="true">
        <Cover src={tripCoverRef(trip, photos)} seed={trip.name} className={styles.coverImg} sizes={BANNER_SIZES} priority={priority} />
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

function Shelf({ id, title, entries, photos, tone, priorityId, collapsible, open, onToggle, hint }: {
  id: string;
  title: string;
  entries: readonly ShelfEntry[];
  photos: readonly PhotoMeta[];
  tone: Tone;
  priorityId: string | undefined;
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
  hint?: string;
}) {
  const listId = `${id}-list`;
  const shown = !collapsible || open;
  const label = (
    <>
      <span>{title}</span>
      <span className={styles.count}>{entries.length}</span>
      {hint ? <span className={styles.hint}>{hint}</span> : null}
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
        {shown ? entries.map((entry) => <ShelfCard key={entry.trip.id} entry={entry} photos={photos} tone={tone} priority={entry.trip.id === priorityId} />) : null}
      </ul>
    </Card>
  );
}

/** 다녀온 여행이 하나도 없을 때: 지난 여행 기록하기 · 사진으로 시작하기 */
function StartCard({ hasTrips }: { hasTrips: boolean }) {
  return (
    <Card variant="strong" className={styles.start} label="다이어리 시작하기">
      <EmptyState
        icon={NotebookPen}
        title={hasTrips ? '다녀온 여행이 아직 없어요' : '아직 다이어리가 비어 있어요'}
        body="다녀온 여행을 등록하면 사진이나 일정 없이도 감상을 남길 수 있어요. 사진으로 시작하면 여행 날짜와 도시를 먼저 정한 뒤 사진을 가져와요."
        actions={
          <>
            <LinkButton to="/trips/new?intent=memory" variant="primary" size="sm" icon={Plus}>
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

/**
 * 내 다이어리 (/diary): 여행마다 표지 한 장.
 * 여행 중 → 정리할 여행 → 완성한 다이어리 → 떠나기 전(접힘) → 보관한 여행(접힘).
 */
export function DiaryShelf({ trips, now }: { trips: readonly Trip[]; now: Date }) {
  const photos = usePhotos();
  const shelf = useMemo(() => buildDiaryShelf(trips, photos, now), [trips, photos, now]);
  const lived = shelf.ongoing.length + shelf.tidy.length + shelf.complete.length;
  const [upcomingToggled, setUpcomingToggled] = useState<boolean | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  // 떠나기 전 여행만 있으면 접어 두지 않아요 (빈 책장처럼 보이지 않게)
  const upcomingOpen = upcomingToggled ?? lived === 0;
  const priorityId = (shelf.ongoing[0] ?? shelf.tidy[0] ?? shelf.complete[0] ?? (upcomingOpen ? shelf.upcoming[0] : undefined))?.trip.id;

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
      {lived === 0 ? <StartCard hasTrips={trips.length > 0} /> : null}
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
      {shelf.tidy.length > 0 ? <Shelf id="shelf-tidy" title="정리할 여행" entries={shelf.tidy} photos={photos} tone="tidy" priorityId={priorityId} /> : null}
      {shelf.complete.length > 0 ? <Shelf id="shelf-complete" title="완성한 다이어리" entries={shelf.complete} photos={photos} tone="complete" priorityId={priorityId} /> : null}
      {shelf.upcoming.length > 0 ? (
        <Shelf
          id="shelf-upcoming"
          title="떠나기 전"
          hint="미리 적기"
          entries={shelf.upcoming}
          photos={photos}
          tone="upcoming"
          priorityId={priorityId}
          collapsible
          open={upcomingOpen}
          onToggle={() => setUpcomingToggled(!upcomingOpen)}
        />
      ) : null}
      {shelf.archived.length > 0 ? (
        <Shelf id="shelf-archived" title="보관한 여행" entries={shelf.archived} photos={photos} tone="archived" priorityId={priorityId} collapsible open={archivedOpen} onToggle={() => setArchivedOpen((value) => !value)} />
      ) : null}
    </div>
  );
}
