/**
 * 그림 여행 지도 자리 잡기(layoutBoard): 줄 나눔·지그재그·같은 씨앗 같은 모양·날 도장·출발/도착·겹치지 않기.
 */
import { describe, expect, it } from 'vitest';
import { type BoardLayout, type BoardLayoutInput, STICKER, boardCols, layoutBoard, rectsOverlap, samplePath } from '@/ui/travelBoard/layout';

function stops(perDay: number[]): BoardLayoutInput['stops'] {
  return perDay.flatMap((count, day) => Array.from({ length: count }, (_, i) => ({ id: `s${day}-${i}`, day: `2026-11-${String(20 + day).padStart(2, '0')}` })));
}
const walk = (n: number) => Array.from({ length: Math.max(0, n - 1) }, () => ({ mode: 'walk' as const }));
const board = (width: number, perDay: number[], seed = 'trip-1', legs?: BoardLayoutInput['legs']): BoardLayout => {
  const list = stops(perDay);
  return layoutBoard({ width, stops: list, legs: legs ?? walk(list.length), seed });
};
const WIDTHS = [300, 326, 360, 390, 480, 520, 640, 760, 900, 1100, 1280];

/** 사진 칸·스티커·도장·표식·글 상자 */
function boxes(layout: BoardLayout) {
  const frames = layout.frames.flatMap((frame) => [{ kind: `frame${frame.index}`, rect: frame.bounds }, { kind: `badge${frame.index}`, rect: frame.badge }]);
  const stickers = layout.connectors.flatMap((connector) => (connector.sticker ? [{ kind: `sticker:${connector.key}`, rect: { x: connector.sticker.x - STICKER / 2, y: connector.sticker.y - STICKER / 2, w: STICKER, h: STICKER } }] : []));
  const stamps = layout.stamps.map((stamp) => ({ kind: `stamp${stamp.dayIndex}`, rect: { x: stamp.x - stamp.w / 2, y: stamp.y - stamp.h / 2, w: stamp.w, h: stamp.h } }));
  const markers = [layout.start, layout.end].flatMap((marker, i) => (marker ? [{ kind: i === 0 ? 'start' : 'end', rect: marker.box }] : []));
  return [...frames, ...stickers, ...stamps, ...markers];
}

describe('layoutBoard', () => {
  it('칸 수: 휴대폰(≤480px) 2개, 넓으면 3~4개', () => {
    expect(boardCols(326)).toBe(2);
    expect(boardCols(480)).toBe(2);
    expect(boardCols(640)).toBe(3);
    expect(boardCols(1100)).toBe(4);
    expect(boardCols(2400)).toBe(4);
  });

  it('줄마다 방향을 바꿔 지그재그로 놓아요', () => {
    const layout = board(1100, [10]);
    expect(layout.cols).toBe(4);
    expect(layout.frames.map((frame) => [frame.row, frame.col])).toEqual([
      [0, 0], [0, 1], [0, 2], [0, 3],
      [1, 3], [1, 2], [1, 1], [1, 0],
      [2, 0], [2, 1],
    ]);
    // 같은 줄 안은 줄 이음, 줄이 바뀌면 모퉁이
    const kinds = layout.connectors.map((connector) => connector.kind);
    expect(kinds[0]).toBe('start');
    expect(kinds.at(-1)).toBe('end');
    expect(kinds.slice(1, -1)).toEqual(['row', 'row', 'row', 'turn', 'row', 'row', 'row', 'turn', 'row']);
    // 모퉁이는 옆 여백으로 돌아요(오른쪽 끝 줄 → 오른쪽 바깥)
    const turn = layout.connectors.find((connector) => connector.kind === 'turn');
    const right = Math.max(...layout.frames.filter((frame) => frame.col === 3).map((frame) => frame.bounds.x + frame.bounds.w));
    expect(turn?.sticker?.x).toBeGreaterThan(right);
    expect((turn?.sticker?.x ?? 0) + STICKER / 2).toBeLessThanOrEqual(layout.width);
  });

  it('날이 바뀌면 새 줄에서 시작하고, 그날 첫 사진 위에 도장을 찍어요', () => {
    const layout = board(1100, [3, 2, 5]);
    expect(layout.frames.map((frame) => frame.row)).toEqual([0, 0, 0, 1, 1, 2, 2, 2, 2, 3]);
    // 2일 차는 오른쪽에서 시작(지그재그)
    expect(layout.frames[3]?.col).toBe(3);
    expect(layout.stamps.map((stamp) => [stamp.dayIndex, stamp.stopIndex])).toEqual([[0, 0], [1, 3], [2, 5]]);
    for (const stamp of layout.stamps) {
      const frame = layout.frames[stamp.stopIndex];
      expect(stamp.y + stamp.h / 2).toBeLessThan(frame?.bounds.y ?? 0);
    }
    // 줄 중간에서 끝난 날 → 빈 칸을 지나 모퉁이로, 스티커는 빈 칸 쪽
    const into2 = layout.connectors.find((connector) => connector.to === 3);
    expect(into2?.kind).toBe('turn');
    expect(into2?.segs).toHaveLength(2);
    // 길 색은 날마다
    expect(layout.connectors.find((connector) => connector.from === 4)?.tone).toBe(1);
  });

  it('출발 깃발은 첫 사진 앞, 도착은 마지막 사진 뒤(줄에 빈 칸이 있으면 그 칸, 없으면 아래)', () => {
    const inRow = board(1100, [3]);
    const last = inRow.frames[2];
    expect(inRow.start && inRow.start.x < (inRow.frames[0]?.bounds.x ?? 0)).toBe(true);
    expect(inRow.start && inRow.start.y < (inRow.frames[0]?.cy ?? 0)).toBe(true);
    expect(inRow.end && last && inRow.end.x > last.bounds.x + last.bounds.w).toBe(true);
    const below = board(1100, [4]);
    const end = below.frames[3];
    expect(below.end && end && below.end.y > end.bounds.y + end.bounds.h).toBe(true);
    expect(below.height).toBeGreaterThan((below.end?.y ?? 0) + 8);
    const one = board(390, [1]);
    expect(one.connectors.map((connector) => connector.kind)).toEqual(['start', 'end']);
  });

  it('같은 씨앗이면 같은 모양, 다른 씨앗이면 기울기·테이프가 달라요', () => {
    expect(board(640, [3, 4], 'trip-1')).toEqual(board(640, [3, 4], 'trip-1'));
    const a = board(640, [3, 4], 'trip-1').frames.map((frame) => [frame.rotate, frame.tape.angle]);
    const b = board(640, [3, 4], 'trip-2').frames.map((frame) => [frame.rotate, frame.tape.angle]);
    expect(a).not.toEqual(b);
    for (const frame of board(640, [3, 4]).frames) {
      expect(Math.abs(frame.rotate)).toBeGreaterThan(1);
      expect(Math.abs(frame.rotate)).toBeLessThanOrEqual(4);
    }
  });

  it('비행 구간은 줄 사이로 솟는 긴 호에 비행기 스티커', () => {
    const list = stops([3]);
    const layout = layoutBoard({ width: 1100, stops: list, legs: [{ mode: 'walk' }, { mode: 'flight' }], seed: 't' });
    const walkLeg = layout.connectors.find((connector) => connector.from === 0);
    const flight = layout.connectors.find((connector) => connector.from === 1);
    expect(flight?.sticker?.mode).toBe('flight');
    const top = Math.min(...layout.frames.map((frame) => frame.bounds.y));
    expect(flight?.sticker?.y).toBeLessThan(top);
    expect(Math.abs((walkLeg?.sticker?.y ?? 0) - (layout.frames[0]?.cy ?? 0))).toBeLessThan(20);
  });

  it('여러 너비·날 구성에서 사진·스티커·도장·표식이 서로 겹치지 않고 종이 안에 있어요', () => {
    const plans = [[1], [2], [3, 3, 3], [5, 1, 4], [7], [2, 2, 2, 2], [12, 9]];
    for (const width of WIDTHS) {
      for (const [p, plan] of plans.entries()) {
        const count = plan.reduce((sum, value) => sum + value, 0);
        const modes = ['flight', 'walk', 'transit', 'night', 'drive'] as const;
        const mixed = Array.from({ length: Math.max(0, count - 1) }, (_, i) => ({ mode: modes[(i + p) % modes.length] }));
        const layout = board(width, plan, `seed-${width}-${plan.join('')}`, p % 2 ? mixed : undefined);
        const list = boxes(layout);
        for (let i = 0; i < list.length; i += 1) {
          const a = list[i] as (typeof list)[number];
          expect(a.rect.x, `${width} ${plan} ${a.kind} left`).toBeGreaterThanOrEqual(0);
          expect(a.rect.x + a.rect.w, `${width} ${plan} ${a.kind} right`).toBeLessThanOrEqual(layout.width);
          expect(a.rect.y, `${width} ${plan} ${a.kind} top`).toBeGreaterThanOrEqual(0);
          expect(a.rect.y + a.rect.h, `${width} ${plan} ${a.kind} bottom`).toBeLessThanOrEqual(layout.height);
          for (let j = i + 1; j < list.length; j += 1) {
            const b = list[j] as (typeof list)[number];
            // 번호 표식은 제 폴라로이드 귀퉁이에 붙어 있어요
            if (a.kind.replace('frame', 'badge') === b.kind) continue;
            expect(rectsOverlap(a.rect, b.rect), `${width} ${plan}: ${a.kind} × ${b.kind}`).toBe(false);
          }
        }
      }
    }
  });

  it('낙서는 사진·스티커·도장·길을 덮지 않아요', () => {
    for (const width of WIDTHS) {
      const layout = board(width, [3, 1, 5, 2], `doodle-${width}`);
      const solid = boxes(layout).map((item) => item.rect);
      const path = layout.connectors.flatMap((connector) => samplePath(connector.segs, 30));
      for (const doodle of layout.doodles) {
        const rect = { x: doodle.x - doodle.size / 2, y: doodle.y - doodle.size / 2, w: doodle.size, h: doodle.size };
        expect(solid.some((box) => rectsOverlap(box, rect))).toBe(false);
        expect(path.some((point) => point.x > rect.x - 2 && point.x < rect.x + rect.w + 2 && point.y > rect.y - 2 && point.y < rect.y + rect.h + 2)).toBe(false);
      }
    }
    // 날 도장도 길을 덮지 않아요
    for (const width of WIDTHS) {
      const layout = board(width, [3, 1, 5, 2], `stamp-${width}`, [{ mode: 'flight' }, ...walk(10)]);
      const path = layout.connectors.flatMap((connector) => samplePath(connector.segs, 40));
      for (const stamp of layout.stamps) {
        const hit = path.some((point) => Math.abs(point.x - stamp.x) < stamp.w / 2 && Math.abs(point.y - stamp.y) < stamp.h / 2);
        expect(hit, `${width} stamp ${stamp.dayIndex}`).toBe(false);
      }
    }
    // 빈 칸이 있으면 낙서가 들어가요
    expect(board(1100, [3, 1, 5, 2]).doodles.length).toBeGreaterThan(1);
  });

  it('긴 여행은 아래로 자라요(100곳)', () => {
    const t0 = performance.now();
    const layout = board(390, [100]);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(layout.frames).toHaveLength(100);
    expect(layout.height).toBeGreaterThan(50 * layout.frameH);
    expect(layout.width).toBe(390);
  });

  it('머문 곳이 없으면 빈 자리', () => {
    const layout = layoutBoard({ width: 400, stops: [], legs: [], seed: '' });
    expect(layout.frames).toEqual([]);
    expect(layout.connectors).toEqual([]);
    expect(layout.start).toBeNull();
  });
});
