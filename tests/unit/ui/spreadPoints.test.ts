import { describe, expect, it } from 'vitest';
import { MARKER_GAP, spreadPoints } from '@/ui/spreadPoints';

const minDistance = (points: { x: number; y: number }[]) => {
  let min = Infinity;
  for (let i = 0; i < points.length; i += 1) for (let j = i + 1; j < points.length; j += 1) min = Math.min(min, Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y));
  return min;
};

describe('spreadPoints', () => {
  it('멀리 있는 점은 그대로 둬요', () => {
    const input = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    expect(spreadPoints(input)).toEqual(input);
  });
  it('같은 자리의 점들을 최소 간격 이상으로 벌려요', () => {
    const output = spreadPoints([{ x: 50, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 50 }]);
    expect(minDistance(output)).toBeGreaterThanOrEqual(MARKER_GAP - 0.5);
  });
  it('가까운 점들도 벌리고 입력은 바꾸지 않아요', () => {
    const input = [{ x: 10, y: 10 }, { x: 18, y: 12 }, { x: 25, y: 9 }];
    const copy = structuredClone(input);
    const output = spreadPoints(input);
    expect(input).toEqual(copy);
    expect(minDistance(output)).toBeGreaterThanOrEqual(MARKER_GAP - 0.5);
  });
  it('점이 0~1개여도 안전해요', () => {
    expect(spreadPoints([])).toEqual([]);
    expect(spreadPoints([{ x: 1, y: 2 }])).toEqual([{ x: 1, y: 2 }]);
  });
});
