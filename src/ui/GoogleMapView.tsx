/**
 * 구글 지도 보기 (TileMap 안에서 키가 있을 때만 씀). Leaflet 보기와 같은 약속을 지켜요:
 * - 마커는 같은 모양(DOM 노드, 같은 CSS), 누르면 onSelect
 * - 날짜 동선이면 점선 연결선, 장소 목록이 바뀌면 범위 맞추기, 선택하면 강조
 * - focus(아직 담지 않은 후보)는 점선 고리 마커로 보여 주고 그 자리로 확대
 * 불러오기 실패나 키 거부는 onFail로 알려서 무료 지도로 돌아가요.
 */
import { useEffect, useRef } from 'react';
import { googleLibrary, googleMapId, onGoogleAuthFailure } from '@/platform/googleMaps';
import { cx } from './primitives';
import type { TileMapPoint } from './TileMap';
import styles from './TileMap.module.css';

const FOCUS_ZOOM = 16;

interface Props {
  points: TileMapPoint[];
  route?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  focus?: TileMapPoint;
  onFail: () => void;
  markerText: (point: TileMapPoint, index: number, route: boolean) => string;
  toneClass: (tone: TileMapPoint['tone']) => string | undefined;
}

interface MarkerEntry {
  marker: google.maps.marker.AdvancedMarkerElement;
  element: HTMLElement;
}

function isDark(): boolean {
  const theme = document.documentElement.getAttribute('data-theme');
  if (theme) return theme === 'dark';
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** 마커 DOM: 가운데를 좌표에 맞추려고 감싸서 아래로 반 칸 내려요(구글 기본 기준점은 아래 가운데) */
function markerNode(className: string, text: string): { host: HTMLElement; element: HTMLElement } {
  const host = document.createElement('div');
  host.className = styles.googleMarkerHost ?? '';
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  host.append(element);
  return { host, element };
}

export default function GoogleMapView({ points, route, selectedId, onSelect, focus, onFail, markerText, toneClass }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const libsRef = useRef<{ marker: google.maps.MarkerLibrary; maps: google.maps.MapsLibrary } | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const lineRef = useRef<google.maps.Polyline | null>(null);
  const focusRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const hadFocus = useRef(false);
  const onSelectRef = useRef(onSelect);
  const onFailRef = useRef(onFail);
  const latest = useRef({ points, route, selectedId, focus });
  useEffect(() => {
    onSelectRef.current = onSelect;
    onFailRef.current = onFail;
    latest.current = { points, route, selectedId, focus };
  });
  const readyRef = useRef(false);

  const fit = () => {
    const map = mapRef.current;
    if (!map) return;
    const list = latest.current.points;
    if (list.length === 0) {
      map.setCenter({ lat: 25, lng: 20 });
      map.setZoom(2);
    } else if (list.length === 1 && list[0]) {
      map.setCenter({ lat: list[0].lat, lng: list[0].lng });
      map.setZoom(14);
    } else {
      const bounds = new google.maps.LatLngBounds();
      for (const point of list) bounds.extend({ lat: point.lat, lng: point.lng });
      map.fitBounds(bounds, 48);
    }
  };

  const drawMarkers = () => {
    const map = mapRef.current;
    const libs = libsRef.current;
    if (!map || !libs) return;
    for (const { marker } of markersRef.current.values()) marker.map = null;
    markersRef.current.clear();
    lineRef.current?.setMap(null);
    lineRef.current = null;
    const { points: list, route: isRoute } = latest.current;
    list.forEach((point, index) => {
      const text = markerText(point, index, !!isRoute);
      const { host, element } = markerNode(cx(styles.marker, toneClass(point.tone), !text && styles.markerDot), text);
      const marker = new libs.marker.AdvancedMarkerElement({ map, position: { lat: point.lat, lng: point.lng }, content: host, title: point.name, gmpClickable: true });
      marker.addEventListener('gmp-click', () => onSelectRef.current?.(point.id));
      markersRef.current.set(point.id, { marker, element });
    });
    if (isRoute && list.length > 1) {
      lineRef.current = new libs.maps.Polyline({
        map,
        path: list.map((point) => ({ lat: point.lat, lng: point.lng })),
        strokeOpacity: 0,
        clickable: false,
        icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: '#f7b6dd', scale: 3 }, offset: '0', repeat: '12px' }],
      });
    }
    highlight();
  };

  const highlight = () => {
    const map = mapRef.current;
    const selected = latest.current.selectedId;
    for (const [id, { marker, element }] of markersRef.current) {
      const on = id === selected;
      if (styles.markerSelected) element.classList.toggle(styles.markerSelected, on);
      marker.zIndex = on ? 1000 : 0;
      const position = marker.position;
      if (on && map && position && !map.getBounds()?.contains(position)) map.panTo(position);
    }
  };

  const drawFocus = () => {
    const map = mapRef.current;
    const libs = libsRef.current;
    if (!map || !libs) return;
    if (focusRef.current) focusRef.current.map = null;
    focusRef.current = null;
    const target = latest.current.focus;
    if (!target) {
      if (hadFocus.current) fit();
      hadFocus.current = false;
      return;
    }
    hadFocus.current = true;
    const { host } = markerNode(cx(styles.marker, styles.markerFocus), '');
    focusRef.current = new libs.marker.AdvancedMarkerElement({ map, position: { lat: target.lat, lng: target.lng }, content: host, title: `${target.name} (대략 위치)`, zIndex: 2000 });
    map.setCenter({ lat: target.lat, lng: target.lng });
    map.setZoom(FOCUS_ZOOM);
  };

  // 지도 만들기 (한 번)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let alive = true;
    const unsubscribe = onGoogleAuthFailure(() => onFailRef.current());
    Promise.all([googleLibrary('maps'), googleLibrary('marker')]).then(
      ([maps, marker]) => {
        if (!alive) return;
        libsRef.current = { maps, marker };
        mapRef.current = new maps.Map(container, {
          mapId: googleMapId(),
          center: { lat: 25, lng: 20 },
          zoom: 2,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: 'cooperative',
          colorScheme: isDark() ? google.maps.ColorScheme.DARK : google.maps.ColorScheme.LIGHT,
        });
        mapRef.current.addListener('zoom_changed', () => container.setAttribute('data-zoom', String(mapRef.current?.getZoom() ?? '')));
        readyRef.current = true;
        drawMarkers();
        if (latest.current.focus) drawFocus();
        else fit();
      },
      () => {
        if (alive) onFailRef.current();
      },
    );
    const markers = markersRef.current;
    return () => {
      alive = false;
      unsubscribe();
      for (const { marker } of markers.values()) marker.map = null;
      markers.clear();
      lineRef.current?.setMap(null);
      if (focusRef.current) focusRef.current.map = null;
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 지도는 한 번만 만들어요. 그리기 함수는 latest ref를 읽어요.
  }, []);

  const pointKey = points.map((point) => `${point.id}:${point.lat},${point.lng}`).join('|');
  const visualKey = points.map((point) => `${point.label ?? ''}:${point.tone ?? ''}:${point.name}`).join('|');
  useEffect(() => {
    if (!readyRef.current) return;
    drawMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 키가 points의 변화를 대표해요
  }, [pointKey, visualKey, route]);
  useEffect(() => {
    if (!readyRef.current || hadFocus.current) return;
    fit();
  }, [pointKey]);
  useEffect(() => {
    if (readyRef.current) highlight();
  }, [selectedId, pointKey]);
  const focusKey = focus ? `${focus.id}:${focus.lat},${focus.lng}` : '';
  useEffect(() => {
    if (readyRef.current) drawFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focusKey가 focus를 대표해요
  }, [focusKey]);

  return <div ref={containerRef} className={styles.leaflet} data-map="google" />;
}
