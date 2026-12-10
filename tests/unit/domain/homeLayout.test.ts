import { describe, expect, it } from 'vitest';
import {
  HOME_WIDGET_IDS,
  defaultHomeLayout,
  hiddenWidgets,
  homeLayoutSchema,
  isDefaultHomeLayout,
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
import { defaultPreferences, preferencesSchema } from '@/domain/types';

const ids = (layout: { desktop: { id: string }[] } | { mobile: { id: string }[] }, key: 'desktop' | 'mobile') => (layout as Record<string, { id: string }[]>)[key]!.map((item) => item.id);

describe('기본 배치', () => {
  it('카드 5개가 데스크톱·모바일에 한 번씩 있고 모두 보여요 (사진 카드는 없앴어요)', () => {
    const layout = defaultHomeLayout();
    expect([...ids(layout, 'desktop')].sort()).toEqual([...HOME_WIDGET_IDS].sort());
    expect([...ids(layout, 'mobile')].sort()).toEqual([...HOME_WIDGET_IDS].sort());
    expect(HOME_WIDGET_IDS).not.toContain('photos');
    expect(hiddenWidgets(layout, 'desktop')).toEqual([]);
    expect(hiddenWidgets(layout, 'mobile')).toEqual([]);
  });

  it('데스크톱 기본은 2줄(한 화면)이고, 캘린더는 두 줄 높이로 가운데를 차지해요(둘째 줄은 그 옆을 나눠 써요)', () => {
    const { rows, overflow } = resolveDesktopRows(defaultHomeLayout());
    expect(overflow).toBe(false);
    expect(rows.map((row) => row.map((item) => item.id))).toEqual([
      ['account', 'calendar', 'next'],
      ['region', 'map'],
    ]);
    const calendar = rows[0]!.find((item) => item.id === 'calendar')!;
    expect(calendar.tall).toBe(true);
    expect(rows[0]!.reduce((sum, item) => sum + item.span, 0)).toBe(12);
    expect(rows[1]!.reduce((sum, item) => sum + item.span, 0)).toBe(12 - calendar.span);
  });

  it('큰 캘린더 때문에 줄이 늘거나 마지막 줄이면 한 줄짜리로 써요', () => {
    // 캘린더만 있으면 아래 줄이 없어요
    let only = defaultHomeLayout();
    for (const id of ['account', 'next', 'region', 'map'] as const) only = setWidgetVisible(only, 'desktop', id, false);
    expect(resolveDesktopRows(only).rows[0]![0]).toEqual({ id: 'calendar', size: 'L', span: 5 });
    // 아래 줄이 L 둘(10칸)이면 큰 캘린더 옆 7칸에 안 들어가 줄이 늘어요 → 큰 캘린더 없이 2줄
    let wide = defaultHomeLayout();
    for (const id of ['region', 'map'] as const) wide = setWidgetSize(wide, id, 'L');
    const placed = resolveDesktopRows(wide);
    expect(placed.rows.map((row) => row.map((item) => item.id))).toEqual([['account', 'calendar', 'next'], ['region', 'map']]);
    expect(placed.rows[0]!.some((item) => item.tall)).toBe(false);
  });

  it('모바일 기본은 여행자(계정) 카드가 맨 위, 다음 여행이 둘째예요', () => {
    expect(visibleWidgets(defaultHomeLayout(), 'mobile')).toEqual(['account', 'next', 'calendar', 'region', 'map']);
  });

  it('기본 배치와 같으면 저장하지 않아요(undefined → 다음 버전의 기본을 따라가요)', () => {
    expect(layoutToStore(defaultHomeLayout())).toBeUndefined();
    const changed = setWidgetSize(defaultHomeLayout(), 'map', 'S');
    expect(layoutToStore(changed)).toEqual(changed);
  });
});

describe('normalizeHomeLayout (저장값 옮기기)', () => {
  it('없거나 틀린 값은 기본 배치', () => {
    for (const value of [undefined, null, 'x', 42, [], { desktop: 'nope' }]) expect(isDefaultHomeLayout(normalizeHomeLayout(value))).toBe(true);
  });

  it('모르는 카드 id는 버리고, 빠진 카드는 맨 뒤에 보이는 상태로 붙여요', () => {
    const layout = normalizeHomeLayout({
      version: 1,
      desktop: [
        { id: 'promo', visible: true, size: 'L' },
        { id: 'map', visible: false, size: 'L' },
        { id: 'calendar', visible: true, size: 'S' },
      ],
      mobile: [{ id: 'next', visible: false }, { id: 'future-widget' }],
    });
    expect(ids(layout, 'desktop')).toEqual(['map', 'calendar', 'account', 'next', 'region']);
    expect(layout.desktop[0]).toEqual({ id: 'map', visible: false, size: 'L' });
    // 붙인 카드는 기본 크기, 보임
    expect(layout.desktop.find((item) => item.id === 'region')).toEqual({ id: 'region', visible: true, size: 'S' });
    expect(ids(layout, 'mobile')).toEqual(['next', 'account', 'calendar', 'region', 'map']);
    expect(layout.mobile[0]).toEqual({ id: 'next', visible: false });
  });

  it('숨긴 카드는 숨긴 채로 남아요(새 카드가 생겨도 다시 보이게 하지 않아요)', () => {
    const layout = normalizeHomeLayout({ version: 1, desktop: [{ id: 'map', visible: false, size: 'M' }], mobile: [{ id: 'map', visible: false }] });
    expect(hiddenWidgets(layout, 'desktop')).toEqual(['map']);
    expect(hiddenWidgets(layout, 'mobile')).toEqual(['map']);
  });

  it('새 카드가 붙어도 고른 차례를 밀어내지 않아요(맨 뒤에 붙어요)', () => {
    const saved = { version: 1, desktop: [{ id: 'map', visible: true, size: 'L' }, { id: 'account', visible: true, size: 'S' }], mobile: [{ id: 'map', visible: true }] };
    const layout = normalizeHomeLayout(saved);
    expect(ids(layout, 'desktop')[0]).toBe('map');
    expect(ids(layout, 'mobile')[0]).toBe('map');
  });

  it('예전에 저장한 사진 카드(photos)는 모르는 카드로 보고 버려요', () => {
    const saved = { version: 1, desktop: [{ id: 'account', visible: true, size: 'S' }, { id: 'photos', visible: true, size: 'L' }], mobile: [{ id: 'photos', visible: true }, { id: 'next', visible: true }] };
    const layout = normalizeHomeLayout(saved);
    expect(ids(layout, 'desktop')).not.toContain('photos');
    expect(ids(layout, 'mobile')).toEqual(['next', 'account', 'calendar', 'region', 'map']);
  });

  it('같은 id가 두 번 있으면 앞의 것만, 형식이 틀린 항목만 빼요', () => {
    const layout = normalizeHomeLayout({
      version: 1,
      desktop: [{ id: 'map', size: 'S' }, { id: 'map', size: 'L' }, { id: '', size: 'L' }, 'junk', { id: 'next', size: 'XL', visible: 'yes' }],
      mobile: [],
    });
    expect(layout.desktop.filter((item) => item.id === 'map')).toEqual([{ id: 'map', visible: true, size: 'S' }]);
    // 크기·보이기 형식이 틀리면 그 칸만 기본으로 봐요
    expect(layout.desktop.find((item) => item.id === 'next')).toEqual({ id: 'next', visible: true, size: 'M' });
    expect(layout.desktop).toHaveLength(HOME_WIDGET_IDS.length);
  });

  it('버전이 없거나 다른 값이어도 목록을 읽고 지금 버전으로 맞춰요', () => {
    const layout = normalizeHomeLayout({ desktop: [{ id: 'map', visible: true, size: 'S' }], mobile: [] });
    expect(layout.version).toBe(1);
    expect(layout.desktop[0]).toEqual({ id: 'map', visible: true, size: 'S' });
    expect(normalizeHomeLayout({ version: 7, desktop: [], mobile: [] }).version).toBe(1);
  });
});

describe('설정 스키마 (Preferences.homeLayout)', () => {
  it('예전 설정(배치 없음)은 그대로 통과하고 배치는 없어요', () => {
    const parsed = preferencesSchema.parse({ name: '민지' });
    expect(parsed.homeLayout).toBeUndefined();
    expect(defaultPreferences().homeLayout).toBeUndefined();
  });

  it('배치 형식이 통째로 틀려도 설정의 나머지는 살아요', () => {
    const parsed = preferencesSchema.parse({ name: '민지', homeLayout: 'broken' });
    expect(parsed.name).toBe('민지');
    expect(parsed.homeLayout).toBeUndefined();
  });

  it('틀린 항목만 빼고 저장해요(모르는 id는 저장엔 남고 화면에 쓸 때 버려요)', () => {
    const parsed = preferencesSchema.parse({ homeLayout: { version: 1, desktop: [{ id: 'map', size: 'S' }, 3, { id: 'promo' }], mobile: 'x' } });
    expect(parsed.homeLayout).toEqual({ version: 1, desktop: [{ id: 'map', visible: true, size: 'S' }, { id: 'promo', visible: true, size: 'M' }], mobile: [] });
    expect(ids(normalizeHomeLayout(parsed.homeLayout), 'desktop')).not.toContain('promo');
  });

  it('저장한 배치는 그대로 왕복해요', () => {
    const layout = setWidgetVisible(moveWidget(defaultHomeLayout(), 'desktop', 'map', -1), 'mobile', 'account', false);
    const parsed = homeLayoutSchema.parse(JSON.parse(JSON.stringify(layout)));
    expect(layoutsEqual(normalizeHomeLayout(parsed), layout)).toBe(true);
  });
});

describe('차례 바꾸기', () => {
  it('앞으로·뒤로는 보이는 카드 사이에서 한 칸씩, 끝에서는 그대로', () => {
    const base = defaultHomeLayout();
    const forward = moveWidget(base, 'desktop', 'calendar', -1);
    expect(visibleWidgets(forward, 'desktop').slice(0, 2)).toEqual(['calendar', 'account']);
    const back = moveWidget(base, 'desktop', 'calendar', 1);
    expect(visibleWidgets(back, 'desktop').slice(0, 3)).toEqual(['account', 'next', 'calendar']);
    expect(moveWidget(base, 'desktop', 'account', -1)).toBe(base);
    expect(moveWidget(base, 'desktop', 'map', 1)).toBe(base);
  });

  it('숨긴 카드는 건너뛰어요', () => {
    const hidden = setWidgetVisible(defaultHomeLayout(), 'desktop', 'calendar', false);
    const moved = moveWidget(hidden, 'desktop', 'next', -1);
    expect(visibleWidgets(moved, 'desktop').slice(0, 2)).toEqual(['next', 'account']);
    expect(hiddenWidgets(moved, 'desktop')).toEqual(['calendar']);
  });

  it('모바일과 데스크톱 차례는 따로예요', () => {
    const moved = moveWidget(defaultHomeLayout(), 'mobile', 'map', -1);
    expect(visibleWidgets(moved, 'mobile').slice(-2)).toEqual(['map', 'region']);
    expect(ids(moved, 'desktop')).toEqual(ids(defaultHomeLayout(), 'desktop'));
  });

  it('끌어 놓기: 대상 카드 앞·뒤로', () => {
    const base = defaultHomeLayout();
    expect(visibleWidgets(placeWidget(base, 'desktop', 'map', 'account', 'before'), 'desktop')).toEqual(['map', 'account', 'calendar', 'next', 'region']);
    expect(visibleWidgets(placeWidget(base, 'desktop', 'account', 'map', 'after'), 'desktop')).toEqual(['calendar', 'next', 'region', 'map', 'account']);
    expect(placeWidget(base, 'desktop', 'map', 'map', 'before')).toBe(base);
  });
});

describe('크기와 줄 배치', () => {
  it('크기는 데스크톱 목록에만 있어요', () => {
    const layout = setWidgetSize(defaultHomeLayout(), 'region', 'L');
    expect(widgetSize(layout, 'region')).toBe('L');
    expect(layout.mobile).toEqual(defaultHomeLayout().mobile);
  });

  it('한 줄 12칸을 넘으면 다음 줄로 넘기고 차례를 바꾸지 않아요', () => {
    const layout = setWidgetSize(defaultHomeLayout(), 'account', 'L');
    const { rows, overflow } = resolveDesktopRows(layout);
    // 계정 5 + 캘린더 5 = 10, 다음 여행 4는 넘쳐요 → 둘째 줄 다음 여행 4 + 지역 3 + 지도 4 (큰 캘린더면 3줄이 돼서 한 줄짜리로)
    expect(rows.map((row) => row.map((item) => item.id))).toEqual([['account', 'calendar'], ['next', 'region', 'map']]);
    expect(overflow).toBe(false);
    // 다음 여행·지역까지 L이면 넘쳐요 (계정 5 + 캘린더 5 / 다음 여행 5 + 지역 5 / 지도)
    const more = resolveDesktopRows(setWidgetSize(setWidgetSize(layout, 'next', 'L'), 'region', 'L'));
    expect(more.overflow).toBe(true);
  });

  it('카드를 숨겨 2줄 안에 들어오면 넘치지 않아요', () => {
    let layout = setWidgetSize(defaultHomeLayout(), 'account', 'L');
    layout = setWidgetVisible(layout, 'desktop', 'next', false);
    const { rows, overflow } = resolveDesktopRows(layout);
    expect(rows).toHaveLength(2);
    expect(overflow).toBe(false);
  });

  it('모두 S면 한 줄에 4장, 보이는 5장은 2줄', () => {
    let layout = defaultHomeLayout();
    for (const id of HOME_WIDGET_IDS) layout = setWidgetSize(layout, id, 'S');
    const { rows, overflow } = resolveDesktopRows(layout);
    expect(rows.map((row) => row.length)).toEqual([4, 1]);
    expect(overflow).toBe(false);
  });

  it('모두 L이면 한 화면을 넘어요 (큰 캘린더 옆 줄은 1장)', () => {
    let layout = defaultHomeLayout();
    for (const id of HOME_WIDGET_IDS) layout = setWidgetSize(layout, id, 'L');
    const { rows, overflow } = resolveDesktopRows(layout);
    expect(rows.map((row) => row.length)).toEqual([2, 1, 2]);
    expect(overflow).toBe(true);
  });

  it('숨긴 카드는 자리를 차지하지 않고, 모두 숨기면 줄이 없어요', () => {
    let layout = defaultHomeLayout();
    for (const id of HOME_WIDGET_IDS) layout = setWidgetVisible(layout, 'desktop', id, false);
    expect(resolveDesktopRows(layout)).toEqual({ rows: [], overflow: false });
  });
});
