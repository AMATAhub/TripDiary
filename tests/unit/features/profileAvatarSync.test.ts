/** 프로필 사진: 다른 기기에서 바꾼 사진을 받고, 되돌린 것도 따라가요 (syncAvatar) */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getRemoteAvatar: vi.fn(),
  downloadAvatar: vi.fn(),
  uploadAvatar: vi.fn(),
  removeAvatar: vi.fn(),
}));
vi.mock('@/data/supabase/profileAvatar', () => api);

const { syncAvatar } = await import('@/features/profile/ProfileSync');
const { readProfileOwner, writeProfileOwner } = await import('@/features/profile/profileSync');

const restore = vi.fn();

function fakeStore(avatar?: string) {
  const state = { preferences: { avatar } as { avatar?: string } };
  return {
    state,
    getState: () => state,
    updatePreferences: vi.fn((fn: (p: typeof state.preferences) => typeof state.preferences) => {
      state.preferences = fn(state.preferences);
    }),
    addPhoto: vi.fn(async () => {}),
    removePhotos: vi.fn(() => restore),
    getPhotoBlob: vi.fn(async () => new Blob(['x'])),
  };
}

describe('syncAvatar', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(api).forEach((fn) => fn.mockReset());
    restore.mockReset();
  });

  it('다른 기기에서 올린 사진을 받아 이 기기 프로필 사진으로 바꾸고 판을 적어 둬요', async () => {
    api.getRemoteAvatar.mockResolvedValue({ version: 'v1' });
    api.downloadAvatar.mockResolvedValue({ full: new Blob(['f']), thumb: new Blob(['t']) });
    const store = fakeStore('photo:old');
    await syncAvatar(store as never, 'u1');
    expect(store.addPhoto).toHaveBeenCalledTimes(1);
    expect(store.state.preferences.avatar).toMatch(/^photo:/);
    expect(store.state.preferences.avatar).not.toBe('photo:old');
    expect(store.removePhotos).toHaveBeenCalledWith(['old'], 0);
    expect(readProfileOwner().photo).toEqual({ uid: 'u1', version: 'v1', id: store.state.preferences.avatar!.slice(6) });
  });

  it('이미 맞춘 판이면 받지 않아요', async () => {
    api.getRemoteAvatar.mockResolvedValue({ version: 'v1' });
    writeProfileOwner({ photo: { uid: 'u1', version: 'v1', id: 'a' } });
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(api.downloadAvatar).not.toHaveBeenCalled();
    expect(store.updatePreferences).not.toHaveBeenCalled();
  });

  it('다른 기기에서 기본 사진으로 되돌리면 이 기기도 되돌려요', async () => {
    api.getRemoteAvatar.mockResolvedValue(null);
    writeProfileOwner({ photo: { uid: 'u1', version: 'v1', id: 'a' } });
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(store.state.preferences.avatar).toBeUndefined();
    expect(store.removePhotos).toHaveBeenCalledWith(['a'], 0);
    expect(readProfileOwner().photo).toEqual({ uid: 'u1', version: null, id: null });
  });

  it('계정에 사진이 없으면 이 기기 사진을 처음 올려요', async () => {
    api.getRemoteAvatar.mockResolvedValue(null);
    api.uploadAvatar.mockResolvedValue({ version: 'v9' });
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(api.uploadAvatar).toHaveBeenCalledWith('u1', expect.objectContaining({ full: expect.any(Blob) }));
    expect(readProfileOwner().photo).toEqual({ uid: 'u1', version: 'v9', id: 'a' });
  });

  it('A가 쓰던 기기에 B가 로그인해도 A의 사진은 B 계정에 올라가지 않고, 기기에서도 지우지 않아요', async () => {
    api.getRemoteAvatar.mockResolvedValue(null);
    writeProfileOwner({ photo: { uid: 'A', version: 'v1', id: 'a' } });
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'B');
    expect(api.uploadAvatar).not.toHaveBeenCalled();
    expect(store.updatePreferences).not.toHaveBeenCalled();
    expect(store.removePhotos).not.toHaveBeenCalled();
    expect(readProfileOwner().photo?.uid).toBe('A');
  });

  it('B를 거쳐 A로 돌아오면 A의 사진을 다시 받아요', async () => {
    api.downloadAvatar.mockResolvedValue({ full: new Blob(['f']), thumb: new Blob(['t']) });
    writeProfileOwner({ photo: { uid: 'A', version: 'vA', id: 'a' } });
    const store = fakeStore('photo:a');
    api.getRemoteAvatar.mockResolvedValue({ version: 'vB' });
    await syncAvatar(store as never, 'B');
    api.getRemoteAvatar.mockResolvedValue({ version: 'vA' });
    await syncAvatar(store as never, 'A');
    expect(api.downloadAvatar.mock.calls.map(([uid]) => uid)).toEqual(['B', 'A']);
    expect(readProfileOwner().photo).toMatchObject({ uid: 'A', version: 'vA' });
  });

  it('받는 사이에 계정이 바뀌면 아무것도 저장하지 않아요', async () => {
    api.getRemoteAvatar.mockResolvedValue({ version: 'v1' });
    api.downloadAvatar.mockResolvedValue({ full: new Blob(['f']), thumb: new Blob(['t']) });
    const store = fakeStore();
    let calls = 0;
    await syncAvatar(store as never, 'A', { still: () => (calls += 1) < 2 });
    expect(store.addPhoto).not.toHaveBeenCalled();
    expect(store.updatePreferences).not.toHaveBeenCalled();
  });

  it('로그인 전에 고른(올린 적 없는) 사진이 계정 사진으로 바뀌면 되돌릴 수 있어요', async () => {
    api.getRemoteAvatar.mockResolvedValue({ version: 'v1' });
    api.downloadAvatar.mockResolvedValue({ full: new Blob(['f']), thumb: new Blob(['t']) });
    const store = fakeStore('photo:mine');
    let undo: (() => void) | undefined;
    await syncAvatar(store as never, 'A', { onReplaced: (fn) => (undo = fn) });
    expect(store.removePhotos).toHaveBeenCalledWith(['mine'], expect.any(Number));
    expect((store.removePhotos.mock.calls as unknown[][])[0]?.[1]).toBeGreaterThan(5000);
    undo?.();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(store.state.preferences.avatar).toBe('photo:mine');
    // 되돌린 뒤 다시 맞춰도 또 바꾸지 않아요
    api.downloadAvatar.mockClear();
    await syncAvatar(store as never, 'A');
    expect(api.downloadAvatar).not.toHaveBeenCalled();
  });
});
