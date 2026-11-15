/**
 * 사진까지 담은 백업 ZIP (P27): 내보내기 → 가져오기 → 적용.
 */
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PhotoMeta, Trip } from '@/domain/types';
import {
  BACKUP_MESSAGES,
  ZipWriter,
  applyBackup,
  estimateBackupZip,
  exportBackup,
  exportBackupZip,
  parseBackupFile,
  readZipDirectory,
} from '@/features/backup';
import { PARIS, makeTrip } from '../helpers/factories';

const NOW = new Date('2026-11-14T03:00:00Z');

/** JPEG 서명(FF D8 FF)으로 시작하는 가짜 사진 */
function jpeg(seed: number, length = 600): Blob {
  const data = new Uint8Array(length).map((_, i) => (i * seed + 7) & 0xff);
  data.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return new Blob([data], { type: 'image/jpeg' });
}

function photo(id: string, tripId: string, hash: string): PhotoMeta {
  return { id, tripId, fileName: `${id}.jpg`, linkSource: 'user', placeId: 'pl_louvre', date: '2026-11-20', width: 10, height: 10, size: 600, hash, createdAt: '2026-11-14T00:00:00.000Z' };
}

async function bytesOf(blob: Blob | undefined): Promise<number[]> {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : [];
}

const getter = (store: AppStore) => (id: string, variant: 'full' | 'thumb') => store.getPhotoBlob(id, variant);

async function sourceStore(): Promise<{ store: AppStore; trip: Trip }> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  const trip = makeTrip({
    id: 'trip_paris',
    name: '파리 가을',
    destinations: [PARIS],
    cover: 'photo:ph_a',
    places: [{ id: 'pl_louvre', name: '루브르', category: '문화', stayMinutes: 90, priority: 2, image: 'photo:ph_b', updatedAt: '2026-11-14T00:00:00.000Z' }] as Trip['places'],
  });
  await store.importTrips([trip]);
  await store.addPhoto(photo('ph_a', trip.id, 'hash-a'), { full: jpeg(3), thumb: jpeg(5, 100) });
  await store.addPhoto(photo('ph_b', trip.id, 'hash-b'), { full: jpeg(11), thumb: jpeg(13, 100) });
  await store.addPhoto(photo('ph_c', trip.id, 'hash-c'), { full: jpeg(17), thumb: jpeg(19, 100) });
  await store.flush();
  return { store, trip: store.getTrip(trip.id)! };
}

async function fresh(): Promise<AppStore> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  return store;
}

async function zipFileOf(store: AppStore, name = 'backup.zip'): Promise<File> {
  const { blob } = await exportBackupZip(store.getState(), getter(store), { now: NOW });
  return new File([blob], name, { type: 'application/zip' });
}

describe('exportBackupZip', () => {
  it('writes backup.json (photosIncluded: true) + photos/<id>.jpg + photos/<id>.thumb.jpg', async () => {
    const { store } = await sourceStore();
    const progress: string[] = [];
    const { blob, fileName, summary } = await exportBackupZip(store.getState(), getter(store), { now: NOW, onProgress: ({ done, total }) => progress.push(`${done}/${total}`) });
    expect(fileName).toMatch(/^ttotteona-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(blob.type).toBe('application/zip');
    expect(summary).toMatchObject({ trips: 1, photos: 3, photosIncluded: true, photoFiles: 3, photosWithoutFile: 0 });
    expect(summary.message).toContain('사진 3장을 사진 파일까지');
    expect(progress).toEqual(['0/3', '1/3', '2/3', '3/3']);
    const entries = await readZipDirectory(blob);
    expect(entries.map((entry) => entry.name).sort()).toEqual(
      ['backup.json', 'photos/ph_a.jpg', 'photos/ph_a.thumb.jpg', 'photos/ph_b.jpg', 'photos/ph_b.thumb.jpg', 'photos/ph_c.jpg', 'photos/ph_c.thumb.jpg'].sort(),
    );
  });

  it('estimate is the sum of photo blob sizes (+ JSON) and close to the real size', async () => {
    const { store } = await sourceStore();
    const estimate = await estimateBackupZip(store.getState(), getter(store));
    expect(estimate).toMatchObject({ photos: 3, withFile: 3, overLimit: false });
    expect(estimate.bytes).toBeGreaterThan(3 * 700);
    const { summary } = await exportBackupZip(store.getState(), getter(store), { now: NOW });
    expect(Math.abs(estimate.bytes - summary.bytes) / summary.bytes).toBeLessThan(0.15);
  });

  it('keeps metadata of photos whose file is missing on this device, and says so', async () => {
    const { store, trip } = await sourceStore();
    await store.importTrips([], [photo('ph_lost', trip.id, 'hash-lost')]);
    const { summary } = await exportBackupZip(store.getState(), getter(store), { now: NOW });
    expect(summary).toMatchObject({ photos: 4, photoFiles: 3, photosWithoutFile: 1 });
    expect(summary.message).toContain('1장은 이 기기에 파일이 없어 정보만 담았어요');
  });

  it('refuses to build an archive over the size limit', async () => {
    const { store } = await sourceStore();
    await expect(exportBackupZip(store.getState(), getter(store), { now: NOW, maxBytes: 2000 })).rejects.toMatchObject({ code: 'too-large' });
  });

  it('can be stopped with an AbortSignal', async () => {
    const { store } = await sourceStore();
    const controller = new AbortController();
    const run = exportBackupZip(store.getState(), getter(store), { now: NOW, signal: controller.signal, onProgress: ({ done }) => done === 1 && controller.abort() });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('the plain JSON export still has no photo files and says where to get them', async () => {
    const { store } = await sourceStore();
    const { summary } = exportBackup(store.getState());
    expect(summary.photosIncluded).toBe(false);
    expect(summary.message).toContain('사진까지 함께 내려받기');
  });
});

describe('parseBackupFile with a ZIP', () => {
  it('detects ZIP by magic bytes, not by extension', async () => {
    const { store } = await sourceStore();
    const disguised = await zipFileOf(store, 'backup.json');
    const parsed = await parseBackupFile(disguised);
    expect(parsed).toMatchObject({ ok: true, container: 'zip', counts: { trips: 1, photos: 3, photoFiles: 3 } });
    if (parsed.ok) expect(parsed.summary).toContain('사진 3장은 사진 파일까지 함께 되살려요');
    const jsonNamedZip = new File([await exportBackup(store.getState()).blob.text()], 'backup.zip');
    expect(await parseBackupFile(jsonNamedZip)).toMatchObject({ ok: true, container: 'json', counts: { photoFiles: 0 } });
  });

  it('rejects path traversal, absolute names and archives without backup.json', async () => {
    const evil = new ZipWriter();
    await evil.add('backup.json', new TextEncoder().encode('{}'));
    await evil.add('xx/evil.jpg', jpeg(1));
    const bytes = new Uint8Array(await evil.finish().arrayBuffer());
    const patched = bytes.slice();
    const from = new TextEncoder().encode('xx/evil.jpg');
    for (let i = 0; i < patched.length; i += 1) if (from.every((b, k) => patched[i + k] === b)) patched.set(new TextEncoder().encode('../evil.jpg'), i);
    expect(await parseBackupFile(new File([patched], 'a.zip'))).toMatchObject({ ok: false, kind: 'unsafe-zip', message: BACKUP_MESSAGES.zipUnsafe });

    const other = new ZipWriter();
    await other.add('readme.txt', new TextEncoder().encode('hi'));
    expect(await parseBackupFile(new File([await other.finish().arrayBuffer()], 'a.zip'))).toMatchObject({ ok: false, kind: 'other-app', message: BACKUP_MESSAGES.zipNotBackup });

    expect(await parseBackupFile(new File([new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])], 'broken.zip'))).toMatchObject({ ok: false, kind: 'invalid-zip' });
  });

  it('caps backup.json at 8MB and photos at 20MB, ignores unknown files', async () => {
    const big = new ZipWriter();
    await big.add('backup.json', new Uint8Array(8 * 1024 * 1024 + 1).fill(0x20));
    expect(await parseBackupFile(new File([await big.finish().arrayBuffer()], 'a.zip'))).toMatchObject({ ok: false, kind: 'too-large', message: BACKUP_MESSAGES.zipJsonTooLarge });

    const { store } = await sourceStore();
    const json = JSON.stringify({ ...JSON.parse(await exportBackup(store.getState()).blob.text()), photosIncluded: true });
    const zip = new ZipWriter();
    await zip.add('backup.json', new TextEncoder().encode(json));
    await zip.add('photos/ph_a.jpg', jpeg(3));
    await zip.add('photos/ph_b.jpg', new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]));
    await zip.add('photos/unknown.jpg', jpeg(4));
    await zip.add('photos/ph_c.exe', jpeg(5));
    await zip.add('notes.txt', new TextEncoder().encode('hi'));
    const parsed = await parseBackupFile(new File([await zip.finish().arrayBuffer()], 'a.zip'));
    expect(parsed).toMatchObject({ ok: true, counts: { photos: 3, photoFiles: 1 } });
    if (!parsed.ok) return;
    expect(parsed.skipped.map((item) => item.what)).toEqual(expect.arrayContaining(['사진 파일 1개', 'ZIP 안의 파일 3개']));
  });
});

describe('applyBackup with a ZIP', () => {
  it('backup → reset → import brings photo files, links and covers back (same ids)', async () => {
    const { store: source } = await sourceStore();
    const parsed = await parseBackupFile(await zipFileOf(source));
    const target = await fresh();
    const progress: number[] = [];
    const result = await applyBackup(target, parsed, 'append', { onProgress: ({ done }) => progress.push(done) });
    expect(result).toMatchObject({ ok: true, added: 1, photosRestored: 3, photosAlreadyPresent: 0, photosDamaged: 0, photosWithoutFile: 0 });
    expect(result.message).toContain('사진 3장을 파일까지 되살렸어요');
    expect(progress.at(-1)).toBe(3);
    const trip = target.getTrip('trip_paris')!;
    expect(trip.cover).toBe('photo:ph_a');
    expect(trip.places[0]!.image).toBe('photo:ph_b');
    const photos = target.getState().photos;
    expect(photos.map((item) => item.id).sort()).toEqual(['ph_a', 'ph_b', 'ph_c']);
    expect(photos.every((item) => item.tripId === 'trip_paris' && item.placeId === 'pl_louvre' && item.linkSource === 'user')).toBe(true);
    expect(await bytesOf(await target.getPhotoBlob('ph_a', 'full'))).toEqual(await bytesOf(await source.getPhotoBlob('ph_a', 'full')));
    expect(await bytesOf(await target.getPhotoBlob('ph_b', 'thumb'))).toEqual(await bytesOf(await source.getPhotoBlob('ph_b', 'thumb')));
    expect((await target.getPhotoBlob('ph_a', 'full'))!.type).toBe('image/jpeg');
  });

  it('importing the same ZIP again skips trips and photos that are already here', async () => {
    const { store } = await sourceStore();
    const result = await applyBackup(store, await parseBackupFile(await zipFileOf(store)), 'append');
    expect(result).toMatchObject({ ok: true, added: 0, alreadyPresent: 1, photosRestored: 0, photosAlreadyPresent: 3 });
    expect(store.getState().photos).toHaveLength(3);
  });

  it('append with a changed local trip: the copy gets new trip and photo ids, covers follow', async () => {
    const { store } = await sourceStore();
    const file = await zipFileOf(store);
    store.updateTrip('trip_paris', (trip) => ({ ...trip, name: '파리 (고침)' }));
    await store.flush();
    const result = await applyBackup(store, await parseBackupFile(file), 'append');
    expect(result).toMatchObject({ ok: true, added: 1, renamed: 1, photosRestored: 3 });
    const copy = store.getState().trips.find((trip) => trip.id !== 'trip_paris')!;
    expect(copy.name).toBe('파리 가을 (가져옴)');
    const copyPhotos = store.getState().photos.filter((item) => item.tripId === copy.id);
    expect(copyPhotos).toHaveLength(3);
    expect(copyPhotos.some((item) => ['ph_a', 'ph_b', 'ph_c'].includes(item.id))).toBe(false);
    const coverId = copy.cover!.replace('photo:', '');
    expect(copyPhotos.find((item) => item.id === coverId)?.hash).toBe('hash-a');
    expect(copyPhotos.find((item) => item.id === copy.places[0]!.image!.replace('photo:', ''))?.hash).toBe('hash-b');
    // 원래 여행과 사진은 그대로예요
    expect(store.getTrip('trip_paris')!.cover).toBe('photo:ph_a');
    expect(store.getState().photos.filter((item) => item.tripId === 'trip_paris')).toHaveLength(3);
  });

  it('dedupes by SHA-256 hash within the same trip even when ids differ', async () => {
    const { store: source } = await sourceStore();
    const file = await zipFileOf(source);
    const target = await fresh();
    await target.importTrips([{ ...source.getTrip('trip_paris')!, cover: undefined, rev: 0, updatedAt: '2026-11-01T00:00:00.000Z' }]);
    await target.addPhoto({ ...photo('ph_other', 'trip_paris', 'hash-a') }, { full: jpeg(3), thumb: jpeg(5, 100) });
    await target.flush();
    const result = await applyBackup(target, await parseBackupFile(file), 'replace');
    expect(result).toMatchObject({ ok: true, photosRestored: 2, photosAlreadyPresent: 1 });
    // 커버가 가리키던 ph_a는 같은 사진(ph_other)으로 이어져요
    expect(target.getTrip('trip_paris')!.cover).toBe('photo:ph_other');
    expect(target.getState().photos.map((item) => item.id).sort()).toEqual(['ph_b', 'ph_c', 'ph_other']);
  });

  it('a damaged (CRC) or non-image photo file is skipped with a reason; its cover is dropped', async () => {
    const { store } = await sourceStore();
    const json = JSON.stringify({ ...JSON.parse(await exportBackup(store.getState()).blob.text()), photosIncluded: true });
    const zip = new ZipWriter();
    await zip.add('backup.json', new TextEncoder().encode(json));
    await zip.add('photos/ph_a.jpg', new TextEncoder().encode('<html>not a photo</html>'));
    await zip.add('photos/ph_b.jpg', jpeg(11));
    await zip.add('photos/ph_c.jpg', jpeg(17));
    const bytes = new Uint8Array(await zip.finish().arrayBuffer());
    // ph_c 데이터 한 바이트를 뒤집어요 (CRC 불일치)
    const entries = await readZipDirectory(new Blob([bytes]));
    const c = entries.find((entry) => entry.name === 'photos/ph_c.jpg')!;
    bytes[c.localOffset + 30 + c.nameBytes.length + 10]! ^= 0xff;
    const target = await fresh();
    const result = await applyBackup(target, await parseBackupFile(new File([bytes], 'a.zip')), 'append');
    expect(result).toMatchObject({ ok: true, added: 1, photosRestored: 1, photosDamaged: 2 });
    expect(result.message).toContain('사진 2장은 파일이 손상됐거나 사진이 아니어서 넣지 못했어요');
    expect(target.getTrip('trip_paris')!.cover).toBeUndefined();
    expect(target.getTrip('trip_paris')!.places[0]!.image).toBe('photo:ph_b');
    // 썸네일이 없으면 사본을 썸네일로 써요
    expect(await bytesOf(await target.getPhotoBlob('ph_b', 'thumb'))).toEqual(await bytesOf(jpeg(11)));
  });

  it('stops after the first failed save (quota) and says how many were not stored', async () => {
    const { store: source } = await sourceStore();
    const parsed = await parseBackupFile(await zipFileOf(source));
    const repo = new (class extends MemoryRepository {
      calls = 0;
      override async putPhoto(meta: PhotoMeta, blobs?: Parameters<MemoryRepository['putPhoto']>[1]) {
        this.calls += 1;
        if (blobs && this.calls >= 2) throw new DOMException('full', 'QuotaExceededError');
        return super.putPhoto(meta, blobs);
      }
    })();
    const target = new AppStore(repo);
    await target.init();
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      const result = await applyBackup(target, parsed, 'append');
      expect(result).toMatchObject({ ok: true, added: 1, photosRestored: 1, photosSaveFailed: 2 });
      expect(result.message).toContain('사진 2장은 기기에 저장하지 못했어요');
      expect(repo.calls).toBe(2);
    } finally {
      console.warn = warn;
    }
  });

  it('restores the profile background photo with preferences in replace mode', async () => {
    const { store } = await sourceStore();
    await store.addPhoto({ ...photo('ph_profile', 'profile', ''), placeId: undefined, date: undefined }, { full: jpeg(23), thumb: jpeg(29, 100) });
    store.updatePreferences((p) => ({ ...p, avatar: 'photo:ph_profile' }));
    await store.flush();
    const parsed = await parseBackupFile(await zipFileOf(store));
    expect(parsed).toMatchObject({ ok: true, counts: { photos: 4, photoFiles: 4 } });
    const target = await fresh();
    const result = await applyBackup(target, parsed, 'replace');
    expect(result).toMatchObject({ ok: true, photosRestored: 4, preferencesRestored: true });
    expect(target.getState().preferences.avatar).toBe('photo:ph_profile');
    expect(await target.getPhotoBlob('ph_profile', 'full')).toBeDefined();
  });

  it('plain JSON import keeps photo metadata as fileMissing, and a later ZIP import fills the files in', async () => {
    const { store } = await sourceStore();
    const parsed = await parseBackupFile(new File([await exportBackup(store.getState()).blob.text()], 'backup.json'));
    expect(parsed).toMatchObject({ ok: true, container: 'json' });
    if (parsed.ok) expect(parsed.summary).toContain('사진 파일은 백업에 들어 있지 않아요');
    const target = await fresh();
    const result = await applyBackup(target, parsed, 'append');
    expect(result).toMatchObject({ ok: true, added: 1, photosAdded: 3, photosRestored: 0, photosWithoutFile: 3 });
    expect(result.message).toContain('사진 3장은 파일 없이 정보만 가져왔어요.');
    expect(target.getState().photos).toHaveLength(3);
    expect(target.getState().photos.every((item) => item.fileMissing === true)).toBe(true);
    // 같은 여행의 사진 백업(ZIP)을 가져오면 파일이 채워지고 표시가 사라져요.
    const zip = await parseBackupFile(await zipFileOf(store));
    const filled = await applyBackup(target, zip, 'append');
    expect(filled).toMatchObject({ ok: true, photosRestored: 3 });
    expect(target.getState().photos).toHaveLength(3);
    expect(target.getState().photos.some((item) => item.fileMissing)).toBe(false);
    for (const item of target.getState().photos) expect(await target.getPhotoBlob(item.id, 'full')).toBeDefined();
  });
});
