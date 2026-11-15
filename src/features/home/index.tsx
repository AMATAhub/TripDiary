import { type CSSProperties, type ComponentType, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useAppState, usePreferences, useStore } from '@/data/hooks';
import {
  HOME_COLUMNS,
  type HomeBreakpoint,
  type HomeLayout,
  type HomeSize,
  type HomeWidgetId,
  defaultHomeLayout,
  hiddenWidgets,
  layoutToStore,
  layoutsEqual,
  moveWidget,
  normalizeHomeLayout,
  placeWidget,
  resolveDesktopRows,
  setWidgetSize,
  setWidgetVisible,
  visibleWidgets,
  widgetSize,
} from '@/domain/homeLayout';
import { Skeleton, cx, useToast } from '@/ui';
import { AccountCard } from './AccountCard';
import { CalendarCard } from './CalendarCard';
import { CardControls, EditBar, dragStyle, useCardDrag } from './HomeEditor';
import { MapCard } from './MapCard';
import { NextTripCard } from './NextTripCard';
import { HomeEditingContext, PhotoReelCard } from './PhotoReelCard';
import { RegionGuideCard } from './RegionGuideCard';
import styles from './home.module.css';

interface HomeCard {
  id: HomeWidgetId;
  /** 편집 단추 이름에 쓰는 짧은 이름 ("지도 카드 앞으로") */
  name: string;
  /** 실패했을 때 보여 줄 이름 ("지도를 불러오지 못했어요") */
  label: string;
  Component: ComponentType;
}

/**
 * 홈 카드 목록. 새 카드를 추가하려면 컴포넌트를 만들고 여기에 한 줄 넣은 뒤 src/domain/homeLayout.ts의
 * HOME_WIDGET_IDS·기본 배치에 id를 더해요. 저장된 배치에 없는 새 카드는 맨 뒤에 붙어요(사진 카드·사용자의 차례를 밀어내지 않아요).
 * 자리·크기는 배치(Preferences.homeLayout)가 정해요 — README "홈 카드 추가하는 법"
 */
export const HOME_CARDS: readonly HomeCard[] = [
  { id: 'account', name: '계정', label: '내 계정을', Component: AccountCard },
  { id: 'calendar', name: '캘린더', label: '캘린더를', Component: CalendarCard },
  { id: 'next', name: '다음 여행', label: '다음 여행을', Component: NextTripCard },
  // 지난 여행은 다이어리 책장(/diary)에서 봐요. 이 자리는 나라·지역별 명소·축제 둘러보기예요.
  { id: 'region', name: '지역 둘러보기', label: '지역 둘러보기를', Component: RegionGuideCard },
  { id: 'photos', name: '사진', label: '사진을', Component: PhotoReelCard },
  { id: 'map', name: '지도', label: '지도를', Component: MapCard },
];
const CARD_BY_ID = new Map(HOME_CARDS.map((card) => [card.id, card]));

// ───────────── 화면 폭 ─────────────

function subscribeQuery(query: string) {
  return (listener: () => void) => {
    const list = globalThis.matchMedia?.(query);
    list?.addEventListener('change', listener);
    return () => list?.removeEventListener('change', listener);
  };
}
const MOBILE_QUERY = '(max-width: 767px)';
const WIDE_QUERY = '(min-width: 1200px)';
const subscribeMobile = subscribeQuery(MOBILE_QUERY);
const subscribeWide = subscribeQuery(WIDE_QUERY);
const readMobile = () => globalThis.matchMedia?.(MOBILE_QUERY).matches ?? false;
const readWide = () => globalThis.matchMedia?.(WIDE_QUERY).matches ?? true;

/** 767px 이하는 모바일 배치(한 줄에 한 장, 차례·보이기만), 그 위는 데스크톱 배치 */
function useBreakpoint(): { breakpoint: HomeBreakpoint; wide: boolean } {
  const mobile = useSyncExternalStore(subscribeMobile, readMobile, () => false);
  const wide = useSyncExternalStore(subscribeWide, readWide, () => true);
  return { breakpoint: mobile ? 'mobile' : 'desktop', wide };
}

// ───────────── 데스크톱 자리 ─────────────

/** 한 줄의 카드 크기를 12칸에 맞게 늘려요(남는 칸은 크기 비율대로, 반올림 나머지는 큰 쪽부터). */
function stretch(spans: readonly number[]): number[] {
  const total = spans.reduce((sum, span) => sum + span, 0);
  if (total <= 0) return spans.map(() => 0);
  const exact = spans.map((span) => (span * HOME_COLUMNS) / total);
  const out = exact.map((value) => Math.max(1, Math.floor(value)));
  let left = HOME_COLUMNS - out.reduce((sum, value) => sum + value, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (let k = 0; left > 0 && order.length > 0; k = (k + 1) % order.length, left -= 1) out[order[k]!.index]! += 1;
  return out;
}

/** 줄 높이: 2줄이면 시안 비율(43 : 57), 1줄이면 전부, 넘치면 한 줄 = 한 화면의 반 (홈 칸 안에서 스크롤) */
function rowsTemplate(rows: number): string {
  if (rows <= 1) return 'minmax(0, 1fr)';
  if (rows === 2) return 'minmax(0, 43fr) minmax(0, 57fr)';
  return `repeat(${rows}, calc((100% - var(--gap-card)) / 2))`;
}

function desktopPlaces(layout: HomeLayout): { places: Map<HomeWidgetId, CSSProperties>; rows: number; overflow: boolean } {
  const { rows, overflow } = resolveDesktopRows(layout);
  const places = new Map<HomeWidgetId, CSSProperties>();
  rows.forEach((row, rowIndex) => {
    const columns = stretch(row.map((item) => item.span));
    let start = 1;
    row.forEach((item, index) => {
      const span = columns[index] ?? item.span;
      places.set(item.id, { '--home-col': `${start} / span ${span}`, '--home-row': `${rowIndex + 1}` } as CSSProperties);
      start += span;
    });
  });
  return { places, rows: rows.length, overflow };
}

// ───────────── 홈 ─────────────

/** 홈: 상단 바 바로 아래부터 카드들. 큰 제목·설명 문단은 두지 않아요. "홈 편집"으로 차례·크기·보이기를 바꿔요(이 기기에 저장). */
export default function HomePage() {
  const loading = useAppState().status === 'loading';
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const { breakpoint, wide } = useBreakpoint();
  const saved = useMemo(() => normalizeHomeLayout(preferences.homeLayout), [preferences.homeLayout]);
  const [draft, setDraft] = useState<HomeLayout | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const editing = draft !== null;
  const layout = draft ?? saved;
  const gridRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** 단추로 옮긴 뒤 같은 단추(없으면 옆 단추)에 포커스를 돌려줘요 (카드 자리가 바뀌면 포커스를 잃어요) */
  const pendingFocus = useRef<string[] | null>(null);

  const order = visibleWidgets(layout, breakpoint);
  const hidden = hiddenWidgets(layout, breakpoint);
  const desktop = useMemo(() => desktopPlaces(layout), [layout]);

  const announce = (message: string) => setAnnouncement((previous) => (previous === message ? `${message} ` : message));
  const nameOf = (id: HomeWidgetId) => CARD_BY_ID.get(id)?.name ?? id;
  const change = (next: HomeLayout, message: string, focus?: string[]) => {
    setDraft(next);
    setSaveError(false);
    pendingFocus.current = focus ?? null;
    announce(message);
  };

  useLayoutEffect(() => {
    const wanted = pendingFocus.current;
    if (!wanted) return;
    pendingFocus.current = null;
    for (const key of wanted) {
      const element = document.querySelector<HTMLElement>(`[data-edit-focus="${key}"]`);
      if (element && element.getAttribute('aria-disabled') !== 'true') {
        element.focus({ preventScroll: false });
        return;
      }
    }
  });

  const drag = useCardDrag({
    gridRef,
    enabled: editing,
    axis: breakpoint === 'mobile' ? 'y' : 'x',
    onAnnounce: announce,
    onDrop: (id, target, side) => {
      if (!draft) return;
      const next = placeWidget(draft, breakpoint, id, target, side);
      if (next === draft) return;
      const position = visibleWidgets(next, breakpoint).indexOf(id) + 1;
      change(next, `${nameOf(id)} 카드를 ${nameOf(target)} 카드 ${side === 'before' ? '앞' : '뒤'}으로 옮겼어요. ${order.length}장 중 ${position}번째예요.`);
    },
  });

  const start = () => {
    setDraft(saved);
    setSaveError(false);
    announce('홈 편집을 시작했어요. 카드마다 앞으로·뒤로·숨기기 단추가 있어요.');
    requestAnimationFrame(() => titleRef.current?.focus());
  };
  const finish = (message: string) => {
    setDraft(null);
    setSaving(false);
    setSaveError(false);
    announce(message);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-home-edit-start]')?.focus());
  };
  const cancel = () => finish('홈 편집을 취소했어요. 배치는 그대로예요.');
  const reset = () => change(defaultHomeLayout(), '기본 배치로 되돌렸어요. 저장하면 적용돼요.');
  const save = async () => {
    if (!draft || saving) return;
    const before = preferences.homeLayout;
    const value = layoutToStore(draft);
    setSaving(true);
    setSaveError(false);
    store.updatePreferences((current) => ({ ...current, homeLayout: value }));
    await store.flush();
    // 저장에 실패하면 store가 설정을 되돌려요 → 지금 값이 저장하려던 배치와 다르면 실패로 봐요
    const stored = normalizeHomeLayout(store.getState().preferences.homeLayout);
    if (!layoutsEqual(stored, normalizeHomeLayout(value))) {
      setSaving(false);
      setSaveError(true);
      announce('배치를 저장하지 못했어요.');
      return;
    }
    finish('홈 배치를 저장했어요.');
    toast.undo('홈 배치를 이 기기에 저장했어요.', () => store.updatePreferences((current) => ({ ...current, homeLayout: before })));
  };

  const move = (id: HomeWidgetId, delta: -1 | 1) => {
    const next = moveWidget(layout, breakpoint, id, delta);
    if (next === layout) return;
    const position = visibleWidgets(next, breakpoint).indexOf(id) + 1;
    const key = delta < 0 ? 'earlier' : 'later';
    change(next, `${nameOf(id)} 카드를 ${delta < 0 ? '앞으로' : '뒤로'} 옮겼어요. ${order.length}장 중 ${position}번째예요.`, [`${id}:${key}`, `${id}:${key === 'earlier' ? 'later' : 'earlier'}`]);
  };
  const resize = (id: HomeWidgetId, size: HomeSize) => {
    if (widgetSize(layout, id) === size) return;
    const next = setWidgetSize(layout, id, size);
    const overflowNow = wide && resolveDesktopRows(next).overflow;
    change(next, `${nameOf(id)} 카드 크기를 ${size}로 바꿨어요.${overflowNow ? ' 한 화면을 넘어요.' : ''}`, [`${id}:size-${size}`]);
  };
  const hide = (id: HomeWidgetId) => {
    const index = order.indexOf(id);
    const neighbor = order[index + 1] ?? order[index - 1];
    change(setWidgetVisible(layout, breakpoint, id, false), `${nameOf(id)} 카드를 숨겼어요. 위의 숨긴 카드에서 다시 보이게 할 수 있어요.`, [`${id}:show`, ...(neighbor ? [`${neighbor}:earlier`, `${neighbor}:later`] : [])]);
  };
  const show = (id: HomeWidgetId) => change(setWidgetVisible(layout, breakpoint, id, true), `${nameOf(id)} 카드를 다시 보여요. 맨 ${order.length === 0 ? '앞' : '자리'}에 그대로 있어요.`, [`${id}:earlier`, `${id}:later`]);

  const sizeOf = (id: HomeWidgetId) => widgetSize(layout, id);

  return (
    <HomeEditingContext.Provider value={editing}>
      <div className={cx(styles.home, editing && styles.homeEditing)}>
        <h1 className="sr-only">홈</h1>
        <EditBar
          editing={editing}
          disabled={loading}
          overflow={editing && wide && desktop.overflow && breakpoint === 'desktop'}
          saving={saving}
          error={saveError}
          hidden={hidden.map((id) => ({ id, name: nameOf(id) }))}
          breakpoint={breakpoint}
          titleRef={titleRef}
          onStart={start}
          onShow={show}
          onReset={reset}
          onCancel={cancel}
          onSave={() => void save()}
        />
        <div
          ref={gridRef}
          className={styles.grid}
          aria-busy={loading}
          data-overflow={desktop.overflow ? 'true' : 'false'}
          style={{ '--home-rows': rowsTemplate(desktop.rows) } as CSSProperties}
        >
          {order.map((id, index) => {
            const card = CARD_BY_ID.get(id);
            if (!card) return null;
            const { Component, label } = card;
            const dropSide = drag && drag.target === id ? drag.side : undefined;
            return (
              <div
                key={id}
                className={styles.slot}
                data-slot-id={id}
                data-size={sizeOf(id)}
                data-dragging={drag?.id === id ? 'true' : undefined}
                data-drop={dropSide}
                style={{ ...desktop.places.get(id), ...dragStyle(drag, id) }}
              >
                <div className={styles.slotCard} inert={editing}>
                  {loading ? (
                    <Skeleton style={{ borderRadius: 'var(--radius-card)' }} />
                  ) : (
                    <ErrorBoundary label={label}>
                      <Component />
                    </ErrorBoundary>
                  )}
                </div>
                {editing ? (
                  <CardControls id={id} name={card.name} index={index} total={order.length} size={sizeOf(id)} breakpoint={breakpoint} onMove={(delta) => move(id, delta)} onSize={(size) => resize(id, size)} onHide={() => hide(id)} />
                ) : null}
              </div>
            );
          })}
          {order.length === 0 && !loading ? <p className={styles.homeEmpty}>모든 카드를 숨겼어요. 위의 “홈 편집”에서 다시 보이게 할 수 있어요.</p> : null}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </HomeEditingContext.Provider>
  );
}
