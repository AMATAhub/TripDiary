/**
 * 갈아 끼우는 화면 조각(src/parts): 저장값 읽기, 우선순위(주소 > 고른 값 > 기본), 고르면 화면이 바로 바뀌는지.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FEATURE_FLAGS, PARTS_KEY, UI_PARTS, parseChoice, resetParts, resolveFlag, resolveSkin, setAllSkins, setFlag, setSkin, skinFromSearch, skinned, useFlag } from '@/parts';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('목록', () => {
  it('조각·플래그 id는 겹치지 않아요', () => {
    expect(new Set(UI_PARTS.map((part) => part.id)).size).toBe(UI_PARTS.length);
    expect(new Set(FEATURE_FLAGS.map((flag) => flag.id)).size).toBe(FEATURE_FLAGS.length);
  });
});

describe('parseChoice', () => {
  it('모르는 id·값과 깨진 글은 버려요', () => {
    expect(parseChoice('{oops')).toEqual({ skins: {}, flags: {} });
    expect(parseChoice(JSON.stringify({ skins: { 'home.next': 'classic', 'nope.part': 'classic', 'plan.summary': 'neon' }, flags: { 'diary.tabs': false, 'home.firstDay': 'yes', 'diary.summary': false } }))).toEqual({
      skins: { 'home.next': 'classic' },
      // 지운 플래그(diary.summary, 다이어리 숫자 요약)가 저장값에 남아 있어도 버려요
      flags: { 'diary.tabs': false },
    });
  });
});

describe('resolveSkin · resolveFlag', () => {
  it('주소(?ui=) > 고른 값 > 기본(새 디자인)', () => {
    const choice = { skins: { 'home.next': 'classic' as const }, flags: {} };
    expect(resolveSkin('plan.summary', choice)).toBe('tripi');
    expect(resolveSkin('home.next', choice)).toBe('classic');
    expect(resolveSkin('home.next', choice, '?ui=tripi')).toBe('tripi');
    expect(resolveSkin('plan.summary', choice, '?debug=1&ui=classic')).toBe('classic');
    expect(skinFromSearch('?ui=rainbow')).toBeNull();
  });

  it('플래그는 고른 값이 없으면 처음 값', () => {
    expect(resolveFlag('home.firstDay', { skins: {}, flags: {} })).toBe(true);
    expect(resolveFlag('home.firstDay', { skins: {}, flags: { 'home.firstDay': false } })).toBe(false);
  });
});

describe('저장과 화면 반영', () => {
  const Classic = () => <p>옛 카드</p>;
  const Tripi = () => <p>새 카드</p>;
  const Card = skinned('home.next', { classic: Classic, tripi: Tripi });
  function FlagProbe() {
    return <p>{useFlag('diary.tabs') ? '전환 켬' : '전환 끔'}</p>;
  }

  it('고르면 바로 바뀌고, 처음 값과 같으면 저장하지 않아요', () => {
    render(
      <>
        <Card />
        <FlagProbe />
      </>,
    );
    expect(screen.getByText('새 카드')).toBeTruthy();
    expect(screen.getByText('전환 켬')).toBeTruthy();

    act(() => setSkin('home.next', 'classic'));
    expect(screen.getByText('옛 카드')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(PARTS_KEY) ?? '{}')).toEqual({ skins: { 'home.next': 'classic' }, flags: {} });

    act(() => setFlag('diary.tabs', false));
    expect(screen.getByText('전환 끔')).toBeTruthy();

    act(() => setSkin('home.next', 'tripi'));
    act(() => setFlag('diary.tabs', true));
    expect(screen.getByText('새 카드')).toBeTruthy();
    expect(window.localStorage.getItem(PARTS_KEY)).toBeNull();
  });

  it('모두 옛 디자인 → 처음대로', () => {
    render(<Card />);
    act(() => setAllSkins('classic'));
    expect(screen.getByText('옛 카드')).toBeTruthy();
    expect(Object.keys(parseChoice(window.localStorage.getItem(PARTS_KEY)).skins)).toHaveLength(UI_PARTS.length);
    act(() => resetParts());
    expect(screen.getByText('새 카드')).toBeTruthy();
  });
});
