/**
 * 홈 카드 배치 (홈 편집). React 없는 순수 함수예요.
 *
 * 모양: 화면 폭마다 카드 목록 하나씩 — 목록의 차례가 곧 배치 차례예요.
 * - desktop(768px 이상): 카드마다 보이기·크기(S/M/L). 1200px 이상에서는 한 줄 12칸에 차례대로 채우고(넘치면 다음 줄),
 *   줄 안에서는 남는 칸을 크기 비율대로 나눠 가져요. 768~1199px은 2열로, L 카드는 두 칸을 다 써요.
 * - mobile(767px 이하): 한 줄에 카드 하나라서 차례·보이기만 있어요(크기 없음).
 * 저장은 `Preferences.homeLayout`(이 기기). 없으면 기본 배치예요. 계정 동기화는 나중에 설정 동기화와 함께 붙여요.
 *
 * 규칙
 * - 모르는 카드 id(예: 나중 버전 앱이 저장한 카드, 없앤 사진 카드)는 버려요. 목록에 없는 카드는 맨 뒤에 "보임"으로 붙여요
 *   → 새 카드가 생겨도 사용자가 고른 차례를 밀어내지 않고, 숨긴 카드는 숨긴 채로 남아요.
 * - 데스크톱 기본 배치는 한 화면(1280×800·1440×900, 스크롤 0) = 2줄이에요. 사용자가 고른 배치가 2줄을 넘으면
 *   그대로 허용하고 편집 중에 "한 화면을 넘어요"를 보여 줘요(`resolveDesktopRows().overflow`).
 */
import './zodConfig';
import { z } from 'zod';

export const HOME_WIDGET_IDS = ['account', 'calendar', 'next', 'region', 'map'] as const;
export type HomeWidgetId = (typeof HOME_WIDGET_IDS)[number];

export const HOME_SIZES = ['S', 'M', 'L'] as const;
export type HomeSize = (typeof HOME_SIZES)[number];

export type HomeBreakpoint = 'desktop' | 'mobile';

/** 배치 모양이 바뀌면 올려요. 낮은 버전은 normalizeHomeLayout이 지금 모양으로 바꿔 읽어요. */
export const HOME_LAYOUT_VERSION = 1;
/** 데스크톱 한 줄의 칸 수 */
export const HOME_COLUMNS = 12;
/** 크기별 데스크톱 칸 수 (한 줄 12칸 중) */
export const HOME_SIZE_SPAN: Readonly<Record<HomeSize, number>> = { S: 3, M: 4, L: 5 };
/** 데스크톱 한 화면에 들어가는 줄 수 */
export const HOME_ONE_SCREEN_ROWS = 2;

const widgetId = z.string().trim().min(1).max(40);
const homeSize = z.enum(HOME_SIZES);

export const homeDesktopItemSchema = z.object({
  id: widgetId,
  visible: z.boolean().catch(true).default(true),
  size: homeSize.catch('M').default('M'),
});
export type HomeDesktopItem = z.infer<typeof homeDesktopItemSchema>;

export const homeMobileItemSchema = z.object({
  id: widgetId,
  visible: z.boolean().catch(true).default(true),
});
export type HomeMobileItem = z.infer<typeof homeMobileItemSchema>;

/** 형식이 틀린 항목 하나 때문에 배치 전체를 잃지 않게, 틀린 항목만 빼요. */
function validItems<T>(schema: z.ZodType<T>) {
  return (list: readonly unknown[]): T[] =>
    list.flatMap((value) => {
      const item = schema.safeParse(value);
      return item.success ? [item.data] : [];
    });
}

/**
 * 저장 모양 (`Preferences.homeLayout`). 형식이 틀린 항목은 빼고 받아요. 모르는 카드 id는 저장에는 남을 수 있지만
 * 화면에 쓰기 전에 normalizeHomeLayout이 버리고 빠진 카드를 채워요.
 */
export const homeLayoutSchema = z.object({
  version: z.number().int().min(1).max(99).catch(HOME_LAYOUT_VERSION),
  desktop: z.array(z.unknown()).max(40).catch([]).transform(validItems(homeDesktopItemSchema)),
  mobile: z.array(z.unknown()).max(40).catch([]).transform(validItems(homeMobileItemSchema)),
});

export interface HomeLayout {
  version: number;
  desktop: HomeDesktopItem[];
  mobile: HomeMobileItem[];
}

/**
 * 데스크톱 기본: 1줄 계정 S · 캘린더 L · 다음 여행 M / 2줄 지역 S · 지도 M. 캘린더는 두 줄 높이(세로로 큰 카드)라 2줄 가운데까지 차지해요.
 * (예전 사진 카드 'photos'는 없앴어요. 저장된 배치에 남아 있으면 모르는 카드로 보고 버려요.)
 */
const DEFAULT_DESKTOP: readonly HomeDesktopItem[] = [
  { id: 'account', visible: true, size: 'S' },
  { id: 'calendar', visible: true, size: 'L' },
  { id: 'next', visible: true, size: 'M' },
  { id: 'region', visible: true, size: 'S' },
  { id: 'map', visible: true, size: 'M' },
];
/** 모바일 기본: 여행자(계정) → 다음 여행 → 캘린더 → 지역 → 지도 (소유자 결정 2026-12-10: 여행자 카드를 맨 위에) */
const DEFAULT_MOBILE: readonly HomeWidgetId[] = ['account', 'next', 'calendar', 'region', 'map'];

export function isHomeWidgetId(value: string): value is HomeWidgetId {
  return (HOME_WIDGET_IDS as readonly string[]).includes(value);
}

export function defaultHomeLayout(): HomeLayout {
  return {
    version: HOME_LAYOUT_VERSION,
    desktop: DEFAULT_DESKTOP.map((item) => ({ ...item })),
    mobile: DEFAULT_MOBILE.map((id) => ({ id, visible: true })),
  };
}

function defaultSizeOf(id: HomeWidgetId): HomeSize {
  return DEFAULT_DESKTOP.find((item) => item.id === id)?.size ?? 'M';
}

/** 형식이 맞는 항목만, 아는 id만, 같은 id는 처음 것만 남기고, 빠진 카드는 기본 차례대로 맨 뒤에 "보임"으로 붙여요. */
function normalizeList<T extends { id: string; visible: boolean }>(raw: readonly T[], fill: (id: HomeWidgetId) => T, defaults: readonly HomeWidgetId[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    if (!isHomeWidgetId(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  for (const id of defaults) if (!seen.has(id)) out.push(fill(id));
  return out;
}

/**
 * 저장된 값(무엇이든)을 쓸 수 있는 배치로 바꿔요. 없거나 통째로 틀리면 기본 배치예요.
 * 결과는 늘 아는 카드(HOME_WIDGET_IDS)가 한 번씩 들어 있어요.
 */
export function normalizeHomeLayout(input: unknown): HomeLayout {
  if (input === undefined || input === null) return defaultHomeLayout();
  const parsed = homeLayoutSchema.safeParse(input);
  if (!parsed.success) return defaultHomeLayout();
  const desktop = normalizeList(parsed.data.desktop, (id) => ({ id, visible: true, size: defaultSizeOf(id) }), DEFAULT_DESKTOP.map((item) => item.id as HomeWidgetId));
  const mobile = normalizeList(parsed.data.mobile, (id) => ({ id, visible: true }), DEFAULT_MOBILE);
  return { version: HOME_LAYOUT_VERSION, desktop, mobile };
}

export function layoutsEqual(a: HomeLayout, b: HomeLayout): boolean {
  const sameDesktop = a.desktop.length === b.desktop.length && a.desktop.every((item, index) => {
    const other = b.desktop[index];
    return !!other && other.id === item.id && other.visible === item.visible && other.size === item.size;
  });
  const sameMobile = a.mobile.length === b.mobile.length && a.mobile.every((item, index) => {
    const other = b.mobile[index];
    return !!other && other.id === item.id && other.visible === item.visible;
  });
  return sameDesktop && sameMobile;
}

export function isDefaultHomeLayout(layout: HomeLayout): boolean {
  return layoutsEqual(layout, defaultHomeLayout());
}

function listOf(layout: HomeLayout, breakpoint: HomeBreakpoint): readonly { id: string; visible: boolean }[] {
  return breakpoint === 'desktop' ? layout.desktop : layout.mobile;
}

function withList(layout: HomeLayout, breakpoint: HomeBreakpoint, list: readonly { id: string; visible: boolean }[]): HomeLayout {
  return breakpoint === 'desktop' ? { ...layout, desktop: list as HomeDesktopItem[] } : { ...layout, mobile: list as HomeMobileItem[] };
}

/** 화면에 나오는 카드 id 차례 */
export function visibleWidgets(layout: HomeLayout, breakpoint: HomeBreakpoint): HomeWidgetId[] {
  return listOf(layout, breakpoint).filter((item) => item.visible && isHomeWidgetId(item.id)).map((item) => item.id as HomeWidgetId);
}

export function hiddenWidgets(layout: HomeLayout, breakpoint: HomeBreakpoint): HomeWidgetId[] {
  return listOf(layout, breakpoint).filter((item) => !item.visible && isHomeWidgetId(item.id)).map((item) => item.id as HomeWidgetId);
}

/**
 * 보이는 카드 사이에서 한 칸 앞(-1)·뒤(+1)로 옮겨요. 숨긴 카드는 건너뛰어요(화면에서 보이는 차례대로 움직여요).
 * 더 갈 곳이 없으면 그대로예요.
 */
export function moveWidget(layout: HomeLayout, breakpoint: HomeBreakpoint, id: HomeWidgetId, delta: -1 | 1): HomeLayout {
  const visible = visibleWidgets(layout, breakpoint);
  const at = visible.indexOf(id);
  const neighbor = visible[at + delta];
  if (at < 0 || !neighbor) return layout;
  return placeWidget(layout, breakpoint, id, neighbor, delta < 0 ? 'before' : 'after');
}

/** 끌어 놓기: id 카드를 target 카드의 앞·뒤로 옮겨요. 같은 카드거나 모르는 카드면 그대로예요. */
export function placeWidget(layout: HomeLayout, breakpoint: HomeBreakpoint, id: HomeWidgetId, target: HomeWidgetId, side: 'before' | 'after'): HomeLayout {
  if (id === target) return layout;
  const list = listOf(layout, breakpoint);
  const moving = list.find((item) => item.id === id);
  if (!moving || !list.some((item) => item.id === target)) return layout;
  const rest = list.filter((item) => item.id !== id);
  const targetIndex = rest.findIndex((item) => item.id === target);
  const next = [...rest];
  next.splice(side === 'before' ? targetIndex : targetIndex + 1, 0, moving);
  return withList(layout, breakpoint, next);
}

export function setWidgetVisible(layout: HomeLayout, breakpoint: HomeBreakpoint, id: HomeWidgetId, visible: boolean): HomeLayout {
  return withList(layout, breakpoint, listOf(layout, breakpoint).map((item) => (item.id === id ? { ...item, visible } : item)));
}

/** 크기는 데스크톱(768px 이상)에만 있어요. */
export function setWidgetSize(layout: HomeLayout, id: HomeWidgetId, size: HomeSize): HomeLayout {
  return { ...layout, desktop: layout.desktop.map((item) => (item.id === id ? { ...item, size } : item)) };
}

export function widgetSize(layout: HomeLayout, id: HomeWidgetId): HomeSize {
  return layout.desktop.find((item) => item.id === id)?.size ?? defaultSizeOf(id);
}

export interface PlacedWidget {
  id: HomeWidgetId;
  size: HomeSize;
  /** 세로로 큰 카드: 다음 줄까지 같은 칸을 차지해요(다음 줄의 카드들은 그 옆을 나눠 써요) */
  tall?: boolean;
  /** 이 줄 12칸 중 차지하는 칸 수(크기 그대로). 그릴 때 줄 안에서 이 비율로 남는 칸을 나눠요. */
  span: number;
}

export interface DesktopPlacement {
  rows: PlacedWidget[][];
  /** 2줄(한 화면)을 넘으면 true → 편집 중에 "한 화면을 넘어요" */
  overflow: boolean;
}

/** 세로로 큰 카드(두 줄 높이): 캘린더 — 한 달을 한눈에 보도록 */
export const TALL_WIDGETS: ReadonlySet<HomeWidgetId> = new Set(['calendar']);

/**
 * 데스크톱(1200px 이상) 배치: 보이는 카드를 차례대로 한 줄 12칸에 채우고, 다음 카드가 남은 칸에 들어가지 않으면 다음 줄로 넘겨요.
 * 세로로 큰 카드(TALL_WIDGETS)는 다음 줄까지 같은 칸을 차지해서, 다음 줄은 그만큼 좁아져요(마지막 줄이면 한 줄만 써요).
 * 그 때문에 줄 수가 늘면 큰 카드 없이 놓아요(예: 아래 줄 카드들을 L로 키우면).
 * 차례를 바꾸지 않아요(화면 낭독기·탭 순서 = 보이는 순서).
 */
const untall = (row: readonly PlacedWidget[]): PlacedWidget[] => row.map((item) => (item.tall ? { id: item.id, size: item.size, span: item.span } : item));

export function resolveDesktopRows(layout: HomeLayout): DesktopPlacement {
  // 큰 카드 때문에 줄이 늘면(아래 줄이 좁아져 넘치면) 큰 카드 없이 놓아요
  const withTall = packRows(layout, true);
  const flat = packRows(layout, false);
  const rows = withTall.length <= flat.length ? withTall : flat;
  return { rows, overflow: rows.length > HOME_ONE_SCREEN_ROWS };
}

function packRows(layout: HomeLayout, allowTall: boolean): PlacedWidget[][] {
  const rows: PlacedWidget[][] = [];
  let current: PlacedWidget[] = [];
  let used = 0;
  // 이번 줄에서 위 줄의 큰 카드가 차지한 칸
  let reserved = 0;
  const close = () => {
    rows.push(current);
    reserved = current.filter((item) => item.tall).reduce((sum, item) => sum + item.span, 0);
    current = [];
    used = 0;
  };
  for (const item of layout.desktop) {
    if (!item.visible || !isHomeWidgetId(item.id)) continue;
    const span = HOME_SIZE_SPAN[item.size];
    if (used + span > HOME_COLUMNS - reserved && current.length > 0) close();
    // 위 줄 큰 카드 옆에 이 카드가 들어갈 자리가 없으면, 위 카드를 한 줄짜리로 되돌리고 이 줄을 다 써요
    if (used + span > HOME_COLUMNS - reserved && current.length === 0 && rows.length > 0) {
      rows[rows.length - 1] = untall(rows[rows.length - 1]!);
      reserved = 0;
    }
    // 큰 카드는 아래 줄을 차지하니, 이미 위 줄 큰 카드 옆(좁아진 줄)에서는 큰 카드로 쓰지 않아요
    const tall = allowTall && TALL_WIDGETS.has(item.id) && reserved === 0;
    current.push({ id: item.id, size: item.size, span, ...(tall ? { tall: true } : {}) });
    used += span;
  }
  if (current.length > 0) rows.push(current);
  // 마지막 줄의 큰 카드는 아래 줄이 없어서 한 줄만 써요
  const last = rows.at(-1);
  if (last) rows[rows.length - 1] = untall(last);
  return rows;
}
/** 저장할 값: 기본 배치와 같으면 저장하지 않아요(undefined) → 다음 버전의 기본 배치를 따라가요. */
export function layoutToStore(layout: HomeLayout): HomeLayout | undefined {
  const normalized = normalizeHomeLayout(layout);
  return isDefaultHomeLayout(normalized) ? undefined : normalized;
}
