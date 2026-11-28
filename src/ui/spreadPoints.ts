/** 가까운 마커끼리 화면에서 벌려 놓는 최소 간격(px). 누름 칸(32px)이 서로 가려 24px 아래가 되지 않게(WCAG 2.2 타깃 크기) */
export const MARKER_GAP = 36;

/**
 * 화면 좌표에서 너무 가까운(또는 같은 자리의) 마커를 서로 밀어내요. 원래 좌표는 그대로 두고 보이는 위치만 몇 픽셀 옮겨요.
 * 확대하면 실제 거리가 벌어져 밀어내는 폭이 줄어요.
 */
export function spreadPoints(points: readonly { x: number; y: number }[], gap = MARKER_GAP): { x: number; y: number }[] {
  const out = points.map((point) => ({ ...point }));
  for (let round = 0; round < 24; round += 1) {
    let moved = false;
    for (let i = 0; i < out.length; i += 1) {
      for (let j = i + 1; j < out.length; j += 1) {
        const a = out[i];
        const b = out[j];
        if (!a || !b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= gap) continue;
        if (dist < 0.5) {
          // 같은 자리: 번호마다 다른 방향(황금각)으로 펼쳐요
          const angle = (j * 137.5 * Math.PI) / 180;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          dist = 1;
        }
        const push = (gap - dist) / 2 + 0.01;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}
