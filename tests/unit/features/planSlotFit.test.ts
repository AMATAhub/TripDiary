import { describe, expect, it } from 'vitest';
import { emptyRanges, fitToFree } from '@/features/plan/SlotPicker';

const h = (hours: number) => Math.round(hours * 60);
// 16:00–18:30 일 마무리 · 21:05–24:00 항공편
const busy = [
  { from: h(16), to: h(18.5) },
  { from: h(21) + 5, to: h(24) },
];

describe('손잡이로 끈 시간을 비어 있는 범위 안으로 맞춰요', () => {
  it('완료를 항공편 안(21:30)까지 끌면 항공편 시작 21:05에서 멈춰요', () => {
    expect(fitToFree(busy, h(18.5), h(21.5), 'to')).toEqual({ from: h(18.5), to: h(21) + 5 });
  });
  it('시작을 앞 일정 안(17:00)까지 끌면 그 일정 끝 18:30에서 멈춰요', () => {
    expect(fitToFree(busy, h(17), h(20), 'from')).toEqual({ from: h(18.5), to: h(20) });
  });
  it('일정을 건너뛰어 끌어도 가장 가까운 경계에서 멈춰요', () => {
    expect(fitToFree(busy, h(10), h(23), 'to')).toEqual({ from: h(10), to: h(16) });
    expect(fitToFree(busy, h(12), h(20), 'from')).toEqual({ from: h(18.5), to: h(20) });
  });
  it('겹치지 않으면 그대로, 5분보다 짧아지면 움직이지 않아요', () => {
    expect(fitToFree(busy, h(19), h(20), 'to')).toEqual({ from: h(19), to: h(20) });
    expect(fitToFree(busy, h(16), h(17), 'to')).toBeNull();
  });
});

describe('하루 중 빈 시간', () => {
  it('일정 사이 빈 시간만 (5분보다 짧은 틈은 빼요)', () => {
    const items = [
      { start: '16:00', end: '18:30' },
      { start: '18:32', end: '19:00' },
      { start: '21:05', end: '23:59' },
    ] as unknown as Parameters<typeof emptyRanges>[0];
    expect(emptyRanges(items)).toEqual([
      { from: 0, to: h(16) },
      { from: h(19), to: h(21) + 5 },
    ]);
  });
});
