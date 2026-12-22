/** 여행 사진을 계정과 맞추기 (src/data/supabase/photoSync.ts): 기기 두 대와 메모리 서버로 확인해요 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import type { PhotoVariant } from '@/data/repository';
import { AppStore } from '@/data/store';
import { PhotoSync, mergePhoto, storeLocalPhotos } from '@/data/supabase/photoSync';
import { type RemotePhotoHead, type RemotePhotos, photoPath } from '@/data/supabase/remotePhotos';
import { sampleKyotoTrip } from '@/data/seed';
import { type PhotoMeta, photoMetaSchema } from '@/domain/types';

const UID = 'user-1';
const blob = (text: string) => new Blob([text], { type: 'image/jpeg' });
const meta = (id: string, patch: Partial<PhotoMeta> = {}): PhotoMeta => photoMetaSchema.parse({ id, tripId: 'trip-1', fileName: `${id}.jpg`, date: '2026-11-19', lat: 35, lng: 135.7, hash: id, createdAt: '2026-12-22T00:00:00.000Z', ...patch });

class FakeRemote implements RemotePhotos {
  rows = new Map<string, RemotePhotoHead & { meta?: PhotoMeta }>();
  files = new Map<string, Blob>();
  deleted = new Set<string>();
  private clock = 0;
  private tick = () => `t${(this.clock += 1)}`;
  async heads() {
    return [...this.rows.values()].map(({ id, tripId, at, path }) => ({ id, tripId, at, path }));
  }
  async metas(ids: readonly string[]) {
    return new Map(ids.flatMap((id) => { const found = this.rows.get(id)?.meta; return found ? [[id, structuredClone(found)] as const] : []; }));
  }
  async add(photo: PhotoMeta, blobs: { full: Blob; thumb: Blob }) {
    const path = photoPath(UID, photo);
    const at = this.tick();
    this.files.set(`${path}:full`, blobs.full).set(`${path}:thumb`, blobs.thumb);
    this.rows.set(photo.id, { id: photo.id, tripId: photo.tripId, at, path, meta: structuredClone(photo) });
    return { at, path };
  }
  async update(photo: PhotoMeta, expectedAt: string) {
    const row = this.rows.get(photo.id);
    if (!row || row.at !== expectedAt) return null;
    row.at = this.tick();
    row.meta = structuredClone(photo);
    return row.at;
  }
  async bury({ id, tripId, path }: { id: string; tripId: string; path: string }) {
    const at = this.tick();
    this.files.delete(`${path}:full`);
    this.files.delete(`${path}:thumb`);
    this.rows.set(id, { id, tripId, at, path: null });
    return at;
  }
  async purge(photos: readonly { id: string; path: string }[]) {
    for (const { id, path } of photos) {
      this.rows.delete(id);
      this.files.delete(`${path}:full`);
      this.files.delete(`${path}:thumb`);
    }
  }
  async deletedTrips(ids: readonly string[]) {
    return new Set(ids.filter((id) => this.deleted.has(id)));
  }
  async download(path: string, variant: PhotoVariant) {
    return this.files.get(`${path}:${variant}`);
  }
}

async function device(remote: RemotePhotos, options: { older?: 'all' | 'ask' | 'keep'; trips?: string[]; synced?: string[] } = {}) {
  const repo = new MemoryRepository();
  const store = new AppStore(repo);
  await store.init();
  for (const id of options.trips ?? ['trip-1']) store.putTrip({ ...sampleKyotoTrip('2026-12-22'), id, isSample: false });
  await store.flush();
  const state: { older: 'all' | 'ask' | 'keep'; now: number; still: boolean } = { older: options.older ?? 'all', now: 0, still: true };
  const sync = new PhotoSync({
    uid: UID,
    local: storeLocalPhotos(store),
    remote,
    meta: { get: (key) => repo.getMeta(key), set: async (key, value) => repo.setMeta(key, structuredClone(value)) },
    syncedTripIds: async () => new Set(options.synced ?? ['trip-1']),
    older: () => state.older,
    clock: () => '2026-12-22T12:00:00.000Z',
    still: () => state.still,
    now: () => state.now,
  });
  store.setPhotoSource(sync.source);
  const add = (photo: PhotoMeta) => store.addPhoto(photo, { full: blob(`full-${photo.id}`), thumb: blob(`thumb-${photo.id}`) });
  const ids = () => store.getState().photos.map((photo) => photo.id).sort();
  return { store, repo, sync, add, ids, state };
}

describe('여행 사진 계정 저장', () => {
  let remote: FakeRemote;
  beforeEach(() => {
    // 서로 다른 기기예요: 같은 브라우저의 탭끼리 쓰는 소식 통로로 이어지면 안 돼요
    vi.stubGlobal('BroadcastChannel', undefined);
    remote = new FakeRemote();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('한 기기에서 넣은 사진이 다른 기기에 날짜·위치까지 똑같이 보여요', async () => {
    const pc = await device(remote);
    const phone = await device(remote);
    await pc.add(meta('a', { note: '단풍' }));
    await pc.sync.run();
    expect((await phone.sync.run()).received).toEqual(['a']);
    expect(phone.store.getState().photos).toEqual(pc.store.getState().photos);
    // 파일은 처음 볼 때 받고, 받은 뒤에는 이 기기에 남아요
    expect(await phone.repo.getPhotoBlob('a', 'full')).toBeUndefined();
    const download = vi.spyOn(remote, 'download');
    const [one, two] = await Promise.all([phone.store.getPhotoBlob('a', 'full'), phone.store.getPhotoBlob('a', 'full')]);
    expect(one?.size).toBe(blob('full-a').size);
    expect(two).toBe(one);
    await phone.store.getPhotoBlob('a', 'full');
    expect(download).toHaveBeenCalledTimes(1);
    expect(await phone.repo.getPhotoBlob('a', 'full')).toBeDefined();
  });

  it('새로 넣은 사진은 저절로 올리고, 전에 넣어 둔 사진은 묻기 전에 올리지 않아요 (받기는 해요)', async () => {
    const pc = await device(remote, { older: 'ask' });
    await pc.add(meta('old', { createdAt: '2026-12-01T00:00:00.000Z' }));
    expect((await pc.sync.run()).waiting).toBe(1);
    expect(remote.rows.size + remote.files.size).toBe(0);
    await pc.add(meta('new', { createdAt: '2026-12-22T13:00:00.000Z' }));
    expect((await pc.sync.run()).waiting).toBe(1);
    expect([...remote.rows.keys()]).toEqual(['new']);
    const phone = await device(remote);
    await phone.add(meta('b'));
    await phone.sync.run();
    pc.state.older = 'keep';
    expect((await pc.sync.run()).waiting).toBe(0);
    expect(pc.ids()).toEqual(['b', 'new', 'old']);
    expect(remote.rows.has('old')).toBe(false);
    pc.state.older = 'all';
    await pc.sync.run();
    expect(remote.rows.has('old')).toBe(true);
  });

  it('이 계정이 동기화하지 않는 여행(샘플·앞 계정)의 사진은 올리지 않아요', async () => {
    const pc = await device(remote, { trips: ['trip-1', 'other'] });
    await pc.add(meta('a', { tripId: 'other' }));
    expect(await pc.sync.run()).toEqual({ waiting: 0, received: [] });
    expect(remote.rows.size).toBe(0);
  });

  it('한 기기에서 지우면 서버 파일과 다른 기기에서도 지워지고, 다시 살아나지 않아요', async () => {
    const pc = await device(remote);
    const phone = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    await phone.sync.run();
    pc.store.removePhotos(['a'], 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await pc.sync.run();
    expect(remote.files.size).toBe(0);
    await phone.sync.run();
    await phone.sync.run();
    await pc.sync.run();
    expect(phone.ids()).toEqual([]);
    expect(pc.ids()).toEqual([]);
  });

  it('되돌리기를 기다리는 동안에는 다른 기기에서 지우지 않아요', async () => {
    const pc = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    const undo = pc.store.removePhotos(['a'], 60_000);
    await pc.sync.run();
    expect(remote.rows.get('a')?.path).not.toBeNull();
    undo();
    expect(pc.ids()).toEqual(['a']);
  });

  it('서버 행이 그냥 없어졌으면 지우지 않고 다시 올려요', async () => {
    const pc = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    remote.rows.clear();
    await pc.sync.run();
    expect(pc.ids()).toEqual(['a']);
    expect(remote.rows.has('a')).toBe(true);
  });

  it('저장 공간이 모자라 못 받은 사진은 여기서 지운 것으로 보지 않아요', async () => {
    const pc = await device(remote);
    const phone = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    const put = vi.spyOn(phone.repo, 'putPhoto').mockRejectedValue(new Error('quota'));
    await phone.sync.run();
    put.mockRestore();
    expect(phone.ids()).toEqual([]);
    await phone.sync.run();
    expect(remote.rows.get('a')?.path).not.toBeNull();
    expect(phone.ids()).toEqual(['a']);
  });

  it('두 기기에서 서로 다른 칸을 고치면 둘 다 남아요', async () => {
    const pc = await device(remote);
    const phone = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    await phone.sync.run();
    pc.store.updatePhoto('a', { note: 'PC 메모' });
    phone.store.updatePhoto('a', { date: '2026-11-20' });
    for (const each of [pc, phone, pc]) await each.sync.run();
    for (const each of [pc, phone]) expect(each.store.getState().photos[0]).toMatchObject({ note: 'PC 메모', date: '2026-11-20' });
  });

  it('여행을 지우면 잠시 뒤 서버 사진을 치우고, 여행을 되살리면 다시 올려요', async () => {
    const pc = await device(remote);
    await pc.add(meta('a'));
    await pc.sync.run();
    const restore = pc.store.removeTrip('trip-1');
    await pc.store.flush();
    remote.deleted.add('trip-1');
    await pc.sync.run();
    expect(remote.rows.has('a')).toBe(true);
    pc.state.now = 61_000;
    await pc.sync.run();
    expect(remote.rows.size + remote.files.size).toBe(0);
    restore();
    remote.deleted.clear();
    await pc.sync.run();
    expect(remote.rows.get('a')?.path).toBeTruthy();
    expect(pc.ids()).toEqual(['a']);
  });

  it('로그아웃하면 바로 멈추고 아무것도 올리지 않아요', async () => {
    const pc = await device(remote);
    await pc.add(meta('a'));
    pc.state.still = false;
    await pc.sync.run();
    expect(remote.rows.size).toBe(0);
  });

  it('합치기: 같은 칸을 양쪽에서 고쳤으면 이 기기 값, 지운 칸도 지켜요', () => {
    const base = meta('a', { note: '처음', placeId: 'p1' });
    const merged = mergePhoto(base, { ...base, note: '여기', placeId: undefined }, { ...base, note: '저기', date: '2026-11-21' });
    expect(merged).toMatchObject({ note: '여기', date: '2026-11-21' });
    expect(merged.placeId).toBeUndefined();
  });
});
