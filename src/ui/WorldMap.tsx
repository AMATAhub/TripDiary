import { type KeyboardEvent, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type GeoProjection, geoMercator } from 'd3-geo';
import type { Feature, Geometry } from 'geojson';
import { Minus, Plus } from 'lucide-react';
import { countryByCode } from '@/domain/countries';
import type { CountryInfo } from '@/domain/trip';
import { whenPageSettled } from '@/app/idle';
import { getFaults } from '@/debug/faults';
import { MAP_HINT_TEXT, svgToView, useMapGestures } from './mapGestures';
import { IconButton, cx } from './primitives';
import { type ProjectedCountry, WORLD_SCALE, WORLD_W, projectWorldBytes } from './worldGeo';
import styles from './ui.module.css';

/** 지도 데이터 두 단계: 1:110m(약 38KB gzip, 처음엔 이것) · 1:50m(약 230KB gzip, 확대하거나 작은 나라가 필요할 때만) */
export type GeoDetail = '110m' | '50m';

const geoCache = new Map<GeoDetail, Promise<ProjectedCountry[]>>();

// 나라 모양 미리 그리기는 Web Worker에서 해요(1:50m는 CPU 4배 감속에서 1초 넘게 화면을 막았어요). 받기(fetch)는 여기서 해요.
let geoWorker: Worker | null | undefined;
let nextJob = 0;
const jobs = new Map<number, { bytes: ArrayBuffer; resolve: (value: ProjectedCountry[]) => void; reject: (error: unknown) => void }>();

/** worker를 못 쓰면(없음·불러오기 실패) 이 스레드에서 그려요. */
function projectHere(job: { bytes: ArrayBuffer; resolve: (value: ProjectedCountry[]) => void; reject: (error: unknown) => void }) {
  try {
    job.resolve(projectWorldBytes(job.bytes));
  } catch (error) {
    job.reject(error);
  }
}

function startWorker(): Worker | null {
  if (geoWorker !== undefined) return geoWorker;
  try {
    geoWorker = typeof Worker === 'function' ? new Worker(new URL('./worldGeo.worker.ts', import.meta.url), { type: 'module' }) : null;
  } catch {
    geoWorker = null;
  }
  if (geoWorker) {
    geoWorker.onmessage = (event: MessageEvent<{ id: number; countries?: ProjectedCountry[]; error?: string }>) => {
      const job = jobs.get(event.data.id);
      if (!job) return;
      jobs.delete(event.data.id);
      if (event.data.countries) job.resolve(event.data.countries);
      else job.reject(new Error(event.data.error ?? 'geo worker'));
    };
    geoWorker.onerror = (event) => {
      event.preventDefault();
      geoWorker?.terminate();
      geoWorker = null;
      const pending = [...jobs.values()];
      jobs.clear();
      pending.forEach(projectHere);
    };
  }
  return geoWorker;
}

function projectWorld(bytes: ArrayBuffer): Promise<ProjectedCountry[]> {
  return new Promise((resolve, reject) => {
    const job = { bytes, resolve, reject };
    const worker = startWorker();
    if (!worker) {
      projectHere(job);
      return;
    }
    const id = (nextJob += 1);
    jobs.set(id, job);
    worker.postMessage({ id, bytes }); // 복사해서 보내요(worker가 실패하면 여기서 다시 그려야 해서)
  });
}

/** 세계지도 데이터(Natural Earth, self-host)를 필요할 때 단계별로 한 번만 불러와 기준 투영으로 그려 둬요. */
export function loadWorld(detail: GeoDetail = '110m'): Promise<ProjectedCountry[]> {
  let cached = geoCache.get(detail);
  if (!cached) {
    cached = fetch(`/geo/countries-${detail}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`geo ${response.status}`);
        return response.arrayBuffer();
      })
      .then(projectWorld)
      .catch((error: unknown) => {
        geoCache.delete(detail);
        throw error;
      });
    geoCache.set(detail, cached);
  }
  return cached;
}

/** 기준 투영 상자들을 extent에 맞춰요 (d3 fitExtent와 같은 계산, 나라 모양을 다시 투영하지 않아요) */
function fitBoxes(projection: GeoProjection, boxes: readonly (readonly [number, number, number, number])[], [[ax, ay], [bx, by]]: [[number, number], [number, number]]) {
  const x0 = Math.min(...boxes.map((box) => box[0]));
  const y0 = Math.min(...boxes.map((box) => box[1]));
  const x1 = Math.max(...boxes.map((box) => box[2]));
  const y1 = Math.max(...boxes.map((box) => box[3]));
  const w = bx - ax;
  const h = by - ay;
  const k = Math.min(w / Math.max(x1 - x0, 1e-6), h / Math.max(y1 - y0, 1e-6));
  projection.scale(WORLD_SCALE * k).translate([ax + (w - k * (x1 + x0)) / 2, ay + (h - k * (y1 + y0)) / 2]);
}

/** 세계 전체가 화면에서 1200px(= 800px × 1.5)보다 넓게 그려질 만큼 확대되면 1:50m로 바꿔요. 그보다 작으면 1:110m와 구분이 거의 안 돼요. */
export const DETAIL_ZOOM = 1.5;

/**
 * 1:50m가 필요한지. 1:110m에는 작은 나라(싱가포르·홍콩·몰타 등 61곳)가 없어서,
 * 표시할 나라가 빠져 있으면 바로 1:50m로 바꿔요. 그 밖에는 화면에서 충분히 확대됐을 때만.
 */
export function needsDetailedMap({ zoom, codes, available }: { zoom: number; codes: readonly string[]; available: ReadonlySet<string> }): boolean {
  if (codes.some((code) => code && !available.has(code))) return true;
  return zoom >= DETAIL_ZOOM;
}

// ───────────── 도시 이름 놓기 ─────────────

export interface LabelPoint {
  name: string;
  /** 화면 px */
  x: number;
  y: number;
}
export type LabelSide = 'right' | 'left' | 'top' | 'bottom';
export interface PlacedLabel extends LabelPoint {
  /** null = 네 자리 모두 겹쳐서 이름을 숨겨요(점은 그대로) */
  side: LabelSide | null;
}

const LABEL_FONT = 12;
const LABEL_GAP = 7;
const DOT_BOX = 5;
const LABEL_SIDES: readonly LabelSide[] = ['right', 'left', 'top', 'bottom'];

/** 12px 굵은 글씨 폭 어림값: 한글·한자는 한 글자 ≈ 1em, 나머지 ≈ 0.6em, 흰 테두리 몫 4px */
export function estimateLabelWidth(text: string): number {
  let width = 4;
  for (const char of text) width += /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff]/.test(char) ? LABEL_FONT : LABEL_FONT * 0.6;
  return width;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** 점 기준 이름 상자 (화면 px). text의 기준선·정렬은 labelAttrs와 같아요. */
function labelBox(point: LabelPoint, side: LabelSide, width: number): Box {
  const h = LABEL_FONT + 2;
  switch (side) {
    case 'right':
      return { x1: point.x + LABEL_GAP, y1: point.y - h / 2, x2: point.x + LABEL_GAP + width, y2: point.y + h / 2 };
    case 'left':
      return { x1: point.x - LABEL_GAP - width, y1: point.y - h / 2, x2: point.x - LABEL_GAP, y2: point.y + h / 2 };
    case 'top':
      return { x1: point.x - width / 2, y1: point.y - LABEL_GAP + 1 - h, x2: point.x + width / 2, y2: point.y - LABEL_GAP + 1 };
    case 'bottom':
      return { x1: point.x - width / 2, y1: point.y + LABEL_GAP - 1, x2: point.x + width / 2, y2: point.y + LABEL_GAP - 1 + h };
  }
}

/** <text>의 x·y·정렬 (점을 원점으로, 화면 px) */
export function labelAttrs(side: LabelSide): { x: number; y: number; textAnchor: 'start' | 'end' | 'middle' } {
  switch (side) {
    case 'right':
      return { x: LABEL_GAP, y: 4, textAnchor: 'start' };
    case 'left':
      return { x: -LABEL_GAP, y: 4, textAnchor: 'end' };
    case 'top':
      return { x: 0, y: -LABEL_GAP - 2, textAnchor: 'middle' };
    case 'bottom':
      return { x: 0, y: LABEL_GAP + LABEL_FONT - 1, textAnchor: 'middle' };
  }
}

const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/**
 * 도시 이름을 서로·다른 점과 겹치지 않게 놓아요. 앞에 온 도시부터 오른쪽 → 왼쪽 → 위 → 아래 순서로 시도하고,
 * 네 자리 모두 겹치면(또는 bounds 밖이면) 그 이름만 숨겨요. 점은 항상 그려요.
 * 같은 입력이면 항상 같은 결과예요.
 */
export function placeLabels(points: readonly LabelPoint[], bounds?: Box, measure: (text: string) => number = estimateLabelWidth): PlacedLabel[] {
  const dots: Box[] = points.map((point) => ({ x1: point.x - DOT_BOX, y1: point.y - DOT_BOX, x2: point.x + DOT_BOX, y2: point.y + DOT_BOX }));
  const placed: Box[] = [];
  return points.map((point) => {
    const width = measure(point.name);
    for (const side of LABEL_SIDES) {
      const box = labelBox(point, side, width);
      if (bounds && (box.x1 < bounds.x1 || box.y1 < bounds.y1 || box.x2 > bounds.x2 || box.y2 > bounds.y2)) continue;
      if (dots.some((dot) => overlaps(dot, box)) || placed.some((other) => overlaps(other, box))) continue;
      placed.push(box);
      return { ...point, side };
    }
    return { ...point, side: null };
  });
}

// ───────────── 처음 보일 범위 ─────────────

export interface GeoPoint {
  /** 나라 코드 (ISO 숫자) */
  code: string;
  lat: number;
  lng: number;
}

/** 한데 모였다고 볼 범위: 경도 70°·위도 45° 안이면 모두 보여 줘요(유럽 전체, 동아시아 전체 정도). */
const CLUSTER_SPAN = { lng: 70, lat: 45 };
/** 같은 무리로 묶는 거리(°, 경도는 위도에 맞춰 줄여요). 유럽 안 도시들은 묶이고 유럽–일본은 떨어져요. */
const CLUSTER_LINK_DEG = 30;

/**
 * 홈 지도를 처음 열 때 맞출 점들.
 * 규칙: 다녀온·계획한 도시가 경도 70°·위도 45° 안에 모여 있으면 전부. 그보다 넓게 흩어져 있으면 30° 안쪽끼리 무리를 짓고
 * **나라 수가 가장 많은 무리**(같으면 도시 수, 그래도 같으면 목록에서 먼저 나온 무리)에 맞춰요.
 * 예: 프랑스·이탈리아·스페인 + 일본 → 유럽에 맞추고 일본은 축소(−)하면 보여요. 한 나라만 멀리 있다고 세계 전체로 줄이지 않아요.
 * 같은 입력이면 항상 같은 결과예요.
 */
export function mainClusterPoints<T extends GeoPoint>(points: readonly T[]): T[] {
  if (points.length <= 1) return [...points];
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  if (Math.max(...lngs) - Math.min(...lngs) <= CLUSTER_SPAN.lng && Math.max(...lats) - Math.min(...lats) <= CLUSTER_SPAN.lat) return [...points];
  const near = (a: T, b: T) => {
    const cos = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
    return Math.hypot(a.lat - b.lat, (a.lng - b.lng) * cos) <= CLUSTER_LINK_DEG;
  };
  // 단일 연결 묶음(점이 많지 않아 O(n²)로 충분해요)
  const group = points.map((_, index) => index);
  const root = (index: number): number => (group[index] === index ? index : (group[index] = root(group[index] ?? index)));
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const a = points[i];
      const b = points[j];
      if (a && b && near(a, b)) group[root(j)] = root(i);
    }
  }
  const clusters = new Map<number, T[]>();
  points.forEach((point, index) => {
    const key = root(index);
    clusters.set(key, [...(clusters.get(key) ?? []), point]);
  });
  let best: T[] = [];
  for (const cluster of clusters.values()) {
    const countries = new Set(cluster.map((point) => point.code)).size;
    const bestCountries = new Set(best.map((point) => point.code)).size;
    if (countries > bestCountries || (countries === bestCountries && cluster.length > best.length)) best = cluster;
  }
  return best;
}

const W = WORLD_W;
const H = 440;
/** 확대 한계 */
const MAX_K = 8;

interface WorldMapProps {
  countries: readonly CountryInfo[];
  /** 'auto' = 여행한 지역으로 자동 확대, 'world' = 전체 */
  scope?: 'auto' | 'world';
  /** auto일 때 맞출 범위: 'all' = 여행한 나라 전부, 'main' = 가장 큰 무리(mainClusterPoints, 홈 지도) */
  fit?: 'all' | 'main';
  /** 특정 나라만 보기 (ISO 숫자 코드) */
  focusCode?: string;
  showCities?: boolean;
  className?: string;
  label?: string;
}

const STATUS_LABEL = { visited: '다녀옴', planned: '계획' } as const;

function describe(info: CountryInfo): string {
  const [year, month] = info.month.split('-');
  return `${info.name} · ${STATUS_LABEL[info.status]} · ${year}년 ${Number(month)}월`;
}

/**
 * 번들에 포함한 벡터 세계지도. 다녀온 나라 = 분홍 채움, 계획 = 연두 사선 해칭.
 * 색만으로 구분하지 않아요: 해칭 패턴 + 범례 + 툴팁 + 화면 낭독기용 목록.
 * 키보드: 나라에 Tab으로 이동, +/−로 확대·축소, 화살표로 이동.
 */
export function WorldMap({ countries, scope = 'auto', fit = 'all', focusCode, showCities = true, className, label = '내 여행 지도' }: WorldMapProps) {
  const [world, setWorld] = useState<{ detail: GeoDetail; features: ProjectedCountry[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // preserveAspectRatio="slice": 칸을 꽉 채우는 쪽 배율로 그려지고 남는 쪽은 가운데 기준으로 잘려요.
  const renderScale = size ? Math.max(size.w / W, size.h / H) : 1;

  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setSize({ w: element.clientWidth, h: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 지도 데이터는 첫 화면(사진·글자)이 다 그려진 뒤 한가할 때 불러와요 (LCP·TBT 보호). 먼저 1:110m.
  useEffect(() => {
    let cancelled = false;
    const cancelWait = whenPageSettled(() => {
      if (getFaults().offline) {
        setFailed(true);
        return;
      }
      loadWorld('110m').then(
        (loaded) => {
          if (!cancelled) setWorld((current) => current ?? { detail: '110m', features: loaded });
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    });
    return () => {
      cancelled = true;
      cancelWait();
    };
  }, []);
  const features = world?.features ?? null;

  const byCode = useMemo(() => new Map(countries.filter((item) => item.code).map((item) => [item.code, item])), [countries]);

  // 나라 모양은 기준 투영으로 미리 그려 둔 것(worker)을 그대로 쓰고, 맞춘 범위는 transform으로만 씌워요.
  const { cityDots, fitZoom, shapeTransform } = useMemo(() => {
    if (!features) return { cityDots: [] as { name: string; x: number; y: number }[], fitZoom: 1, shapeTransform: undefined };
    const codes = focusCode ? [focusCode] : scope === 'auto' ? [...byCode.keys()] : [];
    const targets = features.filter((item) => codes.includes(item.id));
    const projection = geoMercator();
    if (targets.length > 0) {
      // 여행한 도시 좌표 기준으로 맞추면 해외 영토(프랑스령 기아나 등) 때문에 축소되는 일을 막을 수 있어요.
      const allPoints = countries
        .filter((item) => codes.includes(item.code))
        .flatMap((item) => item.cities.map((city) => ({ ...city, code: item.code })))
        .filter((city): city is { name: string; lat: number; lng: number; code: string } => city.lat !== undefined && city.lng !== undefined);
      const cityPoints = fit === 'main' && !focusCode ? mainClusterPoints(allPoints) : allPoints;
      if (cityPoints.length > 0) {
        const lats = cityPoints.map((city) => city.lat);
        const lngs = cityPoints.map((city) => city.lng);
        const padLng = Math.max(9, (Math.max(...lngs) - Math.min(...lngs)) * 0.12);
        const padLat = Math.max(6, (Math.max(...lats) - Math.min(...lats)) * 0.3);
        const box: Feature<Geometry> = {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'MultiPoint',
            coordinates: [
              [Math.max(-175, Math.min(...lngs) - padLng), Math.max(-60, Math.min(...lats) - padLat)],
              [Math.min(175, Math.max(...lngs) + padLng), Math.min(74, Math.max(...lats) + padLat)],
            ],
          },
        };
        projection.fitExtent([[0, 0], [W, H]], box);
      } else {
        fitBoxes(projection, targets.map((item) => item.box), [[40, 30], [W - 40, H - 30]]);
      }
    } else {
      projection.fitExtent([[0, 10], [W, H - 10]], {
        type: 'Feature',
        properties: {},
        geometry: { type: 'MultiPoint', coordinates: [[-170, -55], [180, 74]] },
      } as Feature<Geometry>);
    }
    const dots = countries
      .flatMap((item) => item.cities)
      .flatMap((city) => {
        if (city.lat === undefined || city.lng === undefined) return [];
        const point = projection([city.lng, city.lat]);
        return point ? [{ name: city.name, x: point[0], y: point[1] }] : [];
      });
    const ratio = projection.scale() / WORLD_SCALE;
    const [tx, ty] = projection.translate();
    return { cityDots: dots, fitZoom: ratio, shapeTransform: `translate(${tx} ${ty}) scale(${ratio})` };
  }, [features, countries, byCode, scope, focusCode, fit]);
  // 처음 맞춘 범위보다 더 줄여서 세계 전체까지 볼 수 있어요(무리 밖 나라를 보려면). 세계 전체 배율 = 1 / fitZoom.
  const minK = Math.min(1, 1 / Math.max(fitZoom, 1e-6));

  // 확대해서 보거나(지역 자동 맞춤 포함) 1:110m에 없는 작은 나라가 있으면 한가할 때 1:50m로 바꿔요.
  const available = useMemo(() => new Set(features?.map((item) => item.id) ?? []), [features]);
  const wantDetail =
    world?.detail === '110m' && needsDetailedMap({ zoom: fitZoom * view.k * renderScale, codes: [...byCode.keys()], available });
  useEffect(() => {
    if (!wantDetail) return;
    let cancelled = false;
    const cancelWait = whenPageSettled(() => {
      loadWorld('50m').then(
        (loaded) => {
          // 나라 240여 개를 다시 그리는 일이라 끊어서 그려요(그사이 누른 단추가 먼저 반응해요).
          if (!cancelled) startTransition(() => setWorld({ detail: '50m', features: loaded }));
        },
        () => undefined, // 1:110m 그대로 둬요
      );
    });
    return () => {
      cancelled = true;
      cancelWait();
    };
  }, [wantDetail]);

  useEffect(() => {
    setView({ k: 1, x: 0, y: 0 });
  }, [scope, focusCode]);

  const zoom = (factor: number) => {
    setView((current) => {
      const k = Math.min(MAX_K, Math.max(minK, current.k * factor));
      const ratio = k / current.k;
      // 화면 가운데를 기준으로 확대
      const x = W / 2 - (W / 2 - current.x) * ratio;
      const y = H / 2 - (H / 2 - current.y) * ratio;
      return k === 1 ? { k, x: 0, y: 0 } : { k, x, y };
    });
  };

  const pan = (dx: number, dy: number) => setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = 40;
    if (event.key === '+' || event.key === '=') zoom(1.5);
    else if (event.key === '-' || event.key === '_') zoom(1 / 1.5);
    else if (event.key === 'ArrowLeft') pan(step, 0);
    else if (event.key === 'ArrowRight') pan(-step, 0);
    else if (event.key === 'ArrowUp') pan(0, step);
    else if (event.key === 'ArrowDown') pan(0, -step);
    else return;
    event.preventDefault();
  };

  // 휠·모아쥐기·끌기: 지도 칸 안에서만 (밖에서는 페이지가 스크롤돼요). 최소·최대 배율은 버튼과 같아요.
  const { hint } = useMapGestures(wrapRef, {
    minK,
    maxK: MAX_K,
    toView: (x, y) => svgToView(svgRef.current, x, y),
    update: setView,
  });

  const showTip = useCallback((info: CountryInfo, target: Element) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const box = target.getBoundingClientRect();
    const base = wrap.getBoundingClientRect();
    setTip({ text: describe(info), x: box.left + box.width / 2 - base.left, y: box.top + box.height / 2 - base.top });
  }, []);

  // 나라 모양은 확대·이동(view)이 바뀌어도 다시 만들지 않아요.
  const countryNodes = useMemo(
    () =>
      (features ?? []).map((item, index) => {
        const info = byCode.get(item.id);
        const key = `${item.id}-${index}`;
        if (!info) return <path key={key} d={item.d} className={styles.mapCountry} />;
        return (
          <path
            key={key}
            d={item.d}
            className={cx(styles.mapCountry, styles.mapCountryActive, info.status === 'visited' ? styles.mapVisited : styles.mapPlanned)}
            tabIndex={0}
            role="img"
            aria-label={describe(info)}
            onMouseEnter={(event) => showTip(info, event.currentTarget)}
            onMouseLeave={() => setTip(null)}
            onFocus={(event) => showTip(info, event.currentTarget)}
            onBlur={() => setTip(null)}
          />
        );
      }),
    [features, byCode, showTip],
  );

  // 화면에 그려지는 배율을 되돌려서 도시 라벨이 항상 12px로 보이게 해요.
  const labelScale = 1 / (view.k * renderScale);

  // 도시 이름: 화면 px로 바꿔서 네 자리(오른쪽·왼쪽·위·아래) 중 안 겹치는 곳에 놓아요. 다 겹치면 이름만 숨겨요
  // (이름은 툴팁·목록으로 읽을 수 있어요). 같은 도시가 두 번 나오면 한 번만 그려요.
  const labels = useMemo(() => {
    const seen = new Set<string>();
    const unique = cityDots.filter((city) => (seen.has(city.name) ? false : (seen.add(city.name), true)));
    // 화면 px (svg 왼쪽 위 기준). 잘려서 안 보이는 쪽으로는 이름을 놓지 않아요.
    const toScreen = (value: number, offset: number) => (value * view.k + offset) * renderScale;
    const bounds = size
      ? { x1: (W * renderScale - size.w) / 2, y1: (H * renderScale - size.h) / 2, x2: (W * renderScale + size.w) / 2, y2: (H * renderScale + size.h) / 2 }
      : undefined;
    const placed = placeLabels(
      unique.map((city) => ({ name: city.name, x: toScreen(city.x, view.x), y: toScreen(city.y, view.y) })),
      bounds,
    );
    return placed.map((label, index) => ({ ...label, x: unique[index]?.x ?? 0, y: unique[index]?.y ?? 0 }));
  }, [cityDots, view, renderScale, size]);

  return (
    <div className={cx(styles.mapWrap, className)} ref={wrapRef} onKeyDown={onKeyDown}>
      <svg
        className={styles.mapSvg}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
        role="group"
        aria-label={`${label}. 더하기·빼기 키로 확대·축소, 화살표 키로 이동해요.`}
        tabIndex={0}
        ref={svgRef}
      >
        <defs>
          {/* 나라 모양 칸(shapeTransform)의 배율을 되돌려서 빗금 굵기가 맞춘 범위와 상관없이 같아요 */}
          <pattern id="ttn-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform={`scale(${1 / fitZoom}) rotate(45)`}>
            <rect width="7" height="7" fill="var(--lime-soft)" />
            <rect width="3.5" height="7" fill="var(--lime)" />
          </pattern>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <g transform={shapeTransform}>{countryNodes}</g>
          {showCities
            ? labels.map((city) => {
                const attrs = city.side ? labelAttrs(city.side) : null;
                return (
                  <g key={city.name} transform={`translate(${city.x} ${city.y}) scale(${labelScale})`}>
                    <circle r="4" className={styles.mapCityDot} />
                    {attrs ? (
                      <text x={attrs.x} y={attrs.y} textAnchor={attrs.textAnchor} className={styles.mapCityLabel}>
                        {city.name}
                      </text>
                    ) : null}
                  </g>
                );
              })
            : null}
        </g>
      </svg>

      {!features && !failed ? <div className={styles.mapState} aria-hidden="true" /> : null}
      {failed ? (
        <div className={styles.mapState} role="status">
          지도를 불러오지 못했어요. 저장한 장소와 일정은 그대로예요.
        </div>
      ) : null}

      {hint ? (
        <div className={styles.mapHint} aria-hidden="true">
          {MAP_HINT_TEXT}
        </div>
      ) : null}

      {tip ? (
        <div className={styles.mapTooltip} style={{ left: tip.x, top: tip.y }} role="tooltip">
          {tip.text}
        </div>
      ) : null}

      <div className={styles.mapLegend} aria-hidden="true">
        <span className={styles.mapLegendItem}>
          <span className={styles.legendDot} style={{ background: 'repeating-linear-gradient(45deg, var(--lime) 0 2px, var(--lime-soft) 2px 4px)' }} />
          계획
        </span>
        <span className={styles.mapLegendItem}>
          <span className={styles.legendDot} style={{ background: 'var(--pink)' }} />
          다녀옴
        </span>
        <span className={styles.mapLegendItem}>
          <span className={styles.legendDot} style={{ background: 'var(--map-land)' }} />
          안 가봄
        </span>
      </div>

      <div className={styles.mapZoom}>
        <IconButton icon={Plus} label="지도 확대" size="sm" onClick={() => zoom(1.5)} disabled={view.k >= MAX_K} />
        <IconButton icon={Minus} label="지도 축소" size="sm" onClick={() => zoom(1 / 1.5)} disabled={view.k <= minK + 1e-6} />
      </div>

      {/* 지도 대신 읽을 수 있는 목록 */}
      <ul className="sr-only" aria-label="나라별 여행 상태">
        {countries.length === 0 ? <li>아직 다녀오거나 계획한 나라가 없어요</li> : null}
        {countries.map((info) => (
          <li key={info.code || info.name}>{describe(info)}</li>
        ))}
      </ul>
    </div>
  );
}

/** 사전에 있는 나라 이름 (드롭다운용) */
export function countryLabel(code: string): string {
  return countryByCode(code)?.ko ?? code;
}
