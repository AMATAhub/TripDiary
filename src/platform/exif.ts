/**
 * EXIF 읽기 (exifr, 처음 쓸 때만 불러와요 → 첫 화면 번들에 들어가지 않아요).
 * 촬영 시각은 시간대 변환 없이 벽시계 그대로, offset은 있을 때만 돌려줘요.
 * 파일 수정일·기기 위치는 절대 쓰지 않아요.
 */
import { type PhotoFacts, normalizeDevice, normalizeExifDateTime, normalizeExifOffset, normalizeGpsUtc } from '@/domain/photoMatch';

const TAGS = [
  'DateTimeOriginal', 'OffsetTimeOriginal', 'CreateDate', 'OffsetTimeDigitized', 'GPSLatitude', 'GPSLatitudeRef', 'GPSLongitude', 'GPSLongitudeRef',
  // 사진 흐름: GPS 위성 시각(UTC)과 기기 이름
  'GPSDateStamp', 'GPSTimeStamp', 'Make', 'Model',
];

type ExifModule = typeof import('exifr');
let loader: Promise<ExifModule> | null = null;

function loadExifr(): Promise<ExifModule> {
  loader ??= import('exifr').catch((error: unknown) => {
    loader = null;
    throw error;
  });
  return loader;
}

function validCoord(value: unknown, limit: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit && value !== 0 ? value : undefined;
}

/** 원본 바이트에서 촬영 정보를 읽어요. 읽을 수 없으면 빈 객체 (실패로 보지 않아요). */
export async function readPhotoFacts(data: ArrayBuffer): Promise<PhotoFacts> {
  let raw: Record<string, unknown> | undefined;
  try {
    const exifr = await loadExifr();
    raw = (await exifr.parse(data, {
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
      pick: TAGS,
    })) as Record<string, unknown> | undefined;
  } catch {
    return {};
  }
  if (!raw) return {};
  const original = normalizeExifDateTime(raw.DateTimeOriginal);
  const takenAt = original ?? normalizeExifDateTime(raw.CreateDate);
  const offset = original ? normalizeExifOffset(raw.OffsetTimeOriginal) : normalizeExifOffset(raw.OffsetTimeDigitized);
  const lat = validCoord(raw.latitude, 90);
  const lng = validCoord(raw.longitude, 180);
  const facts: PhotoFacts = {};
  if (takenAt) facts.takenAt = takenAt;
  if (takenAt && offset) facts.offset = offset;
  if (lat !== undefined && lng !== undefined) {
    facts.lat = Math.round(lat * 1e6) / 1e6;
    facts.lng = Math.round(lng * 1e6) / 1e6;
  }
  const gpsUtc = normalizeGpsUtc(raw.GPSDateStamp, raw.GPSTimeStamp);
  if (gpsUtc) facts.gpsUtc = gpsUtc;
  const device = normalizeDevice(raw.Make, raw.Model);
  if (device) facts.device = device;
  return facts;
}
