/**
 * 꾸민 다이어리 책 한 권: 표지 · 고리 · 종이 한두 장과 그 위에 붙인 사진·메모지·테이프·스티커.
 * 첫 화면(보기)과 꾸미기 화면이 같은 부품으로 그려서, 꾸민 모습 그대로 보여요.
 * 메모지의 글은 여행 기록에서 읽어요. 누르면(보기) 그날 기록이 열려요.
 */
import { type CSSProperties, type PointerEvent, type KeyboardEvent, type ReactNode, type RefObject, useLayoutEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ImagePlus, Trash2, RotateCw } from 'lucide-react';
import { TEXT_SCALE } from '@/app/textSize';
import { usePreferences } from '@/data/hooks';
import { formatRangeShort } from '@/domain/date';
import type { DecorItem, PhotoMeta, Trip } from '@/domain/types';
import { Cover, Icon, cx } from '@/ui';
import { COVER_PHOTO, type Look, type MemoText, PAGE_GAP, PAGE_H, PAGE_W, RIGHT_X, type TypeScale, isEmptyPhoto, memoFit, memoFont, memoText, ownCover, photoCaption } from './layout';
import { STICKERS, coverId, isSticker, isTape, memoId, moodOf, paperId, stickerSrc } from './materials';
import styles from './scrap.module.css';

const HOLES = [10, 18, 26, 74, 82, 90];
/** 겹치는 순서: 사진 < 메모지 < 테이프 < 스티커 */
const BAND: Record<string, number> = { photo: 100, memo: 1000, tape: 2000, sticker: 3000 };
const KIND_ORDER = ['photo', 'memo', 'tape', 'sticker'];

/** 펼친 책 가장자리(px) */
const EDGE_WIDE = 18;
const EDGE_ONE = 12;
/** 한 장짜리 책의 왼쪽(고리 자리) */
const GUTTER = 24;
/** 이보다 넓으면 두 장을 펼쳐요 */
const SPREAD_MIN = 700;
const ONE_MAX = 470;

export interface BookSize {
  /** 종이 한 칸이 몇 px인지 */
  k: number;
  single: boolean;
  width: number;
  height: number;
}

export function bookSize(width: number, maxHeight = Number.POSITIVE_INFINITY): BookSize {
  const single = width < SPREAD_MIN;
  const room = single ? Math.min(width, ONE_MAX) - EDGE_ONE - GUTTER : width - EDGE_WIDE * 2;
  const units = single ? PAGE_W : PAGE_W * 2 + PAGE_GAP;
  const edge = single ? EDGE_ONE : EDGE_WIDE;
  // 높이가 모자라면 조금만 줄여요: 글을 읽을 수 있는 크기까지만, 나머지는 스크롤로
  const byWidth = Math.max(0.5, room / units);
  const k = Math.max(byWidth * 0.8, Math.min(byWidth, (maxHeight - edge * 2) / PAGE_H));
  return { k, single, width: Math.round(units * k + (single ? EDGE_ONE + GUTTER : EDGE_WIDE * 2)), height: Math.round(PAGE_H * k + edge * 2) };
}

/** 놓인 자리의 너비(와 높이)로 책 크기를 정해요 */
export function useBookSize(ref: RefObject<HTMLElement | null>, fitHeight = false): BookSize {
  const [box, setBox] = useState<{ w: number; h: number }>(() => ({ w: typeof window === 'undefined' ? 390 : Math.min(window.innerWidth - 28, 1000), h: Number.POSITIVE_INFINITY }));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const w = el.clientWidth;
      // 아래쪽 손잡이가 잘리지 않게 조금 남겨요
      const h = fitHeight ? el.clientHeight - 22 : Number.POSITIVE_INFINITY;
      if (w > 0) setBox((current) => (current.w === w && current.h === h ? current : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, fitHeight]);
  return useMemo(() => bookSize(box.w, box.h), [box]);
}

/** 책이 커지면 글자도 조금 커져요 (폰에서는 그대로) */
const bookType = (k: number): number => Math.min(1.25, Math.max(1, k * 0.8));

/** 책 크기와 설정의 글자 크기를 모두 넣은 글자 배율 */
export function useTypeScale(k: number): TypeScale {
  const text = TEXT_SCALE[usePreferences().textSize ?? 'normal'];
  return useMemo(() => ({ k, text: Math.round(text * bookType(k) * 100) / 100 }), [k, text]);
}

export interface BookEditing {
  selected: string | null;
  onDown: (event: PointerEvent<HTMLElement>, item: DecorItem) => void;
  onMove: (event: PointerEvent<HTMLElement>) => void;
  onUp: (event: PointerEvent<HTMLElement>) => void;
  onCancel: (event: PointerEvent<HTMLElement>) => void;
  onKey: (event: KeyboardEvent<HTMLElement>, item: DecorItem) => void;
  onTurnDown: (event: PointerEvent<HTMLElement>, item: DecorItem) => void;
  onRemove: (item: DecorItem) => void;
  /** 종이의 빈 곳을 눌렀을 때 */
  onClear: (page: number) => void;
}

/** 유리 표지에 비치는 그림: 붙인 첫 사진, 없으면 내가 고른 표지. 둘 다 없으면 바다가 그대로 비쳐요 */
function glowRef(trip: Trip, look: Look, byId: ReadonlyMap<string, PhotoMeta>): string | undefined {
  const first = look.items.find((item) => item.k === 'photo' && byId.has(item.ref));
  return first ? `photo:${first.ref}` : ownCover(trip);
}

interface BookProps {
  trip: Trip;
  photos: readonly PhotoMeta[];
  look: Look;
  /** 보이는 첫 장 (펼친 책은 짝수) */
  page: number;
  size: BookSize;
  scale: TypeScale;
  /** 깔끔하게: 스티커·테이프·기울임 없이 사진과 글만 */
  plain?: boolean;
  charm?: boolean;
  editing?: BookEditing;
}

export function Book({ trip, photos, look, page, size, scale, plain, charm, editing }: BookProps) {
  const { k, single } = size;
  const pages = single ? [page] : [page, page + 1];
  const edge = single ? EDGE_ONE : EDGE_WIDE;
  const cover = coverId(look.cover);
  const glass = cover === 'glass';
  // 유리 표지에는 고리가 없어서 한 장짜리 책의 종이를 가운데에 둬요
  const leftOf = (index: number) => (single ? (glass ? (GUTTER + EDGE_ONE) / 2 : GUTTER) : EDGE_WIDE + (index === 1 ? RIGHT_X * k : 0));
  const byId = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const light = glass ? glowRef(trip, look, byId) : undefined;
  return (
    <div className={cx(styles.book, styles.cover_, single ? styles.bookSingle : styles.bookWide, plain && styles.plain)} data-cover={plain && !glass ? 'plain' : cover} data-mood={moodOf(look.mood).id} data-font={look.font} style={{ width: size.width, height: size.height, '--sb-type': scale.text, '--sb-k': k } as CSSProperties}>
      <div className={styles.board} aria-hidden="true">
        {light ? <Cover src={light} seed={trip.name} variant="thumb" className={styles.glow} eager /> : null}
        {plain || glass ? null : <span className={styles.stitch} />}
        {single || glass ? null : <span className={styles.spine} style={{ left: EDGE_WIDE + PAGE_W * k + 2, width: PAGE_GAP * k - 4 }} />}
      </div>
      {pages.map((number, index) => (
        <section
          key={number}
          className={cx(styles.page, styles.paper_)}
          data-paper={paperId(look.paper)}
          data-page={number}
          aria-label={`${number + 1}번째 장`}
          style={{ left: leftOf(index), top: edge, width: PAGE_W * k, height: PAGE_H * k }}
          onPointerDown={editing ? (event) => event.target === event.currentTarget && editing.onClear(number) : undefined}
        >
          {glass ? null : HOLES.map((at) => (
            <span key={at} className={styles.hole} aria-hidden="true" style={{ top: `${at}%`, [!single && index === 0 ? 'right' : 'left']: 7 }} />
          ))}
          {number === 0 ? (
            <div className={styles.heading} style={{ left: 24 * k, top: 20 * k, right: 20 * k }}>
              <span className={styles.headDate}>{`${trip.startDate.slice(0, 4)}.${formatRangeShort(trip.startDate, trip.endDate)}`}</span>
              <h2 className={styles.headName}>{trip.name}</h2>
            </div>
          ) : null}
          <Pieces trip={trip} photos={photos} byId={byId} look={look} page={number} k={k} scale={scale} plain={plain} editing={editing} />
        </section>
      ))}
      {glass ? null : HOLES.map((at) => (
        <span key={at} className={styles.ring} aria-hidden="true" style={{ top: edge + (PAGE_H * k * at) / 100, ...(single ? { left: -3, width: GUTTER + 20 } : { left: EDGE_WIDE + PAGE_W * k - 18, width: PAGE_GAP * k + 36 }) }} />
      ))}
      {charm && !plain && !single && !glass ? (
        <span className={styles.charm} aria-hidden="true">
          <img src={stickerSrc('bunny')} alt="" width={56} height={56} loading="lazy" decoding="async" />
        </span>
      ) : null}
    </div>
  );
}

function Pieces({ trip, photos, byId, look, page, k, scale, plain, editing }: { trip: Trip; photos: readonly PhotoMeta[]; byId: ReadonlyMap<string, PhotoMeta>; look: Look; page: number; k: number; scale: TypeScale; plain?: boolean; editing?: BookEditing }) {
  const items = look.items
    .map((item, order) => ({ item, order }))
    .filter(({ item }) => item.p === page && KIND_ORDER.includes(item.k) && (!plain || item.k === 'photo' || item.k === 'memo'))
    .sort((a, b) => KIND_ORDER.indexOf(a.item.k) - KIND_ORDER.indexOf(b.item.k) || (a.item.k === 'memo' ? a.item.ref.localeCompare(b.item.ref) : a.order - b.order));
  const place = (item: DecorItem, zIndex: number): CSSProperties => ({ left: item.x * k, top: item.y * k, width: item.w * k, height: item.h * k, transform: item.r ? `rotate(${item.r}deg)` : undefined, zIndex });
  const chosen = editing && !plain ? items.find(({ item }) => item.id === editing.selected)?.item : undefined;
  return (
    <>
      {items.map(({ item, order }) => {
        const piece = renderPiece(item);
        if (!piece) return null;
        return (
          <div key={item.id} className={styles.item} style={place(item, (BAND[item.k] ?? 0) + order)} data-kind={item.k} data-box="">
            {piece.body}
            {editing && !plain ? <Grip item={item} name={piece.name} editing={editing} /> : null}
          </div>
        );
      })}
      {editing && chosen ? <Frame key="frame" item={chosen} style={place(chosen, 9000)} editing={editing} /> : null}
    </>
  );

  function renderPiece(item: DecorItem): { name: string; body: ReactNode } | null {
    if (item.k === 'sticker') {
      if (!isSticker(item.ref)) return null;
      return { name: `${STICKERS[item.ref]?.name} 스티커`, body: <img className={styles.stickerImg} src={stickerSrc(item.ref)} alt="" draggable={false} decoding="async" loading="lazy" /> };
    }
    if (item.k === 'tape') {
      return isTape(item.ref) ? { name: '마스킹테이프', body: <div className={cx(styles.tape, styles.tape_)} data-tape={item.ref} /> } : null;
    }
    if (item.k === 'photo') {
      if (isEmptyPhoto(item)) {
        const inside = (
          <>
            <Icon icon={ImagePlus} size={22} />
            사진 넣기
          </>
        );
        return {
          name: '빈 사진 자리',
          body: editing ? (
            <span className={styles.photoEmpty}>{inside}</span>
          ) : (
            <Link to={`/diary?trip=${trip.id}&import=1`} className={styles.photoEmpty}>
              {inside}
            </Link>
          ),
        };
      }
      const photo = byId.get(item.ref);
      const fromCover = item.ref === COVER_PHOTO;
      if (!photo && !(fromCover && trip.cover)) return null;
      const caption = photoCaption(trip, photo);
      return {
        name: `${caption || '여행'} 사진`,
        body: (
          <figure className={styles.photo}>
            <Cover src={photo ? `photo:${photo.id}` : trip.cover} seed={trip.name} alt="" className={styles.photoPic} sizes={`${Math.round(item.w * k)}px`} eager />
            <figcaption className={styles.caption}>{caption}</figcaption>
          </figure>
        ),
      };
    }
    const memo = memoText(trip, photos, item.ref);
    return { name: `${memo.day} 메모지`, body: <Memo trip={trip} item={item} memo={memo} look={look} scale={scale} linked={!editing} /> };
  }
}

function Memo({ trip, item, memo, look, scale, linked }: { trip: Trip; item: DecorItem; memo: MemoText; look: Look; scale: TypeScale; linked: boolean }) {
  const fit = memoFit(item, memo, look, scale);
  const font = memoFont(look);
  const type: CSSProperties = { fontSize: `calc(${font.px}px * var(--sb-type, 1))`, lineHeight: font.line, WebkitLineClamp: fit.lines, fontFamily: look.font === 'hand' ? 'var(--font-display)' : undefined };
  const inside = (
    <>
      <span className={styles.memoHead}>
        <strong>{memo.day}</strong>
        {memo.date}
      </span>
      {memo.text ? (
        <span className={styles.memoText} style={type}>
          {memo.text}
        </span>
      ) : memo.places ? null : (
        <span className={cx(styles.memoText, styles.memoHint)} style={type}>
          {linked ? '눌러서 이날을 적어 보세요' : '아직 적지 않았어요'}
        </span>
      )}
      {fit.places ? <span className={styles.memoPlaces}>{memo.places}</span> : null}
    </>
  );
  const className = cx(styles.memo, styles.memo_);
  if (!linked) {
    return (
      <div className={className} data-memo={memoId(item.v)}>
        {inside}
      </div>
    );
  }
  return (
    <Link to={`/diary?trip=${trip.id}&date=${item.ref}`} className={className} data-memo={memoId(item.v)}>
      {inside}
      <span className="sr-only"> 기록 열기</span>
    </Link>
  );
}

/** 조각을 덮는 투명 버튼: 고르고 끌어요 */
function Grip({ item, name, editing }: { item: DecorItem; name: string; editing: BookEditing }) {
  return (
    <button
      type="button"
      className={styles.grip}
      aria-label={`${name} 고르기`}
      aria-pressed={editing.selected === item.id}
      data-item={item.id}
      onPointerDown={(event) => editing.onDown(event, item)}
      onPointerMove={editing.onMove}
      onPointerUp={editing.onUp}
      onPointerCancel={editing.onCancel}
      onKeyDown={(event) => editing.onKey(event, item)}
    />
  );
}

/** 고른 조각의 테두리와 손잡이. 다른 조각에 가리지 않게 맨 위에 따로 그려요. 손가락·마우스용이라, 키보드로는 도구 줄에서 같은 일을 해요 */
function Frame({ item, style, editing }: { item: DecorItem; style: CSSProperties; editing: BookEditing }) {
  return (
    <div className={cx(styles.item, styles.frame)} style={style} data-box="" aria-hidden="true">
      <span className={styles.knobTurn} data-turn={item.id} onPointerDown={(event) => editing.onTurnDown(event, item)} onPointerMove={editing.onMove} onPointerUp={editing.onUp} onPointerCancel={editing.onCancel}>
        <span>
          <Icon icon={RotateCw} size={15} />
        </span>
      </span>
      {item.k === 'memo' ? null : (
        <span className={styles.knobRemove} onClick={() => editing.onRemove(item)}>
          <span>
            <Icon icon={Trash2} size={14} />
          </span>
        </span>
      )}
    </div>
  );
}
