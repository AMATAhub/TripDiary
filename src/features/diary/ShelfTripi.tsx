/**
 * 내 다이어리 책장의 새 디자인(조각 diary.shelf = tripi) 부품.
 * - 머리말: 제목 · 다녀온/떠나기 전 전환 · 다이어리 검색 · 분홍 "지난 여행 기록하기"(사진으로·직접 적기를 골라요)
 * - 가장 최근 다녀온 여행: 큰 사진 표지 + 표지 아래 감상 글·사진 줄·"이어 쓰기"
 * - 지난 여행: 작은 사진 카드 2열 · 곧 기록할 여행(떠나기 전 줄 목록)
 * 빈 숫자(사진 0·감상 0)는 보여 주지 않아요.
 */
import { type ReactNode, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { PenLine } from 'lucide-react';
import { formatDday, formatMonthDay, formatRangeShort } from '@/domain/date';
import { planVsActual, planVsActualLabel, shelfCoverRef } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Chip, Cover, Icon, StatusPill, cx } from '@/ui';
import type { DiaryHit, ShelfEntry } from './model';
import { RecordPastButton } from './RecordPastButton';
import { ShelfMenu } from './ShelfMenu';
import { BANNER_SIZES } from './TripBanner';
import styles from './shelf.module.css';

/** 큰 표지 사진 너비: 모바일 전체, 데스크톱 왼쪽 칸 */
const FEATURE_SIZES = '(max-width: 1023px) calc(100vw - 28px), 760px';
/** 지난 여행 작은 카드 사진 너비: 모바일 2열, 데스크톱 오른쪽 칸 2열 */
const MINI_SIZES = '(max-width: 767px) calc(50vw - 24px), 240px';
/** 큰 표지 아래 사진 줄: 이보다 많으면 (이 수 - 1)장 + "+N" */
const MEMORY_PHOTOS = 4;
/** 곧 기록할 여행 줄 수 */
const SOON_ROWS = 3;

interface CardActions {
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
}

/** "2026.11.16 – 19" (연도를 앞에 붙인 짧은 기간) */
function dateText(trip: Trip): string {
  return `${trip.startDate.slice(0, 4)}.${formatRangeShort(trip.startDate, trip.endDate)}`;
}

/** "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3, 옛 디자인 카드와 같은 문구) */
function usePlaces(trip: Trip, photos: readonly PhotoMeta[]): string {
  return useMemo(() => planVsActualLabel(planVsActual(trip, photos)) ?? '', [trip, photos]);
}

/** 날짜 · 계획 N곳 · 다녀옴 M곳 · 사진 N · 감상 N (0인 사진·감상 수는 빼요) */
function facts(entry: ShelfEntry, places: string): string[] {
  return [dateText(entry.trip), places, entry.photoCount > 0 ? `사진 ${entry.photoCount}` : '', entry.noteCount > 0 ? `감상 ${entry.noteCount}` : ''].filter(Boolean);
}

/** 카드가 여는 주소: 검색으로 기록을 찾았으면 그날로 */
export function entryHref(entry: ShelfEntry): string {
  return `/diary?trip=${entry.trip.id}${entry.hit?.date ? `&date=${entry.hit.date}` : ''}`;
}

/** 검색으로 찾은 기록 한 줄: "감상 · 12월 15일 · …바다가 보이는 카페…" */
export function HitLine({ hit }: { hit: DiaryHit }) {
  return (
    <span className={styles.hit}>
      <span className={styles.hitKind}>{[hit.kind, hit.date ? formatMonthDay(hit.date) : ''].filter(Boolean).join(' · ')}</span>
      <span className={styles.hitText}>{hit.text}</span>
    </span>
  );
}

/**
 * 머리말. 넓은 화면은 한 줄(제목 · 전환 · 검색 · 분홍 버튼), 폰은 제목 + 분홍 버튼 / 전환 / 검색.
 * 시작 카드가 보이면(빈 다이어리) 분홍 버튼은 빼요: 시작 카드에 같은 버튼이 있어요.
 */
export function ShelfHeadTripi({ tabs, search, showRecord }: { tabs?: ReactNode; search?: ReactNode; showRecord: boolean }) {
  return (
    <header className={styles.tHead}>
      <h1 className={styles.tTitle}>내 다이어리</h1>
      {tabs ? <div className={styles.tTabs}>{tabs}</div> : null}
      {search ? <div className={styles.tSearch}>{search}</div> : null}
      {showRecord ? <RecordPastButton className={styles.tRecord} /> : null}
    </header>
  );
}

/** 큰 표지 아래: 마지막 감상 글 · 사진 줄(+N) · 이어 쓰기 (플래그 diary.memories) */
function FeatureMemories({ trip, photos }: { trip: Trip; photos: readonly PhotoMeta[] }) {
  const note = useMemo(
    () =>
      [...trip.notes]
        .filter((entry) => entry.text.trim() !== '')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
    [trip.notes],
  );
  const own = useMemo(
    () =>
      photos
        .filter((photo) => photo.tripId === trip.id)
        .sort((a, b) => (a.takenAt ?? a.date ?? '').localeCompare(b.takenAt ?? b.date ?? '')),
    [photos, trip.id],
  );
  const strip = own.length > MEMORY_PHOTOS ? own.slice(0, MEMORY_PHOTOS - 1) : own;
  const more = own.length - strip.length;
  return (
    <div className={styles.featureNote}>
      {note ? <p className={styles.featureNoteText}>{note.text.trim()}</p> : null}
      {strip.length > 0 ? (
        <span className={styles.featureStrip} aria-hidden="true">
          {strip.map((photo) => (
            <Cover key={photo.id} src={`photo:${photo.id}`} seed={photo.id} variant="thumb" className={styles.featureThumb} />
          ))}
          {more > 0 ? <span className={styles.featureMore}>+{more}</span> : null}
        </span>
      ) : null}
      <Link to={`/diary?trip=${trip.id}`} className={styles.featureGo}>
        <Icon icon={PenLine} size={14} />
        이어 쓰기
        <span className="sr-only"> · {trip.name}</span>
      </Link>
    </div>
  );
}

/** 가장 최근 다녀온 여행: 큰 사진 표지(제목·날짜·다녀온 곳·사진·감상 알약) */
export function FeatureTrip({ entry, photos, memories, priority, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; memories: boolean; priority: boolean } & CardActions) {
  const { trip } = entry;
  const titleId = useId();
  const places = usePlaces(trip, photos);
  // 사진이 있으면 책장을 열 때마다 그중 한 장을 표지로 (고른 표지가 있으면 그대로)
  const [roll] = useState(Math.random);
  return (
    <article className={styles.feature} aria-labelledby={titleId}>
      <div className={styles.featureWrap}>
        <Link to={`/diary?trip=${trip.id}`} className={styles.featureCover}>
          <Cover src={shelfCoverRef(trip, photos, roll)} seed={trip.name} className={styles.coverImg} sizes={priority ? BANNER_SIZES : FEATURE_SIZES} priority={priority} />
          <span className={styles.featureScrim} aria-hidden="true" />
          {/* 링크 이름이 여행 이름으로 시작하도록 글을 칩보다 먼저 둬요 */}
          <div className={styles.featureText}>
            <h3 className={`display ${styles.featureName}`} id={titleId}>
              {trip.name}
              <span className="sr-only"> 다이어리</span>
            </h3>
            <span className={styles.facts}>
              {facts(entry, places).map((fact) => (
                <span key={fact} className={styles.fact}>
                  {fact}
                </span>
              ))}
            </span>
          </div>
          {trip.isSample ? (
            <span className={styles.coverChips}>
              <Chip variant="photo">샘플 여행</Chip>
            </span>
          ) : null}
        </Link>
        <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
      </div>
      {memories ? <FeatureMemories trip={trip} photos={photos} /> : null}
    </article>
  );
}

/** 지난 여행 작은 카드: 사진 표지 + 이름, 아래 한 줄 "날짜 · 다녀온 곳 N · 사진 N" */
function MiniCard({ entry, photos, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[] } & CardActions) {
  const { trip } = entry;
  const places = usePlaces(trip, photos);
  const [roll] = useState(Math.random);
  return (
    <li className={styles.item}>
      <Link to={entryHref(entry)} className={styles.mini}>
        <div className={styles.miniCover}>
          <Cover src={shelfCoverRef(trip, photos, roll)} seed={trip.name} className={styles.coverImg} sizes={MINI_SIZES} />
          <span className={styles.miniScrim} aria-hidden="true" />
          <div className={styles.miniText}>
            <h4 className={`display ${styles.miniName}`}>
              {trip.name}
              <span className="sr-only"> 다이어리</span>
            </h4>
          </div>
          {trip.isSample ? (
            <span className={styles.coverChips}>
              <Chip variant="photo">샘플 여행</Chip>
            </span>
          ) : null}
        </div>
        <span className={styles.miniMeta}>{facts(entry, places).join(' · ')}</span>
        {entry.hit ? <HitLine hit={entry.hit} /> : null}
      </Link>
      <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
    </li>
  );
}

/** "지난 여행": 큰 표지 말고 나머지 다녀온 여행 (검색 중이면 찾은 여행 모두) */
export function PastMore({ entries, photos, onArchive, onRemove }: { entries: readonly ShelfEntry[]; photos: readonly PhotoMeta[] } & CardActions) {
  const titleId = useId();
  return (
    <section className={styles.more} aria-labelledby={titleId}>
      <h3 className={styles.sideTitle} id={titleId}>
        지난 여행
      </h3>
      <ul className={styles.miniGrid}>
        {entries.map((entry) => (
          <MiniCard key={entry.trip.id} entry={entry} photos={photos} onArchive={onArchive} onRemove={onRemove} />
        ))}
      </ul>
    </section>
  );
}

/** 곧 기록할 여행: 떠나기 전 여행 줄 목록(작은 사진·이름·날짜·D-day). 오른쪽 위 "떠나기 전 N"을 누르면 그 칸으로 바꿔요 */
export function SoonCard({ entries, photos, onShowAll }: { entries: readonly ShelfEntry[]; photos: readonly PhotoMeta[]; onShowAll: () => void }) {
  const titleId = useId();
  return (
    <section className={styles.soon} aria-labelledby={titleId}>
      <div className={styles.soonHead}>
        <h2 className={styles.sideTitle} id={titleId}>
          곧 기록할 여행
        </h2>
        <button type="button" className={styles.soonAll} onClick={onShowAll}>
          떠나기 전 {entries.length}
        </button>
      </div>
      <ul className={styles.soonList}>
        {entries.slice(0, SOON_ROWS).map((entry, index) => {
          const dday = formatDday(entry.today, entry.trip.startDate);
          return (
            <li key={entry.trip.id}>
              <Link to={`/diary?trip=${entry.trip.id}`} className={styles.soonRow}>
                <Cover src={shelfCoverRef(entry.trip, photos, 0)} seed={entry.trip.name} variant="thumb" className={styles.soonThumb} />
                <span className={styles.soonText}>
                  <span className={styles.soonName}>{entry.trip.name}</span>
                  <span className={styles.soonSub}>{formatRangeShort(entry.trip.startDate, entry.trip.endDate)}</span>
                </span>
                {dday ? (
                  <StatusPill tone={index === 0 ? 'lime' : 'chip'} className={styles.soonPill}>
                    {dday}
                  </StatusPill>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 다녀온 여행 칸(새 디자인): 왼쪽 큰 표지, 오른쪽 지난 여행·곧 기록할 여행. 폰에서는 위아래로 */
export function PastLayout({ count, lead, side }: { count: number; lead: ReactNode; side: ReactNode }) {
  return (
    <div className={cx(styles.pastLayout, lead && side ? styles.pastSplit : undefined)}>
      <h2 className="sr-only" id="shelf-past">
        다녀온 여행 {count}
      </h2>
      {lead ? <div className={styles.pastLead}>{lead}</div> : null}
      {side ? <div className={styles.pastSide}>{side}</div> : null}
    </div>
  );
}
