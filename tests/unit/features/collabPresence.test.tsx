/**
 * 같이 편집 — 편집 중 표시 (docs/design/collab.md 7장).
 * - 경로 규칙(칸·줄), 이름표·설명 글자, 멤버 색 토큰
 * - 칸에 들어가면 내 경로를 보내고, 나가면 잠깐 뒤(BLUR_DELAY) null, 사라지면 바로 null
 * - 다른 멤버가 고치는 칸에만 테두리·이름표·설명, 같이 쓰지 않는 여행에서는 아무것도 하지 않아요
 * - 움직임 줄이기면 사라질 때 기다리지 않아요
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider, fieldPath, presenceColor } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { getCollab, resetCollab, setCollabAccess, setTripMembers, setTripPresence } from '@/data/supabase/collabState';
import { PRESENCE_COLORS } from '@/domain/collab';
import { BLUR_DELAY, LEAVE_MS, PresenceCell, PresenceScope, usePresenceHold, usePresenceRow } from '@/features/collab-presence';
import { attachSender, blurField, focusField, holdBase, releaseField, resetPresenceFocus } from '@/features/collab-presence/focus';
import { colorVar, describeText, editorsOfCell, editorsOfRow, sameFieldText, tagText } from '@/features/collab-presence/model';
import { setFakeNow } from '@/platform/clock';
import { TextField } from '@/ui';

const ROOT = join(__dirname, '..', '..', '..');
const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const MINJI = 'bbbbbbbb-0000-4000-8000-000000000002';
const JUNHO = 'cccccccc-0000-4000-8000-000000000003';
const NOW = '2026-11-30T00:00:00.000Z';
const TRIP = 'tr';

function editor(userId: string, nickname: string, field: string | null) {
  return { userId, nickname, color: presenceColor(userId), field };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetPresenceFocus();
  resetCollab(null);
  setCollabAccess({});
  setFakeNow(null);
});

describe('경로·글자 규칙', () => {
  it('fieldPath로 표의 경로를 만들어요', () => {
    expect(fieldPath('trip', 'name')).toBe('trip.name');
    expect(fieldPath('places', 'p1', 'name')).toBe('places.p1.name');
    expect(fieldPath('schedule', 's1', 'time')).toBe('schedule.s1.time');
    expect(fieldPath('visits', 'v1', 'memo')).toBe('visits.v1.memo');
    expect(fieldPath('notes', '2026-12-01', 'text')).toBe('notes.2026-12-01.text');
    expect(fieldPath('expenses', 'e1')).toBe('expenses.e1');
    expect(fieldPath('packing', 'k1')).toBe('packing.k1');
  });

  it('칸 모드는 경로가 같은 사람만, 줄 모드는 그 항목과 아래 칸(칸으로 그려지지 않은 것)만이에요', () => {
    const others = [editor(MINJI, '민지', 'schedule.s1.time'), editor(JUNHO, '준호', 'schedule.s10.name'), editor(OWNER, '주인', null)];
    expect(editorsOfCell(others, 'schedule.s1.time').map((entry) => entry.nickname)).toEqual(['민지']);
    expect(editorsOfCell(others, null)).toEqual([]);
    // s1 줄은 s10 칸을 잡지 않아요 (점까지 맞춰요)
    expect(editorsOfRow(others, 'schedule.s1', new Set()).map((entry) => entry.nickname)).toEqual(['민지']);
    expect(editorsOfRow(others, 'schedule.s1', new Set(['schedule.s1.time']))).toEqual([]);
    expect(editorsOfRow([editor(MINJI, '민지', 'expenses.e1')], 'expenses.e1', new Set()).length).toBe(1);
  });

  it('이름표는 "민지", 둘이면 "민지 +1". 설명과 같은 칸 안내 문구', () => {
    const one = [editor(MINJI, '민지', 'x')];
    const two = [...one, editor(JUNHO, '준호', 'x')];
    expect(tagText(one)).toBe('민지');
    expect(tagText(two)).toBe('민지 +1');
    expect(describeText(one)).toBe('민지님이 편집 중이에요');
    expect(describeText(two)).toBe('민지님, 준호님이 편집 중이에요');
    expect(sameFieldText(one)).toBe('민지님도 이 칸을 고치고 있어요. 나중에 저장한 값이 남아요.');
  });

  it('멤버 색은 --presence-1~6 토큰으로만 그려요', () => {
    for (const token of PRESENCE_COLORS) expect(colorVar(token)).toBe(`var(${token})`);
    expect(colorVar(presenceColor(MINJI))).toMatch(/^var\(--presence-[1-6]\)$/);
    expect(colorVar('red; background: url(x)')).toBe('var(--presence-6)');
  });
});

describe('내 편집 경로 보내기 (focus.ts)', () => {
  beforeEach(() => vi.useFakeTimers());

  it('들어가면 바로, 나가면 잠깐 뒤 null. 옆 칸으로 옮기면 null이 끼지 않아요', () => {
    const sent: (string | null)[] = [];
    attachSender(TRIP, (field) => sent.push(field));
    focusField(TRIP, 'a');
    expect(sent).toEqual(['a']);
    blurField(TRIP, 'a');
    focusField(TRIP, 'b');
    vi.advanceTimersByTime(BLUR_DELAY + 10);
    expect(sent).toEqual(['a', 'b']);
    blurField(TRIP, 'b');
    expect(sent).toEqual(['a', 'b']);
    vi.advanceTimersByTime(BLUR_DELAY);
    expect(sent).toEqual(['a', 'b', null]);
  });

  it('칸이 사라지면 바로 풀고, 대화상자 경로(base)가 있으면 거기로 돌아가요', () => {
    const sent: (string | null)[] = [];
    attachSender(TRIP, (field) => sent.push(field));
    const release = holdBase(TRIP, 'expenses.e1');
    focusField(TRIP, 'expenses.e1.amount');
    releaseField(TRIP, 'expenses.e1.amount');
    expect(sent).toEqual(['expenses.e1', 'expenses.e1.amount', 'expenses.e1']);
    release();
    expect(sent.at(-1)).toBeNull();
  });

  it('보내는 곳이 붙기 전에 들어간 칸(autoFocus)도 붙을 때 보내요. 같은 여행 scope 하나가 떨어지면 남은 곳으로 다시 보내요', () => {
    focusField(TRIP, 'a');
    const first: (string | null)[] = [];
    const second: (string | null)[] = [];
    const detachFirst = attachSender(TRIP, (field) => first.push(field));
    attachSender(TRIP, (field) => second.push(field));
    expect(first).toEqual(['a']);
    detachFirst();
    vi.advanceTimersByTime(1);
    expect(second).toEqual(['a']);
  });
});

describe('편집 중 표시 (화면)', () => {
  let store: AppStore;
  beforeEach(async () => {
    setFakeNow(new Date(NOW));
    store = new AppStore(new MemoryRepository());
    await store.init();
    act(() => resetCollab(ME));
  });

  function wrap(children: ReactNode) {
    return <StoreProvider store={store}>{children}</StoreProvider>;
  }

  function shareTrip() {
    act(() => {
      setCollabAccess({ [TRIP]: { ownerId: OWNER, role: 'editor' } });
      setTripMembers(TRIP, {
        status: 'ready',
        list: [
          { userId: ME, nickname: '나', role: 'editor', isMe: true, color: presenceColor(ME) },
          { userId: MINJI, nickname: '민지', role: 'editor', isMe: false, color: presenceColor(MINJI) },
          { userId: JUNHO, nickname: '준호', role: 'owner', isMe: false, color: presenceColor(JUNHO) },
        ],
      });
    });
  }

  function others(peers: { userId: string; field: string | null }[]) {
    act(() => setTripPresence(TRIP, peers.map((peer) => ({ ...peer, at: NOW }))));
  }

  function NameCell({ path = 'places.p1.name' }: { path?: string | null }) {
    const [value, setValue] = useState('');
    return (
      <PresenceCell path={path}>
        <TextField label="장소 이름" value={value} onChange={setValue} hint="짧게 적어요" />
      </PresenceCell>
    );
  }

  function Row({ path, report }: { path: string; report?: boolean }) {
    const row = usePresenceRow<HTMLDivElement>(path, { report });
    return (
      <div ref={row.ref} className={row.className} style={row.style} {...row.props} data-testid="row">
        <button type="button">줄 버튼</button>
        {row.overlay}
        {row.description}
      </div>
    );
  }

  const frameOf = (element: HTMLElement) => element.closest('[data-presence]') as HTMLElement | null;

  it('같이 쓰지 않는 여행: 실시간을 열지 않고, 포커스해도 보내지 않고, 표시도 없어요', () => {
    const view = render(wrap(<PresenceScope tripId={TRIP}><NameCell /><Row path="packing.k1" report /></PresenceScope>));
    others([{ userId: MINJI, field: 'places.p1.name' }]);
    expect(getCollab().open).toEqual({});
    fireEvent.focus(screen.getByLabelText('장소 이름'));
    expect(getCollab().editing).toBeNull();
    expect(view.container.querySelector('[data-presence]')).toBeNull();
    expect(view.container.querySelector('[data-presence-tag]')).toBeNull();
  });

  it('다른 멤버가 같은 경로를 고치면 칸에 색 테두리·이름표·설명이 붙고, 다른 칸이면 붙지 않아요', () => {
    shareTrip();
    render(wrap(<PresenceScope tripId={TRIP}><NameCell /><NameCell path="places.p1.note" /></PresenceScope>));
    expect(getCollab().open).toEqual({ [TRIP]: 1 });
    others([{ userId: MINJI, field: 'places.p1.name' }]);
    const [name, note] = screen.getAllByRole('textbox') as [HTMLElement, HTMLElement];
    const frame = frameOf(name)!;
    expect(frame.dataset.presence).toBe('cell');
    expect(frame.dataset.presencePath).toBe('places.p1.name');
    expect(frame.hasAttribute('data-presence-active')).toBe(true);
    expect(frame.style.getPropertyValue('--presence-color')).toBe(`var(${presenceColor(MINJI)})`);
    const tag = frame.querySelector('[data-presence-tag]')!;
    expect(tag.textContent).toBe('민지');
    expect(tag.getAttribute('aria-hidden')).toBe('true');
    // 원래 hint 설명은 그대로 두고 편집 중 설명을 더해요
    const ids = name.getAttribute('aria-describedby')!.split(' ');
    expect(ids.length).toBe(2);
    expect(document.getElementById(ids[1]!)?.textContent).toBe('민지님이 편집 중이에요');
    expect(frameOf(note)!.hasAttribute('data-presence-active')).toBe(false);
    expect(note.getAttribute('aria-describedby')!.split(' ').length).toBe(1);

    // 둘이 고치면 "민지 +1"
    others([{ userId: MINJI, field: 'places.p1.name' }, { userId: JUNHO, field: 'places.p1.name' }]);
    expect(frame.querySelector('[data-presence-tag]')!.textContent).toBe('민지 +1');
  });

  it('칸에 들어가면 내 경로를 보내고, 나가면 잠깐 뒤 null, 칸이 사라지면 바로 null. 내 칸에는 테두리를 그리지 않아요', () => {
    shareTrip();
    vi.useFakeTimers();
    const view = render(wrap(<PresenceScope tripId={TRIP}><NameCell /></PresenceScope>));
    act(() => vi.advanceTimersByTime(1)); // 보내는 곳이 붙어요(effect)
    const input = screen.getByLabelText('장소 이름');
    fireEvent.focus(input);
    expect(getCollab().editing).toEqual({ tripId: TRIP, field: 'places.p1.name' });
    expect(frameOf(input)!.hasAttribute('data-presence-active')).toBe(false);
    fireEvent.blur(input);
    expect(getCollab().editing?.field).toBe('places.p1.name');
    act(() => vi.advanceTimersByTime(BLUR_DELAY + 1));
    expect(getCollab().editing).toEqual({ tripId: TRIP, field: null });

    fireEvent.focus(input);
    expect(getCollab().editing?.field).toBe('places.p1.name');
    view.rerender(wrap(<PresenceScope tripId={TRIP}>{null}</PresenceScope>));
    expect(getCollab().editing).toEqual({ tripId: TRIP, field: null });
  });

  it('같은 칸을 나도 고치면 칸 아래에 안내 한 줄이 나와요 (설명에 들어가 있어 따로 읽지 않아요)', () => {
    shareTrip();
    render(wrap(<PresenceScope tripId={TRIP}><NameCell /></PresenceScope>));
    others([{ userId: MINJI, field: 'places.p1.name' }]);
    const input = screen.getByLabelText('장소 이름');
    expect(document.querySelector('[data-presence-same]')).toBeNull();
    fireEvent.focus(input);
    const same = document.querySelector('[data-presence-same]')!;
    expect(same.textContent).toBe('민지님도 이 칸을 고치고 있어요. 나중에 저장한 값이 남아요.');
    expect(same.getAttribute('aria-hidden')).toBe('true');
  });

  it('새 항목(경로 null)은 보내지도 그리지도 않아요', () => {
    shareTrip();
    render(wrap(<PresenceScope tripId={TRIP}><NameCell path={null} /></PresenceScope>));
    fireEvent.focus(screen.getByLabelText('장소 이름'));
    expect(getCollab().editing?.field ?? null).toBeNull();
    expect(document.querySelector('[data-presence]')).toBeNull();
  });

  it('줄 모드: 아래 칸이 칸으로 그려져 있지 않으면 줄에, 칸이 열리면 칸에만 그려요', () => {
    shareTrip();
    const view = render(wrap(<PresenceScope tripId={TRIP}><Row path="schedule.s1" /></PresenceScope>));
    others([{ userId: MINJI, field: 'schedule.s1.time' }]);
    const row = screen.getByTestId('row');
    expect(row.dataset.presence).toBe('row');
    expect(row.hasAttribute('data-presence-active')).toBe(true);
    expect(document.getElementById(row.getAttribute('aria-describedby')!)?.textContent).toBe('민지님이 편집 중이에요');

    view.rerender(wrap(<PresenceScope tripId={TRIP}><Row path="schedule.s1" /><NameCell path="schedule.s1.time" /></PresenceScope>));
    // 줄 표시는 흐려지며 빠지고(LEAVE_MS), 설명은 바로 빠져요
    expect(screen.getByTestId('row').hasAttribute('data-presence-leaving')).toBe(true);
    expect(screen.getByTestId('row').hasAttribute('aria-describedby')).toBe(false);
    expect(frameOf(screen.getByLabelText('장소 이름'))!.hasAttribute('data-presence-active')).toBe(true);
  });

  it('줄 모드 report: 줄 안에 포커스가 있는 동안 그 줄 경로를 보내요 (준비물)', () => {
    shareTrip();
    vi.useFakeTimers();
    render(wrap(<PresenceScope tripId={TRIP}><Row path="packing.k1" report /></PresenceScope>));
    act(() => vi.advanceTimersByTime(1));
    const button = screen.getByRole('button', { name: '줄 버튼' });
    fireEvent.focus(button);
    expect(getCollab().editing?.field).toBe('packing.k1');
    fireEvent.blur(button);
    act(() => vi.advanceTimersByTime(BLUR_DELAY + 1));
    expect(getCollab().editing?.field).toBeNull();
  });

  it('대화상자 경로(usePresenceHold): 열린 동안 그 항목을 편집 중으로 둬요', () => {
    shareTrip();
    function Hold() {
      usePresenceHold('expenses.e1');
      return null;
    }
    const view = render(wrap(<PresenceScope tripId={TRIP}><Hold /></PresenceScope>));
    expect(getCollab().editing).toEqual({ tripId: TRIP, field: 'expenses.e1' });
    view.rerender(wrap(<PresenceScope tripId={TRIP}>{null}</PresenceScope>));
    expect(getCollab().editing?.field ?? null).toBeNull();
  });

  it('같은 여행 scope 안에 또 두면 실시간을 한 번만 열어요', () => {
    shareTrip();
    render(wrap(<PresenceScope tripId={TRIP}><PresenceScope tripId={TRIP}><NameCell /></PresenceScope></PresenceScope>));
    expect(getCollab().open).toEqual({ [TRIP]: 1 });
  });

  it('사라질 때: 보통은 LEAVE_MS 동안 흐려진 뒤 지우고, 움직임 줄이기면 바로 지워요', () => {
    shareTrip();
    vi.useFakeTimers();
    render(wrap(<PresenceScope tripId={TRIP}><NameCell /></PresenceScope>));
    others([{ userId: MINJI, field: 'places.p1.name' }]);
    const frame = frameOf(screen.getByLabelText('장소 이름'))!;
    others([]);
    expect(frame.hasAttribute('data-presence-leaving')).toBe(true);
    expect(frame.querySelector('[data-presence-tag]')).not.toBeNull();
    // 설명은 바로 빠져요 (지금 편집 중이 아니에요)
    expect(screen.getByLabelText('장소 이름').getAttribute('aria-describedby')!.split(' ').length).toBe(1);
    act(() => vi.advanceTimersByTime(LEAVE_MS + 1));
    expect(frame.hasAttribute('data-presence-active')).toBe(false);
    expect(frame.querySelector('[data-presence-tag]')).toBeNull();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
    others([{ userId: MINJI, field: 'places.p1.name' }]);
    expect(frame.hasAttribute('data-presence-active')).toBe(true);
    others([]);
    expect(frame.hasAttribute('data-presence-active')).toBe(false);
    expect(frame.hasAttribute('data-presence-leaving')).toBe(false);
    expect(frame.querySelector('[data-presence-tag]')).toBeNull();
  });
});

describe('토큰·스타일', () => {
  const tokens = readFileSync(join(ROOT, 'src/ui/tokens.css'), 'utf8');
  const css = readFileSync(join(ROOT, 'src/features/collab-presence/presence.module.css'), 'utf8');

  function block(selector: string): Record<string, string> {
    const start = tokens.indexOf(`${selector} {`);
    const end = tokens.indexOf('}', start);
    const out: Record<string, string> = {};
    for (const match of tokens.slice(start, end).matchAll(/(--presence-[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[match[1]!] = match[2]!;
    return out;
  }
  function luminance(hex: string): number {
    const n = parseInt(hex.slice(1), 16);
    const channel = (value: number) => {
      const s = value / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  it('--presence-1~6·--presence-ink가 라이트·다크에 있고, 이름표 글자 대비가 4.5:1 이상이에요', () => {
    for (const selector of [':root', ":root[data-theme='dark']"]) {
      const values = block(selector);
      expect(Object.keys(values).sort()).toEqual([...PRESENCE_COLORS, '--presence-ink'].sort());
      for (const token of PRESENCE_COLORS) expect(contrast(values[token]!, values['--presence-ink']!), `${selector} ${token}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('움직임 줄이기에서는 표시 애니메이션을 끄고, 색은 --presence-color(토큰)로만 그려요', () => {
    const reduce = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduce).toContain('.tag');
    expect(reduce).toContain('animation: none');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
  });
});
