import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, EyeOff, GripVertical, PencilLine, Plus, RotateCcw, TriangleAlert } from 'lucide-react';
import { HOME_SIZES, type HomeBreakpoint, type HomeSize, type HomeWidgetId } from '@/domain/homeLayout';
import { Button, IconButton, LinkButton, Note, cx } from '@/ui';
import { useFlag } from '@/parts';
import styles from './home.module.css';

const SIZE_TITLE: Record<HomeSize, string> = { S: '작게', M: '보통', L: '크게' };
/** 터치는 길게 눌러야 끌기 시작해요(그 전에 손가락이 움직이면 스크롤로 봐요) */
const LONG_PRESS_MS = 450;
const TOUCH_SLOP = 10;
const MOUSE_SLOP = 4;

// ───────────── 위 막대: "홈 편집" / 편집 도구 ─────────────

interface EditBarProps {
  editing: boolean;
  disabled: boolean;
  overflow: boolean;
  saving: boolean;
  error: boolean;
  hidden: { id: HomeWidgetId; name: string }[];
  breakpoint: HomeBreakpoint;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onStart: () => void;
  onShow: (id: HomeWidgetId) => void;
  onReset: () => void;
  onCancel: () => void;
  onSave: () => void;
  /** 내 여행(샘플 제외)이 하나도 없으면 "내 여행 만들기"를 글자 버튼으로 보여 줘요 */
  showCreate?: boolean;
}

export function EditBar({ editing, disabled, overflow, saving, error, hidden, breakpoint, titleRef, onStart, onShow, onReset, onCancel, onSave, showCreate = false }: EditBarProps) {
  // 분홍은 화면에 하나(shell.onePink): 다음 여행 카드·머리 막대에 분홍이 있어서 여기는 흰 버튼이에요
  const onePink = useFlag('shell.onePink');
  if (!editing) {
    return (
      <div className={cx(styles.editBar, showCreate && styles.editBarCreate)}>
        {showCreate ? (
          <LinkButton to="/trips/new" variant={onePink ? 'ghost' : 'primary'} size="sm" icon={Plus} className={styles.createTrip}>
            내 여행 만들기
          </LinkButton>
        ) : null}
        <Button size="sm" variant="quiet" icon={PencilLine} className={styles.editStart} onClick={onStart} disabled={disabled} data-home-edit-start="">
          홈 편집
        </Button>
      </div>
    );
  }
  return (
    <div className={cx(styles.editBar, styles.editBarOpen)} role="region" aria-labelledby="home-edit-title">
      <div className={styles.editIntro}>
        <h2 className={styles.editTitle} id="home-edit-title" ref={titleRef} tabIndex={-1}>
          홈 편집
        </h2>
        <p className={styles.editHint}>{breakpoint === 'mobile' ? '버튼으로 옮기거나 카드를 길게 눌러 끌어요. 이 기기의 좁은 화면 배치예요.' : '버튼으로 옮기거나 카드를 끌어 놓아요. 넓은 화면 배치예요.'}</p>
        {overflow ? (
          <p className={styles.editOverflow}>
            <TriangleAlert size={14} aria-hidden="true" />
            한 화면을 넘어요
          </p>
        ) : null}
      </div>
      {hidden.length > 0 ? (
        <div className={styles.editHidden} role="group" aria-label="숨긴 카드">
          <span className={styles.editHiddenLabel}>숨긴 카드</span>
          {hidden.map((card) => (
            <Button key={card.id} size="sm" icon={Eye} onClick={() => onShow(card.id)} aria-label={`${card.name} 카드 보이기`} data-edit-focus={`${card.id}:show`}>
              {card.name}
            </Button>
          ))}
        </div>
      ) : null}
      <div className={styles.editActions}>
        <Button size="sm" variant="quiet" icon={RotateCcw} onClick={onReset}>
          기본 배치로 되돌리기
        </Button>
        <Button size="sm" onClick={onCancel}>
          취소
        </Button>
        <Button size="sm" variant="primary" onClick={onSave} disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </Button>
      </div>
      {error ? (
        <Note tone="error" className={styles.editError}>
          배치를 저장하지 못했어요. 지금까지의 홈 배치는 그대로예요. 다시 저장해 보세요.
        </Note>
      ) : null}
    </div>
  );
}

// ───────────── 카드마다 붙는 편집 단추 ─────────────

interface CardControlsProps {
  id: HomeWidgetId;
  name: string;
  index: number;
  total: number;
  size: HomeSize;
  breakpoint: HomeBreakpoint;
  onMove: (delta: -1 | 1) => void;
  onSize: (size: HomeSize) => void;
  onHide: () => void;
}

export function CardControls({ id, name, index, total, size, breakpoint, onMove, onSize, onHide }: CardControlsProps) {
  const vertical = breakpoint === 'mobile';
  const first = index === 0;
  const last = index === total - 1;
  return (
    <div className={styles.editOverlay} role="group" aria-label={`${name} 카드 편집`} data-drag-id={id} onContextMenu={(event) => event.preventDefault()}>
      <div className={styles.editPlate}>
        <p className={styles.editName}>
          <GripVertical size={16} aria-hidden="true" />
          <span>{name}</span>
          <span className={styles.editPos} aria-hidden="true">
            {index + 1} / {total}
          </span>
        </p>
        <div className={styles.editRow}>
          <IconButton icon={vertical ? ArrowUp : ArrowLeft} label={`${name} 카드 앞으로`} size="sm" aria-disabled={first} data-edit-focus={`${id}:earlier`} onClick={() => !first && onMove(-1)} />
          <IconButton icon={vertical ? ArrowDown : ArrowRight} label={`${name} 카드 뒤로`} size="sm" aria-disabled={last} data-edit-focus={`${id}:later`} onClick={() => !last && onMove(1)} />
          <Button size="sm" variant="ghost" icon={EyeOff} onClick={onHide} aria-label={`${name} 카드 숨기기`} className={styles.editHide}>
            숨기기
          </Button>
        </div>
        {breakpoint === 'desktop' ? (
          <div className={styles.editSizes} role="group" aria-label={`${name} 카드 크기`}>
            {HOME_SIZES.map((option) => (
              <button
                key={option}
                type="button"
                className={styles.editSize}
                aria-pressed={size === option}
                aria-label={`${name} 카드 크기 ${option}`}
                title={SIZE_TITLE[option]}
                data-edit-focus={`${id}:size-${option}`}
                onClick={() => onSize(option)}
              >
                {option}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ───────────── 끌어 놓기 (포인터 이벤트, 라이브러리 없음) ─────────────

export interface DragView {
  id: HomeWidgetId;
  dx: number;
  dy: number;
  target: HomeWidgetId | null;
  side: 'before' | 'after';
}

interface Session {
  id: HomeWidgetId;
  pointerId: number;
  x: number;
  y: number;
  touch: boolean;
  started: boolean;
  element: HTMLElement;
  rects: { id: HomeWidgetId; rect: DOMRect }[];
  timer?: ReturnType<typeof setTimeout>;
  target: HomeWidgetId | null;
  side: 'before' | 'after';
}

/**
 * 편집 중 카드 끌기. 마우스·펜은 조금 움직이면 바로, 터치는 길게 눌러야(450ms) 시작해요 →
 * 그냥 밀면 화면이 스크롤되고, 길게 누른 뒤부터만 touchmove를 막아요(스크롤을 빼앗지 않아요).
 * 놓을 자리는 손가락·포인터 아래 카드의 앞(왼쪽·위)·뒤(오른쪽·아래)예요. Esc를 누르면 취소해요.
 */
export function useCardDrag({ gridRef, enabled, axis, onDrop, onAnnounce }: { gridRef: RefObject<HTMLElement | null>; enabled: boolean; axis: 'x' | 'y'; onDrop: (id: HomeWidgetId, target: HomeWidgetId, side: 'before' | 'after') => void; onAnnounce: (message: string) => void }) {
  const [view, setView] = useState<DragView | null>(null);
  const session = useRef<Session | null>(null);
  const handlers = useRef({ onDrop, onAnnounce, axis });
  handlers.current = { onDrop, onAnnounce, axis };

  useEffect(() => {
    if (!enabled) return;
    const grid = gridRef.current;
    if (!grid) return;

    const measure = (current: Session) => {
      current.rects = [...grid.querySelectorAll<HTMLElement>('[data-slot-id]')].map((slot) => ({ id: slot.dataset.slotId as HomeWidgetId, rect: slot.getBoundingClientRect() }));
    };
    const start = (current: Session) => {
      current.started = true;
      measure(current);
      try {
        current.element.setPointerCapture(current.pointerId);
      } catch {
        /* 이미 놓았으면 끌기를 시작하지 않아요 */
      }
      setView({ id: current.id, dx: 0, dy: 0, target: null, side: 'before' });
      handlers.current.onAnnounce('끌고 있어요. 놓을 자리에서 손을 떼요. Esc를 누르면 취소해요.');
    };
    const hit = (current: Session, x: number, y: number) => {
      const found = current.rects.find(({ id, rect }) => id !== current.id && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
      if (!found) return { target: null, side: current.side };
      const { rect } = found;
      const side: 'before' | 'after' = handlers.current.axis === 'y' ? (y < rect.top + rect.height / 2 ? 'before' : 'after') : x < rect.left + rect.width / 2 ? 'before' : 'after';
      return { target: found.id, side };
    };
    const end = (drop: boolean) => {
      const current = session.current;
      session.current = null;
      if (!current) return;
      clearTimeout(current.timer);
      if (!current.started) return;
      setView(null);
      if (drop && current.target) handlers.current.onDrop(current.id, current.target, current.side);
      else handlers.current.onAnnounce('끌기를 취소했어요.');
    };

    const onDown = (event: PointerEvent) => {
      const element = (event.target as Element).closest<HTMLElement>('[data-drag-id]');
      if (!element || !event.isPrimary || event.button !== 0) return;
      if ((event.target as Element).closest('button, a, input, select')) return;
      const current: Session = { id: element.dataset.dragId as HomeWidgetId, pointerId: event.pointerId, x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch', started: false, element, rects: [], target: null, side: 'before' };
      session.current = current;
      if (current.touch) current.timer = setTimeout(() => session.current === current && start(current), LONG_PRESS_MS);
    };
    const onMove = (event: PointerEvent) => {
      const current = session.current;
      if (!current || current.pointerId !== event.pointerId) return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (!current.started) {
        if (current.touch) {
          // 길게 누르기 전에 움직이면 스크롤이에요
          if (Math.hypot(dx, dy) > TOUCH_SLOP) end(false);
          return;
        }
        if (Math.hypot(dx, dy) < MOUSE_SLOP) return;
        start(current);
      }
      const { target, side } = hit(current, event.clientX, event.clientY);
      current.target = target;
      current.side = side;
      setView({ id: current.id, dx, dy, target, side });
    };
    const onUp = (event: PointerEvent) => {
      if (session.current?.pointerId === event.pointerId) end(true);
    };
    const onCancel = (event: PointerEvent) => {
      if (session.current?.pointerId === event.pointerId) end(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && session.current?.started) {
        event.preventDefault();
        end(false);
      }
    };
    // 길게 누른 뒤에는 화면 스크롤 대신 카드를 움직여요 (passive: false여야 막을 수 있어요)
    const onTouchMove = (event: TouchEvent) => {
      if (session.current?.started) event.preventDefault();
    };

    grid.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    grid.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      grid.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      grid.removeEventListener('touchmove', onTouchMove);
      if (session.current) clearTimeout(session.current.timer);
      session.current = null;
      setView(null);
    };
  }, [enabled, gridRef]);

  return view;
}

/** 끌고 있는 카드는 포인터를 따라 움직여요 */
export function dragStyle(view: DragView | null, id: HomeWidgetId): CSSProperties | undefined {
  if (!view || view.id !== id) return undefined;
  return { transform: `translate(${view.dx}px, ${view.dy}px)` };
}
