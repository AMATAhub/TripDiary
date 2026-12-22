/**
 * 내 다이어리 첫 화면(플래그 diary.scrapbook): 펼친 책 한 권 + 내 책장. 넓은 화면은 책장이 책 옆에 있어요.
 * - 펼친 책: 고른 여행(?book=)이 없으면 기록이 있는 가장 최근 여행. 메모지를 누르면 그날 기록이 열리고, 사진 단추로 그날 사진을 바로 넣어요
 * - 책장: 여행마다 표지 한 권. 누르면 위에 펼쳐요. 검색 중에는 바로 그 기록으로 가요
 */
import { type ComponentType, type ReactNode, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BookOpen, ChevronLeft, ChevronRight, Footprints, ImageDown, ImagePlus, Layers, Sticker } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { planVsActual, planVsActualLabel } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Chip, Cover, Icon, IconButton, LinkButton, cx, useToast } from '@/ui';
import { useFlag } from '@/parts';
import type { ShelfEntry } from '../model';
import { RecordPastButton } from '../RecordPastButton';
import { ShelfMenu } from '../ShelfMenu';
import { useDayPhotos } from '../import/useDayPhotos';
import { HitLine, entryHref } from '../ShelfTripi';
import { Book, type BookSize, SIDE_GAP, homeSize, useBox, useTypeScale } from './Book';
import { settleAll } from './edit';
import { memoText, ownCover, pageCount, pickPhotos, resolveLook } from './layout';
import { autoCover, coverId, isSticker, isWord, stickerSrc } from './materials';
import styles from './scrap.module.css';

/** 꾸미기 화면은 열 때 받아요 */
const Editor = lazy(() => import('./Editor'));

interface CardActions {
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
}

/** 책장에 먼저 보여 줄 권 수 */
const SHELF_FIRST = 10;
const PLAIN_KEY = 'tripi:diary-plain';
function readPlain(): boolean {
  try {
    return localStorage.getItem(PLAIN_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberPlain(value: boolean): void {
  try {
    localStorage.setItem(PLAIN_KEY, value ? '1' : '0');
  } catch {
    /* 기억하지 못해도 이번 화면에서는 그대로 동작해요 */
  }
}

const isBlank = (entry: ShelfEntry) => entry.recordedDays === 0 && entry.photoCount === 0;

/** 펼쳐 둘 책: 주소로 고른 여행 → 기록이 있는 가장 최근 여행 → 가장 최근 여행 */
export function openEntry(entries: readonly ShelfEntry[], requested: string | null): ShelfEntry | undefined {
  return entries.find((entry) => entry.trip.id === requested) ?? entries.find((entry) => !isBlank(entry)) ?? entries[0];
}

export function decorateHref(tripId: string): string {
  return `/diary?book=${encodeURIComponent(tripId)}&decorate=1`;
}

export function ScrapShelf({ entries, photos, searching, upcoming, onArchive, onRemove }: { /** 여행 중·다녀온 여행, 최근 것부터 */ entries: readonly ShelfEntry[]; photos: readonly PhotoMeta[]; searching: boolean; /** 떠나기 전 여행 안내 링크 */ upcoming?: ReactNode } & CardActions) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('book');
  const open = searching ? undefined : openEntry(entries, requested);
  const openRef = useRef<HTMLElement>(null);
  const [all, setAll] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { w: width } = useBox(rootRef);
  const size = useMemo(() => homeSize(width), [width]);
  const side = size.side && !!open;
  // 책 옆 책장은 책 높이에 두 줄을 꽉 채워요. 자리가 남으면 "새 다이어리"까지
  const room = side ? sideShelf(width - size.width - SIDE_GAP, entries.length) : undefined;
  const shown = searching || all ? entries : room ? firstVolumes(entries, open, room.count) : entries.slice(0, SHELF_FIRST);

  // 책장에서 고르면 포커스를 펼친 책으로 옮겨요. 화면은 책장이 아래에 있어 책 윗부분이 화면 밖일 때만 올라가요
  const previous = useRef(requested);
  useEffect(() => {
    if (previous.current === requested) return;
    previous.current = requested;
    // 꾸미기를 열 때도 book이 바뀌어요: 그때는 포커스를 그대로 둬요(닫으면 누른 버튼으로 돌아가요)
    if (!requested || !openRef.current || params.get('decorate') === '1') return;
    openRef.current.focus({ preventScroll: true });
    if (side || openRef.current.getBoundingClientRect().top >= 0) return;
    openRef.current.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [requested, params, side]);

  const pick = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('book', id);
    return `?${next.toString()}`;
  };

  // 꾸미기(?book=여행&decorate=1): 닫으면 같은 책이 펼쳐진 책장으로 돌아와요
  const decorating = params.get('decorate') === '1' ? entries.find((entry) => entry.trip.id === requested)?.trip : undefined;
  const decorated = useMemo(() => photos.filter((photo) => photo.tripId === decorating?.id), [photos, decorating?.id]);
  const closeEditor = () => setParams({ book: requested ?? '' }, { replace: true });

  const more = shown.length < entries.length;
  const toggle = (
    <Button className={room ? undefined : styles.more} size={room ? 'sm' : undefined} variant={room ? 'quiet' : undefined} aria-expanded={room ? all : undefined} onClick={() => setAll(!all)}>
      {all ? '접기' : `책장 모두 보기 ${entries.length}권`}
    </Button>
  );
  const newTile = !searching && (!room || all || room.count > entries.length);

  return (
    <div ref={rootRef} className={cx(styles.scrap, side && styles.withSide)} style={side ? { gridTemplateColumns: `${size.width}px minmax(0, 1fr)`, columnGap: SIDE_GAP } : undefined}>
      {open ? (
        <section ref={openRef} tabIndex={-1} className={styles.scrap} aria-label={`펼친 다이어리: ${open.trip.name}`} style={{ outline: 'none', scrollMarginTop: 12 }}>
          <OpenBook key={open.trip.id} entry={open} photos={photos} size={size} onArchive={onArchive} onRemove={onRemove} />
        </section>
      ) : null}
      <div className={side ? styles.sidePanel : styles.scrap}>
        <div className={styles.shelfHead}>
          <h2 className={styles.shelfTitle} id="scrap-shelf">
            {searching ? '찾은 다이어리' : '내 책장'}
          </h2>
          {side ? (more || all ? toggle : null) : upcoming}
        </div>
        <ul className={cx(styles.shelf, side && all && styles.shelfAll)} aria-labelledby="scrap-shelf" style={room ? { gridTemplateColumns: `repeat(${room.cols}, minmax(0, 1fr))` } : undefined}>
          {shown.map((entry) => (
            <Volume key={entry.trip.id} entry={entry} photos={photos} open={entry === open} to={searching ? entryHref(entry) : pick(entry.trip.id)} onArchive={onArchive} onRemove={onRemove} />
          ))}
          {newTile ? (
            <li className={styles.newVolume} style={room && !all ? { gridColumn: `span ${room.cols - (entries.length % room.cols)}` } : undefined}>
              <RecordPastButton tile={styles.newTile} />
            </li>
          ) : null}
        </ul>
        {side ? upcoming : more ? toggle : null}
      </div>
      {decorating ? (
        <ErrorBoundary label="다이어리 꾸미기" resetKey={decorating.id}>
          <Suspense fallback={null}>
            <Editor key={decorating.id} trip={decorating} photos={decorated} onClose={closeEditor} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </div>
  );
}

/** 책 옆 책장: 너비에 맞는 칸 수와 두 줄에 놓을 권 수 */
function sideShelf(width: number, volumes: number): { cols: number; count: number } {
  const cols = volumes < 2 ? 1 : width >= 440 ? 3 : 2;
  return { cols, count: cols * 2 };
}
/** 먼저 보여 줄 책: 최근 것부터, 펼친 책은 꼭 넣어요 */
function firstVolumes(entries: readonly ShelfEntry[], open: ShelfEntry | undefined, count: number): readonly ShelfEntry[] {
  const first = entries.slice(0, count);
  return !open || first.includes(open) ? first : [...first.slice(0, -1), open];
}

function OpenBook({ entry, photos, size, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; size: BookSize } & CardActions) {
  const { trip } = entry;
  const toast = useToast();
  const dayPhotos = useDayPhotos(trip);
  const scale = useTypeScale(size.k);
  const own = useMemo(() => photos.filter((photo) => photo.tripId === trip.id), [photos, trip.id]);
  // 화면 크기마다 글이 차지하는 자리가 달라요: 보여 줄 때도 스티커가 글을 비켜요(저장한 자리는 그대로)
  const look = useMemo(() => settleAll(resolveLook(trip, own), { memo: (date) => memoText(trip, own, date), scale }), [trip, own, scale]);
  const plan = useMemo(() => planVsActualLabel(planVsActual(trip, own)), [trip, own]);
  const [plain, setPlain] = useState(readPlain);
  const [at, setAt] = useState(0);
  const total = pageCount(look);
  const step = size.single ? 1 : 2;
  const page = Math.min(size.single ? at : at - (at % 2), total - step);
  const turns = total / step;
  const turn = page / step;

  const cardOn = useFlag('diary.tripCard') && entry.status !== 'ongoing' && !trip.isSample;
  const [CardDialog, setCardDialog] = useState<ComponentType<{ trip: Trip; onClose: () => void }> | null>(null);
  const openCard = () => {
    void import('@/features/tripcard/TripCardDialog').then(
      (module) => setCardDialog(() => module.TripCardDialog),
      () => toast.error('여행 카드 화면을 불러오지 못했어요. 연결을 확인하고 다시 눌러 주세요.'),
    );
  };
  const togglePlain = () => {
    rememberPlain(!plain);
    setPlain(!plain);
  };
  const go = (to: number) => setAt(Math.min(total - step, Math.max(0, to)));
  const where = size.single ? `${page + 1} / ${total}장` : `${page + 1}–${page + 2} / ${total}장`;
  const tab = (value: string) => `/diary?trip=${encodeURIComponent(trip.id)}&tab=${value}`;

  return (
    <>
      <div className={styles.bar}>
        <nav className={styles.seg} aria-label={`${trip.name} 다이어리 보기`}>
          <span className={cx(styles.segItem, styles.segOn)} aria-current="page">
            <Icon icon={BookOpen} size={16} />
            하루 기록
          </span>
          <Link to={tab('album')} className={styles.segItem}>
            <Icon icon={ImagePlus} size={16} />
            사진 앨범
          </Link>
          <Link to={tab('route')} className={styles.segItem}>
            <Icon icon={Footprints} size={16} />
            사진 동선
          </Link>
          <Link to={tab('map')} className={styles.segItem}>
            <Icon icon={Layers} size={16} />
            지도
          </Link>
        </nav>
        {size.single ? null : (
          <div className={styles.tools}>
            <PlainToggle on={plain} onToggle={togglePlain} />
            <LinkButton to={decorateHref(trip.id)} icon={Sticker}>
              꾸미기
            </LinkButton>
          </div>
        )}
      </div>
      <div className={styles.bookBox}>
        <Book trip={trip} photos={own} look={look} page={page} size={size} scale={scale} plain={plain} onAddPhotos={dayPhotos.add} />
      </div>
      <div className={styles.under}>
        {turns > 1 ? (
          <div className={styles.pager}>
            <IconButton icon={ChevronLeft} label="앞 장" onClick={() => go(page - step)} disabled={turn === 0} />
            <span className={styles.dots} aria-hidden="true">
              {turns <= 8 ? Array.from({ length: turns }, (_, index) => <span key={index} className={cx(styles.dot, index === turn && styles.dotOn)} />) : null}
            </span>
            <span role="status">{where}</span>
            <IconButton icon={ChevronRight} label="뒷장" onClick={() => go(page + step)} disabled={turn === turns - 1} />
          </div>
        ) : null}
        {plan ? <p className={styles.planLine}>{plan}</p> : null}
        <div className={styles.underActions}>
          {size.single ? (
            <LinkButton to={decorateHref(trip.id)} icon={Sticker}>
              꾸미기
            </LinkButton>
          ) : null}
          <LinkButton to={`/diary?trip=${encodeURIComponent(trip.id)}`} icon={BookOpen}>
            다이어리 펼치기
          </LinkButton>
          {size.single ? <PlainToggle on={plain} onToggle={togglePlain} /> : null}
          {cardOn ? (
            <Button icon={ImageDown} onClick={openCard}>
              여행 카드 만들기
            </Button>
          ) : null}
          <span className={styles.menuSlot}>
            <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
          </span>
        </div>
      </div>
      {dayPhotos.dialogs}
      {CardDialog ? <CardDialog trip={trip} onClose={() => setCardDialog(null)} /> : null}
    </>
  );
}

function PlainToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={styles.toggle} onClick={onToggle}>
      <span className={styles.knob} aria-hidden="true" />
      깔끔하게 보기
    </button>
  );
}

const JACKET_HOLES = [12, 20, 28, 72, 80, 88];

function Volume({ entry, photos, open, to, onArchive, onRemove }: { entry: ShelfEntry; photos: readonly PhotoMeta[]; open: boolean; to: string } & CardActions) {
  const { trip } = entry;
  // 직접 붙인 스티커가 있으면 앞쪽 두 개까지 표지에도 붙여요
  const [first, second] = useMemo(() => {
    const own = trip.decor && !trip.decor.auto ? trip.decor.items.filter((item) => item.k === 'sticker' && isSticker(item.ref) && !isWord(item.ref)).map((item) => item.ref) : [];
    return [...new Set(own)];
  }, [trip]);
  const cover = coverId(trip.decor?.cover ?? autoCover(trip));
  // 유리 표지: 내 사진이나 내가 고른 표지. 여행지 샘플 사진은 내 사진으로 오해할 수 있어서 쓰지 않고, 다른 화면처럼 그린 표지를 둬요
  const picture = useMemo(() => {
    if (cover !== 'glass') return undefined;
    const own = pickPhotos(trip, photos, 1)[0];
    return own ? `photo:${own}` : trip.cover?.startsWith('photo:') ? undefined : ownCover(trip);
  }, [cover, trip, photos]);
  const state = open ? '지금 펼쳤어요' : entry.noteCount > 0 ? `감상 ${entry.noteCount}` : entry.photoCount > 0 ? `사진 ${entry.photoCount}` : entry.recordedDays > 0 ? `${entry.recordedDays}일 기록` : '아직 비어 있어요';
  return (
    <li className={styles.volume}>
      <Link to={to} className={cx(styles.jacket, styles.cover_, open && styles.jacketOn)} data-cover={cover} aria-current={open ? 'true' : undefined}>
        {cover === 'glass' ? (
          <Cover src={picture} seed={trip.name} alt="" variant="thumb" className={styles.jacketPhoto} />
        ) : (
          <>
            <span className={styles.jacketSpine} aria-hidden="true" />
            {JACKET_HOLES.map((hole) => (
              <span key={hole} className={styles.jacketRing} aria-hidden="true" style={{ top: `${hole}%` }} />
            ))}
          </>
        )}
        <span className={styles.jacketLabel}>
          <span className={styles.jacketName}>
            {trip.name}
            <span className="sr-only"> 다이어리</span>
          </span>
        </span>
        {first ? <img className={cx(styles.jacketSticker, styles.stickerImg)} src={stickerSrc(first)} alt="" loading="lazy" decoding="async" style={picture ? { left: '69%', top: '4%', width: '27%', height: 'auto' } : cover === 'glass' ? { left: '50%', top: '7%', width: '42%', height: 'auto', transform: 'rotate(9deg)' } : { left: '61%', top: '3%', width: '37%', height: 'auto', transform: 'rotate(9deg)' }} /> : null}
        {picture || !second ? null : <img className={cx(styles.jacketSticker, styles.stickerImg)} src={stickerSrc(second)} alt="" loading="lazy" decoding="async" style={cover === 'glass' ? { left: '10%', top: '27%', width: '42%', height: 'auto', transform: 'rotate(-6deg)' } : { left: '14%', top: '70%', width: '35%', height: 'auto', transform: 'rotate(-6deg)' }} />}
      </Link>
      <div className={styles.volumeFoot}>
        <span className={styles.volumeText}>
          <strong>{`${trip.startDate.slice(0, 4)}.${Number(trip.startDate.slice(5, 7))}`}</strong>
          <span>{state}</span>
          {trip.isSample ? <Chip variant="light">샘플 여행</Chip> : null}
        </span>
        <span className={styles.menuSlot}>
          <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
        </span>
      </div>
      {entry.hit ? (
        <Link to={to} className={styles.volumeHit}>
          <HitLine hit={entry.hit} />
        </Link>
      ) : null}
    </li>
  );
}
