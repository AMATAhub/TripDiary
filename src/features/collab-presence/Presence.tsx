/**
 * 같이 편집 — 편집 중 표시 (docs/design/collab.md 7장).
 *
 * - PresenceScope: 여행 하나를 감싸요. 같이 쓰는 여행(useTripAccess(tripId).shared)일 때만 실시간 표시(useTripPresence)를 열어요.
 *   같이 쓰지 않으면 useTripAccess 하나만 읽고 아무것도 하지 않아요. 같은 여행 scope 안에 또 두면 바깥 것을 그대로 써요.
 * - PresenceCell(칸 모드): 감싼 입력 칸에 다른 멤버가 들어가 있으면 바깥 4px 테두리 + 이름표, 칸에 "…님이 편집 중이에요" 설명.
 *   칸에 들어가고 나갈 때 내 편집 경로를 보내요.
 * - usePresenceRow(줄 모드): 목록 한 줄. 그 항목이나 아래 칸(칸으로 그려져 있지 않은)을 고치는 사람을 줄 안쪽 테두리로 보여요.
 * - usePresenceHold: 대화상자가 열린 동안 그 항목을 편집 중으로 둬요(경비 한 건).
 * 누가 어디로 옮겼는지는 실시간으로 읽지 않아요(7-6). 표시가 붙은 칸·줄에 들어갈 때 설명이 한 번 읽혀요.
 */
import {
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  type RefObject,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { type PresenceView, useTripAccess, useTripPresence } from '@/data/hooks';
import { cx } from '@/ui';
import { attachSender, blurField, focusField, holdBase, releaseField } from './focus';
import { colorVar, describeText, editorsKey, editorsOfCell, editorsOfRow, sameFieldText, tagText } from './model';
import styles from './presence.module.css';

/** 사라질 때 흐려지는 시간 (--dur-page와 같아요) */
export const LEAVE_MS = 120;

const CONTROLS = "input:not([type='hidden']), textarea, select";

// ───────────── scope ─────────────

interface ScopeStore {
  tripId: string;
  others: readonly PresenceView[];
  /** 지금 칸으로 그려진 경로 (줄 모드는 이 칸들을 빼고 그려요) */
  cells: Map<string, number>;
  shownCells: Set<string>;
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  setOthers: (others: readonly PresenceView[]) => void;
  addCell: (path: string) => () => void;
}

function createStore(tripId: string): ScopeStore {
  const store: ScopeStore = {
    tripId,
    others: [],
    cells: new Map(),
    shownCells: new Set(),
    listeners: new Set(),
    subscribe(listener) {
      store.listeners.add(listener);
      return () => store.listeners.delete(listener);
    },
    setOthers(others) {
      if (others === store.others) return;
      store.others = others;
      notify();
    },
    addCell(path) {
      store.cells.set(path, (store.cells.get(path) ?? 0) + 1);
      if (!store.shownCells.has(path)) {
        store.shownCells = new Set(store.cells.keys());
        notify();
      }
      return () => {
        const count = (store.cells.get(path) ?? 1) - 1;
        if (count > 0) {
          store.cells.set(path, count);
          return;
        }
        store.cells.delete(path);
        store.shownCells = new Set(store.cells.keys());
        notify();
      };
    },
  };
  const notify = () => {
    for (const listener of [...store.listeners]) listener();
  };
  return store;
}

const ScopeContext = createContext<ScopeStore | null>(null);

/** 여행 하나의 편집 중 표시 범위. 같이 쓰지 않는 여행에서는 아무 일도 하지 않아요. */
export function PresenceScope({ tripId, children }: { tripId: string; children: ReactNode }) {
  const parent = useContext(ScopeContext);
  const reuse = parent?.tripId === tripId;
  return reuse ? <>{children}</> : <ScopeGate tripId={tripId}>{children}</ScopeGate>;
}

function ScopeGate({ tripId, children }: { tripId: string; children: ReactNode }) {
  const { shared } = useTripAccess(tripId);
  const store = useMemo(() => createStore(tripId), [tripId]);
  // 같이 쓰게 돼도 children 자리는 그대로라 입력 칸이 다시 그려지지 않아요(쓰던 글·포커스 유지)
  return (
    <ScopeContext.Provider value={shared ? store : null}>
      {shared ? <PresenceHost store={store} /> : null}
      {children}
    </ScopeContext.Provider>
  );
}

function PresenceHost({ store }: { store: ScopeStore }) {
  const { others, setEditingField } = useTripPresence(store.tripId);
  useLayoutEffect(() => {
    store.setOthers(others);
  }, [store, others]);
  useLayoutEffect(() => () => store.setOthers([]), [store]);
  useEffect(() => attachSender(store.tripId, setEditingField), [store.tripId, setEditingField]);
  return null;
}

const noSubscribe = () => () => {};
const EMPTY: readonly PresenceView[] = [];

function useEditors(store: ScopeStore | null, mode: 'cell' | 'row', path: string | null): readonly PresenceView[] {
  const select = useCallback(
    (current: ScopeStore) => (mode === 'cell' ? editorsOfCell(current.others, path) : editorsOfRow(current.others, path, current.shownCells)),
    [mode, path],
  );
  const key = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => (store && path ? editorsKey(select(store)) : ''),
    () => '',
  );
  return useMemo(() => (store && key ? select(store) : EMPTY), [store, key, select]);
}

// ───────────── 나타남·사라짐 ─────────────

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** 표시가 사라질 때 LEAVE_MS 동안 흐려지게 잡아 둬요. 움직임 줄이기면 바로 지워요. */
function useLinger(editors: readonly PresenceView[]): { shown: readonly PresenceView[]; leaving: boolean } {
  const [held, setHeld] = useState<readonly PresenceView[]>(EMPTY);
  if (editors.length > 0 && held !== editors) setHeld(editors);
  const leaving = editors.length === 0 && held.length > 0;
  useLayoutEffect(() => {
    if (!leaving) return;
    if (prefersReducedMotion()) {
      setHeld(EMPTY);
      return;
    }
    const timer = setTimeout(() => setHeld(EMPTY), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  if (editors.length > 0) return { shown: editors, leaving: false };
  return { shown: leaving && !prefersReducedMotion() ? held : EMPTY, leaving };
}

// ───────────── 이름표 자리 ─────────────

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden' || overflow === 'clip') return node;
  }
  return null;
}

interface Placement {
  top: number;
  inside: boolean;
}

/**
 * 이름표 세로 자리: 칸 모드는 입력 칸 윗선 바깥 4px 테두리에, 줄 모드는 줄 윗선에 걸쳐요.
 * 스크롤 영역 위끝에 붙어 잘리면 테두리 안쪽(top 2px)으로 내려요.
 */
function usePlacement(ref: RefObject<HTMLElement | null>, mode: 'cell' | 'row', shown: boolean): Placement {
  const [placement, setPlacement] = useState<Placement>({ top: -9, inside: false });
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!shown || !frame) return;
    const measure = () => {
      const frameTop = frame.getBoundingClientRect().top;
      const control = mode === 'cell' ? frame.querySelector<HTMLElement>(CONTROLS) : null;
      const controlTop = control ? control.getBoundingClientRect().top - frameTop : 0;
      let top = mode === 'cell' ? Math.round(controlTop - 5 - 9) : -9;
      const clip = scrollParent(frame);
      const inside = !!clip && frameTop + top < clip.getBoundingClientRect().top;
      if (inside) top = Math.round(controlTop + 2);
      setPlacement((current) => (current.top === top && current.inside === inside ? current : { top, inside }));
    };
    measure();
    // 화면 폭이 바뀌어 라벨 줄이 바뀌거나, 목록을 스크롤해 위끝에 닿으면 다시 재요 (표시가 있는 동안만)
    const clip = scrollParent(frame);
    window.addEventListener('resize', measure);
    clip?.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.removeEventListener('resize', measure);
      clip?.removeEventListener('scroll', measure);
    };
  }, [ref, mode, shown]);
  return placement;
}

function Tag({ editors, placement, leaving }: { editors: readonly PresenceView[]; placement: Placement; leaving: boolean }) {
  return (
    <span className={cx(styles.tag, leaving && styles.leaving)} style={{ top: placement.top }} aria-hidden="true" data-presence-tag="" data-presence-inside={placement.inside ? '' : undefined}>
      {tagText(editors)}
    </span>
  );
}

function colorStyle(editors: readonly PresenceView[]): CSSProperties | undefined {
  const first = editors[0];
  return first ? ({ '--presence-color': colorVar(first.color) } as CSSProperties) : undefined;
}

// ───────────── 칸 모드 ─────────────

/** 감싼 입력 칸에 aria-describedby로 설명 id를 더해요 (React가 값을 바꿔도 다시 붙여요) */
function useDescribeControls(ref: RefObject<HTMLElement | null>, descId: string | null): void {
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!descId || !frame) return;
    const controls = [...frame.querySelectorAll<HTMLElement>(CONTROLS)];
    const add = () => {
      for (const control of controls) {
        const ids = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        if (!ids.includes(descId)) control.setAttribute('aria-describedby', [...ids, descId].join(' '));
      }
    };
    add();
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(add);
    for (const control of controls) observer?.observe(control, { attributes: true, attributeFilter: ['aria-describedby'] });
    return () => {
      observer?.disconnect();
      for (const control of controls) {
        const ids = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && id !== descId);
        if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
        else control.removeAttribute('aria-describedby');
      }
    };
  }, [ref, descId]);
}

/** 내가 이 칸(경로)에 들어가고 나가는 것을 알려요. 칸이 사라지면 바로 풀어요. */
function useReportFocus(store: ScopeStore | null, path: string | null) {
  const tripId = store?.tripId ?? null;
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!tripId || !path) return;
    return () => releaseField(tripId, path);
  }, [tripId, path]);
  const onFocus = useCallback(() => {
    if (!tripId || !path) return;
    setFocused(true);
    focusField(tripId, path);
  }, [tripId, path]);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      if (!tripId || !path) return;
      // 같은 감싸개 안에서 옮기면 나간 것이 아니에요
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      setFocused(false);
      blurField(tripId, path);
    },
    [tripId, path],
  );
  return { focused: focused && !!tripId && !!path, onFocus, onBlur };
}

interface PresenceCellProps {
  /** fieldPath()로 만든 경로. 아직 없는 항목(새 경비 등)이면 null → 보내지도 그리지도 않아요 */
  path: string | null;
  children: ReactNode;
  className?: string;
}

/** 칸 모드 감싸개: 입력 칸 하나(TextField·TextAreaField·textarea 등)를 감싸요. 배치는 바꾸지 않아요. */
export function PresenceCell({ path, children, className }: PresenceCellProps) {
  const store = useContext(ScopeContext);
  const live = !!store && !!path;
  const ref = useRef<HTMLDivElement>(null);
  const editors = useEditors(store, 'cell', path);
  const { shown, leaving } = useLinger(editors);
  const active = shown.length > 0;
  const placement = usePlacement(ref, 'cell', active);
  const baseId = useId();
  const descId = editors.length > 0 ? `${baseId}-presence` : null;
  useDescribeControls(ref, descId);
  const { focused, onFocus, onBlur } = useReportFocus(store, path);

  useLayoutEffect(() => {
    if (!store || !path) return;
    return store.addCell(path);
  }, [store, path]);

  return (
    <div
      ref={ref}
      className={cx(styles.cell, className)}
      data-presence={live ? 'cell' : undefined}
      data-presence-path={live ? path : undefined}
      data-presence-active={active ? '' : undefined}
      data-presence-leaving={active && leaving ? '' : undefined}
      style={colorStyle(shown)}
      onFocus={live ? onFocus : undefined}
      onBlur={live ? onBlur : undefined}
    >
      {children}
      {active ? <Tag editors={shown} placement={placement} leaving={leaving} /> : null}
      {descId ? (
        <span id={descId} className="sr-only">
          {describeText(editors)}
        </span>
      ) : null}
      {focused && editors.length > 0 ? (
        <p className={styles.same} aria-hidden="true" data-presence-same="">
          <span className={styles.dot} />
          {sameFieldText(editors)}
        </p>
      ) : null}
    </div>
  );
}

// ───────────── 줄 모드 ─────────────

export interface PresenceRow<T extends HTMLElement> {
  ref: RefObject<T | null>;
  /** 줄 요소에 더할 클래스 */
  className: string | undefined;
  /** 줄 요소의 style에 더할 값 (멤버 색) */
  style: CSSProperties | undefined;
  /** 줄 요소에 펼칠 속성 (data-*, aria-describedby, 포커스 알림) */
  props: {
    'data-presence'?: 'row';
    'data-presence-path'?: string;
    'data-presence-active'?: '';
    'data-presence-leaving'?: '';
    'aria-describedby'?: string;
    onFocus?: () => void;
    onBlur?: (event: FocusEvent<HTMLElement>) => void;
  };
  /** 줄 요소 안에 그릴 이름표 (aria-hidden) */
  overlay: ReactNode;
  /**
   * aria-describedby가 가리키는 숨긴 설명. 줄 요소 안이나 바로 옆에 그려요.
   * 줄이 버튼이면 버튼 밖에 둬요 (버튼 이름에 섞이지 않게).
   */
  description: ReactNode;
}

/**
 * 줄 모드: 목록 한 줄(일정·장소·경비·준비물·방문 기록).
 * report를 켜면 줄 안에 포커스가 있는 동안 이 경로를 편집 중으로 보내요(준비물 체크 칸).
 */
export function usePresenceRow<T extends HTMLElement>(path: string | null, options: { report?: boolean } = {}): PresenceRow<T> {
  const store = useContext(ScopeContext);
  const live = !!store && !!path;
  const ref = useRef<T>(null);
  const editors = useEditors(store, 'row', path);
  const { shown, leaving } = useLinger(editors);
  const active = shown.length > 0;
  const placement = usePlacement(ref, 'row', active);
  const baseId = useId();
  const descId = editors.length > 0 ? `${baseId}-presence` : null;
  const report = useReportFocus(options.report ? store : null, path);
  if (!live) return { ref, className: undefined, style: undefined, props: {}, overlay: null, description: null };
  return {
    ref,
    className: styles.row,
    style: colorStyle(shown),
    props: {
      'data-presence': 'row',
      'data-presence-path': path ?? undefined,
      'data-presence-active': active ? '' : undefined,
      'data-presence-leaving': active && leaving ? '' : undefined,
      'aria-describedby': descId ?? undefined,
      ...(options.report ? { onFocus: report.onFocus, onBlur: report.onBlur } : {}),
    },
    overlay: active ? <Tag editors={shown} placement={placement} leaving={leaving} /> : null,
    description: descId ? (
      <span id={descId} className="sr-only">
        {describeText(editors)}
      </span>
    ) : null,
  };
}

/** 대화상자가 열린 동안 이 경로(예: expenses.<id>)를 편집 중으로 둬요. 안의 칸에서 나가면 이 경로로 돌아가요. */
export function usePresenceHold(path: string | null): void {
  const store = useContext(ScopeContext);
  const tripId = store?.tripId ?? null;
  useEffect(() => {
    if (!tripId || !path) return;
    return holdBase(tripId, path);
  }, [tripId, path]);
}
