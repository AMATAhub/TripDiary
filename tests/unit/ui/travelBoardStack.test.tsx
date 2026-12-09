import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';

const stops: BoardStop[] = [
  { id: 's1', name: '이름 없는 곳', time: '19:44', photoCount: 1, day: '2026-10-10', dayLabel: '1일 차' },
  { id: 's2', name: '편의점', time: '20:09–20:10', photoCount: 3, day: '2026-10-10', dayLabel: '1일 차' },
];
const renderPhoto = (stop: BoardStop, index: number) => <span data-testid={`photo-${stop.id}`}>{`${stop.id}#${index}`}</span>;

/** jsdom에는 PointerEvent가 없어서 clientX를 직접 붙여요 */
function pointer(target: Element, type: string, clientX: number, clientY = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
  Object.assign(event, { pointerId: 1, pointerType: 'touch' });
  fireEvent(target, event);
}

describe('그림 지도 사진 더미', () => {
  afterEach(cleanup);
  it('사진이 여러 장인 곳은 뒤에 다음 사진들을 깔고, 몇 번째인지 보여요', () => {
    render(<TravelBoardMap stops={stops} renderPhoto={renderPhoto} stackPhotos label="지도" />);
    const shown = screen.getAllByTestId('photo-s2').map((node) => node.textContent);
    expect(shown).toEqual(expect.arrayContaining(['s2#0', 's2#1', 's2#2']));
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(screen.getAllByTestId('photo-s1')).toHaveLength(1);
  });

  it('옆으로 끌면 다음 사진으로 넘어가고, 그때는 누르기(방문 기록 열기)로 치지 않아요', () => {
    const onSelect = vi.fn();
    render(<TravelBoardMap stops={stops} renderPhoto={renderPhoto} stackPhotos onSelect={onSelect} label="지도" />);
    const button = screen.getByRole('button', { name: /2\. 편의점/ });
    pointer(button, 'pointerdown', 200);
    pointer(button, 'pointermove', 170);
    pointer(button, 'pointermove', 140);
    pointer(button, 'pointerup', 140);
    fireEvent.click(button);
    expect(screen.getByText('2/3')).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    // 살짝만 끌면 넘기지 않아요
    pointer(button, 'pointerdown', 200);
    pointer(button, 'pointermove', 185);
    pointer(button, 'pointerup', 185);
    expect(screen.getByText('2/3')).toBeTruthy();
  });

  it('세로로 움직이면 스크롤이라 넘기지 않고, 그냥 누르면 방문 기록을 열어요', () => {
    const onSelect = vi.fn();
    render(<TravelBoardMap stops={stops} renderPhoto={renderPhoto} stackPhotos onSelect={onSelect} label="지도" />);
    const button = screen.getByRole('button', { name: /2\. 편의점/ });
    pointer(button, 'pointerdown', 200, 0);
    pointer(button, 'pointermove', 195, 60);
    pointer(button, 'pointermove', 120, 80);
    pointer(button, 'pointerup', 120, 80);
    expect(screen.getByText('1/3')).toBeTruthy();
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith('s2');
  });

  it('Page Down·Page Up 키로도 넘기고, 화면 읽기에 몇 번째 사진인지 알려요', () => {
    render(<TravelBoardMap stops={stops} renderPhoto={renderPhoto} stackPhotos label="지도" />);
    const button = screen.getByRole('button', { name: /2\. 편의점/ });
    fireEvent.keyDown(button, { key: 'PageUp' });
    expect(screen.getByText('3/3')).toBeTruthy();
    expect(screen.getByText('편의점 사진 3/3')).toBeTruthy();
    fireEvent.keyDown(button, { key: 'PageDown' });
    expect(screen.getByText('1/3')).toBeTruthy();
  });

  it('stackPhotos가 없으면 예전처럼 대표 사진 한 장만 보여요', () => {
    render(<TravelBoardMap stops={stops} renderPhoto={renderPhoto} label="지도" />);
    expect(screen.getAllByTestId('photo-s2')).toHaveLength(1);
    expect(screen.queryByText('1/3')).toBeNull();
  });
});
