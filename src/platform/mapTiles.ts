/**
 * 지도 타일 설정 — 타일 제공자를 바꾸는 곳은 여기 한 곳뿐이에요.
 * `.env`의 `VITE_MAP_TILE_URL`(https만)과 `VITE_MAP_TILE_ATTRIBUTION`으로 바꿀 수 있어요.
 * 기본값은 OpenStreetMap 표준 타일이에요 (실서비스 전에 이용 정책 확인 필요).
 * CSP의 img-src에도 같은 호스트를 넣어야 해요 (vercel.json).
 */
export interface TileConfig {
  /** Leaflet 형식 주소 템플릿 ({z}/{x}/{y}, 선택적으로 {s}) */
  url: string;
  /** 지도 아래에 보일 출처 문구 (일반 텍스트) */
  attribution: string;
  /** 출처 링크 */
  attributionUrl: string;
  maxZoom: number;
  subdomains: string;
}

export const OSM_TILES: TileConfig = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap 기여자',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  maxZoom: 19,
  subdomains: 'abc',
};

function readEnv(key: string): string | undefined {
  const value: unknown = (import.meta.env as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 출처 링크는 https 주소만 받아요 (javascript: 등은 버려요). */
function safeHttpsUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function getTileConfig(): TileConfig {
  const custom = readEnv('VITE_MAP_TILE_URL');
  if (!custom || !custom.startsWith('https://') || !custom.includes('{z}')) return OSM_TILES;
  return {
    url: custom,
    attribution: readEnv('VITE_MAP_TILE_ATTRIBUTION') ?? '지도 타일 제공자',
    attributionUrl: safeHttpsUrl(readEnv('VITE_MAP_TILE_ATTRIBUTION_URL')) ?? new URL(custom.replace(/\{[a-z]\}/g, '0')).origin,
    maxZoom: 19,
    subdomains: 'abc',
  };
}

/** 타일 제공자 인터페이스 — 기본 구현은 환경변수 설정(`getTileConfig`)이에요. 제공자를 바꿀 때 이 모양을 맞추면 돼요. */
export interface MapTileProvider {
  id: string;
  getConfig(): TileConfig;
}

export const defaultTileProvider: MapTileProvider = { id: 'env-or-osm', getConfig: getTileConfig };
