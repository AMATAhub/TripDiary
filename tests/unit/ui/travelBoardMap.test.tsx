/**
 * 그림 여행 지도(TravelBoardMap): 시간순 번호 목록, 이동 글, 키보드(화살표·Home·End), 한 번에 하나만 탭 자리, 꾸밈은 숨김.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardMove } from '@/features/photoflow/boardMove';
import { type BoardMove, type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';

afterEach(cleanup);

const STOPS: BoardStop[] = [
  { id: 'a', name: '기요미즈데라', time: '09:10–09:40', photoCount: 2, day: '2026-11-04', dayLabel: '1일 차', daySub: '11월 4일' },
  { id: 'b', name: '산넨자카', time: '10:30', photoCount: 1, day: '2026-11-04', dayLabel: '1일 차', daySub: '11월 4일' },
  { id: 'c', name: '이름 없는 곳', time: '21:40 – 다음 날 00:30', photoCount: 2, lodging: true, day: '2026-11-04', dayLabel: '1일 차', daySub: '11월 4일' },
  { id: 'd', name: '아라시야마', time: '15:00', photoCount: 3, day: '2026-11-05', dayLabel: '2일 차', daySub: '11월 5일' },
];
const MOVES: (BoardMove | undefined)[] = [
  { mode: 'walk', text: '약 0.4 km · 50분 · 걸어서(추정)' },
  { mode: 'transit', text: '약 3.1 km · 40분 · 대중교통(추정)' },
  { mode: 'night', text: '하룻밤 지나 다음 날로 이어져요' },
];

function renderBoard(onSelect = vi.fn(), selectedId: string | null = null) {
  render(<TravelBoardMap label="교토 흐름 지도" stops={STOPS} moves={MOVES} seed="demo-kyoto" selectedId={selectedId} onSelect={onSelect} renderPhoto={(stop) => <img src={`/p/${stop.id}.jpg`} alt="" />} />);
  const map = screen.getByRole('group', { name: '교토 흐름 지도' });
  const list = within(map).getByRole('list', { name: '머문 곳 순서' });
  return { map, list, buttons: within(list).getAllByRole('button'), onSelect };
}

describe('TravelBoardMap', () => {
  it('시간순 번호 목록: "1. 기요미즈데라, 09:10–09:40, 사진 2장"', () => {
    const { list, buttons } = renderBoard();
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      '1. 기요미즈데라, 09:10–09:40, 사진 2장',
      '2. 산넨자카, 10:30, 사진 1장',
      '3. 이름 없는 곳 · 숙소(추정), 21:40 – 다음 날 00:30, 사진 2장',
      '4. 아라시야마, 15:00, 사진 3장',
    ]);
    // 이동 스티커의 글은 목록 안에
    const items = within(list).getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('다음 곳까지 약 0.4 km · 50분 · 걸어서(추정)');
    expect(items[2]?.textContent).toContain('하룻밤 지나 다음 날로 이어져요');
    expect(items[3]?.textContent).not.toContain('다음 곳까지');
  });

  it('꾸밈(SVG 그림)은 화면 읽기에서 숨기고, 날 도장·출발·도착을 그려요', () => {
    const { map } = renderBoard();
    const art = map.querySelector('svg');
    expect(art?.getAttribute('aria-hidden')).toBe('true');
    expect(art?.textContent).toContain('1일 차');
    expect(art?.textContent).toContain('2일 차');
    expect(art?.textContent).toContain('출발');
    expect(art?.textContent).toContain('도착');
    // 사진 이름표·번호는 버튼 이름에 이미 있어서 숨기고, 버튼은 그 위를 덮는 빈 버튼이에요(보이는 글과 이름이 어긋나지 않게)
    for (const button of map.querySelectorAll('[data-flow-stop]')) expect(button.textContent).toBe('');
    for (const item of map.querySelectorAll('li')) {
      const shown = [...item.querySelectorAll(':scope > div > :not(button)')];
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((node) => node.getAttribute('aria-hidden') === 'true')).toBe(true);
    }
    expect(screen.getByText('실제 거리·방향이 아니라 시간 순서대로 그린 그림 지도예요')).toBeTruthy();
  });

  it('화살표·Home·End로 옮겨 가고, 탭 자리는 하나예요', () => {
    const { buttons, onSelect } = renderBoard();
    const [a, b, c, d] = buttons as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1]);
    act(() => a.focus());
    fireEvent.keyDown(a, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(b);
    fireEvent.keyDown(b, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(c);
    fireEvent.keyDown(c, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(b);
    fireEvent.keyDown(b, { key: 'End' });
    expect(document.activeElement).toBe(d);
    fireEvent.keyDown(d, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(d);
    fireEvent.keyDown(d, { key: 'Home' });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(a, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(a);
    fireEvent.keyDown(c, { key: 'End' });
    expect(within(screen.getByRole('list', { name: '머문 곳 순서' })).getAllByRole('button').map((button) => button.tabIndex)).toEqual([-1, -1, -1, 0]);
    fireEvent.click(b);
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('고른 곳은 aria-current이고 탭 자리가 그곳이에요', () => {
    const { buttons } = renderBoard(vi.fn(), 'c');
    expect(buttons[2]?.getAttribute('aria-current')).toBe('true');
    expect(buttons[2]?.tabIndex).toBe(0);
    expect(buttons.filter((button) => button.getAttribute('aria-current'))).toHaveLength(1);
  });

  it('같은 씨앗이면 다시 그려도 같은 모양', () => {
    const { map } = renderBoard();
    const first = `${map.querySelector('svg')?.outerHTML}${map.querySelector('ol')?.outerHTML}`;
    cleanup();
    const again = renderBoard();
    expect(`${again.map.querySelector('svg')?.outerHTML}${again.map.querySelector('ol')?.outerHTML}`).toBe(first);
  });

  it('100곳도 그려요', () => {
    const many: BoardStop[] = Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, name: `곳 ${i}`, time: '10:00', photoCount: 1, day: `d${Math.floor(i / 7)}`, dayLabel: `${Math.floor(i / 7) + 1}일 차` }));
    render(<TravelBoardMap label="긴 여행" stops={many} renderPhoto={() => null} />);
    expect(within(screen.getByRole('list', { name: '머문 곳 순서' })).getAllByRole('button')).toHaveLength(100);
  });

  it('머문 곳이 없으면 안내 문구', () => {
    render(<TravelBoardMap label="흐름 지도" stops={[]} renderPhoto={() => null} />);
    expect(screen.getByText('위치가 있는 사진이 없어 지도에 놓을 곳이 없어요')).toBeTruthy();
  });
});

describe('boardMove', () => {
  it('같은 날은 추정 수단, 날이 바뀌면 밤, 기록 없이 멀면 비행', () => {
    expect(boardMove({ km: 1.8, minutes: 120, mode: 'walk' }, false)).toEqual({ mode: 'walk', text: '약 1.8 km · 2시간 · 걸어서(추정)' });
    expect(boardMove({ km: 0.02, minutes: 600, mode: 'unknown' }, true)).toEqual({ mode: 'night', text: '하룻밤 지나 다음 날로 이어져요' });
    expect(boardMove({ km: 1200, minutes: 150, mode: 'flight' }, true)?.mode).toBe('flight');
    const seoul = { lat: 37.5665, lng: 126.978 };
    expect(boardMove(undefined, true, { from: seoul, to: { lat: 35.6762, lng: 139.6503 } })?.text).toMatch(/^약 1\d{3} km · 비행\(추정\)$/);
    // 500km가 안 돼도 바다를 건너면 비행 (엔진과 같은 규칙)
    expect(boardMove(undefined, true, { from: seoul, to: { lat: 33.4996, lng: 126.5312 } })?.mode).toBe('flight');
    expect(boardMove(undefined, true, { from: seoul, to: { lat: 35.1796, lng: 129.0756 } })?.mode).toBe('night');
    expect(boardMove(undefined, true, { from: seoul, to: { lat: 37.57, lng: 126.99 } })).toEqual({ mode: 'night', text: '하룻밤 지나 다음 날로 이어져요' });
    expect(boardMove(undefined, false)).toBeUndefined();
    expect(boardMove({ km: 12.4, minutes: 600, mode: 'drive' }, true)?.text).toBe('하룻밤 지나 다음 날로 이어져요 · 약 12 km');
  });
});
