import { describe, expect, it } from 'vitest';
import { wheelFactor, zoomAt } from '@/ui/mapGestures';

describe('zoomAt', () => {
  it('앵커로 준 점은 확대해도 화면에서 제자리예요', () => {
    const view = { k: 1, x: 0, y: 0 };
    const next = zoomAt(view, 2, 300, 100, 0.5, 8);
    expect(next.k).toBe(2);
    // 화면 위치 = x + k * 지도점: 앵커의 지도점(300,100)이 그대로 (300,100)에 있어야 해요
    expect(next.x + next.k * 300).toBeCloseTo(300 * 1 + 0, 6);
    expect(next.y + next.k * 100).toBeCloseTo(100, 6);
  });

  it('이미 이동한 상태에서도 앵커가 고정돼요', () => {
    const view = { k: 2, x: -120, y: -40 };
    const anchor = { x: 250, y: 90 };
    const mapPoint = { x: (anchor.x - view.x) / view.k, y: (anchor.y - view.y) / view.k };
    const next = zoomAt(view, 1.5, anchor.x, anchor.y, 0.5, 8);
    expect(next.x + next.k * mapPoint.x).toBeCloseTo(anchor.x, 6);
    expect(next.y + next.k * mapPoint.y).toBeCloseTo(anchor.y, 6);
  });

  it('최소·최대 배율을 넘지 않아요', () => {
    expect(zoomAt({ k: 7, x: 0, y: 0 }, 5, 0, 0, 0.5, 8).k).toBe(8);
    expect(zoomAt({ k: 1, x: 0, y: 0 }, 0.01, 0, 0, 0.5, 8).k).toBe(0.5);
  });
});

describe('wheelFactor', () => {
  it('위로 굴리면 확대, 아래로 굴리면 축소예요', () => {
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeGreaterThan(1);
    expect(wheelFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false })).toBeLessThan(1);
  });

  it('한 번에 너무 크게 변하지 않고, 줄 단위·모아쥐기는 따로 환산해요', () => {
    expect(wheelFactor({ deltaY: -10000, deltaMode: 0, ctrlKey: false })).toBeLessThan(2);
    expect(wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false })).toBeGreaterThan(wheelFactor({ deltaY: -3, deltaMode: 0, ctrlKey: false }));
    expect(wheelFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true })).toBeGreaterThan(wheelFactor({ deltaY: -10, deltaMode: 0, ctrlKey: false }));
  });
});
