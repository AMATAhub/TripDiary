import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { FeatureCollection, Geometry } from 'geojson';

/** 지도 그림 폭(svg viewBox). WorldMap과 같아요. */
export const WORLD_W = 800;
/** 세계 전체를 WORLD_W 폭에 맞췄을 때의 메르카토르 배율(경도 350°) — 나라 모양을 미리 그려 두는 기준 배율 */
export const WORLD_SCALE = WORLD_W / ((350 * Math.PI) / 180);

/** 기준 투영(배율 WORLD_SCALE, 원점 [0,0])으로 미리 그린 나라 하나 */
export interface ProjectedCountry {
  id: string;
  name: string;
  /** svg path d (기준 투영 좌표) */
  d: string;
  /** 기준 투영 좌표의 [x0, y0, x1, y1] */
  box: [number, number, number, number];
}

/**
 * 나라 모양을 기준 투영으로 한 번만 그려 둬요. 메르카토르 맞춤(fitExtent)은 배율·이동만 바꾸므로,
 * 화면에 맞출 때는 이 모양에 `translate(t) scale(배율 / WORLD_SCALE)`만 씌우면 돼요(나라를 다시 투영하지 않아요).
 * 무거운 계산이라 Web Worker(worldGeo.worker.ts)에서 돌려요.
 */
export function projectWorld(topology: Topology<{ countries: GeometryCollection<{ name: string }> }>): ProjectedCountry[] {
  const collection = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>;
  const path = geoPath(geoMercator().scale(WORLD_SCALE).translate([0, 0])).digits(2);
  const out: ProjectedCountry[] = [];
  for (const item of collection.features) {
    if (item.id === '010') continue; // 남극 제외
    const d = path(item);
    if (!d) continue;
    const [[x0, y0], [x1, y1]] = path.bounds(item);
    out.push({ id: String(item.id), name: item.properties.name, d, box: [x0, y0, x1, y1] });
  }
  return out;
}

/** JSON 바이트 → 미리 그린 나라 목록 (worker와 worker가 없을 때 대신 쓰는 길이 같이 써요) */
export function projectWorldBytes(bytes: ArrayBuffer): ProjectedCountry[] {
  return projectWorld(JSON.parse(new TextDecoder().decode(bytes)) as Topology<{ countries: GeometryCollection<{ name: string }> }>);
}
