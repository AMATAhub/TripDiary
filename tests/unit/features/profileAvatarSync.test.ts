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
const { readAvatarMarker, writeAvatarMarker } = await import('@/features/profile/profileSync');

function fakeStore(avatar?: string) {
  const state = { preferences: { avatar } as { avatar?: string } };
  return {
    state,
    getState: () => state,
    updatePreferences: vi.fn((fn: (p: typeof state.preferences) => typeof state.preferences) => {
      state.preferences = fn(state.preferences);
    }),
    addPhoto: vi.fn(async () => {}),
    removePhotos: vi.fn(),
    getPhotoBlob: vi.fn(async () => new Blob(['x'])),
  };
}

describe('syncAvatar', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(api).forEach((fn) => fn.mockReset());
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
    expect(readAvatarMarker('u1')).toBe('v1');
  });

  it('이미 맞춘 판이면 받지 않아요', async () => {
    api.getRemoteAvatar.mockResolvedValue({ version: 'v1' });
    writeAvatarMarker('u1', 'v1');
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(api.downloadAvatar).not.toHaveBeenCalled();
    expect(store.updatePreferences).not.toHaveBeenCalled();
  });

  it('다른 기기에서 기본 사진으로 되돌리면 이 기기도 되돌려요', async () => {
    api.getRemoteAvatar.mockResolvedValue(null);
    writeAvatarMarker('u1', 'v1');
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(store.state.preferences.avatar).toBeUndefined();
    expect(store.removePhotos).toHaveBeenCalledWith(['a'], 0);
    expect(readAvatarMarker('u1')).toBeNull();
  });

  it('계정에 사진이 없으면 이 기기 사진을 처음 올려요', async () => {
    api.getRemoteAvatar.mockResolvedValue(null);
    api.uploadAvatar.mockResolvedValue({ version: 'v9' });
    const store = fakeStore('photo:a');
    await syncAvatar(store as never, 'u1');
    expect(api.uploadAvatar).toHaveBeenCalledWith('u1', expect.objectContaining({ full: expect.any(Blob) }));
    expect(readAvatarMarker('u1')).toBe('v9');
  });
});
