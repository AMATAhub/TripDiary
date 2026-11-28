/**
 * 구글 로그인(signInWithGoogle): Supabase OAuth로 넘기고 /auth 로 돌아오게 해요.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const signInWithOAuth = vi.fn();
let configured = true;

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => configured };
});
vi.mock('@/data/supabase/client', () => ({
  getSupabase: () => Promise.resolve({ auth: { signInWithOAuth } }),
  isSupabaseLoaded: () => true,
}));

const { signInWithGoogle } = await import('@/data/supabase/auth');

describe('signInWithGoogle', () => {
  beforeEach(() => {
    configured = true;
    signInWithOAuth.mockReset();
  });

  it('구글 제공자로 넘기고, 인증 뒤 이 앱의 /auth 로 돌아오게 해요', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: 'https://accounts.google.com/x' }, error: null });
    const result = await signInWithGoogle();
    expect(result.ok).toBe(true);
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth` },
    });
  });

  it('서버가 거절하면 해요체 오류 문장을 돌려줘요', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: null }, error: Object.assign(new Error('Unsupported provider'), { status: 400, code: 'validation_failed' }) });
    const result = await signInWithGoogle();
    expect(result).toEqual({ ok: false, error: '구글로 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
  });

  it('클라우드가 없는 빌드에서는 서버를 부르지 않아요', async () => {
    configured = false;
    const result = await signInWithGoogle();
    expect(result.ok).toBe(false);
    expect(signInWithOAuth).not.toHaveBeenCalled();
  });
});
