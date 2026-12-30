/**
 * 사진 흐름 화면 부품 (엔진 없이 손으로 만든 TripFlow): 미리보기 타임라인, 흐름 지도(키보드·목록), 확인 질문.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CONFIDENCE_LABEL, applyOps } from '@/features/photoflow/flowEdit';
import { FlowPreview } from '@/features/photoflow/FlowPreview';
import { FlowReview } from '@/features/photoflow/FlowReview';
import { pendingReview } from '@/features/photoflow/flowEdit';
import { makePlace, makeTrip } from '../helpers/factories';
import { flowFixture } from '../helpers/photoFlowFixture';

beforeAll(() => {
  // jsdom에는 scrollIntoView가 없어요
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const trip = makeTrip({
  places: [makePlace('sensoji', { name: '센소지', lat: 35.7148, lng: 139.7967 }), makePlace('shibuya', { name: '시부야', lat: 35.659, lng: 139.7 }), makePlace('tower', { name: '도쿄타워', lat: 35.6586, lng: 139.7454 })],
});

function renderPreview(onOp = vi.fn(), onVisit = vi.fn()) {
  const edited = applyOps(flowFixture(), []);
  render(<FlowPreview edited={edited} trip={trip} firstDate="2026-11-20" dates={['2026-11-20', '2026-11-21', '2026-11-22']} thumbs={new Map()} visits={{}} onVisit={onVisit} onOp={onOp} />);
  return { onOp, onVisit };
}

describe('FlowPreview — "이렇게 다니셨어요"', () => {
  it('하루씩 머문 곳·이동·숙소·위치 없는 사진·들르지 않은 곳을 보여 줘요', () => {
    renderPreview();
    const day1 = screen.getByRole('region', { name: /^1일 차/ });
    expect(within(day1).getByRole('heading', { level: 4, name: /센소지/ })).toBeTruthy();
    expect(within(day1).getByText('약 9.2 km · 2시간 · 대중교통(추정)')).toBeTruthy();
    expect(within(day1).getByRole('heading', { level: 4, name: /이름 없는 곳\s*· 숙소\(추정\)/ })).toBeTruthy();
    // 위치 없는 사진은 머문 곳 목록 안 찍은 시각 자리에 놓여요
    expect(within(within(day1).getByRole('list', { name: /머문 곳$/ })).getByText('위치 없는 사진 1장 · 시각 순서로 놓았어요')).toBeTruthy();
    expect(within(day1).getByText('위치 없는 사진 1장은 장소 없이 찍은 시각 순서대로 이 날에 담아요')).toBeTruthy();
    expect(within(day1).getByText('들르지 않은 곳')).toBeTruthy();
    expect(day1.textContent).toContain('도쿄타워');
    expect(within(day1).getByText('계획대로')).toBeTruthy();
    // 확실하지 않은 제안 장소는 저장 전 확인을 받아요
    expect(within(day1).getByText('장소는 확인 뒤 연결해요')).toBeTruthy();
    expect(screen.getByRole('region', { name: /^2일 차/ })).toBeTruthy();
  });

  it('다녀옴 기본값: 확실하고 이름 있는 곳만 켜져 있어요', () => {
    const { onVisit } = renderPreview();
    const boxes = screen.getAllByRole('checkbox', { name: '다녀옴으로 남기기' }) as HTMLInputElement[];
    expect(boxes.map((box) => box.checked)).toEqual([true, false, false, false]);
    fireEvent.click(boxes[1] as HTMLInputElement);
    expect(onVisit).toHaveBeenCalledWith('p4', true);
  });

  it('신뢰도 칩을 누르면 근거를 펼쳐요', () => {
    renderPreview();
    const chip = screen.getAllByRole('button', { name: /신뢰도: 위치·시각 확실/ })[0] as HTMLElement;
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('담은 장소 ‘센소지’에서 80m 떨어져 있어요.')).toBeTruthy();
  });

  it('신뢰도 칩은 위치·시각 근거만 말하고, 장소가 맞는지는 이름(이름 없는 곳)으로 따로 보여요', () => {
    expect(CONFIDENCE_LABEL).toEqual({ high: '위치·시각 확실', medium: '위치 확실 · 시각 추정', low: '위치 확실 · 시각 확인 필요' });
    renderPreview();
    // 장소를 장담하는 말("확실해요")은 쓰지 않아요
    expect(screen.queryByText('확실해요')).toBeNull();
    const unnamed = screen.getAllByRole('listitem').find((item) => item.id === 'flow-stop-p7') as HTMLElement;
    expect(within(unnamed).getByRole('heading', { level: 4, name: /이름 없는 곳/ })).toBeTruthy();
    expect(within(unnamed).getByRole('button', { name: /^신뢰도: 위치·시각 확실/ })).toBeTruthy();
    const estimated = screen.getAllByRole('listitem').find((item) => item.id === 'flow-stop-p4') as HTMLElement;
    expect(within(estimated).getByRole('button', { name: /^신뢰도: 위치 확실 · 시각 추정/ })).toBeTruthy();
  });

  it('고치기: 나누기·합치기·장소·날짜를 사진 id로 알려 줘요', () => {
    const { onOp } = renderPreview();
    const first = screen.getAllByRole('listitem').find((item) => item.id === 'flow-stop-p1') as HTMLElement;
    fireEvent.click(within(first).getByRole('button', { name: '고치기' }));
    fireEvent.click(within(first).getByRole('button', { name: '3번째 사진부터 나누기' }));
    expect(onOp).toHaveBeenLastCalledWith({ kind: 'split', photoId: 'p3' });
    fireEvent.change(within(first).getByLabelText('날짜'), { target: { value: '2026-11-22' } });
    expect(onOp).toHaveBeenLastCalledWith({ kind: 'move-stop', photoId: 'p1', date: '2026-11-22' });
    fireEvent.change(within(first).getByLabelText('장소'), { target: { value: '' } });
    expect(onOp).toHaveBeenLastCalledWith({ kind: 'place', photoId: 'p1', place: null });

    const second = screen.getAllByRole('listitem').find((item) => item.id === 'flow-stop-p4') as HTMLElement;
    fireEvent.click(within(second).getByRole('button', { name: '고치기' }));
    fireEvent.click(within(second).getByRole('button', { name: '앞 머문 곳과 합치기' }));
    expect(onOp).toHaveBeenLastCalledWith({ kind: 'merge', photoId: 'p4' });
  });

  it('흐름 지도: 시간순 번호 목록이고, 사진을 누르면 아래 기록의 그곳으로 포커스해요', () => {
    renderPreview();
    const map = screen.getByRole('group', { name: '여행 전체 흐름 지도' });
    const order = within(map).getByRole('list', { name: '머문 곳 순서' });
    const buttons = within(order).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      '1. 센소지, 11월 20일 (금) 10:00–11:00, 사진 3장',
      '2. 시부야, 11월 20일 (금) 13:00, 사진 1장',
      '3. 이름 없는 곳 · 숙소(추정), 11월 20일 (금) 22:00, 사진 1장',
      '4. 이름 없는 곳, 11월 21일 (토) 09:00, 사진 1장',
    ]);
    // 이동은 목록 안 글로도: 같은 날은 추정 수단, 날이 바뀌면 밤을 지나요
    expect(order.textContent).toContain('다음 곳까지 약 9.2 km · 2시간 · 대중교통(추정)');
    expect(order.textContent).toContain('하룻밤 지나 다음 날로 이어져요');
    // 날 도장
    expect(map.textContent).toContain('1일 차');
    expect(map.textContent).toContain('2일 차');
    fireEvent.click(buttons[1] as HTMLElement);
    expect(document.activeElement?.id).toBe('flow-stop-p4');
    expect(buttons[1]?.getAttribute('aria-current')).toBe('true');
  });

  it('지도에 보일 날을 고르면 그날 머문 곳만 그려요', () => {
    renderPreview();
    fireEvent.change(screen.getByLabelText('지도에 보일 날'), { target: { value: '2026-11-21' } });
    const map = screen.getByRole('group', { name: '11월 21일 (토) 흐름 지도' });
    expect(within(map).getAllByRole('button').filter((button) => button.dataset.flowStop !== undefined)).toHaveLength(1);
  });
});

describe('FlowReview — 애매한 것만', () => {
  it('새벽·여러 후보·기기 시계·확인할 장소에 답하면 알려 줘요', () => {
    const edited = applyOps(flowFixture(), []);
    const items = pendingReview(edited, { answered: new Set(), deviceOffsets: {} });
    const actions = { answer: vi.fn(), onOp: vi.fn(), setLateNightMode: vi.fn(), setDeviceOffset: vi.fn() };
    render(<FlowReview items={items} thumbs={new Map()} firstPhotoOf={(id) => (id === 'c' ? 'p5' : undefined)} hints={new Map()} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: '전날로' }));
    expect(actions.setLateNightMode).toHaveBeenCalledWith('previous-day');
    fireEvent.click(screen.getByRole('button', { name: '호텔 · 40m' }));
    expect(actions.onOp).toHaveBeenCalledWith({ kind: 'place', photoId: 'p5', place: { id: 'hotel', name: '호텔', meters: 40 } });
    expect(actions.answer).toHaveBeenCalledWith('place:c');
    fireEvent.click(screen.getByRole('button', { name: '−1시간 맞추기' }));
    expect(actions.setDeviceOffset).toHaveBeenCalledWith('Canon EOS', -60);
    fireEvent.click(screen.getByRole('button', { name: '맞아요' }));
    expect(actions.onOp).toHaveBeenCalledWith({ kind: 'confirm', photoId: 'p4' });
    expect(actions.answer).toHaveBeenCalledWith('confirm:p4');
  });

  it('같은 곳이었는지 물어 같은 곳이면 합치고, 아니면 답만 남겨요', () => {
    const [before, after] = flowFixture().days[0]?.stops ?? [];
    if (!before || !after) throw new Error('머문 곳이 있어야 해요');
    const actions = { answer: vi.fn(), onOp: vi.fn(), setLateNightMode: vi.fn(), setDeviceOffset: vi.fn() };
    render(<FlowReview items={[{ kind: 'same-place', key: 'same:p4', before, after, meters: 204, minutes: 30 }]} thumbs={new Map()} firstPhotoOf={() => undefined} hints={new Map()} actions={actions} />);
    expect(screen.getByText(/약 200m 떨어진 곳에서 30분 뒤에/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '같은 곳이에요' }));
    expect(actions.onOp).toHaveBeenCalledWith({ kind: 'merge', photoId: 'p4' });
    expect(actions.answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '다른 곳이에요' }));
    expect(actions.answer).toHaveBeenCalledWith('same:p4');
  });

  it('남은 것이 없으면 마쳤다고 알려요', () => {
    render(<FlowReview items={[]} thumbs={new Map()} firstPhotoOf={() => undefined} hints={new Map()} actions={{ answer: vi.fn(), onOp: vi.fn(), setLateNightMode: vi.fn(), setDeviceOffset: vi.fn() }} />);
    expect(screen.getByText(/확인할 것을 모두 마쳤어요/)).toBeTruthy();
  });
});
