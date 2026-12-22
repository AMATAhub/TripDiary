/**
 * 서버의 프로필 사진 판 묻기 (src/data/supabase/profileAvatar.ts): 접속 표가 없으면 묻지 않아요.
 * 표 없이 물으면 Storage가 오류 대신 빈 목록을 줘서 "다른 기기에서 사진을 지웠다"로 잘못 읽고 기기 사진을 지울 수 있어요.
 */
import { describe, expect, it, vi } from 'vitest';

const list = vi.fn();
let session: unknown = null;
vi.mock('@/data/supabase/client', () => ({
  getSupabase: () => Promise.resolve({ auth: { getSession: () => Promise.resolve({ data: { session } }) }, storage: { from: () => ({ list }) } }),
}));
const { getRemoteAvatar } = await import('@/data/supabase/profileAvatar');

describe('getRemoteAvatar', () => {
  it('접속 표가 없으면 서버에 묻지 않고 실패해요', async () => {
    await expect(getRemoteAvatar('u1')).rejects.toThrow('no-session');
    expect(list).not.toHaveBeenCalled();
  });

  it('접속 표가 있으면 사진의 판을 돌려주고, 사진이 없으면 null이에요', async () => {
    session = { access_token: 'a' };
    list.mockResolvedValueOnce({ data: [{ id: 'x', name: 'avatar.jpg', updated_at: 't' }], error: null });
    await expect(getRemoteAvatar('u1')).resolves.toEqual({ version: 'x:t' });
    list.mockResolvedValueOnce({ data: [], error: null });
    await expect(getRemoteAvatar('u1')).resolves.toBeNull();
  });
});
