/**
 * 로그인하면 클라우드 동기화가 저절로 켜져요.
 * 사용자가 이 기기에서 직접 끈 경우(cloudSyncOff)만 꺼진 채로 있어요.
 */
import { describe, expect, it } from 'vitest';
import { preferencesSchema } from '@/domain/types';
import { cloudSyncTarget } from '@/data/supabase/sync';
import type { AuthState } from '@/data/supabase/auth';

const signedIn: AuthState = { status: 'signed-in', user: { id: 'user-1', email: 'a@example.com' }, recovery: false, linkError: null };
const prefs = (raw: Record<string, unknown> = {}) => preferencesSchema.parse(raw);

describe('cloudSyncTarget — 동기화할 계정', () => {
  it('새 기기(설정 없음)에서 로그인하면 바로 그 계정으로 동기화해요', () => {
    expect(prefs().cloudSyncOff).toBe(false);
    expect(cloudSyncTarget(signedIn, prefs())).toBe('user-1');
  });

  it('예전 설정(cloudSync: false 기본값)이 남은 기기도 로그인하면 동기화해요', () => {
    expect(cloudSyncTarget(signedIn, prefs({ cloudSync: false }))).toBe('user-1');
  });

  it('사용자가 이 기기에서 끈 경우에만 동기화하지 않아요', () => {
    expect(cloudSyncTarget(signedIn, prefs({ cloudSyncOff: true }))).toBeNull();
  });

  it('로그인 전·확인 중에는 동기화하지 않아요', () => {
    expect(cloudSyncTarget({ ...signedIn, status: 'signed-out', user: null }, prefs())).toBeNull();
    expect(cloudSyncTarget({ ...signedIn, status: 'loading', user: null }, prefs())).toBeNull();
  });

  it('기기에 남은 로그인으로만 본 상태(접속 표를 아직 못 받음)면 표를 받을 때까지 기다려요', () => {
    expect(cloudSyncTarget({ ...signedIn, kept: true }, prefs())).toBeNull();
    expect(cloudSyncTarget({ ...signedIn, kept: false }, prefs())).toBe('user-1');
  });
});
