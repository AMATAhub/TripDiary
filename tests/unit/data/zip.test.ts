/**
 * 직접 만든 ZIP 쓰기·읽기 (src/features/backup/zip.ts).
 * CRC 표준 벡터, 왕복, UTF-8 이름, 표준 도구(python zipfile·zip/unzip)와의 호환, 위험한 ZIP 거절.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ZipError, ZipWriter, crc32, looksLikeZip, readZipDirectory, readZipEntry, unsafeNameReason } from '@/features/backup/zip';

const enc = new TextEncoder();
const bytes = (text: string) => enc.encode(text);

const workDir = mkdtempSync(join(tmpdir(), 'ttotteona-zip-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

function hasTool(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const HAS_PYTHON = hasTool('python3', ['-I', '-c', 'import zipfile']);
const HAS_UNZIP = hasTool('unzip', ['-v']);
const HAS_ZIP = hasTool('zip', ['-v']);

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** 같은 길이의 바이트열을 모두 바꿔요 (위험한 이름을 가진 ZIP을 손으로 만들 때) */
function patchAll(data: Uint8Array, from: string, to: string): Uint8Array {
  const a = bytes(from);
  const b = bytes(to);
  expect(a.length).toBe(b.length);
  const out = data.slice();
  let hits = 0;
  for (let i = 0; i + a.length <= out.length; i += 1) {
    if (a.every((byte, k) => out[i + k] === byte)) {
      out.set(b, i);
      hits += 1;
    }
  }
  expect(hits).toBeGreaterThan(0);
  return out;
}

async function zipOf(entries: [string, string | Uint8Array<ArrayBuffer>][]): Promise<Uint8Array> {
  const zip = new ZipWriter({ modified: new Date(2026, 10, 14, 12, 30, 10) });
  for (const [name, data] of entries) await zip.add(name, typeof data === 'string' ? bytes(data) : data);
  return blobBytes(zip.finish());
}

const asBlob = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>]);

describe('crc32', () => {
  it('matches the standard check values', () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
    expect(crc32(bytes('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
    expect(crc32(bytes('a'))).toBe(0xe8b7be43);
    expect(crc32(new Uint8Array(32))).toBe(0x190a55ad); // 0x00 × 32
    expect(crc32(new Uint8Array(32).fill(0xff))).toBe(0xff6cab0b); // 0xFF × 32
  });

  it('can be computed in pieces', () => {
    const whole = bytes('123456789');
    expect(crc32(whole.subarray(4), crc32(whole.subarray(0, 4)))).toBe(0xcbf43926);
  });
});

describe('ZipWriter → readZipDirectory/readZipEntry', () => {
  it('round-trips Blob and byte entries with UTF-8 names', async () => {
    const photo = new Uint8Array(70_000).map((_, i) => (i * 31) & 0xff);
    const data = await zipOf([
      ['backup.json', '{"app":"ttotteona"}'],
      ['photos/ph_1.jpg', photo],
      ['사진/교토 여행 🍁.txt', '가을'],
    ]);
    expect(await looksLikeZip(asBlob(data))).toBe(true);
    const entries = await readZipDirectory(asBlob(data));
    expect(entries.map((entry) => entry.name)).toEqual(['backup.json', 'photos/ph_1.jpg', '사진/교토 여행 🍁.txt']);
    for (const entry of entries) {
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800).toBe(0x0800); // UTF-8 이름 표시
    }
    const [json, jpg, korean] = entries;
    expect(new TextDecoder().decode(await readZipEntry(asBlob(data), json!))).toBe('{"app":"ttotteona"}');
    expect(await readZipEntry(asBlob(data), jpg!)).toEqual(photo);
    expect(new TextDecoder().decode(await readZipEntry(asBlob(data), korean!))).toBe('가을');
  });

  it('keeps Blob parts by reference and reports its size up front', async () => {
    const zip = new ZipWriter();
    const part = new Blob([new Uint8Array(1234)]);
    await zip.add('a.bin', part);
    const expected = zip.size;
    const blob = zip.finish('application/zip');
    expect(blob.size).toBe(expected);
    expect(blob.type).toBe('application/zip');
    expect(zip.count).toBe(1);
  });

  it('writes an empty archive that readers accept', async () => {
    const data = await blobBytes(new ZipWriter().finish());
    expect(data.length).toBe(22);
    expect(await readZipDirectory(asBlob(data))).toEqual([]);
  });

  it('refuses unsafe or duplicate names and archives over the size limit', async () => {
    const zip = new ZipWriter({ maxBytes: 1000 });
    await expect(zip.add('../evil.jpg', bytes('x'))).rejects.toMatchObject({ code: 'unsafe-name' });
    await zip.add('a.txt', bytes('x'));
    await expect(zip.add('a.txt', bytes('y'))).rejects.toMatchObject({ code: 'duplicate-name' });
    await expect(zip.add('big.bin', new Uint8Array(2000))).rejects.toMatchObject({ code: 'too-large' });
  });
});

describe('unsafeNameReason', () => {
  it('accepts plain relative paths and directories', () => {
    for (const name of ['backup.json', 'photos/ph_1.jpg', 'photos/', 'a/b/c.txt', '사진/한글.jpg']) expect(unsafeNameReason(name)).toBeNull();
  });
  it('rejects traversal, absolute paths, backslashes, drives and control characters', () => {
    for (const name of ['', '../a', 'a/../b', 'a/./b', '/etc/passwd', 'a\\b', '..\\a', 'C:/x', 'C:x', 'a//b', '.', 'a\u0000b', 'a\nb', 'x'.repeat(300)]) {
      expect(unsafeNameReason(name), name).not.toBeNull();
    }
  });
});

describe('readZipDirectory refuses hostile archives', () => {
  it('path traversal and absolute names', async () => {
    const traversal = patchAll(await zipOf([['xx/evil.txt', 'boom']]), 'xx/evil.txt', '../evil.txt');
    await expect(readZipDirectory(asBlob(traversal))).rejects.toMatchObject({ code: 'unsafe-name' });
    const absolute = patchAll(await zipOf([['xetc/passwd', 'boom']]), 'xetc/passwd', '/etc/passwd');
    await expect(readZipDirectory(asBlob(absolute))).rejects.toMatchObject({ code: 'unsafe-name' });
    const backslash = patchAll(await zipOf([['a_b.txt', 'boom']]), 'a_b.txt', 'a\\b.txt');
    await expect(readZipDirectory(asBlob(backslash))).rejects.toMatchObject({ code: 'unsafe-name' });
  });

  it('duplicate names (also differing only in case)', async () => {
    const dup = patchAll(await zipOf([['a.txt', '1'], ['b.txt', '2']]), 'b.txt', 'a.txt');
    await expect(readZipDirectory(asBlob(dup))).rejects.toMatchObject({ code: 'duplicate-name' });
    const caseDup = patchAll(await zipOf([['a.txt', '1'], ['b.txt', '2']]), 'b.txt', 'A.txt');
    await expect(readZipDirectory(asBlob(caseDup))).rejects.toMatchObject({ code: 'duplicate-name' });
  });

  it('too many entries, oversized entries and archives over the limit', async () => {
    const data = await zipOf([['a', '1'], ['b', '2'], ['c', '3']]);
    await expect(readZipDirectory(asBlob(data), { maxEntries: 2 })).rejects.toMatchObject({ code: 'too-many-entries' });
    await expect(readZipDirectory(asBlob(await zipOf([['big', new Uint8Array(5000)]])), { maxEntryBytes: 4000 })).rejects.toMatchObject({ code: 'entry-too-large' });
    await expect(readZipDirectory(asBlob(data), { maxArchiveBytes: 10 })).rejects.toMatchObject({ code: 'too-large' });
    await expect(readZipDirectory(asBlob(await zipOf([['a', new Uint8Array(3000)], ['b', new Uint8Array(3000)]])), { maxTotalBytes: 5000 })).rejects.toMatchObject({ code: 'too-large' });
  });

  it('encrypted entries and ZIP64 markers', async () => {
    const data = await zipOf([['a.txt', 'secret']]);
    const encrypted = data.slice();
    // 중앙 디렉터리의 일반 목적 플래그(+8)에 암호화 비트를 켜요
    const cd = new DataView(encrypted.buffer).getUint32(encrypted.length - 22 + 16, true);
    encrypted[cd + 8] = (encrypted[cd + 8] as number) | 1;
    await expect(readZipDirectory(asBlob(encrypted))).rejects.toMatchObject({ code: 'encrypted' });
    const zip64 = data.slice();
    new DataView(zip64.buffer).setUint32(cd + 24, 0xffffffff, true);
    await expect(readZipDirectory(asBlob(zip64))).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('overlapping entries (zip bomb trick)', async () => {
    const data = await zipOf([['a.txt', 'aaaa'], ['b.txt', 'bbbb']]);
    const view = new DataView(data.buffer);
    const cd = view.getUint32(data.length - 22 + 16, true);
    const secondCentral = cd + 46 + 'a.txt'.length;
    view.setUint32(secondCentral + 42, 0, true); // b.txt도 a.txt 자리를 가리켜요
    await expect(readZipDirectory(asBlob(data))).rejects.toBeInstanceOf(ZipError);
  });

  it('not a zip / truncated', async () => {
    await expect(readZipDirectory(new Blob(['hello world, this is not a zip file']))).rejects.toMatchObject({ code: 'not-zip' });
    const data = await zipOf([['a.txt', 'hello']]);
    await expect(readZipDirectory(asBlob(data.slice(0, data.length - 5)))).rejects.toBeInstanceOf(ZipError);
    expect(await looksLikeZip(new Blob(['{"app":"ttotteona"}']))).toBe(false);
  });

  it('a flipped data byte fails the CRC check, a mismatched local header is refused', async () => {
    const data = await zipOf([['a.txt', 'hello world']]);
    const flipped = data.slice();
    flipped[30 + 'a.txt'.length + 2]! ^= 0x01;
    const [entry] = await readZipDirectory(asBlob(flipped));
    await expect(readZipEntry(asBlob(flipped), entry!)).rejects.toMatchObject({ code: 'crc-mismatch' });
    const renamed = data.slice();
    renamed[30] = 'b'.charCodeAt(0); // 로컬 헤더 이름만 바꿔요
    const [entry2] = await readZipDirectory(asBlob(renamed));
    await expect(readZipEntry(asBlob(renamed), entry2!)).rejects.toMatchObject({ code: 'corrupt' });
  });
});

describe.runIf(HAS_PYTHON || HAS_UNZIP)('interoperability with standard tools', () => {
  it.runIf(HAS_PYTHON)('python zipfile reads our archive, names and contents intact', async () => {
    const photo = new Uint8Array(4096).map((_, i) => (i * 7) & 0xff);
    const file = join(workDir, 'ours.zip');
    writeFileSync(file, await zipOf([['backup.json', '{"a":1}'], ['photos/ph_1.jpg', photo], ['한글 이름.txt', '안녕']]));
    const script = [
      'import sys, zipfile, hashlib, json',
      'z = zipfile.ZipFile(sys.argv[1])',
      'assert z.testzip() is None',
      'print(json.dumps([[i.filename, i.compress_type, i.flag_bits & 0x800, hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()], ensure_ascii=False))',
    ].join('\n');
    const out = JSON.parse(execFileSync('python3', ['-I', '-c', script, file], { encoding: 'utf8' })) as [string, number, number, string][];
    expect(out.map((row) => row[0])).toEqual(['backup.json', 'photos/ph_1.jpg', '한글 이름.txt']);
    expect(out.every((row) => row[1] === 0 && row[2] === 0x800)).toBe(true);
    const sha = Buffer.from(await crypto.subtle.digest('SHA-256', photo)).toString('hex');
    expect(out[1]![3]).toBe(sha);
  });

  it.runIf(HAS_UNZIP)('unzip -t accepts our archive', async () => {
    const file = join(workDir, 'ours-unzip.zip');
    writeFileSync(file, await zipOf([['backup.json', '{"a":1}'], ['photos/ph_2.jpg', new Uint8Array(1000).fill(9)]]));
    const out = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
    expect(out).toMatch(/No errors detected/);
  });

  it.runIf(HAS_PYTHON)('we read archives written by python zipfile (stored and deflated, UTF-8 names)', async () => {
    const file = join(workDir, 'python.zip');
    const script = [
      'import sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "w") as z:',
      '    z.writestr("backup.json", "{\\"app\\":\\"ttotteona\\"}", compress_type=zipfile.ZIP_STORED)',
      '    z.writestr("photos/", "")',
      '    z.writestr("photos/ph_1.jpg", bytes(range(256)) * 40, compress_type=zipfile.ZIP_DEFLATED)',
      '    z.writestr("메모/서울.txt", "가나다" * 100, compress_type=zipfile.ZIP_DEFLATED)',
    ].join('\n');
    execFileSync('python3', ['-I', '-c', script, file]);
    const blob = new Blob([readFileSync(file)]);
    const entries = await readZipDirectory(blob);
    expect(entries.map((entry) => entry.name)).toEqual(['backup.json', 'photos/', 'photos/ph_1.jpg', '메모/서울.txt']);
    expect(entries[1]!.isDirectory).toBe(true);
    expect(entries[2]!.method).toBe(8);
    expect(new TextDecoder().decode(await readZipEntry(blob, entries[0]!))).toBe('{"app":"ttotteona"}');
    const photo = await readZipEntry(blob, entries[2]!);
    expect(photo.length).toBe(256 * 40);
    expect(photo[300]).toBe(300 % 256);
    expect(new TextDecoder().decode(await readZipEntry(blob, entries[3]!))).toBe('가나다'.repeat(100));
  });

  it.runIf(HAS_ZIP)('we read archives written by Info-ZIP zip (deflate, also from stdin)', async () => {
    const dir = mkdtempSync(join(workDir, 'src-'));
    writeFileSync(join(dir, 'backup.json'), '{"app":"ttotteona","x":"' + 'y'.repeat(5000) + '"}');
    const file = join(workDir, 'infozip.zip');
    execFileSync('zip', ['-q', '-r', file, 'backup.json'], { cwd: dir });
    // 표준 입력으로 넣으면 크기를 미리 몰라서 로컬 헤더에 ZIP64 extra·데이터 기술자가 붙을 수 있어요
    const piped = join(workDir, 'piped.zip');
    execFileSync('sh', ['-c', `printf 'hello from stdin' | zip -q "${piped}" -`]);
    const entries = await readZipDirectory(new Blob([readFileSync(file)]));
    expect(entries[0]!.name).toBe('backup.json');
    expect(new TextDecoder().decode(await readZipEntry(new Blob([readFileSync(file)]), entries[0]!))).toContain('"app":"ttotteona"');
    const pipedBlob = new Blob([readFileSync(piped)]);
    const [dash] = await readZipDirectory(pipedBlob);
    expect(new TextDecoder().decode(await readZipEntry(pipedBlob, dash!))).toBe('hello from stdin');
  });
});
