/**
 * 테스트 사진 세트. 캔버스로 작은 JPEG를 그리고, APP1(EXIF) 구간을 직접 조립해서 끼워 넣어요.
 * 촬영 시각(DateTimeOriginal)·시간대(OffsetTimeOriginal)·GPS를 케이스별로 넣거나 빼요.
 */
import { type LocalDate, addDays } from '@/domain/date';

export interface TestPhotoOptions {
  /** 여행 첫날 (YYYY-MM-DD) */
  startDate: LocalDate;
  /** 사진에 넣을 UTC offset. 예: +09:00 */
  offset?: string;
  lat?: number;
  lng?: number;
}

export interface TestPhotoSpec {
  fileName: string;
  /** 사람이 읽는 설명 */
  label: string;
  takenAt: string; // YYYY-MM-DDTHH:mm:ss
  offset?: string;
  gps?: { lat: number; lng: number };
  /** 다른 케이스의 바이트를 그대로 복사 */
  duplicateOf?: number;
}

export function testPhotoSpecs(options: TestPhotoOptions): TestPhotoSpec[] {
  const offset = options.offset ?? '+09:00';
  const gps = { lat: options.lat ?? 35.0116, lng: options.lng ?? 135.7681 };
  return [
    { fileName: 'test-1-exif-gps.jpg', label: '촬영 정보 + GPS', takenAt: `${options.startDate}T10:30:00`, offset, gps },
    { fileName: 'test-2-no-gps.jpg', label: 'GPS 없음', takenAt: `${options.startDate}T14:00:00`, offset },
    { fileName: 'test-3-no-offset.jpg', label: 'UTC offset 없음', takenAt: `${addDays(options.startDate, 1)}T11:15:00`, gps },
    { fileName: 'test-4-outside-period.jpg', label: '여행 기간 밖', takenAt: `${addDays(options.startDate, -60)}T09:00:00`, offset, gps },
    { fileName: 'test-5-duplicate.jpg', label: '첫 사진과 같은 사진', takenAt: `${options.startDate}T10:30:00`, offset, gps, duplicateOf: 0 },
  ];
}

// ───────────────────────── EXIF 조립 ─────────────────────────

type Value =
  | { kind: 'ascii'; text: string }
  | { kind: 'long'; value: number }
  | { kind: 'rational'; values: [number, number][] };

interface Entry {
  tag: number;
  value: Value;
}

const TYPE = { ascii: 2, long: 4, rational: 5 } as const;

function valueBytes(value: Value): { type: number; count: number; bytes: number[] } {
  if (value.kind === 'ascii') {
    const bytes = [...value.text].map((char) => char.charCodeAt(0) & 0x7f);
    bytes.push(0);
    return { type: TYPE.ascii, count: bytes.length, bytes };
  }
  const bytes: number[] = [];
  const u32 = (n: number) => bytes.push(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff);
  if (value.kind === 'long') {
    u32(value.value);
    return { type: TYPE.long, count: 1, bytes };
  }
  for (const [numerator, denominator] of value.values) {
    u32(numerator);
    u32(denominator);
  }
  return { type: TYPE.rational, count: value.values.length, bytes };
}

/** 리틀엔디안 TIFF 본체. ifds[0]은 IFD0, 나머지는 포인터로 가리키는 하위 IFD예요. */
function buildTiff(ifds: Entry[][]): Uint8Array {
  const sizes = ifds.map((entries) => 2 + entries.length * 12 + 4);
  const ifdOffsets: number[] = [];
  let cursor = 8;
  for (const size of sizes) {
    ifdOffsets.push(cursor);
    cursor += size;
  }
  const out: number[] = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0];
  const data: number[] = [];
  const dataStart = cursor;
  const u16 = (n: number) => out.push(n & 0xff, (n >> 8) & 0xff);
  const u32 = (n: number) => out.push(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff);

  for (const entries of ifds) {
    const sorted = [...entries].sort((a, b) => a.tag - b.tag);
    u16(sorted.length);
    for (const entry of sorted) {
      const { type, count, bytes } = valueBytes(entry.value);
      u16(entry.tag);
      u16(type);
      u32(count);
      if (bytes.length <= 4) {
        for (let index = 0; index < 4; index += 1) out.push(bytes[index] ?? 0);
      } else {
        u32(dataStart + data.length);
        data.push(...bytes);
        if (data.length % 2 === 1) data.push(0);
      }
    }
    u32(0); // 다음 IFD 없음
  }
  return Uint8Array.from([...out, ...data]);
}

function exifDateTime(takenAt: string): string {
  // YYYY-MM-DDTHH:mm:ss → YYYY:MM:DD HH:mm:ss
  return `${takenAt.slice(0, 10).replaceAll('-', ':')} ${takenAt.slice(11, 19)}`;
}

function dms(value: number): [number, number][] {
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = Math.round((minutesFloat - minutes) * 60 * 10000);
  return [
    [degrees, 1],
    [minutes, 1],
    [seconds, 10000],
  ];
}

/** APP1(EXIF) 구간 전체 (마커 + 길이 + "Exif\0\0" + TIFF) */
export function buildExifSegment(spec: Pick<TestPhotoSpec, 'takenAt' | 'offset' | 'gps'>): Uint8Array {
  const exifEntries: Entry[] = [{ tag: 0x9003, value: { kind: 'ascii', text: exifDateTime(spec.takenAt) } }];
  if (spec.offset) exifEntries.push({ tag: 0x9011, value: { kind: 'ascii', text: spec.offset } });

  const ifd0: Entry[] = [{ tag: 0x8769, value: { kind: 'long', value: 0 } }];
  const ifds: Entry[][] = [ifd0, exifEntries];
  // 포인터 값은 하위 IFD 위치가 정해진 뒤 채워요 (아래 patch)
  let gpsEntries: Entry[] | undefined;
  if (spec.gps) {
    ifd0.push({ tag: 0x8825, value: { kind: 'long', value: 0 } });
    gpsEntries = [
      { tag: 0x0001, value: { kind: 'ascii', text: spec.gps.lat >= 0 ? 'N' : 'S' } },
      { tag: 0x0002, value: { kind: 'rational', values: dms(spec.gps.lat) } },
      { tag: 0x0003, value: { kind: 'ascii', text: spec.gps.lng >= 0 ? 'E' : 'W' } },
      { tag: 0x0004, value: { kind: 'rational', values: dms(spec.gps.lng) } },
    ];
    ifds.push(gpsEntries);
  }
  // 하위 IFD 위치 계산: IFD0 다음에 Exif IFD, 그 다음 GPS IFD
  const ifd0Size = 2 + ifd0.length * 12 + 4;
  const exifSize = 2 + exifEntries.length * 12 + 4;
  const exifPointer = ifd0.find((entry) => entry.tag === 0x8769);
  if (exifPointer) exifPointer.value = { kind: 'long', value: 8 + ifd0Size };
  const gpsPointer = ifd0.find((entry) => entry.tag === 0x8825);
  if (gpsPointer) gpsPointer.value = { kind: 'long', value: 8 + ifd0Size + exifSize };

  const tiff = buildTiff(ifds);
  const header = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const length = 2 + header.length + tiff.length;
  return Uint8Array.from([0xff, 0xe1, (length >> 8) & 0xff, length & 0xff, ...header, ...tiff]);
}

/** JPEG 바이트의 SOI 바로 뒤에 APP1을 끼워 넣어요. */
export function injectExif(jpeg: Uint8Array, segment: Uint8Array): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('JPEG가 아니에요');
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}

// ───────────────────────── 그림 ─────────────────────────

async function drawJpeg(index: number, label: string): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 120;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캔버스를 쓸 수 없어요');
  const hue = (index * 67 + 160) % 360;
  const gradient = context.createLinearGradient(0, 0, 160, 120);
  gradient.addColorStop(0, `hsl(${hue} 70% 70%)`);
  gradient.addColorStop(1, `hsl(${(hue + 50) % 360} 60% 45%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 160, 120);
  context.fillStyle = 'rgba(255,255,255,0.85)';
  context.font = 'bold 20px sans-serif';
  context.fillText(String(index + 1), 12, 32);
  context.font = '12px sans-serif';
  context.fillText(label.length > 18 ? `${label.slice(0, 18)}…` : label, 12, 104);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!blob) throw new Error('JPEG를 만들지 못했어요');
  return new Uint8Array(await blob.arrayBuffer());
}

/** 5장의 테스트 사진 File 객체를 만들어요. */
export async function createTestPhotos(options: TestPhotoOptions): Promise<File[]> {
  return createPhotosFromSpecs(testPhotoSpecs(options));
}

/** 원하는 촬영 정보로 테스트 사진을 만들어요 (사진 흐름 E2E: 여러 곳·여러 날·새벽 사진). */
export async function createPhotosFromSpecs(specs: readonly TestPhotoSpec[]): Promise<File[]> {
  const bytes: Uint8Array[] = [];
  for (const [index, spec] of specs.entries()) {
    if (spec.duplicateOf !== undefined && bytes[spec.duplicateOf]) {
      bytes.push(bytes[spec.duplicateOf] as Uint8Array);
      continue;
    }
    const base = await drawJpeg(index, spec.label);
    bytes.push(injectExif(base, buildExifSegment(spec)));
  }
  return specs.map(
    (spec, index) => new File([bytes[index] as Uint8Array<ArrayBuffer>], spec.fileName, { type: 'image/jpeg', lastModified: Date.parse(`${spec.takenAt}Z`) }),
  );
}
