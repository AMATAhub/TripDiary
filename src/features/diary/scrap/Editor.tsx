/**
 * 다이어리 꾸미기 (전체 화면, /diary?book=여행&decorate=1).
 * - 조각을 눌러 고르고 끌어서 옮겨요. 손잡이로 크기와 기울기를, 키보드로도 같은 일을 할 수 있어요
 * - 어떻게 나가든(다 했어요·닫기·뒤로 가기·탭 닫기) 바뀐 내용은 저장하고, 나간 뒤 되돌릴 수 있어요
 * - 메모지의 글은 여행 기록이라 여기서 지우거나 고치지 않아요. 사진을 떼도 앨범에는 남아요
 */
import { type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpToLine, BookOpen, Eye, EyeOff, Image as ImageIcon, type LucideIcon, Minus, Plus, Redo2, RotateCcw, RotateCw, Sparkles, StickyNote, Sticker as StickerIcon, Tag, Trash2, Type, Undo2, X } from 'lucide-react';
import { useStore } from '@/data/hooks';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { type DecorItem, LIMITS, type PhotoMeta, type Trip, diaryDecorSchema, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { Button, Cover, Icon, IconButton, LinkButton, ToastOutlet, cx, useToast } from '@/ui';
import { Book, type BookEditing, useBookSize, useTypeScale } from './Book';
import { type EditContext, applyMood, moveItem, placeNew, resizeItem, settle, settleAll, shuffleStickers, spreadX, stepItem } from './edit';
import { type Look, isEmptyPhoto, memoText, pageCount, photosOfTrip, resolveLook } from './layout';
import { COVERS, ENABLED_MOODS, MEMOS, PAPERS, STICKERS, STICKER_GROUPS, TAPES, isWord, moodOf, stickerRatio, stickerSrc, stickerWidth } from './materials';
import styles from './scrap.module.css';

const HISTORY = 30;

type TabId = 'mood' | 'sticker' | 'tape' | 'memo' | 'paper' | 'type' | 'photo';
const TABS: readonly { id: TabId; name: string; icon: LucideIcon }[] = [
  { id: 'mood', name: '분위기', icon: Sparkles },
  { id: 'sticker', name: '스티커', icon: StickerIcon },
  { id: 'tape', name: '테이프', icon: Tag },
  { id: 'photo', name: '사진', icon: ImageIcon },
  { id: 'memo', name: '메모지', icon: StickyNote },
  { id: 'paper', name: '속지', icon: BookOpen },
  { id: 'type', name: '글씨', icon: Type },
];

interface History {
  /** 이어진 방향키 이동은 기록 하나로 묶어요 */
  tag?: string;
  past: readonly Look[];
  now: Look;
  future: readonly Look[];
}

type Drag = { mode: 'move' | 'turn'; pointer: number; x: number; y: number; from: DecorItem; moved: boolean; /** 돌리기: 조각 가운데(화면 좌표)와 처음 거리·각도 */ cx: number; cy: number; dist: number; angle: number };

const SIZES = [
  { value: -1, name: '작게' },
  { value: 0, name: '보통' },
  { value: 1, name: '크게' },
] as const;

export default function Editor({ trip, photos, onClose }: { trip: Trip; /** 이 여행의 사진 */ photos: readonly PhotoMeta[]; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const size = useBookSize(stageRef);
  const scale = useTypeScale(size.k);
  const ctx = useMemo<EditContext>(() => ({ memo: (date) => memoText(trip, photos, date), scale }), [trip, photos, scale]);

  const [history, setHistory] = useState<History>(() => ({ past: [], now: resolveLook(trip, photos), future: [] }));
  /** 끄는 동안의 조각 하나 (놓으면 history에 넣어요) */
  const [draft, setDraft] = useState<DecorItem | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('mood');
  const [plain, setPlain] = useState(false);
  const [at, setAt] = useState(0);
  /** 새 조각을 붙일 장 (펼친 두 장 중 마지막으로 만진 쪽) */
  const [side, setSide] = useState(0);
  const [say, setSay] = useState('');
  const drag = useRef<Drag | null>(null);
  /** 방향키로 옆 장에 가면 버튼이 새로 그려져요 → 그 버튼에 포커스를 돌려줘요 */
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    dialogRef.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(refocus.current)}"]`)?.focus({ preventScroll: true });
    refocus.current = null;
  });

  const look = history.now;
  // 화면 크기마다 글자리가 달라서, 보여 주는 스티커는 글을 비킨 자리로 그려요
  const shown = useMemo(() => {
    const settled = settleAll(look, ctx);
    return draft ? { ...settled, items: settled.items.map((item) => (item.id === draft.id ? draft : item)) } : settled;
  }, [look, ctx, draft]);
  const selected = shown.items.find((item) => item.id === selectedId);
  const total = pageCount(look);
  const step = size.single ? 1 : 2;
  const page = Math.min(size.single ? at : at - (at % 2), total - step);
  const target = size.single ? page : page + side;

  // ───── 저장 ─────
  const saved = useRef(look);
  const opened = useRef(look);
  /** 처음 저장하기 직전의 꾸미기 (편집하는 동안 다른 기기에서 받은 것까지) */
  const before = useRef<{ decor: Trip['decor'] } | null>(null);
  const save = () => {
    if (saved.current === look) return;
    const decor = diaryDecorSchema.safeParse({ ...look, items: [...look.items], updatedAt: getNow().toISOString() });
    // 저장할 수 없는 모양이면 쓰지 않아요: 그대로 넣으면 전에 꾸민 것까지 지워져요
    if (!decor.success) {
      toast.error('꾸민 내용을 저장하지 못했어요. 스티커를 조금 떼고 다시 해 주세요.');
      return;
    }
    let was: Trip['decor'];
    const done = store.updateTrip(trip.id, (current) => {
      was = current.decor;
      return { ...current, decor: decor.data };
    });
    if (!done) return;
    saved.current = look;
    before.current ??= { decor: was };
  };
  const announce = () => {
    if (!before.current) return;
    const last = before.current.decor;
    const { mood, cover, paper, font, size: type } = opened.current;
    const id = trip.id;
    before.current = null;
    toast.undo('꾸민 다이어리를 저장했어요.', () =>
      // 처음 꾸민 것을 되돌리면 처음 모습의 "자동 배치"로 표시해요(칸을 비우면 다른 기기의 꾸미기가 되살아나요)
      store.updateTrip(id, (current) => ({ ...current, decor: { ...(last ?? { mood, cover, paper, font, size: type, auto: true, items: [] }), updatedAt: getNow().toISOString() } })),
    );
  };
  useSaveOnLeave(save);
  const leaving = useRef(announce);
  useEffect(() => {
    leaving.current = () => {
      save();
      announce();
    };
  });
  useEffect(() => () => leaving.current(), []);

  // ───── 전체 화면 창 ─────
  useEffect(() => {
    const dialog = dialogRef.current;
    openerRef.current ??= document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const opener = openerRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog?.open) dialog.close();
      // 닫힌 뒤 화면이 자리 잡으면 열었던 버튼으로, 그 버튼이 없어졌으면 본문으로 포커스를 돌려줘요
      requestAnimationFrame(() => {
        if (document.querySelector('dialog[open]')) return;
        const back = opener?.isConnected && opener !== document.body ? opener : document.getElementById('main');
        back?.focus({ preventScroll: true });
      });
    };
  }, []);

  // ───── 바꾸기 ─────
  const commit = useCallback((change: (current: Look) => Look, message = '', tag?: string) => {
    setHistory((current) => {
      const next = change(current.now);
      if (next === current.now) return current;
      const joined = tag !== undefined && tag === current.tag;
      return { past: joined ? current.past : [...current.past, current.now].slice(-HISTORY), now: next, future: [], tag };
    });
    setSay(message);
  }, []);
  const replaceItem = (item: DecorItem, message = '', tag?: string) =>
    commit(
      (current) => {
        const was = current.items.find((other) => other.id === item.id);
        const same = !was || (Object.keys({ ...was, ...item }) as (keyof DecorItem)[]).every((key) => was[key] === item[key]);
        return same ? current : { ...current, items: current.items.map((other) => (other.id === item.id ? item : other)) };
      },
      message,
      tag,
    );
  const undo = () => {
    setHistory(({ past, now, future }): History => (past.length === 0 ? { past, now, future } : { past: past.slice(0, -1), now: past.at(-1) as Look, future: [now, ...future] }));
    setSay('한 단계 되돌렸어요.');
  };
  const redo = () => {
    setHistory(({ past, now, future }): History => (future.length === 0 ? { past, now, future } : { past: [...past, now], now: future[0] as Look, future: future.slice(1) }));
    setSay('다시 했어요.');
  };

  const add = (item: Omit<DecorItem, 'x' | 'y' | 'p' | 'id'>, name: string) => {
    if (look.items.length >= LIMITS.maxDecorItems) {
      toast.error('이 다이어리에는 더 붙일 수 없어요. 안 쓰는 스티커를 떼고 다시 붙여 주세요.');
      return;
    }
    const placed = placeNew({ ...item, id: newId('dc'), p: target }, look, ctx);
    commit((current) => ({ ...current, items: [...current.items, placed] }), `${size.single ? '' : side === 0 ? '왼쪽 장에 ' : '오른쪽 장에 '}${name} 붙였어요. 끌어서 옮겨 보세요.`);
    setSelectedId(placed.id);
    setPlain(false);
  };
  const remove = (item: DecorItem) => {
    if (item.k === 'memo') {
      setSay('메모지는 그날 기록이라 뗄 수 없어요.');
      return;
    }
    commit((current) => ({ ...current, items: current.items.filter((other) => other.id !== item.id) }), item.k === 'photo' ? '사진을 뗐어요. 앨범에는 그대로 있어요.' : '뗐어요.');
    setSelectedId(null);
    headingRef.current?.focus({ preventScroll: true });
  };
  const drop = (item: DecorItem) => {
    const { item: put, moved } = settle(item, look, ctx);
    replaceItem(put, moved ? '글이 가려지지 않게 살짝 옮겼어요.' : '');
    if (!size.single) setSide(put.p > page ? 1 : 0);
  };
  const resize = (factor: number, turn: number) => selected && drop(resizeItem(selected, factor, selected.r + turn));
  const toFront = () => selected && commit((current) => ({ ...current, items: [...current.items.filter((item) => item.id !== selected.id), current.items.find((item) => item.id === selected.id) ?? selected] }), '맨 앞으로 옮겼어요.');
  const goTo = (to: number) => {
    setAt(to);
    setSelectedId(null);
    setSide(0);
  };
  const toPage = (to: number) => {
    if (!selected) return;
    drop({ ...selected, p: to });
    setAt(to);
  };

  // ───── 끌기 ─────
  const begin = (event: PointerEvent<HTMLElement>, item: DecorItem, mode: Drag['mode']) => {
    if (event.button !== 0 || drag.current) return;
    const box = (event.currentTarget.closest('[data-box]') as HTMLElement).getBoundingClientRect();
    const cx0 = box.left + box.width / 2;
    const cy0 = box.top + box.height / 2;
    drag.current = { mode, pointer: event.pointerId, x: event.clientX, y: event.clientY, from: item, moved: false, cx: cx0, cy: cy0, dist: Math.max(12, Math.hypot(event.clientX - cx0, event.clientY - cy0)), angle: Math.atan2(event.clientY - cy0, event.clientX - cx0) };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedId(item.id);
    if (!size.single) setSide(item.p > page ? 1 : 0);
  };
  const editing: BookEditing = {
    selected: selectedId,
    onDown: (event, item) => begin(event, item, 'move'),
    onTurnDown: (event, item) => begin(event, item, 'turn'),
    onMove: (event) => {
      const now = drag.current;
      if (!now || now.pointer !== event.pointerId) return;
      const dx = event.clientX - now.x;
      const dy = event.clientY - now.y;
      if (!now.moved && Math.hypot(dx, dy) < 4) return;
      now.moved = true;
      if (now.mode === 'move') {
        // 끄는 동안은 원래 장에 붙여 둔 채 위치만 바꿔요(장을 옮기면 버튼이 새로 그려져 끌기가 끊겨요). 놓을 때 장을 정해요
        setDraft({ ...now.from, x: now.from.x + dx / size.k, y: now.from.y + dy / size.k });
        return;
      }
      const dist = Math.hypot(event.clientX - now.cx, event.clientY - now.cy);
      const angle = Math.atan2(event.clientY - now.cy, event.clientX - now.cx);
      setDraft(resizeItem(now.from, dist / now.dist, now.from.r + ((angle - now.angle) * 180) / Math.PI));
    },
    onUp: (event) => {
      const now = drag.current;
      if (!now || now.pointer !== event.pointerId) return;
      drag.current = null;
      if (now.moved && draft) drop(now.mode === 'move' ? moveItem(draft, spreadX(draft, page), draft.y, page, size.single) : draft);
      else setSay('');
      setDraft(null);
    },
    // 전화가 오는 등 시스템이 끊은 끌기는 없던 일로 해요
    onCancel: (event) => {
      if (drag.current?.pointer !== event.pointerId) return;
      drag.current = null;
      setDraft(null);
    },
    onKey: (event: KeyboardEvent<HTMLElement>, item) => {
      const far = event.shiftKey ? 24 : 6;
      const arrows: Record<string, readonly [number, number]> = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] };
      const move = arrows[event.key];
      if (move) {
        event.preventDefault();
        setSelectedId(item.id);
        const to = stepItem(item, move[0], move[1], look, ctx, page, size.single);
        if (!to) return;
        replaceItem(to, '', `key:${item.id}`);
        if (!size.single) setSide(to.p > page ? 1 : 0);
        if (to.p !== item.p) refocus.current = item.id;
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        remove(item);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setSelectedId(selectedId === item.id ? null : item.id);
        if (!size.single) setSide(item.p > page ? 1 : 0);
      }
    },
    onRemove: remove,
    onClear: (pressed) => {
      setSelectedId(null);
      if (!size.single) setSide(pressed > page ? 1 : 0);
    },
  };
  // 되돌리기 단축키. 방금 누른 버튼이 꺼지면 포커스가 창 밖(body)으로 가서, 창이 아니라 문서에서 들어요
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // 폰에서는 고른 조각의 도구가 안내 글과 장 고르기 자리를 써요
  const toolsOnly = !!selected && !plain && size.single;
  const hint = say || (selected ? '' : '눌러서 고르고, 끌어서 옮겨요');

  return (
    <dialog
      ref={dialogRef}
      className={styles.editor}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (selectedId) setSelectedId(null);
        else onClose();
      }}
    >
      <header className={styles.edTop}>
        <IconButton icon={X} label="저장하고 닫기" onClick={onClose} />
        <h2 className={styles.edTitle} id={titleId} ref={headingRef} tabIndex={-1}>
          다이어리 꾸미기
          <span className="sr-only">: {trip.name}</span>
        </h2>
        <IconButton icon={Undo2} label="되돌리기" onClick={undo} disabled={history.past.length === 0} />
        <IconButton icon={Redo2} label="다시 하기" onClick={redo} disabled={history.future.length === 0} />
        <button
          type="button"
          className={styles.edHide}
          aria-pressed={plain}
          onClick={() => {
            setPlain(!plain);
            setSelectedId(null);
          }}
        >
          <Icon icon={plain ? EyeOff : Eye} size={18} />
          <span>꾸밈 숨기기</span>
        </button>
        <Button variant="primary" onClick={onClose}>
          다 했어요
        </Button>
      </header>

      <div className={styles.edMain}>
        <div className={styles.edStage} ref={stageRef}>
          <Book trip={trip} photos={photos} look={shown} page={page} size={size} scale={scale} plain={plain} editing={editing} />
        </div>
        <div className={styles.edBar}>
          {selected && !plain ? (
            <div className={styles.edTools} role="toolbar" aria-label="고른 조각">
              <IconButton icon={Minus} label="작게" onClick={() => resize(0.88, 0)} />
              <IconButton icon={Plus} label="크게" onClick={() => resize(1.14, 0)} />
              <IconButton icon={RotateCcw} label="왼쪽으로 돌리기" onClick={() => resize(1, -6)} />
              <IconButton icon={RotateCw} label="오른쪽으로 돌리기" onClick={() => resize(1, 6)} />
              {selected.k === 'memo' ? null : <IconButton icon={ArrowUpToLine} label="맨 앞으로" onClick={toFront} />}
              {size.single && total > 1 ? (
                <Button size="sm" className={styles.edMove} onClick={() => toPage((page + 1) % total)}>
                  {((page + 1) % total) + 1}장으로
                </Button>
              ) : null}
              {selected.k === 'memo' ? null : <IconButton icon={Trash2} label="떼기" onClick={() => remove(selected)} />}
            </div>
          ) : null}
          <p className={cx(styles.edHint, toolsOnly && 'sr-only')} role="status">
            {hint}
          </p>
          {total > step && !toolsOnly ? (
            <div className={styles.edPages} role="group" aria-label="장 고르기">
              {Array.from({ length: total / step }, (_, index) => {
                const first = index * step;
                return (
                  <button key={first} type="button" className={styles.edPage} aria-pressed={first === page} aria-label={size.single ? `${first + 1}장 보기` : `${first + 1}–${first + 2}장 보기`} onClick={() => goTo(first)}>
                    {size.single ? `${first + 1}장` : `${first + 1}–${first + 2}장`}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      <Tray tab={tab} onTab={setTab}>
        {tab === 'mood' ? (
          <MoodPanel
            mood={look.mood}
            onMood={(mood) => commit((current) => applyMood(current, moodOf(mood).id, trip, ctx), `${moodOf(mood).name} 분위기로 바꿨어요. 사진과 글은 그대로예요.`)}
            onShuffle={() => commit((current) => shuffleStickers(current, trip, ctx, Math.random), '스티커를 새로 꾸몄어요. 마음에 안 들면 되돌리기를 눌러 주세요.')}
          />
        ) : null}
        {tab === 'sticker' ? <StickerPanel onPick={(id) => add({ k: 'sticker', ref: id, w: stickerWidth(id), h: Math.round(stickerWidth(id) * stickerRatio(id)), r: 0 }, `${STICKERS[id]?.name} 스티커를`)} /> : null}
        {tab === 'tape' ? (
          <Panel title="마스킹테이프">
            <div className={styles.swatches}>
              {TAPES.map((id, index) => (
                <button key={id} type="button" className={styles.tapePick} aria-label={`테이프 ${index + 1} 붙이기`} onClick={() => add({ k: 'tape', ref: id, w: 88, h: 24, r: index % 2 === 0 ? -4 : 5 }, '테이프를')}>
                  <span className={styles.tape_} data-tape={id} />
                </button>
              ))}
            </div>
          </Panel>
        ) : null}
        {tab === 'photo' ? (
          <PhotoPanel
            trip={trip}
            photos={photos}
            used={new Set(look.items.filter((item) => item.k === 'photo').map((item) => item.ref))}
            swapping={selected?.k === 'photo'}
            onPick={(photo) => {
              if (selected?.k === 'photo') {
                replaceItem({ ...(look.items.find((item) => item.id === selected.id) ?? selected), ref: photo.id }, '사진을 바꿨어요.');
                return;
              }
              const empty = look.items.find((item) => isEmptyPhoto(item) && item.p >= page && item.p < page + step);
              if (empty) {
                replaceItem({ ...empty, ref: photo.id }, '빈 자리에 사진을 넣었어요.');
                setSelectedId(empty.id);
                return;
              }
              const tall = photo.width > 0 ? photo.height / photo.width : 0.75;
              add({ k: 'photo', ref: photo.id, w: tall > 1 ? 130 : 170, h: tall > 1 ? 176 : 156, r: moodOf(look.mood).straight ? 0 : -3 }, '사진을');
            }}
          />
        ) : null}
        {tab === 'memo' ? (
          <Panel title="메모지 색" note={selected?.k === 'memo' ? '고른 메모지의 색을 바꿔요.' : '메모지를 먼저 고르면 한 장만, 고르지 않으면 모두 바뀌어요.'}>
            <div className={styles.swatches}>
              {MEMOS.map((id, index) => (
                <button
                  key={id}
                  type="button"
                  className={styles.memoPick}
                  aria-label={`메모지 색 ${index + 1}`}
                  aria-pressed={selected?.k === 'memo' ? selected.v === id : undefined}
                  onClick={() => commit((current) => ({ ...current, items: current.items.map((item) => (item.k === 'memo' && (selected?.k !== 'memo' || item.id === selected.id) ? { ...item, v: id } : item)) }), '메모지 색을 바꿨어요.')}
                >
                  <span className={styles.memo_} data-memo={id} />
                </button>
              ))}
            </div>
          </Panel>
        ) : null}
        {tab === 'paper' ? (
          <>
            <Panel title="속지">
              <div className={styles.picks}>
                {PAPERS.map((paper) => (
                  <Pick key={paper.id} name={paper.name} on={look.paper === paper.id} onClick={() => commit((current) => (current.paper === paper.id ? current : { ...current, paper: paper.id }), `속지를 ${paper.name}으로 바꿨어요.`)}>
                    <span className={cx(styles.pickPaper, styles.paper_)} data-paper={paper.id} />
                  </Pick>
                ))}
              </div>
            </Panel>
            <Panel title="표지">
              <div className={styles.picks}>
                {COVERS.filter((cover) => cover.enabled).map((cover) => (
                  <Pick key={cover.id} name={cover.name} on={look.cover === cover.id} onClick={() => commit((current) => (current.cover === cover.id ? current : { ...current, cover: cover.id }), '표지를 바꿨어요.')}>
                    <span className={cx(styles.pickCover, styles.cover_)} data-cover={cover.id} />
                  </Pick>
                ))}
              </div>
            </Panel>
          </>
        ) : null}
        {tab === 'type' ? (
          <Panel title="메모지 글씨">
            <div className={styles.picks}>
              <Pick name="깔끔한 글씨" on={look.font !== 'hand'} onClick={() => commit((current) => (current.font === 'clean' ? current : { ...current, font: 'clean' }), '깔끔한 글씨로 바꿨어요.')}>
                <span className={styles.pickType}>오늘도 좋았다</span>
              </Pick>
              <Pick name="손글씨" on={look.font === 'hand'} onClick={() => commit((current) => (current.font === 'hand' ? current : { ...current, font: 'hand' }), '손글씨로 바꿨어요.')}>
                <span className={cx(styles.pickType, styles.pickHand)}>오늘도 좋았다</span>
              </Pick>
            </div>
            <div className={styles.edPages} role="group" aria-label="글씨 크기">
              {SIZES.map((option) => (
                <button key={option.value} type="button" className={styles.edPage} aria-pressed={look.size === option.value} onClick={() => commit((current) => (current.size === option.value ? current : { ...current, size: option.value }), `글씨를 ${option.name} 바꿨어요.`)}>
                  {option.name}
                </button>
              ))}
            </div>
          </Panel>
        ) : null}
      </Tray>
      <ToastOutlet />
    </dialog>
  );
}

// ───────────── 재료 서랍 ─────────────

function Tray({ tab, onTab, children }: { tab: TabId; onTab: (tab: TabId) => void; children: ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((item) => item.id === tab);
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length] as (typeof TABS)[number];
    onTab(next.id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
  };
  return (
    <section className={styles.tray} aria-label="꾸미기 재료">
      <div className={styles.trayTabs} role="tablist" aria-label="재료 고르기" ref={listRef} onKeyDown={onKey}>
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" data-tab={item.id} aria-selected={item.id === tab} aria-controls={panelId} tabIndex={item.id === tab ? 0 : -1} className={styles.trayTab} onClick={() => onTab(item.id)}>
            <Icon icon={item.icon} size={18} />
            {item.name}
          </button>
        ))}
      </div>
      <div className={styles.trayBody} role="tabpanel" id={panelId} aria-label={TABS.find((item) => item.id === tab)?.name} key={tab}>
        {children}
      </div>
    </section>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className={styles.panel}>
      <h3 className={styles.panelTitle}>{title}</h3>
      {note ? <p className={styles.panelNote}>{note}</p> : null}
      {children}
    </div>
  );
}

function Pick({ name, on, onClick, children }: { name: string; on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={styles.pick} aria-pressed={on} onClick={onClick}>
      {children}
      <span>{name}</span>
    </button>
  );
}

function MoodPanel({ mood, onMood, onShuffle }: { mood: string; onMood: (id: string) => void; onShuffle: () => void }) {
  return (
    <Panel title="분위기 한 번에 바꾸기">
      <div className={styles.moods}>
        {ENABLED_MOODS.map((item) => (
          <button key={item.id} type="button" className={styles.mood} aria-pressed={mood === item.id} onClick={() => onMood(item.id)}>
            <span className={cx(styles.moodPic, styles.cover_)} data-cover={item.id} aria-hidden="true">
              {item.memos.slice(0, 2).map((id) => (
                <span key={id} className={cx(styles.moodMemo, styles.memo_)} data-memo={id} />
              ))}
            </span>
            <span className={styles.moodText}>
              <strong>{item.name}</strong>
              <span>{item.sub}</span>
            </span>
          </button>
        ))}
      </div>
      <p className={cx(styles.panelNote, styles.wideOnly)}>사진과 글, 붙인 스티커는 그대로 두고 표지, 속지, 테이프만 바꿔요.</p>
      <Button icon={Sparkles} className={styles.shuffle} onClick={onShuffle}>
        알아서 꾸미기
      </Button>
    </Panel>
  );
}

function StickerPanel({ onPick }: { onPick: (id: string) => void }) {
  const [groupId, setGroupId] = useState(STICKER_GROUPS[0]?.id);
  const group = STICKER_GROUPS.find((item) => item.id === groupId) ?? STICKER_GROUPS[0];
  return (
    <div className={styles.panel}>
      <div className={styles.groups} role="group" aria-label="스티커 묶음">
        {STICKER_GROUPS.map((item) => (
          <button key={item.id} type="button" className={styles.group} aria-pressed={item.id === group?.id} onClick={() => setGroupId(item.id)}>
            {item.name}
          </button>
        ))}
      </div>
      <div className={cx(styles.stickers, group?.items.every(isWord) && styles.words)}>
        {group?.items.map((id) => (
          <button key={id} type="button" className={styles.stickerPick} aria-label={`${STICKERS[id]?.name} 붙이기`} onClick={() => onPick(id)}>
            <img src={stickerSrc(id)} alt="" loading="lazy" decoding="async" draggable={false} />
          </button>
        ))}
      </div>
    </div>
  );
}

function PhotoPanel({ trip, photos, used, swapping, onPick }: { trip: Trip; photos: readonly PhotoMeta[]; used: ReadonlySet<string>; swapping: boolean; onPick: (photo: PhotoMeta) => void }) {
  const list = photosOfTrip(trip.id, photos);
  if (list.length === 0) {
    return (
      <Panel title="사진" note="이 여행에는 아직 사진이 없어요. 사진을 넣으면 날짜마다 메모지에 보여요.">
        <LinkButton to={`/diary?trip=${encodeURIComponent(trip.id)}&import=1`} icon={ImageIcon}>
          사진 넣기
        </LinkButton>
      </Panel>
    );
  }
  return (
    <Panel title="사진" note={swapping ? '누른 사진으로 바꿔요.' : '그날 사진은 메모지에 보여요. 누르면 따로 떼어 크게 붙어요.'}>
      <div className={styles.photoGrid}>
        {list.map((photo, index) => (
          <button key={photo.id} type="button" className={styles.photoPick} onClick={() => onPick(photo)}>
            <span className="sr-only">{`사진 ${index + 1} ${photo.note ?? ''} `}</span>
            <Cover src={`photo:${photo.id}`} seed={photo.id} alt="" className={styles.photoThumb} sizes="96px" />
            {used.has(photo.id) ? <span className={styles.photoUsed}>붙어 있어요</span> : null}
          </button>
        ))}
      </div>
    </Panel>
  );
}
