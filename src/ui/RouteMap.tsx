import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { MAP_HINT_TEXT, type MapView, svgToView, useMapGestures, zoomAt } from './mapGestures';
import { cx } from './primitives';
import { spreadPoints } from './spreadPoints';
import styles from './ui.module.css';

/** 도식 설명 글(최대 두 줄) 자리 */
const NOTE_SPACE = 34;
/** 번호 점 반지름(ui.module.css .routeDot의 r)과 칸 가장자리 여백 */
const DOT_R = 8;
const EDGE = DOT_R + 6;

const MAX_K = 8;
const HOME_VIEW: MapView = { k: 1, x: 0, y: 0 };

export interface RoutePoint {
  name: string;
  lat: number;
  lng: number;
}

/**
 * 경로선이 있는 미니 지도 (벡터, 타일 서버 없음).
 * 좌표를 카드 크기에 맞춰 놓고 점선 경로와 번호 점을 그려요.
 * 실제 길·지형은 그리지 않는 도식이에요(계획 화면의 지도가 실제 길). 장소가 2곳 이상이면 그 사실을 작은 글씨로 밝혀요.
 */
export function RouteMap({ points, className, label }: { points: readonly RoutePoint[]; className?: string; label: string }) {
  const noteId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 200, h: 140 });
  const [view, setView] = useState<MapView>(HOME_VIEW);
  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientHeight > 0) setSize({ w: element.clientWidth, h: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // 실제 픽셀 크기 그대로의 좌표계: 점이 잘리지 않고 글자 크기(11px)도 줄지 않아요.
  const W = size.w;
  const H = size.h;
  const layout = useMemo(() => {
    if (points.length === 0) return [];
    const lats = points.map((point) => point.lat);
    const lngs = points.map((point) => point.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const midLat = (minLat + maxLat) / 2;
    const kx = Math.cos((midLat * Math.PI) / 180);
    const spanX = Math.max((maxLng - minLng) * kx, 0.002);
    const spanY = Math.max(maxLat - minLat, 0.002);
    const pad = EDGE;
    // 도식 설명 글이 들어갈 아래쪽 자리는 비워 둬요(점을 가리지 않게)
    const Hp = H - (points.length > 1 ? NOTE_SPACE : 0);
    const scale = Math.min((W - pad * 2) / spanX, (Hp - pad * 2) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (Hp - spanY * scale) / 2;
    const placed = points.map((point) => ({
      x: offX + (point.lng - minLng) * kx * scale,
      y: Hp - (offY + (point.lat - minLat) * scale),
    }));
    // 상자가 작거나 장소가 서로 가까워 점이 겹치면 벌려요(가장자리 밖으로 밀리면 안으로 되돌리고 다시).
    let spread = placed;
    if (placed.length > 1) {
      for (let round = 0; round < 6; round += 1) {
        spread = spreadPoints(spread, DOT_R * 2 + 3).map((point) => ({
          x: Math.min(W - EDGE, Math.max(EDGE, point.x)),
          y: Math.min(Hp - EDGE, Math.max(EDGE, point.y)),
        }));
      }
    }
    return points.map((point, index) => ({ ...point, x: spread[index]?.x ?? 0, y: spread[index]?.y ?? 0 }));
  }, [points, W, H]);

  // 확대해도 칸 밖으로 빈 곳이 보이지 않게 이동 범위를 제한해요.
  const update = (change: (current: MapView) => MapView) =>
    setView((current) => {
      const next = change(current);
      const k = Math.min(MAX_K, Math.max(1, next.k));
      return k <= 1 ? HOME_VIEW : { k, x: Math.min(0, Math.max(W * (1 - k), next.x)), y: Math.min(0, Math.max(H * (1 - k), next.y)) };
    });
  const { hint } = useMapGestures(wrapRef, { minK: 1, maxK: MAX_K, toView: (x, y) => svgToView(svgRef.current, x, y), update });
  const zoomed = view.k > 1.001;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = 30;
    if (event.key === '+' || event.key === '=') update((current) => zoomAt(current, 1.5, W / 2, H / 2, 1, MAX_K));
    else if (event.key === '-' || event.key === '_') update((current) => zoomAt(current, 1 / 1.5, W / 2, H / 2, 1, MAX_K));
    else if (event.key === 'ArrowLeft') update((current) => ({ ...current, x: current.x + step }));
    else if (event.key === 'ArrowRight') update((current) => ({ ...current, x: current.x - step }));
    else if (event.key === 'ArrowUp') update((current) => ({ ...current, y: current.y + step }));
    else if (event.key === 'ArrowDown') update((current) => ({ ...current, y: current.y - step }));
    else return;
    event.preventDefault();
  };

  const schematic = layout.length > 1;
  const path = layout.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');

  return (
    <div
      className={cx(styles.mapWrap, styles.routeFocus, className)}
      ref={wrapRef}
      role="group"
      aria-label="경로 지도 조작: 더하기·빼기 키로 확대·축소, 화살표 키로 이동"
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <svg ref={svgRef} className={styles.mapSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} aria-describedby={schematic ? noteId : undefined}>
        <rect width={W} height={H} fill="var(--map-land)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {layout.length > 1 ? <path d={path} className={styles.routeLine} /> : null}
          {layout.map((point, index) => (
            // 번호 점은 확대해도 같은 크기로
            <g key={`${point.name}-${index}`} transform={`translate(${point.x} ${point.y}) scale(${1 / view.k})`}>
              <circle r="8" className={styles.routeDot} />
              <text className={styles.routeNum}>{index + 1}</text>
            </g>
          ))}
        </g>
      </svg>
      {zoomed ? (
        <button type="button" className={styles.routeReset} onClick={() => setView(HOME_VIEW)}>
          원래 크기
        </button>
      ) : null}
      {hint ? (
        <div className={styles.mapHint} aria-hidden="true">
          {MAP_HINT_TEXT}
        </div>
      ) : null}
      {schematic ? (
        <p className={styles.routeNote} id={noteId}>
          경로 도식 · 실제 길과 달라요
        </p>
      ) : null}
      {layout.length === 0 ? <div className={styles.mapState}>장소를 담으면 경로가 그려져요</div> : null}
    </div>
  );
}
