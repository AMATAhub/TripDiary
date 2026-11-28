/**
 * 화면 테마 선택지 — 상단 바의 테마 버튼과 설정의 "화면 테마"가 같은 값을 써요.
 * 실제 적용은 src/app/App.tsx의 ThemeSync가 해요(기기 설정이면 prefers-color-scheme을 따라가요).
 * 손님은 방문마다 '기기 설정 따르기'로 시작해요(./themeSession.ts). 저장된 preferences.theme은 로그인 사용자만 써요.
 * 로그인 여부는 src/data/supabase/authState.ts에서 읽어요(클라우드가 없는 빌드에서는 늘 손님이에요).
 */
import { useSyncExternalStore } from 'react';
import { usePreferences } from '@/data/hooks';
import type { AppStore } from '@/data/store';
import { isSignedInNow, useSignedIn } from '@/data/supabase/authState';
import type { Preferences } from '@/domain/types';
import { getSessionTheme, setSessionTheme, subscribeSessionTheme, subscribeSystemDark, systemPrefersDark } from './themeSession';

export type ThemeChoice = Preferences['theme'];

export interface ThemeOption {
  value: ThemeChoice;
  /** 메뉴·선택지에 보이는 이름 */
  label: string;
  /** 버튼 이름에 들어가는 짧은 이름 */
  short: string;
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'light', label: '라이트', short: '라이트' },
  { value: 'dark', label: '다크', short: '다크' },
  { value: 'system', label: '기기 설정 따르기', short: '기기 설정' },
];

export function themeOption(theme: ThemeChoice): ThemeOption {
  return THEME_OPTIONS.find((option) => option.value === theme) ?? (THEME_OPTIONS[2] as ThemeOption);
}

/** 상단 바 테마 버튼의 접근 이름: 누르면 일어날 일 (지금 보이는 모드의 반대로 바꿔요) */
export function themeButtonLabel(shown: 'light' | 'dark'): string {
  return shown === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기';
}

/** 상단 바 버튼을 누르면 바뀔 테마. 기기 설정 따르기일 때도 기기가 지금 보여 주는 것의 반대로 가요. */
export function toggledTheme(theme: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  return resolvedTheme(theme, systemDark) === 'dark' ? 'light' : 'dark';
}

/**
 * 지금 적용할 테마. 로그인하지 않은 방문자는 저장된 값(예전 버전이 남긴 preferences.theme 포함)을 무시하고
 * 이번 방문의 선택(없으면 기기 설정 따르기)을 써요. 로그인 사용자는 저장된 값을 써요.
 */
export function activeThemeChoice(isSignedIn: boolean, stored: ThemeChoice, session: ThemeChoice): ThemeChoice {
  return isSignedIn ? stored : session;
}

/** 지금 로그인해 있는지 (누르는 순간에 읽어요). 화면에 그릴 때는 바뀌면 다시 그리는 useThemeChoice를 써요. */
export function isSignedIn(): boolean {
  return isSignedInNow();
}

/**
 * 테마 선택을 어디에 남길지의 자리.
 * 로그인 사용자 → 기기와 계정에 따라다니는 preferences.theme에 저장. 손님 → 이번 방문(sessionStorage)에만 적용하고 저장하지 않아요.
 */
export function persistThemeChoice(signedIn: boolean, choice: ThemeChoice, store: Pick<AppStore, 'updatePreferences'>): void {
  if (signedIn) store.updatePreferences((p) => ({ ...p, theme: choice }));
  else setSessionTheme(choice);
}

/** 화면에 쓰는 현재 테마 선택 (설정·상단 바·ThemeSync가 같이 써요) */
export function useThemeChoice(): ThemeChoice {
  const stored = usePreferences().theme;
  const session = useSyncExternalStore(subscribeSessionTheme, getSessionTheme, () => 'system' as const);
  return activeThemeChoice(useSignedIn(), stored, session);
}

/** 기기가 지금 다크인지 (바뀌면 다시 그려요) */
export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeSystemDark, systemPrefersDark, () => false);
}

/** 지금 실제로 보이는 테마 (기기 설정이면 기기의 라이트/다크) */
export function resolvedTheme(theme: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  if (theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

/** 바꾼 뒤 알려 줄 한 줄 */
export function themeChangedMessage(theme: ThemeChoice, systemDark: boolean): string {
  if (theme === 'system') return `화면 테마를 기기 설정에 맞춰요. 지금은 ${systemDark ? '다크' : '라이트'}예요.`;
  return `화면 테마를 ${themeOption(theme).label}로 바꿨어요.`;
}
