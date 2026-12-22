/**
 * 거리 단위 지도 (Leaflet + 타일). 계획·다이어리 화면에서 `React.lazy(() => import('@/ui/TileMap'))`로 불러요.
 * - 타일 주소는 `@/platform/mapTiles` 한 곳에서 정해요.
 * - 마커는 DOM 노드로 만들어요 (innerHTML·외부 아이콘 이미지 없음).
 * - 타일이 실패하면(타일 오류·오프라인·디버그 tileFail) 벡터 지도로 바꿔 그려요. 회색 빈 판은 없어요.
 * - 키보드·화면 낭독기 사용자를 위해 같은 장소를 목록으로도 제공해요.
 * Leaflet CSS는 이 지연 로딩 조각 안에서만 불러와요.
 */
import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { List, MapPin, RotateCw, X } from 'lucide-react';
import { getFaults, subscribeFaults } from '@/debug/faults';
import { hasGoogleMaps } from '@/platform/googleMaps';
import { getTileConfig } from '@/platform/mapTiles';
import { MAP_HINT_TEXT } from './mapGestures';
import { cx, Icon } from './primitives';
import { MARKER_GAP, spreadPoints } from './spreadPoints';
import styles from './TileMap.module.css';

/** 구글 지도 보기는 키가 있을 때만 받아요 */
const GoogleMapView = lazy(() => import('./GoogleMapView'));

export interface TileMapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  label?: string;
  tone?: 'pink' | 'lime' | 'ink';
}

export interface TileMapProps {
  points: TileMapPoint[];
  route?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** 잠깐 보여 줄 위치(아직 담지 않은 후보 등). 점선 테두리 마커로 표시하고 그곳으로 확대해요. */
  focus?: TileMapPoint;
  className?: string;
  ariaLabel: string;
  /** 오프라인이면 위치만 찍힌 그림 대신 순서 목록을 먼저 보여 줘요 ("지도 보기"로 바꿀 수 있어요) */
  listWhenOffline?: boolean;
}

/** 후보 위치를 보여 줄 때의 확대 단계 (업체·건물이 보이는 정도) */
const FOCUS_ZOOM = 16;

type FailReason = 'tile' | 'offline' | 'fault';

const FAIL_MESSAGE = '지도를 불러오지 못했어요. 저장한 장소와 일정은 그대로예요.';
/** 이 시간 안에 타일이 하나도 오지 않으면 벡터 지도로 바꿔요 */
const TILE_TIMEOUT_MS = 9000;
/** 마커 누름 칸(한 변). 보이는 점(28px)보다 조금 크게 */
const HOST_SIZE = 32;

const toneClass = (tone: TileMapPoint['tone']) => (tone === 'pink' ? styles.tonePink : tone === 'lime' ? styles.toneLime : styles.toneInk);

function markerText(point: TileMapPoint, index: number, route: boolean): string {
  if (point.label !== undefined) return point.label;
  return route ? String(index + 1) : '';
}

function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('online', listener);
      window.addEventListener('offline', listener);
      return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
      };
    },
    () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    () => true,
  );
}

// ───────────────────────── Leaflet ─────────────────────────

function LeafletView({ points, route, selectedId, onSelect, focus, onFail }: Omit<TileMapProps, 'className' | 'ariaLabel'> & { onFail: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef(new Map<string, { marker: L.Marker; element: HTMLElement; origin: L.LatLng }>());
  const onSelectRef = useRef(onSelect);
  const onFailRef = useRef(onFail);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onFailRef.current = onFail;
  });
  const config = useMemo(() => getTileConfig(), []);
  const [hint, setHint] = useState(false);

  // 가까운 마커를 화면에서 벌려 놓기: 원래 좌표(origin)는 두고 보이는 위치만 옮겨요. 확대·크기 변경 때마다 다시 계산해요.
  const spreadMarkers = useCallback(() => {
    const map = mapRef.current;
    const entries = [...markersRef.current.values()];
    if (!map || entries.length < 2 || map.getSize().x === 0) return;
    const base = entries.map(({ origin }) => map.latLngToLayerPoint(origin));
    const spread = spreadPoints(base, MARKER_GAP);
    entries.forEach(({ marker, origin }, index) => {
      const from = base[index];
      const to = spread[index];
      if (!from || !to) return;
      marker.setLatLng(Math.hypot(to.x - from.x, to.y - from.y) < 0.5 ? origin : map.layerPointToLatLng(L.point(to.x, to.y)));
    });
  }, []);

  // 지도 만들기 (한 번)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // 휠(커서 기준)·두 손가락 모아쥐기 확대는 지도 칸 안에서만 동작해요. 터치 화면에서는 한 손가락 끌기를 꺼서 페이지가 스크롤되고
    // (leaflet-touch-drag가 빠져 touch-action이 pan-x pan-y가 돼요), 두 손가락은 Leaflet 확대 핸들러가 이동·확대를 맡아요. 마우스 끌기는 그대로예요.
    const coarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const map = L.map(container, { zoomControl: false, attributionControl: false, scrollWheelZoom: true, touchZoom: true, doubleClickZoom: true, keyboard: true, worldCopyJump: true, dragging: !coarse?.matches });
    const syncDragging = () => (coarse?.matches ? map.dragging.disable() : map.dragging.enable());
    coarse?.addEventListener('change', syncDragging);
    let hintTimer = 0;
    // 한 손가락 끌기: 브라우저가 스크롤로 가져가면 pointercancel, 아니면 pointermove로 알아채요 (둘 다 안내만 띄워요)
    const touching = new Map<number, { x: number; y: number }>();
    let twoFingers = false;
    const showHint = () => {
      setHint(true);
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => setHint(false), 1800);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      if (touching.size === 0) twoFingers = false;
      touching.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touching.size >= 2) twoFingers = true;
    };
    const onPointerMove = (event: PointerEvent) => {
      const start = touching.get(event.pointerId);
      if (!start || twoFingers || touching.size !== 1) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) showHint();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (!touching.delete(event.pointerId)) return;
      if (event.type === 'pointercancel' && !twoFingers && touching.size === 0) showHint();
    };
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerEnd);
    container.addEventListener('pointercancel', onPointerEnd);
    L.control.zoom({ zoomInTitle: '지도 확대', zoomOutTitle: '지도 축소' }).addTo(map);
    map.setView([25, 20], 2);
    const tiles = L.tileLayer(config.url, { maxZoom: config.maxZoom, subdomains: config.subdomains, className: styles.tiles, crossOrigin: false, referrerPolicy: 'strict-origin-when-cross-origin' });
    let loaded = 0;
    let errors = 0;
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      onFailRef.current();
    };
    tiles.on('tileload', () => {
      loaded += 1;
    });
    tiles.on('tileerror', () => {
      errors += 1;
      if (loaded === 0 && errors >= 2) fail();
      else if (errors >= 6 && errors > loaded) fail();
    });
    tiles.addTo(map);
    const timer = window.setTimeout(() => {
      if (loaded === 0) fail();
    }, TILE_TIMEOUT_MS);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    // 현재 확대 단계를 화면 낭독·테스트가 읽을 수 있게 속성으로 남겨요
    const publishZoom = () => container.setAttribute('data-zoom', String(map.getZoom()));
    publishZoom();
    map.on('zoomend', publishZoom);
    map.on('zoomend resize', spreadMarkers);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null;
    observer?.observe(container);
    const markers = markersRef.current;
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(hintTimer);
      coarse?.removeEventListener('change', syncDragging);
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', onPointerEnd);
      container.removeEventListener('pointercancel', onPointerEnd);
      observer?.disconnect();
      markers.clear();
      // 팝업이 닫힐 때처럼 이동·확대 애니메이션 중에 사라지면 Leaflet이 _leaflet_pos 오류를 내요: 애니메이션을 멈추고 이벤트를 떼고 지워요
      map.stop();
      // Leaflet 1.9.4: 확대 애니메이션 중이면 250ms 뒤 _onZoomTransitionEnd가 지운 지도에서 돌아요. 표시를 내려 그 콜백이 바로 끝나게 해요.
      (map as unknown as { _animatingZoom?: boolean })._animatingZoom = false;
      map.off();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [config, spreadMarkers]);

  // 마커·경로선
  const pointKey = points.map((point) => `${point.id}:${point.lat},${point.lng}`).join('|');
  const visualKey = points.map((point) => `${point.label ?? ''}:${point.tone ?? ''}:${point.name}`).join('|');
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();
    points.forEach((point, index) => {
      const element = document.createElement('span');
      element.className = cx(styles.marker, toneClass(point.tone), !markerText(point, index, !!route) && styles.markerDot);
      element.textContent = markerText(point, index, !!route);
      const icon = L.divIcon({ html: element, className: styles.markerHost, iconSize: [HOST_SIZE, HOST_SIZE], iconAnchor: [HOST_SIZE / 2, HOST_SIZE / 2] });
      const marker = L.marker([point.lat, point.lng], { icon, title: point.name, keyboard: true, riseOnHover: true });
      marker.on('click', () => onSelectRef.current?.(point.id));
      marker.addTo(layer);
      markersRef.current.set(point.id, { marker, element, origin: marker.getLatLng() });
    });
    spreadMarkers();
    if (route && points.length > 1) {
      L.polyline(
        points.map((point) => [point.lat, point.lng] as [number, number]),
        { className: styles.routeLine, interactive: false },
      ).addTo(layer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pointKey·visualKey가 points의 변화를 대표해요 (spreadMarkers는 안정적)
  }, [pointKey, visualKey, route]);

  // 후보 위치: 점선 마커 하나를 따로 두고 그곳으로 확대해요. 닫으면 지우고 담은 장소 범위로 돌아가요.
  const focusKey = focus ? `${focus.id}:${focus.lat},${focus.lng}` : '';
  const focusLayerRef = useRef<L.LayerGroup | null>(null);
  const hadFocus = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    focusLayerRef.current?.remove();
    focusLayerRef.current = null;
    if (!focus) {
      if (hadFocus.current) fitPoints();
      hadFocus.current = false;
      return;
    }
    hadFocus.current = true;
    const element = document.createElement('span');
    element.className = cx(styles.marker, styles.markerFocus);
    const icon = L.divIcon({ html: element, className: styles.markerHost, iconSize: [HOST_SIZE, HOST_SIZE], iconAnchor: [HOST_SIZE / 2, HOST_SIZE / 2] });
    focusLayerRef.current = L.layerGroup([L.marker([focus.lat, focus.lng], { icon, title: `${focus.name} (대략 위치)`, keyboard: false, zIndexOffset: 2000 })]).addTo(map);
    map.setView([focus.lat, focus.lng], FOCUS_ZOOM, { animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focusKey가 focus를 대표해요
  }, [focusKey]);

  // 보이는 범위 맞추기 (장소 목록이 바뀔 때만)
  const fitPoints = () => {
    const map = mapRef.current;
    if (!map) return;
    if (points.length === 0) {
      map.setView([25, 20], 2);
    } else if (points.length === 1) {
      const only = points[0];
      if (only) map.setView([only.lat, only.lng], 14);
    } else {
      map.fitBounds(L.latLngBounds(points.map((point) => [point.lat, point.lng] as [number, number])), { padding: [48, 48], maxZoom: 16 });
    }
    spreadMarkers();
  };
  useEffect(() => {
    // 후보를 보고 있는 동안에는 범위를 다시 맞추지 않아요(담으면 목록이 바뀌어도 그 자리에 머물러요)
    if (!hadFocus.current) fitPoints();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 선택이 바뀔 때는 범위를 다시 맞추지 않아요
  }, [pointKey]);

  // 선택 강조
  useEffect(() => {
    const map = mapRef.current;
    for (const [id, { marker, element }] of markersRef.current) {
      const selected = id === selectedId;
      if (styles.markerSelected) element.classList.toggle(styles.markerSelected, selected);
      marker.setZIndexOffset(selected ? 1000 : 0);
      if (selected && map && !map.getBounds().contains(marker.getLatLng())) map.panTo(marker.getLatLng());
    }
  }, [selectedId, pointKey]);

  return (
    <>
      <div ref={containerRef} className={styles.leaflet} />
      {hint ? (
        <div className={styles.touchHint} aria-hidden="true">
          {MAP_HINT_TEXT}
        </div>
      ) : null}
    </>
  );
}

// ───────────────────────── 벡터 대체 지도 ─────────────────────────

function VectorView({ points, route, selectedId, onSelect, label, topInset = 0 }: Omit<TileMapProps, 'className' | 'ariaLabel'> & { label: string; topInset?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(0.7);
  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientHeight > 0) setRatio(element.clientHeight / element.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const W = 320;
  const H = Math.round(W * Math.min(2.4, Math.max(0.35, ratio)));
  const layout = useMemo(() => {
    if (points.length === 0) return [];
    const lats = points.map((point) => point.lat);
    const lngs = points.map((point) => point.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const spanX = Math.max((maxLng - minLng) * kx, 0.004);
    const spanY = Math.max(maxLat - minLat, 0.004);
    const pad = 34;
    const top = Math.max(pad, topInset);
    const scale = Math.min((W - pad * 2) / spanX, (H - pad - top) / spanY);
    const offX = (W - spanX * scale) / 2;
    const offY = pad + (H - pad - top - spanY * scale) / 2;
    return points.map((point, index) => ({
      point,
      index,
      x: offX + (point.lng - minLng) * kx * scale,
      y: H - (offY + (point.lat - minLat) * scale),
    }));
  }, [points, H, topInset]);
  const path = layout.map((entry, index) => `${index === 0 ? 'M' : 'L'}${entry.x.toFixed(1)} ${entry.y.toFixed(1)}`).join(' ');

  return (
    <div className={styles.vector} ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className={styles.vectorSvg} role="img" aria-label={label}>
        <rect width={W} height={H} className={styles.vectorLand} />
        <svg x="0" y="0" width={W} height={H} viewBox="0 0 200 140" preserveAspectRatio="none" aria-hidden="true">
          <g className={styles.vectorStreet} strokeWidth="5" fill="none">
            <path d="M-10 34 L210 58" />
            <path d="M-10 104 L210 82" />
            <path d="M46 -10 L70 150" />
            <path d="M150 -10 L128 150" />
          </g>
          <g className={styles.vectorStreet} strokeWidth="2" fill="none">
            <path d="M-10 70 L210 20" />
            <path d="M96 -10 L104 150" />
            <path d="M-10 128 L210 120" />
            <path d="M178 -10 L186 150" />
            <path d="M14 -10 L22 150" />
          </g>
          <path d="M-10 122 C40 96 70 138 120 112 S190 100 210 130 L210 150 L-10 150 Z" className={styles.vectorSea} />
        </svg>
        {route && layout.length > 1 ? <path d={path} className={styles.vectorRoute} /> : null}
        {layout.map(({ point, index, x, y }) => {
          const selected = point.id === selectedId;
          const text = markerText(point, index, !!route);
          return (
            <g key={point.id} className={cx(styles.vectorPin, toneClass(point.tone), selected && styles.vectorPinSelected)} onClick={() => onSelect?.(point.id)} aria-hidden="true">
              <circle cx={x} cy={y} r={selected ? 13 : text ? 11 : 6} />
              {text ? (
                <text x={x} y={y}>
                  {text}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ───────────────────────── 겉 ─────────────────────────

export default function TileMap({ points, route, selectedId, onSelect, focus, className, ariaLabel, listWhenOffline = false }: TileMapProps) {
  const faults = useSyncExternalStore(subscribeFaults, getFaults, getFaults);
  const online = useOnline();
  const [tileFailed, setTileFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [listChoice, setListChoice] = useState<boolean | null>(null);
  const listId = useId();
  const config = useMemo(() => getTileConfig(), []);
  const reason: FailReason | null = faults.tileFail ? 'fault' : !online ? 'offline' : tileFailed ? 'tile' : null;
  const listFirst = listWhenOffline && reason === 'offline';
  const listOpen = listChoice ?? listFirst;
  const handleFail = useCallback(() => setTileFailed(true), []);
  // 구글 지도 키가 있으면 구글 지도, 불러오기 실패·키 거부면 이번 실행 동안 무료 지도(OSM)로 돌아가요
  const [googleFailed, setGoogleFailed] = useState(false);
  const handleGoogleFail = useCallback(() => setGoogleFailed(true), []);
  const useGoogle = hasGoogleMaps() && !googleFailed;
  const retry = () => {
    setTileFailed(false);
    setAttempt((value) => value + 1);
  };

  return (
    <div className={cx(styles.root, className)} role="region" aria-label={ariaLabel}>
      <div className={styles.canvas} aria-hidden={listOpen ? true : undefined}>
        {reason ? (
          <VectorView points={focus && !route ? [...points, { ...focus, tone: 'pink', label: '' }] : points} route={route} selectedId={focus?.id ?? selectedId} onSelect={onSelect} label={`${ariaLabel} (배경 지도 없이 위치만 표시)`} topInset={reason === 'tile' ? 120 : 96} />
        ) : useGoogle ? (
          <Suspense fallback={null}>
            <GoogleMapView points={points} route={route} selectedId={selectedId} onSelect={onSelect} focus={focus} onFail={handleGoogleFail} markerText={markerText} toneClass={toneClass} />
          </Suspense>
        ) : (
          <LeafletView key={attempt} points={points} route={route} selectedId={selectedId} onSelect={onSelect} focus={focus} onFail={handleFail} />
        )}
        {points.length === 0 && !focus ? (
          <p className={styles.emptyNote}>
            <Icon icon={MapPin} size={14} />
            좌표가 있는 장소를 담으면 지도에 표시돼요
          </p>
        ) : null}
      </div>

      {reason && !(listFirst && listOpen) ? (
        <div className={styles.failNote} role="status">
          <p>{FAIL_MESSAGE}</p>
          {reason === 'tile' ? (
            <button type="button" className={styles.smallButton} onClick={retry}>
              <Icon icon={RotateCw} size={14} />
              지도 다시 시도
            </button>
          ) : reason === 'offline' ? (
            <span className={styles.failSub}>인터넷에 연결되면 다시 불러올게요.</span>
          ) : null}
        </div>
      ) : null}

      <div className={styles.toolbar}>
        <button type="button" className={styles.smallButton} aria-expanded={listOpen} aria-controls={listId} onClick={() => setListChoice(!listOpen)}>
          <Icon icon={listOpen ? X : List} size={14} />
          {listOpen ? '지도 보기' : `목록 ${points.length}곳`}
        </button>
      </div>

      <div id={listId} className={cx(styles.listPanel, listFirst && styles.listPanelSolid, !listOpen && 'sr-only')}>
        <ol className={styles.list} aria-label={`${ariaLabel} 목록`}>
          {points.map((point, index) => (
            <li key={point.id}>
              <button type="button" className={cx(styles.listItem, point.id === selectedId && styles.listItemSelected)} aria-pressed={point.id === selectedId} onClick={() => onSelect?.(point.id)}>
                <span className={cx(styles.listBadge, toneClass(point.tone))} aria-hidden="true">
                  {markerText(point, index, !!route) || '•'}
                </span>
                <span className={styles.listName}>{point.name}</span>
              </button>
            </li>
          ))}
          {points.length === 0 ? <li className={styles.listEmpty}>표시할 장소가 없어요</li> : null}
        </ol>
      </div>

      <p className={styles.attribution}>
        {reason ? (
          '배경 지도 없이 위치만 표시 · 점선은 개략 연결선'
        ) : useGoogle ? (
          route ? '점선은 개략 연결선' : null
        ) : (
          <>
            <a href={config.attributionUrl} target="_blank" rel="noopener noreferrer">
              {config.attribution}
            </a>
            {route ? ' · 점선은 개략 연결선' : ''}
          </>
        )}
      </p>
    </div>
  );
}
