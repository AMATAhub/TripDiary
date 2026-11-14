import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { Minus, Plus } from 'lucide-react';
import { countryByCode } from '@/domain/countries';
import type { CountryInfo } from '@/domain/trip';
import { getFaults } from '@/debug/faults';
import { IconButton, cx } from './primitives';
import styles from './ui.module.css';

type CountryFeature = Feature<Geometry, { name: string }>;

let geoCache: Promise<CountryFeature[]> | null = null;

/** 세계지도 데이터(Natural Earth 1:50m, self-host)를 필요할 때 한 번만 불러와요. */
export function loadWorld(): Promise<CountryFeature[]> {
  if (!geoCache) {
    geoCache = fetch('/geo/countries-50m.json')
      .then((response) => {
        if (!response.ok) throw new Error(`geo ${response.status}`);
        return response.json() as Promise<Topology<{ countries: GeometryCollection<{ name: string }> }>>;
      })
      .then((topology) => {
        const collection = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>;
        return collection.features.filter((item) => item.id !== '010'); // 남극 제외
      })
      .catch((error: unknown) => {
        geoCache = null;
        throw error;
      });
  }
  return geoCache;
}

const W = 800;
const H = 440;

interface WorldMapProps {
  countries: readonly CountryInfo[];
  /** 'auto' = 여행한 지역으로 자동 확대, 'world' = 전체 */
  scope?: 'auto' | 'world';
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
export function WorldMap({ countries, scope = 'auto', focusCode, showCities = true, className, label = '내 여행 지도' }: WorldMapProps) {
  const [features, setFeatures] = useState<CountryFeature[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [renderScale, setRenderScale] = useState(1);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setRenderScale(Math.max(element.clientWidth / W, element.clientHeight / H));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const start = () => {
      if (getFaults().offline) {
        setFailed(true);
        return;
      }
      loadWorld().then(
        (loaded) => {
          if (!cancelled) setFeatures(loaded);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    };
    // 홈이 먼저 그려진 뒤에 불러와요 (초기 JS·LCP 예산 보호)
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(start, { timeout: 1200 }) : (setTimeout(start, 200) as unknown as number);
    return () => {
      cancelled = true;
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, []);

  const byCode = useMemo(() => new Map(countries.filter((item) => item.code).map((item) => [item.code, item])), [countries]);

  const { paths, cityDots } = useMemo(() => {
    if (!features) return { paths: [] as { key: string; id: string; d: string; name: string }[], cityDots: [] as { name: string; x: number; y: number }[] };
    const codes = focusCode ? [focusCode] : scope === 'auto' ? [...byCode.keys()] : [];
    const targets = features.filter((item) => codes.includes(String(item.id)));
    const projection = geoMercator();
    if (targets.length > 0) {
      // 여행한 도시 좌표 기준으로 맞추면 해외 영토(프랑스령 기아나 등) 때문에 축소되는 일을 막을 수 있어요.
      const cityPoints = countries
        .filter((item) => codes.includes(item.code))
        .flatMap((item) => item.cities)
        .filter((city): city is { name: string; lat: number; lng: number } => city.lat !== undefined && city.lng !== undefined);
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
        projection.fitExtent([[40, 30], [W - 40, H - 30]], { type: 'FeatureCollection', features: targets } as FeatureCollection);
      }
    } else {
      projection.fitExtent([[0, 10], [W, H - 10]], {
        type: 'Feature',
        properties: {},
        geometry: { type: 'MultiPoint', coordinates: [[-170, -55], [180, 74]] },
      } as Feature<Geometry>);
    }
    const path = geoPath(projection);
    const drawn = features.map((item, index) => ({ key: `${String(item.id)}-${index}`, id: String(item.id), d: path(item) ?? '', name: item.properties.name })).filter((item) => item.d);
    const dots = countries
      .flatMap((item) => item.cities)
      .flatMap((city) => {
        if (city.lat === undefined || city.lng === undefined) return [];
        const point = projection([city.lng, city.lat]);
        return point ? [{ name: city.name, x: point[0], y: point[1] }] : [];
      });
    return { paths: drawn, cityDots: dots };
  }, [features, countries, byCode, scope, focusCode]);

  useEffect(() => {
    setView({ k: 1, x: 0, y: 0 });
  }, [scope, focusCode]);

  const zoom = (factor: number) => {
    setView((current) => {
      const k = Math.min(8, Math.max(1, current.k * factor));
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

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const state = drag.current;
    const wrap = wrapRef.current;
    if (!state || state.id !== event.pointerId || !wrap) return;
    const scaleX = W / wrap.clientWidth;
    pan((event.clientX - state.x) * scaleX, (event.clientY - state.y) * scaleX);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const showTip = (info: CountryInfo, target: Element) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const box = target.getBoundingClientRect();
    const base = wrap.getBoundingClientRect();
    setTip({ text: describe(info), x: box.left + box.width / 2 - base.left, y: box.top + box.height / 2 - base.top });
  };

  // 화면에 그려지는 배율을 되돌려서 도시 라벨이 항상 11px로 보이게 해요.
  const labelScale = 1 / (view.k * renderScale);

  return (
    <div className={cx(styles.mapWrap, className)} ref={wrapRef} onKeyDown={onKeyDown}>
      <svg
        className={styles.mapSvg}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
        role="group"
        aria-label={`${label}. 더하기·빼기 키로 확대·축소, 화살표 키로 이동해요.`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <defs>
          <pattern id="ttn-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="var(--lime-soft)" />
            <rect width="3.5" height="7" fill="var(--lime)" />
          </pattern>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {paths.map((item) => {
            const info = byCode.get(item.id);
            if (!info) return <path key={item.key} d={item.d} className={styles.mapCountry} />;
            return (
              <path
                key={item.key}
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
          })}
          {showCities
            ? cityDots.map((city, index) => {
                // 가까운 도시끼리 이름이 겹치면 점만 남겨요 (이름은 툴팁·목록으로 읽을 수 있어요).
                const px = view.k * renderScale;
                const crowded = cityDots.slice(0, index).some((other) => Math.abs(other.y - city.y) * px < 13 && Math.abs(other.x - city.x) * px < 58);
                return (
                  <g key={city.name} transform={`translate(${city.x} ${city.y}) scale(${labelScale})`}>
                    <circle r="4" className={styles.mapCityDot} />
                    {crowded ? null : (
                      <text x="8" y="4" className={styles.mapCityLabel}>
                        {city.name}
                      </text>
                    )}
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
        <IconButton icon={Plus} label="지도 확대" size="sm" onClick={() => zoom(1.5)} disabled={view.k >= 8} />
        <IconButton icon={Minus} label="지도 축소" size="sm" onClick={() => zoom(1 / 1.5)} disabled={view.k <= 1} />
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
