import { useEffect, useMemo, useRef, useState } from 'react';
import { cx } from './primitives';
import styles from './ui.module.css';

export interface RoutePoint {
  name: string;
  lat: number;
  lng: number;
}

/**
 * 경로선이 있는 미니 지도 (벡터, 타일 서버 없음).
 * 좌표를 카드 크기에 맞춰 놓고 점선 경로와 번호 점을 그려요.
 */
export function RouteMap({ points, className, label }: { points: readonly RoutePoint[]; className?: string; label: string }) {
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
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (H - spanY * scale) / 2;
    return points.map((point) => ({
      ...point,
      x: offX + (point.lng - minLng) * kx * scale,
      y: H - (offY + (point.lat - minLat) * scale),
    }));
  }, [points, W, H]);

  const path = layout.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');

  return (
    <div className={cx(styles.mapWrap, className)} ref={wrapRef}>
      <svg className={styles.mapSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
        <rect width={W} height={H} fill="var(--map-land)" />
        {/* 장식용 길 무늬 */}
        <svg x="0" y="0" width={W} height={H} viewBox="0 0 200 140" preserveAspectRatio="none">
        <g className={styles.routeStreet} strokeWidth="5" fill="none">
          <path d="M-10 34 L210 58" />
          <path d="M-10 104 L210 82" />
          <path d="M46 -10 L70 150" />
          <path d="M150 -10 L128 150" />
        </g>
        <g className={styles.routeStreet} strokeWidth="2" fill="none">
          <path d="M-10 70 L210 20" />
          <path d="M96 -10 L104 150" />
          <path d="M-10 128 L210 120" />
          <path d="M178 -10 L186 150" />
          <path d="M14 -10 L22 150" />
        </g>
        <path d="M-10 122 C40 96 70 138 120 112 S190 100 210 130 L210 150 L-10 150 Z" fill="var(--map-sea)" opacity="0.8" />
        </svg>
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
      {layout.length === 0 ? <div className={styles.mapState}>장소를 담으면 경로가 그려져요</div> : null}
    </div>
  );
}
