import { describe, expect, it } from 'vitest';
import { featureForPath, legacySettingsRedirect } from '@/app/routeTable';
import type { Reminder } from '@/domain/notifications';
import { preferencesSchema } from '@/domain/types';
import { badgeText, bellLabel, groupReminders, uniqueReminders } from '@/features/notifications/model';
import { THEME_OPTIONS, activeThemeChoice, persistThemeChoice, resolvedTheme, themeButtonLabel, themeChangedMessage, themeOption, toggledTheme } from '@/features/profile/theme';
import { getSessionTheme, setSessionTheme } from '@/features/profile/themeSession';

const reminder = (id: string, kind: Reminder['kind']): Reminder => ({ id, kind, tripId: 't', title: id, body: '', date: '2026-11-20', to: '/plan?trip=t' });

describe('화면 테마 버튼', () => {
  it('선택지는 라이트 · 다크 · 기기 설정 따르기 세 가지예요', () => {
    expect(THEME_OPTIONS.map((option) => option.value)).toEqual(['light', 'dark', 'system']);
    expect(themeOption('system').label).toBe('기기 설정 따르기');
  });
  it('접근 이름이 누르면 일어날 일을 말해요', () => {
    expect(themeButtonLabel('light')).toBe('다크 모드로 바꾸기');
    expect(themeButtonLabel('dark')).toBe('라이트 모드로 바꾸기');
  });
  it('한 번 누르면 지금 보이는 모드의 반대로 가요 (기기 설정이어도)', () => {
    expect(toggledTheme('light', true)).toBe('dark');
    expect(toggledTheme('dark', false)).toBe('light');
    expect(toggledTheme('system', true)).toBe('light');
    expect(toggledTheme('system', false)).toBe('dark');
  });
  it('손님은 저장된 값을 무시하고 이번 방문의 선택을 써요', () => {
    expect(activeThemeChoice(false, 'dark', 'system')).toBe('system');
    expect(activeThemeChoice(false, 'dark', 'light')).toBe('light');
    expect(activeThemeChoice(true, 'dark', 'system')).toBe('dark');
  });
  it('손님의 선택은 이번 방문에만 남고 저장소에는 쓰지 않아요. 로그인 사용자는 저장소에 써요', () => {
    const calls: unknown[] = [];
    const store = { updatePreferences: (fn: (p: { theme: string }) => unknown) => calls.push(fn({ theme: 'system' })) };
    persistThemeChoice(false, 'dark', store as never);
    expect(calls).toEqual([]);
    expect(getSessionTheme()).toBe('dark');
    expect(sessionStorage.getItem('ttotteona:theme')).toBe('dark');
    persistThemeChoice(true, 'light', store as never);
    expect(calls).toEqual([{ theme: 'light' }]);
    setSessionTheme('system');
    expect(sessionStorage.getItem('ttotteona:theme')).toBeNull();
  });
  it('기기 설정이면 기기의 라이트/다크를 따라가요', () => {
    expect(resolvedTheme('system', true)).toBe('dark');
    expect(resolvedTheme('system', false)).toBe('light');
    expect(resolvedTheme('light', true)).toBe('light');
    expect(themeChangedMessage('system', true)).toContain('지금은 다크');
    expect(themeChangedMessage('dark', false)).toBe('화면 테마를 다크로 바꿨어요.');
  });
  it('저장된 테마 값이 없던 예전 기록은 기기 설정으로 읽혀요 (데이터 그대로)', () => {
    expect(preferencesSchema.parse({}).theme).toBe('system');
    expect(preferencesSchema.parse({ theme: 'dark' }).theme).toBe('dark');
  });
});

describe('알림 화면·종 배지', () => {
  it('같은 id의 알림은 하나만 남겨요', () => {
    const list = uniqueReminders([reminder('a', 'today'), reminder('b', 'departure'), reminder('a', 'today')]);
    expect(list.map((item) => item.id)).toEqual(['a', 'b']);
  });
  it('종류별로 오늘 일정 → 출발 → 기록 순서로 묶고, 빈 종류는 빼요', () => {
    const groups = groupReminders([reminder('r', 'record'), reminder('d1', 'departure'), reminder('d2', 'departure')]);
    expect(groups.map((group) => [group.title, group.items.length])).toEqual([
      ['출발 알림', 2],
      ['기록 남기기', 1],
    ]);
  });
  it('배지 숫자와 종 버튼 이름', () => {
    expect(badgeText(3)).toBe('3');
    expect(badgeText(12)).toBe('9+');
    expect(bellLabel(0)).toBe('알림');
    expect(bellLabel(2)).toBe('알림 (안 읽음 2개)');
  });
});

describe('주소', () => {
  it('/profile 과 /notifications 는 각자 화면 코드를 받아요', () => {
    expect(featureForPath('/profile')).toBe('profile');
    expect(featureForPath('/notifications/')).toBe('notifications');
    expect(featureForPath('/settings')).toBe('settings');
    expect(featureForPath('/terms')).toBe('legal');
    expect(featureForPath('/privacy/')).toBe('legal');
  });
  it('예전 /settings?tab=profile 은 /profile 로 옮기고 다른 쿼리는 남겨요', () => {
    expect(legacySettingsRedirect('?tab=profile')).toBe('/profile');
    expect(legacySettingsRedirect('?tab=profile&debug=1', '#x')).toBe('/profile?debug=1#x');
    expect(legacySettingsRedirect('?tab=notifications')).toBeNull();
    expect(legacySettingsRedirect('')).toBeNull();
  });
});
