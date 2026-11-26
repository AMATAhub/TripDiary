/**
 * 화면 테마 × 로그인 상태: 로그인 사용자는 저장된 preferences.theme, 손님은 이번 방문의 선택.
 * 클라우드가 없는 빌드(테스트 기본)에서는 늘 손님이에요.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAuthState, setAuthState } from '@/data/supabase/authState';

const prefs = { theme: 'dark' as 'dark' | 'light' | 'system' };
vi.mock('@/data/hooks', () => ({ usePreferences: () => prefs }));

const { isSignedIn, persistThemeChoice, useThemeChoice } = await import('@/features/profile/theme');
const { getSessionTheme, setSessionTheme } = await import('@/features/profile/themeSession');

const initial = getAuthState();
afterEach(() => {
  setAuthState(initial);
  setSessionTheme('system');
});

describe('isSignedIn — 실제 로그인 상태', () => {
  it('클라우드가 없는 빌드에서는 늘 손님이에요', () => {
    expect(initial.status).toBe('disabled');
    expect(isSignedIn()).toBe(false);
  });

  it('로그인하면 true, 로그아웃하면 false', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'a@example.com' } });
    expect(isSignedIn()).toBe(true);
    setAuthState({ status: 'signed-out', user: null });
    expect(isSignedIn()).toBe(false);
  });
});

describe('useThemeChoice — 로그인 상태가 바뀌면 다시 그려요', () => {
  it('손님은 이번 방문 선택, 로그인하면 저장된 값, 로그아웃하면 다시 이번 방문 선택', () => {
    setSessionTheme('light');
    const { result } = renderHook(() => useThemeChoice());
    expect(result.current).toBe('light');
    act(() => setAuthState({ status: 'signed-in', user: { id: 'u1', email: null } }));
    expect(result.current).toBe('dark');
    act(() => setAuthState({ status: 'signed-out', user: null }));
    expect(result.current).toBe('light');
  });

  it('고른 테마: 로그인 사용자는 preferences에, 손님은 이번 방문에만 남아요', () => {
    const updatePreferences = vi.fn();
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null } });
    persistThemeChoice(isSignedIn(), 'light', { updatePreferences });
    expect(updatePreferences).toHaveBeenCalledTimes(1);
    expect(getSessionTheme()).toBe('system');

    setAuthState({ status: 'signed-out', user: null });
    persistThemeChoice(isSignedIn(), 'dark', { updatePreferences });
    expect(updatePreferences).toHaveBeenCalledTimes(1);
    expect(getSessionTheme()).toBe('dark');
  });
});
