import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { MAP_HINT_TEXT, type MapView, svgToView, useMapGestures, zoomAt } from './mapGestures';
import { cx } from './primitives';
import { spreadPoints } from './spreadPoints';
import styles from './PhotoFlowMap.module.css';

/** 사진 칸(px)과 칸 가장자리 여백 */
const THUMB = 44;
const EDGE = THUMB / 2 + 10;
/** 사진 칸끼리 벌리는 중심 간격: 대각선으로 붙어도 네모 칸이 겹치지 않는 거리(44√2) + 여유 */
const THUMB_GAP = Math.ceil(THUMB * Math.SQRT2) + 2;
/** 번호 표식이 사진 칸 왼쪽 위로 나온 정도(px) */
const NUM_OUT = 7;
/** 도식 설명 글 자리 */
const NOTE_SPACE = 30;
const MAX_K = 8;
const HOME_VIEW: MapView = { k: 1, x: 0, y: 0 };

export interface FlowMapStop {
  id: string;
  lat: number;
  lng: number;
  /** 화면 읽기 프로그램이 읽는 이름 (예: "10:30 센소지 · 사진 3장") */
  label: string;
}

/** i번째와 i+1번째 머문 곳 사이 이동: flight = 비행(점선 호), 그 밖 = 점선 */
export type FlowMapLeg = 'flight' | 'ground';

interface Props {
  /** 시간순 머문 곳 */
  stops: readonly FlowMapStop[];
  legs?: readonly FlowMapLeg[];
  /** 머문 곳 대표 사진 (작은 둥근 썸네일) */
  renderThumb: (stop: FlowMapStop) => ReactNode;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** 지도 이름 (예: "11월 20일 흐름 지도") */
  label: string;
  className?: string;
}

/**
 * 여행 흐름 지도 (벡터 도식, 타일 없음): 머문 곳마다 대표 사진 썸네일을 위치대로 놓고 시간순으로 점선을 이어요.
 * 비행 구간은 긴 점선 호로 그려요. 썸네일은 시간순 목록(번호)이라 화면 읽기·키보드로도 차례대로 닿아요.
 * 조작은 RouteMap과 같아요: 휠·두 손가락으로 확대, 끌어서 이동, 지도 칸에 포커스한 뒤 +/−·화살표.
 */
export function PhotoFlowMap({ stops, legs, renderThumb, selectedId, onSelect, label, className }: Props) {
  const noteId = useId();
  const hintId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 320, h: 220 });
  const [view, setView] = useState<MapView>(HOME_VIEW);
  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    // 칸 크기는 쓰는 곳의 CSS로만 정해요(그림은 칸 안에 절대 위치라 칸 크기를 바꾸지 않아요) → 잰 크기가 다시 칸을 키우는 고리가 없어요
    const observer = new ResizeObserver(() => {
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (w > 0 && h > 0) setSize((current) => (current.w === w && current.h === h ? current : { w, h }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const W = size.w;
  const H = size.h;
  // 머문 곳이 바뀌면(다른 날을 고름) 처음 크기로
  const stopsKey = stops.map((stop) => stop.id).join('|');
  useEffect(() => setView(HOME_VIEW), [stopsKey]);

  const layout = useMemo(() => {
    if (stops.length === 0) return [];
    const lats = stops.map((stop) => stop.lat);
    const lngs = stops.map((stop) => stop.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const spanX = Math.max((maxLng - minLng) * kx, 0.002);
    const spanY = Math.max(maxLat - minLat, 0.002);
    const Hp = H - (stops.length > 1 ? NOTE_SPACE : 0);
    const scale = Math.min((W - EDGE * 2) / spanX, (Hp - EDGE * 2) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = (Hp - spanY * scale) / 2;
    let placed = stops.map((stop) => ({ x: offX + (stop.lng - minLng) * kx * scale, y: Hp - (offY + (stop.lat - minLat) * scale) }));
    // 같은 곳·가까운 곳의 사진이 서로 가리지 않게 벌려요(칸 밖으로 밀리면 안으로 되돌리고 다시). 서로의 방향은 그대로예요
    if (placed.length > 1) {
      for (let round = 0; round < 6; round += 1) {
        placed = spreadPoints(placed, THUMB_GAP).map((point) => ({ x: Math.min(W - EDGE, Math.max(EDGE, point.x)), y: Math.min(Hp - EDGE, Math.max(EDGE, point.y)) }));
      }
    }
    return stops.map((stop, index) => ({ stop, x: placed[index]?.x ?? 0, y: placed[index]?.y ?? 0 }));
  }, [stops, W, H]);

  const update = (change: (current: MapView) => MapView) =>
    setView((current) => {
      const next = change(current);
      const k = Math.min(MAX_K, Math.max(1, next.k));
      return k <= 1 ? HOME_VIEW : { k, x: Math.min(0, Math.max(W * (1 - k), next.x)), y: Math.min(0, Math.max(H * (1 - k), next.y)) };
    });
  const { hint } = useMapGestures(wrapRef, { minK: 1, maxK: MAX_K, toView: (x, y) => svgToView(svgRef.current, x, y), update });
  const zoomed = view.k > 1.001;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 썸네일 버튼 위의 화살표는 지도 이동이 아니라 다음·이전 머문 곳으로
    const onThumb = (event.target as HTMLElement).dataset.flowStop !== undefined;
    if (onThumb && (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const buttons = [...(wrapRef.current?.querySelectorAll<HTMLButtonElement>('[data-flow-stop]') ?? [])];
      const at = buttons.indexOf(event.target as HTMLButtonElement);
      const next = buttons[at + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1)];
      next?.focus();
      event.preventDefault();
      return;
    }
    if (event.target !== event.currentTarget && !onThumb) return;
    const step = 30;
    if (event.key === '+' || event.key === '=') update((current) => zoomAt(current, 1.5, W / 2, H / 2, 1, MAX_K));
    else if (event.key === '-' || event.key === '_') update((current) => zoomAt(current, 1 / 1.5, W / 2, H / 2, 1, MAX_K));
    else if (onThumb) return;
    else if (event.key === 'ArrowLeft') update((current) => ({ ...current, x: current.x + step }));
    else if (event.key === 'ArrowRight') update((current) => ({ ...current, x: current.x - step }));
    else if (event.key === 'ArrowUp') update((current) => ({ ...current, y: current.y + step }));
    else if (event.key === 'ArrowDown') update((current) => ({ ...current, y: current.y - step }));
    else return;
    event.preventDefault();
  };

  // 확대한 채로 보이지 않는 썸네일에 포커스가 오면 그곳이 가운데 오게 옮겨요
  const reveal = (x: number, y: number) => {
    const sx = x * view.k + view.x;
    const sy = y * view.k + view.y;
    if (sx >= EDGE && sx <= W - EDGE && sy >= EDGE && sy <= H - EDGE) return;
    update((current) => ({ ...current, x: W / 2 - x * current.k, y: H / 2 - y * current.k }));
  };

  const paths = layout.slice(1).map((to, index) => {
    const from = layout[index] as (typeof layout)[number];
    const flight = legs?.[index] === 'flight';
    if (!flight) return { key: `${from.stop.id}-${to.stop.id}`, d: `M${from.x.toFixed(1)} ${from.y.toFixed(1)} L${to.x.toFixed(1)} ${to.y.toFixed(1)}`, flight };
    // 비행: 두 점 사이를 위로 볼록한 호로
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const bend = 0.22;
    const cx1 = mx + dy * bend * (dx >= 0 ? 1 : -1);
    const cy1 = my - Math.abs(dx) * bend - Math.abs(dy) * 0.05;
    return { key: `${from.stop.id}-${to.stop.id}`, d: `M${from.x.toFixed(1)} ${from.y.toFixed(1)} Q${cx1.toFixed(1)} ${cy1.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`, flight };
  });
  const schematic = layout.length > 1;

  return (
    <div
      className={cx(styles.wrap, className)}
      ref={wrapRef}
      role="group"
      aria-label={label}
      aria-describedby={`${hintId}${schematic ? ` ${noteId}` : ''}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <span className="sr-only" id={hintId}>
        더하기·빼기 키로 확대·축소, 화살표 키로 이동해요. 사진을 누르면 아래 기록에서 그곳을 보여 줘요.
      </span>
      <svg ref={svgRef} className={styles.svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
        <rect width={W} height={H} className={styles.land} />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {paths.map((path) => (
            <path key={path.key} d={path.d} className={path.flight ? styles.flight : styles.line} />
          ))}
        </g>
      </svg>
      <ol className={styles.stops} aria-label="머문 곳 순서">
        {layout.map(({ stop, x, y }, index) => {
          const selected = stop.id === selectedId;
          return (
            <li key={stop.id} className={styles.stopItem} style={{ transform: `translate(${(x * view.k + view.x - THUMB / 2).toFixed(1)}px, ${(y * view.k + view.y - THUMB / 2).toFixed(1)}px)` }}>
              <button
                type="button"
                data-flow-stop=""
                className={cx(styles.thumb, selected && styles.thumbSelected)}
                aria-label={`${index + 1}. ${stop.label}`}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect?.(stop.id)}
                onFocus={() => reveal(x, y)}
              >
                <span className={styles.thumbImg} aria-hidden="true">
                  {renderThumb(stop)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {/* 번호는 모든 사진 위 한 겹에 그려요: 가까운 곳의 사진이 앞 번호를 가리지 않게 */}
      <div className={styles.nums} aria-hidden="true">
        {layout.map(({ stop, x, y }, index) => (
          <span key={stop.id} className={styles.num} style={{ transform: `translate(${(x * view.k + view.x - THUMB / 2 - NUM_OUT).toFixed(1)}px, ${(y * view.k + view.y - THUMB / 2 - NUM_OUT).toFixed(1)}px)` }}>
            {index + 1}
          </span>
        ))}
      </div>
      {zoomed ? (
        <button type="button" className={styles.reset} onClick={() => setView(HOME_VIEW)}>
          원래 크기
        </button>
      ) : null}
      {hint ? (
        <div className={styles.hint} aria-hidden="true">
          {MAP_HINT_TEXT}
        </div>
      ) : null}
      {schematic ? (
        <p className={styles.note} id={noteId}>
          흐름 도식 · 실제 길과 달라요
        </p>
      ) : null}
      {layout.length === 0 ? <div className={styles.empty}>위치가 있는 사진이 없어 지도에 놓을 곳이 없어요</div> : null}
    </div>
  );
}
