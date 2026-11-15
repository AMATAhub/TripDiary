import { describe, expect, it } from 'vitest';
import { featureForPath, legacySettingsRedirect } from '@/app/routeTable';
import type { Reminder } from '@/domain/notifications';
import { preferencesSchema } from '@/domain/types';
import { badgeText, bellLabel, groupReminders, uniqueReminders } from '@/features/notifications/model';
import { THEME_OPTIONS, resolvedTheme, themeButtonLabel, themeChangedMessage, themeOption } from '@/features/profile/theme';

const reminder = (id: string, kind: Reminder['kind']): Reminder => ({ id, kind, tripId: 't', title: id, body: '', date: '2026-11-20', to: '/plan?trip=t' });

describe('화면 테마 버튼', () => {
  it('선택지는 라이트 · 다크 · 기기 설정 따르기 세 가지예요', () => {
    expect(THEME_OPTIONS.map((option) => option.value)).toEqual(['light', 'dark', 'system']);
    expect(themeOption('system').label).toBe('기기 설정 따르기');
  });
  it('접근 이름이 지금 상태를 말해요', () => {
    expect(themeButtonLabel('system')).toBe('화면 테마: 기기 설정 (바꾸기)');
    expect(themeButtonLabel('dark')).toBe('화면 테마: 다크 (바꾸기)');
    expect(themeButtonLabel('light')).toBe('화면 테마: 라이트 (바꾸기)');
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
  });
  it('예전 /settings?tab=profile 은 /profile 로 옮기고 다른 쿼리는 남겨요', () => {
    expect(legacySettingsRedirect('?tab=profile')).toBe('/profile');
    expect(legacySettingsRedirect('?tab=profile&debug=1', '#x')).toBe('/profile?debug=1#x');
    expect(legacySettingsRedirect('?tab=notifications')).toBeNull();
    expect(legacySettingsRedirect('')).toBeNull();
  });
});
