/**
 * EXIF 읽기 도우미. 웹(src/platform/exif.ts)과 같은 exifr 옵션으로 읽어서 결과를 비교할 수 있게 해요.
 * 다른 점 두 가지:
 * - exifr 기본 묶음(full.umd.js)은 동적 import() 때문에 Hermes가 컴파일하지 못해서 lite 묶음(JPEG·HEIC)을 써요 (exifr-lite.d.ts).
 * - lite·full.legacy 묶음에 웹의 `pick` 옵션을 주면 오류가 나요(Node에서 확인). 그래서 pick 없이 같은 구역(tiff·exif·gps)만 읽어요.
 */
import './navigator-shim';
import { parse as parseExif } from 'exifr/dist/lite.umd.js';

export type ExifFacts = {
  takenAt?: string;
  device?: string;
  lat?: number;
  lng?: number;
  /** 원본에 GPS 태그 칸이 있었는지 (값이 0이거나 비어도 칸은 있을 수 있어요) */
  hasGpsTags: boolean;
  /** exifr가 아무것도 못 찾았는지 */
  empty: boolean;
  /** exifr가 던진 오류 */
  parseError?: string;
};

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function validCoord(value: unknown, limit: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit && value !== 0 ? round6(value) : undefined;
}

/** [도, 분, 초] 배열과 N/S/E/W 기호를 십진수로 바꿔요. */
function dmsToDecimal(dms: unknown, ref: unknown): number | undefined {
  if (!Array.isArray(dms) || dms.length === 0) return typeof dms === 'number' ? dms : undefined;
  const [d = 0, m = 0, s = 0] = dms.map((part) => (typeof part === 'number' ? part : Number(part)));
  if (![d, m, s].every(Number.isFinite)) return undefined;
  const value = d + m / 60 + s / 3600;
  return ref === 'S' || ref === 'W' ? -value : value;
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\0/g, '').trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function joinDevice(make: unknown, model: unknown): string | undefined {
  const a = text(make);
  const b = text(model);
  if (a && b) return b.toLowerCase().startsWith(a.toLowerCase()) ? b : `${a} ${b}`;
  return a ?? b;
}

function exifDate(value: unknown): string | undefined {
  if (typeof value === 'string') return text(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return undefined;
}

/** 파일 바이트에서 EXIF를 읽어요. 실패하면 empty: true. */
export async function readExifFromBytes(bytes: Uint8Array): Promise<ExifFacts> {
  let raw: Record<string, unknown> | undefined;
  try {
    raw = (await parseExif(bytes, {
      tiff: true,
      exif: true,
      gps: true,
      ifd1: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      reviveValues: false,
      translateValues: false,
    })) as Record<string, unknown> | undefined;
  } catch (error) {
    return { hasGpsTags: false, empty: true, parseError: error instanceof Error ? error.message : String(error) };
  }
  if (!raw) return { hasGpsTags: false, empty: true };
  const lat = validCoord(raw.latitude, 90) ?? validCoord(dmsToDecimal(raw.GPSLatitude, raw.GPSLatitudeRef), 90);
  const lng = validCoord(raw.longitude, 180) ?? validCoord(dmsToDecimal(raw.GPSLongitude, raw.GPSLongitudeRef), 180);
  const offset = text(raw.OffsetTimeOriginal);
  const original = exifDate(raw.DateTimeOriginal) ?? exifDate(raw.CreateDate);
  return {
    takenAt: original ? (offset ? `${original} ${offset}` : original) : undefined,
    device: joinDevice(raw.Make, raw.Model),
    lat: lat !== undefined && lng !== undefined ? lat : undefined,
    lng: lat !== undefined && lng !== undefined ? lng : undefined,
    hasGpsTags: raw.GPSLatitude !== undefined || raw.GPSLongitude !== undefined || raw.latitude !== undefined,
    empty: false,
  };
}

/**
 * 네이티브가 준 EXIF 지도(expo-image-picker의 asset.exif, expo-media-library의 getExif)에서 사실을 꺼내요.
 * Android의 expo-image-picker는 GPSLatitude/GPSLongitude를 부호 있는 십진수로 넣어요.
 */
export function readExifFromMap(map: Record<string, unknown> | null | undefined): ExifFacts {
  if (!map || Object.keys(map).length === 0) return { hasGpsTags: false, empty: true };
  const latRaw = map.GPSLatitude;
  const lngRaw = map.GPSLongitude;
  const toNumber = (value: unknown, ref: unknown): number | undefined => {
    if (typeof value === 'number') {
      // iOS는 양수 + Ref로 줘요. 이미 음수면 그대로 써요.
      return value > 0 && (ref === 'S' || ref === 'W') ? -value : value;
    }
    if (typeof value === 'string') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
      // "37/1,30/1,1234/100" 같은 유리수 문자열
      const parts = value.split(',').map((part) => {
        const [n, d] = part.split('/').map(Number);
        return d ? n / d : n;
      });
      return dmsToDecimal(parts, ref);
    }
    return dmsToDecimal(value, ref);
  };
  const gpsMap = (map['{GPS}'] ?? undefined) as Record<string, unknown> | undefined;
  const lat = validCoord(toNumber(latRaw ?? gpsMap?.Latitude, map.GPSLatitudeRef ?? gpsMap?.LatitudeRef), 90);
  const lng = validCoord(toNumber(lngRaw ?? gpsMap?.Longitude, map.GPSLongitudeRef ?? gpsMap?.LongitudeRef), 180);
  const original = text(map.DateTimeOriginal) ?? text(map.DateTime);
  const offset = text(map.OffsetTimeOriginal);
  return {
    takenAt: original ? (offset ? `${original} ${offset}` : original) : undefined,
    device: joinDevice(map.Make, map.Model),
    lat: lat !== undefined && lng !== undefined ? lat : undefined,
    lng: lat !== undefined && lng !== undefined ? lng : undefined,
    hasGpsTags: latRaw !== undefined || lngRaw !== undefined || gpsMap !== undefined,
    empty: false,
  };
}

/** 위치를 못 찾았을 때 남길 이유 */
export function missingReason(facts: ExifFacts): string | undefined {
  if (facts.parseError) return `exifr 오류: ${facts.parseError}`;
  if (facts.empty) return 'EXIF 없음 (exifr가 읽은 값 없음)';
  if (facts.lat === undefined && facts.hasGpsTags) return 'GPS 칸은 있지만 값이 비었거나 0이에요';
  if (facts.lat === undefined) return 'EXIF는 있지만 GPS 칸이 없어요';
  return undefined;
}

/** "위도, 경도" 또는 "위치 없음" */
export function formatLatLng(lat: number | undefined, lng: number | undefined): string {
  return lat !== undefined && lng !== undefined ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : '위치 없음';
}

/** 밀리초 시각을 ISO 문자열로 (표시용) */
export function formatMillis(ms: number | null | undefined): string | undefined {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return undefined;
  return new Date(ms).toISOString();
}
