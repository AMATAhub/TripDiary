/**
 * 아주 작은 ZIP 쓰기·읽기 (런타임 의존성 없이).
 *
 * 쓰기: STORE(압축 안 함)만 써요. JPEG는 이미 압축돼 있어서 다시 줄여도 거의 줄지 않아요.
 *   항목마다 [로컬 헤더, 데이터] 조각을 배열에 모으고, 마지막에 중앙 디렉터리 + EOCD를 붙여
 *   `new Blob(parts)` 한 번으로 묶어요. 데이터 조각은 받은 Blob을 그대로 넣으므로(복사 없음)
 *   사진 500장(≈250MB)이라도 메모리에 전체 사본을 여러 벌 만들지 않아요. CRC-32만 한 장씩 읽어 계산해요.
 *   파일 이름은 UTF-8(일반 목적 플래그 bit 11). ZIP64는 쓰지 않아요: 2GB를 넘으면 만들지 않고 알려요.
 *
 * 읽기: 믿을 수 없는 파일로 보고 읽어요. EOCD → 중앙 디렉터리 → 항목별 로컬 헤더를 대조하고,
 *   크기·개수 한도, 경로 조작(.., 절대 경로, 역슬래시, 드라이브 문자), 중복 이름, 겹친 항목,
 *   암호화·ZIP64·분할 압축을 거절해요. STORE와(브라우저에 DecompressionStream이 있으면) DEFLATE를 읽어요.
 *   항목 내용은 필요할 때 한 개씩 읽고 CRC-32를 확인해요.
 */

// ───────────────────────── CRC-32 (IEEE 802.3, 다항식 0xEDB88320) ─────────────────────────

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32. 이어서 계산하려면 앞 결과를 `previous`로 넘겨요. */
export function crc32(data: Uint8Array, previous = 0): number {
  let crc = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i += 1) crc = (CRC_TABLE[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ───────────────────────── 공통 ─────────────────────────

export type ZipErrorCode =
  | 'not-zip'
  | 'corrupt'
  | 'unsupported'
  | 'encrypted'
  | 'too-large'
  | 'too-many-entries'
  | 'entry-too-large'
  | 'unsafe-name'
  | 'duplicate-name'
  | 'crc-mismatch';

export class ZipError extends Error {
  readonly code: ZipErrorCode;
  constructor(code: ZipErrorCode, message: string) {
    super(message);
    this.name = 'ZipError';
    this.code = code;
  }
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const VERSION = 20; // 2.0
const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const MAX_NAME_BYTES = 255;
/** ZIP64 없이 쓸 수 있는 최대 항목 수 */
const MAX_ENTRIES_NO_ZIP64 = 0xffff;
/** ZIP64 없이도 4GB까지 되지만, 32비트를 부호 있는 수로 읽는 도구가 있어서 2GB에서 멈춰요. */
export const ZIP_MAX_BYTES = 2 * 1024 * 1024 * 1024;

const encoder = new TextEncoder();

/**
 * 항목 이름이 안전한지 봐요. 문제가 있으면 이유를, 괜찮으면 null.
 * 허용: 슬래시로 나눈 상대 경로, 디렉터리는 끝에 '/'. 거절: 빈 이름, 절대 경로, '..'·'.'·빈 조각,
 * 역슬래시, 드라이브 문자·콜론, 제어 문자, 255바이트 초과.
 */
export function unsafeNameReason(name: string): string | null {
  if (name.length === 0) return '이름이 비어 있어요';
  if (encoder.encode(name).length > MAX_NAME_BYTES) return '이름이 너무 길어요';
  for (const ch of name) {
    const code = ch.codePointAt(0) as number;
    if (code < 0x20 || code === 0x7f) return '이름에 제어 문자가 있어요';
  }
  if (name.includes('\\')) return '이름에 역슬래시가 있어요';
  if (name.includes(':')) return '이름에 드라이브 문자나 콜론이 있어요';
  if (name.startsWith('/')) return '절대 경로예요';
  const segments = name.split('/');
  const last = segments.length - 1;
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i] as string;
    if (segment === '' && i === last && i > 0) continue; // 디렉터리 끝의 '/'
    if (segment === '' || segment === '.' || segment === '..') return '상위·빈 경로 조각이 있어요';
  }
  return null;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | (Math.floor(date.getSeconds() / 2) & 0x1f),
    date: (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f),
  };
}

// ───────────────────────── 쓰기 ─────────────────────────

export interface ZipWriterOptions {
  /** 만들 ZIP의 최대 크기(바이트). 기본 2GB. */
  maxBytes?: number;
  /** 항목의 수정 시각(모든 항목 공통). 기본 1980-01-01. */
  modified?: Date;
}

interface CentralRecord {
  name: Uint8Array<ArrayBuffer>;
  crc: number;
  size: number;
  offset: number;
}

/**
 * 항목을 하나씩 더하고 `finish()`로 Blob을 받아요.
 *
 *   const zip = new ZipWriter({ modified: now });
 *   await zip.add('backup.json', jsonBytes);
 *   await zip.add('photos/ph_1.jpg', blob);   // Blob은 복사하지 않고 그대로 담아요
 *   const file = zip.finish();
 */
export class ZipWriter {
  private readonly parts: BlobPart[] = [];
  private readonly central: CentralRecord[] = [];
  private readonly names = new Set<string>();
  private readonly maxBytes: number;
  private readonly stamp: { time: number; date: number };
  private offset = 0;
  private centralBytes = 0;
  private finished = false;

  constructor(options: ZipWriterOptions = {}) {
    this.maxBytes = Math.min(options.maxBytes ?? ZIP_MAX_BYTES, 0xfffffffe);
    this.stamp = options.modified ? dosDateTime(options.modified) : { time: 0, date: (0 << 9) | (1 << 5) | 1 };
  }

  /** 지금까지 더한 항목 수 */
  get count(): number {
    return this.central.length;
  }

  /** 지금 끝내면 나올 ZIP 크기(바이트) */
  get size(): number {
    return this.offset + this.centralBytes + EOCD_SIZE;
  }

  /** 이 크기의 항목을 더해도 한도 안인지 */
  fits(name: string, size: number): boolean {
    const nameBytes = encoder.encode(name).length;
    return this.size + LOCAL_HEADER + CENTRAL_HEADER + nameBytes * 2 + size <= this.maxBytes;
  }

  async add(name: string, data: Blob | Uint8Array<ArrayBuffer>): Promise<void> {
    if (this.finished) throw new Error('ZipWriter already finished');
    const reason = unsafeNameReason(name);
    if (reason) throw new ZipError('unsafe-name', `${name}: ${reason}`);
    if (this.names.has(name)) throw new ZipError('duplicate-name', `${name}: 같은 이름이 이미 있어요`);
    if (this.central.length >= MAX_ENTRIES_NO_ZIP64) throw new ZipError('too-many-entries', '항목이 너무 많아요');
    // instanceof는 창(realm)이 다르면 틀려서 ArrayBuffer.isView로 구분해요.
    const isBytes = ArrayBuffer.isView(data);
    const size = isBytes ? (data as Uint8Array).length : (data as Blob).size;
    if (!Number.isSafeInteger(size) || !this.fits(name, size)) throw new ZipError('too-large', 'ZIP 파일이 한도를 넘어요');
    // CRC를 위해 한 번 읽어요. 읽은 바이트는 이 함수가 끝나면 버려지고, ZIP에는 원래 Blob을 넣어요.
    const bytes = isBytes ? (data as Uint8Array<ArrayBuffer>) : new Uint8Array(await (data as Blob).arrayBuffer());
    if (bytes.length !== size) throw new ZipError('corrupt', `${name}: 읽은 크기가 달라요`);
    const crc = crc32(bytes);
    const nameBytes = encoder.encode(name);

    const header = new Uint8Array(LOCAL_HEADER + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, SIG_LOCAL, true);
    view.setUint16(4, VERSION, true);
    view.setUint16(6, FLAG_UTF8, true);
    view.setUint16(8, 0, true); // STORE
    view.setUint16(10, this.stamp.time, true);
    view.setUint16(12, this.stamp.date, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);
    header.set(nameBytes, LOCAL_HEADER);

    this.parts.push(header, data);
    this.names.add(name);
    this.central.push({ name: nameBytes, crc, size, offset: this.offset });
    this.offset += header.length + size;
    this.centralBytes += CENTRAL_HEADER + nameBytes.length;
  }

  finish(type = 'application/zip'): Blob {
    if (this.finished) throw new Error('ZipWriter already finished');
    this.finished = true;
    const directory = new Uint8Array(this.centralBytes + EOCD_SIZE);
    const view = new DataView(directory.buffer);
    let at = 0;
    for (const entry of this.central) {
      view.setUint32(at, SIG_CENTRAL, true);
      view.setUint16(at + 4, VERSION, true); // made by: MS-DOS 호환, 2.0
      view.setUint16(at + 6, VERSION, true);
      view.setUint16(at + 8, FLAG_UTF8, true);
      view.setUint16(at + 10, 0, true);
      view.setUint16(at + 12, this.stamp.time, true);
      view.setUint16(at + 14, this.stamp.date, true);
      view.setUint32(at + 16, entry.crc, true);
      view.setUint32(at + 20, entry.size, true);
      view.setUint32(at + 24, entry.size, true);
      view.setUint16(at + 28, entry.name.length, true);
      view.setUint16(at + 30, 0, true); // extra
      view.setUint16(at + 32, 0, true); // comment
      view.setUint16(at + 34, 0, true); // disk
      view.setUint16(at + 36, 0, true); // internal attrs
      view.setUint32(at + 38, 0, true); // external attrs
      view.setUint32(at + 42, entry.offset, true);
      directory.set(entry.name, at + CENTRAL_HEADER);
      at += CENTRAL_HEADER + entry.name.length;
    }
    view.setUint32(at, SIG_EOCD, true);
    view.setUint16(at + 4, 0, true);
    view.setUint16(at + 6, 0, true);
    view.setUint16(at + 8, this.central.length, true);
    view.setUint16(at + 10, this.central.length, true);
    view.setUint32(at + 12, this.centralBytes, true);
    view.setUint32(at + 16, this.offset, true);
    view.setUint16(at + 20, 0, true);
    const blob = new Blob([...this.parts, directory], { type });
    this.parts.length = 0;
    return blob;
  }
}

// ───────────────────────── 읽기 ─────────────────────────

export interface ZipEntry {
  name: string;
  /** 0 = STORE, 8 = DEFLATE */
  method: 0 | 8;
  flags: number;
  crc: number;
  compressedSize: number;
  /** 풀었을 때 크기(중앙 디렉터리에 적힌 값) */
  size: number;
  localOffset: number;
  isDirectory: boolean;
  /** 이 항목 데이터가 넘으면 안 되는 끝 위치(다음 항목 또는 중앙 디렉터리 시작) */
  readonly limit: number;
  readonly nameBytes: Uint8Array;
}

export interface ZipReadLimits {
  /** ZIP 파일 최대 크기. 기본 2GB */
  maxArchiveBytes?: number;
  /** 최대 항목 수(디렉터리 포함). 기본 65535 */
  maxEntries?: number;
  /** 항목 하나의 최대 (풀린) 크기. 기본 64MB */
  maxEntryBytes?: number;
  /** 모든 항목의 풀린 크기 합 한도. 기본 2GB */
  maxTotalBytes?: number;
}

async function readBytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  if (start < 0 || end > file.size || end < start) throw new ZipError('corrupt', '파일 범위를 벗어났어요');
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

/** 앞 4바이트가 ZIP 서명(PK\x03\x04 또는 빈 ZIP의 PK\x05\x06)인지 */
export async function looksLikeZip(file: Blob): Promise<boolean> {
  if (file.size < 4) return false;
  const head = await readBytes(file, 0, 4);
  return head[0] === 0x50 && head[1] === 0x4b && ((head[2] === 0x03 && head[3] === 0x04) || (head[2] === 0x05 && head[3] === 0x06));
}

const utf8Strict = new TextDecoder('utf-8', { fatal: true });

/** 중앙 디렉터리를 읽어 항목 목록을 돌려줘요. 구조가 이상하거나 위험하면 ZipError를 던져요. */
export async function readZipDirectory(file: Blob, limits: ZipReadLimits = {}): Promise<ZipEntry[]> {
  const maxArchive = limits.maxArchiveBytes ?? ZIP_MAX_BYTES;
  const maxEntries = Math.min(limits.maxEntries ?? MAX_ENTRIES_NO_ZIP64, MAX_ENTRIES_NO_ZIP64);
  const maxEntryBytes = limits.maxEntryBytes ?? 64 * 1024 * 1024;
  const maxTotal = limits.maxTotalBytes ?? ZIP_MAX_BYTES;
  if (file.size > maxArchive) throw new ZipError('too-large', 'ZIP 파일이 너무 커요');
  if (file.size < EOCD_SIZE) throw new ZipError('not-zip', 'ZIP 파일이 아니에요');

  // EOCD: 끝에서 22 + 주석(최대 65535) 안에 있어요. 주석 길이가 파일 끝과 정확히 맞는 것만 받아요.
  const tailStart = Math.max(0, file.size - (EOCD_SIZE + MAX_COMMENT));
  const tail = await readBytes(file, tailStart, file.size);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - EOCD_SIZE; i >= 0; i -= 1) {
    if (tailView.getUint32(i, true) === SIG_EOCD && i + EOCD_SIZE + tailView.getUint16(i + 20, true) === tail.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not-zip', 'ZIP 끝 표시를 찾지 못했어요');
  const disk = tailView.getUint16(eocd + 4, true);
  const cdDisk = tailView.getUint16(eocd + 6, true);
  const onDisk = tailView.getUint16(eocd + 8, true);
  const total = tailView.getUint16(eocd + 10, true);
  const cdSize = tailView.getUint32(eocd + 12, true);
  const cdOffset = tailView.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError('unsupported', 'ZIP64 형식은 읽지 않아요');
  if (disk !== 0 || cdDisk !== 0 || onDisk !== total) throw new ZipError('unsupported', '여러 조각으로 나뉜 ZIP은 읽지 않아요');
  if (total > maxEntries) throw new ZipError('too-many-entries', '항목이 너무 많아요');
  const eocdAbs = tailStart + eocd;
  if (cdOffset + cdSize > eocdAbs) throw new ZipError('corrupt', '중앙 디렉터리 위치가 맞지 않아요');
  if (cdSize > total * (CENTRAL_HEADER + 3 * 0xffff)) throw new ZipError('corrupt', '중앙 디렉터리 크기가 맞지 않아요');

  const cd = await readBytes(file, cdOffset, cdOffset + cdSize);
  const view = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let at = 0;
  let sum = 0;
  for (let index = 0; index < total; index += 1) {
    if (at + CENTRAL_HEADER > cd.length || view.getUint32(at, true) !== SIG_CENTRAL) throw new ZipError('corrupt', '중앙 디렉터리가 손상됐어요');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const diskStart = view.getUint16(at + 34, true);
    const localOffset = view.getUint32(at + 42, true);
    const next = at + CENTRAL_HEADER + nameLen + extraLen + commentLen;
    if (next > cd.length) throw new ZipError('corrupt', '중앙 디렉터리가 손상됐어요');
    const nameBytes = cd.slice(at + CENTRAL_HEADER, at + CENTRAL_HEADER + nameLen);
    at = next;

    if (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) throw new ZipError('encrypted', '암호가 걸린 ZIP은 열지 않아요');
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new ZipError('unsupported', 'ZIP64 형식은 읽지 않아요');
    if (diskStart !== 0) throw new ZipError('unsupported', '여러 조각으로 나뉜 ZIP은 읽지 않아요');
    if (method !== 0 && method !== 8) throw new ZipError('unsupported', '지원하지 않는 압축 방식이에요');
    if (method === 0 && compressedSize !== size) throw new ZipError('corrupt', '항목 크기가 맞지 않아요');
    let name: string;
    try {
      name = utf8Strict.decode(nameBytes);
    } catch {
      throw new ZipError('unsafe-name', '파일 이름을 읽을 수 없어요');
    }
    const reason = unsafeNameReason(name);
    if (reason) throw new ZipError('unsafe-name', `${name.slice(0, 80)}: ${reason}`);
    // 대소문자만 다른 이름도 같은 파일로 풀리는 기기가 있어서 중복으로 봐요.
    const key = name.normalize('NFC').toLowerCase();
    if (names.has(key)) throw new ZipError('duplicate-name', `${name.slice(0, 80)}: 같은 이름이 두 번 있어요`);
    names.add(key);
    if (size > maxEntryBytes) throw new ZipError('entry-too-large', `${name.slice(0, 80)}: 항목이 너무 커요`);
    sum += size;
    if (sum > maxTotal) throw new ZipError('too-large', '풀었을 때 크기가 너무 커요');
    if (localOffset + LOCAL_HEADER + nameLen + compressedSize > cdOffset) throw new ZipError('corrupt', '항목 위치가 맞지 않아요');
    entries.push({
      name,
      method: method as 0 | 8,
      flags,
      crc,
      compressedSize,
      size,
      localOffset,
      isDirectory: name.endsWith('/'),
      limit: cdOffset,
      nameBytes,
    });
  }

  // 항목끼리 겹치면(같은 데이터를 여러 번 가리키는 'ZIP 폭탄') 거절해요.
  const byOffset = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  for (let i = 0; i < byOffset.length; i += 1) {
    const entry = byOffset[i] as ZipEntry;
    const following = byOffset[i + 1];
    const end = following ? following.localOffset : cdOffset;
    if (entry.localOffset + LOCAL_HEADER + entry.nameBytes.length + entry.compressedSize > end) throw new ZipError('corrupt', '항목이 서로 겹쳐 있어요');
    (entry as { limit: number }).limit = end;
  }
  return entries;
}

async function inflateRaw(input: Uint8Array<ArrayBuffer>, expected: number): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === 'undefined') throw new ZipError('unsupported', '이 브라우저는 압축된 ZIP을 풀 수 없어요');
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const out = new Uint8Array(expected);
  let length = 0;
  const writing = writer
    .write(input)
    .then(() => writer.close())
    .catch(() => undefined);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > expected) {
        await reader.cancel().catch(() => undefined);
        throw new ZipError('corrupt', '풀린 크기가 적힌 크기보다 커요');
      }
      out.set(value, length);
      length += value.length;
    }
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError('corrupt', '압축을 풀지 못했어요');
  } finally {
    await writing;
  }
  if (length !== expected) throw new ZipError('corrupt', '풀린 크기가 적힌 크기와 달라요');
  return out;
}

/** 항목 하나의 내용을 읽어요. 로컬 헤더를 중앙 디렉터리와 대조하고 CRC-32를 확인해요. */
export async function readZipEntry(file: Blob, entry: ZipEntry): Promise<Uint8Array<ArrayBuffer>> {
  if (entry.isDirectory) return new Uint8Array(0);
  const head = await readBytes(file, entry.localOffset, Math.min(file.size, entry.localOffset + LOCAL_HEADER + entry.nameBytes.length));
  if (head.length < LOCAL_HEADER + entry.nameBytes.length) throw new ZipError('corrupt', '항목 머리가 잘렸어요');
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (view.getUint32(0, true) !== SIG_LOCAL) throw new ZipError('corrupt', '항목 머리가 손상됐어요');
  if (view.getUint16(8, true) !== entry.method) throw new ZipError('corrupt', '항목 정보가 서로 달라요');
  const nameLen = view.getUint16(26, true);
  const extraLen = view.getUint16(28, true);
  if (nameLen !== entry.nameBytes.length) throw new ZipError('corrupt', '항목 이름이 서로 달라요');
  for (let i = 0; i < nameLen; i += 1) {
    if (head[LOCAL_HEADER + i] !== entry.nameBytes[i]) throw new ZipError('corrupt', '항목 이름이 서로 달라요');
  }
  const start = entry.localOffset + LOCAL_HEADER + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > entry.limit || end > file.size) throw new ZipError('corrupt', '항목 데이터가 범위를 벗어났어요');
  const raw = new Uint8Array(await file.slice(start, end).arrayBuffer());
  const data = entry.method === 0 ? raw : await inflateRaw(raw, entry.size);
  if (data.length !== entry.size) throw new ZipError('corrupt', '항목 크기가 맞지 않아요');
  if (crc32(data) !== entry.crc) throw new ZipError('crc-mismatch', '항목 내용이 손상됐어요(CRC)');
  return data;
}
