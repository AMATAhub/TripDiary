import { type CSSProperties, type ComponentType, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useAppState, usePreferences, useStore, useTrips } from '@/data/hooks';
import {
  HOME_COLUMNS,
  type HomeBreakpoint,
  type HomeLayout,
  type HomeSize,
  type HomeWidgetId,
  type PlacedWidget,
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
import { useCompactHome } from './compact';
import { RegionGuideCard } from './RegionGuideCard';
import styles from './home.module.css';
import { useFlag, useSkin } from '@/parts';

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
 * HOME_WIDGET_IDS·기본 배치에 id를 더해요. 저장된 배치에 없는 새 카드는 맨 뒤에 붙어요(사용자의 차례를 밀어내지 않아요).
 * 자리·크기는 배치(Preferences.homeLayout)가 정해요 — README "홈 카드 추가하는 법"
 */
export const HOME_CARDS: readonly HomeCard[] = [
  { id: 'account', name: '계정', label: '내 계정을', Component: AccountCard },
  { id: 'calendar', name: '캘린더', label: '캘린더를', Component: CalendarCard },
  { id: 'next', name: '다음 여행', label: '다음 여행을', Component: NextTripCard },
  // 지난 여행은 다이어리 책장(/diary)에서 봐요. 이 자리는 나라·지역별 명소·축제 둘러보기예요.
  { id: 'region', name: '지역 둘러보기', label: '지역 둘러보기를', Component: RegionGuideCard },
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

/** 한 줄(또는 빈 자리)의 카드 크기를 columns칸에 맞게 늘려요(남는 칸은 크기 비율대로, 반올림 나머지는 큰 쪽부터). */
function stretch(spans: readonly number[], columns: number = HOME_COLUMNS): number[] {
  const total = spans.reduce((sum, span) => sum + span, 0);
  if (total <= 0) return spans.map(() => 0);
  const exact = spans.map((span) => (span * columns) / total);
  const out = exact.map((value) => Math.max(1, Math.floor(value)));
  let left = columns - out.reduce((sum, value) => sum + value, 0);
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

function desktopPlaces(layout: HomeLayout): { places: Map<HomeWidgetId, CSSProperties>; tall: Set<HomeWidgetId>; rows: number; overflow: boolean } {
  const { rows, overflow } = resolveDesktopRows(layout);
  const places = new Map<HomeWidgetId, CSSProperties>();
  // 두 줄 높이로 놓인 카드 (data-tall → 캘린더는 한 달 격자를 위, 고른 날 상세를 아래로)
  const tall = new Set<HomeWidgetId>();
  const place = (id: HomeWidgetId, start: number, span: number, row: string) => {
    places.set(id, { '--home-col': `${start} / span ${span}`, '--home-row': row } as CSSProperties);
    if (row.includes('span 2')) tall.add(id);
    else tall.delete(id);
  };
  /** 한 묶음을 start칸부터 columns칸에 늘려 채우고, 놓인 자리를 돌려줘요 */
  const fill = (items: readonly PlacedWidget[], start: number, columns: number, rowNumber: number) => {
    const spans = stretch(items.map((item) => item.span), columns);
    let at = start;
    return items.map((item, index) => {
      const span = spans[index] ?? item.span;
      const spot = { item, start: at, span };
      place(item.id, at, span, item.tall ? `${rowNumber} / span 2` : `${rowNumber}`);
      at += span;
      return spot;
    });
  };
  // 위 줄의 세로로 큰 카드(캘린더)가 이 줄에서 차지한 자리
  let above: { id: HomeWidgetId; start: number; span: number; rowNumber: number } | null = null;
  rows.forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 1;
    const tallAbove = above;
    above = null;
    if (tallAbove) {
      // 큰 카드 왼쪽 자리에 차례대로 들어가는 만큼 왼쪽, 나머지는 오른쪽에 놓아요
      const leftColumns = tallAbove.start - 1;
      const rightColumns = HOME_COLUMNS - leftColumns - tallAbove.span;
      let split = 0;
      let leftUsed = 0;
      while (split < row.length && leftUsed + row[split]!.span <= leftColumns) leftUsed += row[split++]!.span;
      const left = row.slice(0, split);
      const right = row.slice(split);
      if ((leftColumns === 0 || left.length > 0) && (rightColumns === 0 || right.length > 0)) {
        fill(left, 1, leftColumns, rowNumber);
        fill(right, tallAbove.start + tallAbove.span, rightColumns, rowNumber);
        return;
      }
      // 한쪽 자리가 비게 되면 큰 카드를 한 줄짜리로 되돌리고 이 줄을 다 써요
      place(tallAbove.id, tallAbove.start, tallAbove.span, `${tallAbove.rowNumber}`);
    }
    const spots = fill(row, 1, HOME_COLUMNS, rowNumber);
    const tall = spots.find((spot) => spot.item.tall);
    if (tall) above = { id: tall.item.id, start: tall.start, span: tall.span, rowNumber };
  });  return { places, tall, rows: rows.length, overflow };
}

// ───────────── 홈 ─────────────

/** 홈: 상단 바 바로 아래부터 카드들. 큰 제목·설명 문단은 두지 않아요. "홈 편집"으로 차례·크기·보이기를 바꿔요(이 기기에 저장). */
export default function HomePage() {
  const loading = useAppState().status === 'loading';
  const preferences = usePreferences();
  const store = useStore();
  // 샘플(교토 등)만 있어도 "내 여행"은 0개로 봐요 → 홈 위에 "내 여행 만들기"를 글자로 보여 줘요(다음 여행 카드가 새 디자인일 때)
  const nextSkin = useSkin('home.next');
  const hasOwnTrip = useTrips().some((trip) => !trip.isSample);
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
  const returnFocus = useRef(false);
  const pendingFocus = useRef<string[] | null>(null);

  // 폰에서는 내 계정 띠를 빼요(플래그 home.accountDesktopOnly): 프로필은 위쪽 사람 버튼으로 가고, 첫 화면은 다음 여행이 차지해요
  const accountDesktopOnly = useFlag('home.accountDesktopOnly');
  // 폰 홈을 두 화면 안에(플래그 home.compactPhone): 새 디자인 카드에만. 옛 디자인을 고르면 높이도 옛날 그대로예요
  const compact = useCompactHome() && breakpoint === 'mobile';
  const skipped = (id: HomeWidgetId) => accountDesktopOnly && breakpoint === 'mobile' && id === 'account';
  const shownOf = (value: HomeLayout) => visibleWidgets(value, breakpoint).filter((id) => !skipped(id));
  const order = shownOf(layout);
  const hidden = hiddenWidgets(layout, breakpoint).filter((id) => !skipped(id));
  const desktop = useMemo(() => desktopPlaces(layout), [layout]);
  // 두 칸 배치(768~1199px): 반 칸 카드가 홀수면 마지막 한 장이 짝 없이 남아요 → 줄을 다 쓰게 해요(캘린더와 L은 늘 한 줄)
  const halves = order.filter((id) => id !== 'calendar' && widgetSize(layout, id) !== 'L');
  const alone = halves.length % 2 === 1 ? halves.at(-1) : undefined;

  const announce = (message: string) => setAnnouncement((previous) => (previous === message ? `${message}\u00a0` : message));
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
      const position = shownOf(next).indexOf(id) + 1;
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
    returnFocus.current = true;
  };
  // 편집이 끝나면 "홈 편집" 버튼이 다시 그려진 바로 뒤에 포커스를 돌려줘요(프레임에 맡기면 바쁜 기기에서 버튼보다 먼저 불려 포커스가 사라져요)
  useLayoutEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    document.querySelector<HTMLElement>('[data-home-edit-start]')?.focus();
  }, [editing]);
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
    const position = shownOf(next).indexOf(id) + 1;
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
  const show = (id: HomeWidgetId) => change(setWidgetVisible(layout, breakpoint, id, true), `${nameOf(id)} 카드를 다시 보여요.`, [`${id}:earlier`, `${id}:later`]);

  const sizeOf = (id: HomeWidgetId) => widgetSize(layout, id);

  return (
    <>
      <div className={cx(styles.home, compact && styles.homeCompact, editing && styles.homeEditing)}>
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
          showCreate={nextSkin === 'tripi' && !loading && !hasOwnTrip}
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
                data-tall={desktop.tall.has(id) ? 'true' : undefined}
                data-alone={id === alone ? 'true' : undefined}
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
    </>
  );
}
