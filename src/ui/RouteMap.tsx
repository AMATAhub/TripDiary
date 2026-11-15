import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cx } from './primitives';
import styles from './ui.module.css';

/** 도식 설명 글(최대 두 줄) 자리 */
const NOTE_SPACE = 34;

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
  const [size, setSize] = useState({ w: 200, h: 140 });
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
    const pad = 26;
    // 도식 설명 글이 들어갈 아래쪽 자리는 비워 둬요(점을 가리지 않게)
    const Hp = H - (points.length > 1 ? NOTE_SPACE : 0);
    const scale = Math.min((W - pad * 2) / spanX, (Hp - pad * 2) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (Hp - spanY * scale) / 2;
    return points.map((point) => ({
      ...point,
      x: offX + (point.lng - minLng) * kx * scale,
      y: Hp - (offY + (point.lat - minLat) * scale),
    }));
  }, [points, W, H]);

  const schematic = layout.length > 1;
  const path = layout.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');

  return (
    <div className={cx(styles.mapWrap, className)} ref={wrapRef}>
      <svg className={styles.mapSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} aria-describedby={schematic ? noteId : undefined}>
        <rect width={W} height={H} fill="var(--map-land)" />
        {layout.length > 1 ? <path d={path} className={styles.routeLine} /> : null}
        {layout.map((point, index) => (
          <g key={`${point.name}-${index}`}>
            <circle cx={point.x} cy={point.y} r="8" className={styles.routeDot} />
            <text x={point.x} y={point.y} className={styles.routeNum}>
              {index + 1}
            </text>
          </g>
        ))}
      </svg>
      {schematic ? (
        <p className={styles.routeNote} id={noteId}>
          경로 도식 · 실제 길과 달라요
        </p>
      ) : null}
      {layout.length === 0 ? <div className={styles.mapState}>장소를 담으면 경로가 그려져요</div> : null}
    </div>
  );
}
