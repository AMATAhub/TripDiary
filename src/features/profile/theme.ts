/**
 * 화면 테마 선택지 (preferences.theme). 상단 바의 테마 버튼과 설정의 "화면 테마"가 같은 값을 써요.
 * 실제 적용은 src/app/App.tsx의 ThemeSync가 해요(기기 설정이면 prefers-color-scheme을 따라가요).
 * React 없는 작은 모듈이라 셸(첫 화면 코드)에 들어가도 가벼워요.
 */
import type { Preferences } from "@/domain/types";

export type ThemeChoice = Preferences["theme"];

export interface ThemeOption {
  value: ThemeChoice;
  /** 메뉴·선택지에 보이는 이름 */
  label: string;
  /** 버튼 이름에 들어가는 짧은 이름 */
  short: string;
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: "light", label: "라이트", short: "라이트" },
  { value: "dark", label: "다크", short: "다크" },
  { value: "system", label: "기기 설정 따르기", short: "기기 설정" },
];

export function themeOption(theme: ThemeChoice): ThemeOption {
  return (
    THEME_OPTIONS.find((option) => option.value === theme) ??
    (THEME_OPTIONS[2] as ThemeOption)
  );
}

/** 상단 바 테마 버튼의 접근 이름: 지금 상태 + 누르면 바꿀 수 있다는 것 */
export function themeButtonLabel(theme: ThemeChoice): string {
  return `화면 테마: ${themeOption(theme).short} (바꾸기)`;
}

/** 지금 실제로 보이는 테마 (기기 설정이면 기기의 라이트/다크) */
export function resolvedTheme(
  theme: ThemeChoice,
  systemDark: boolean,
): "light" | "dark" {
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

/** 바꾼 뒤 알려 줄 한 줄 */
export function themeChangedMessage(
  theme: ThemeChoice,
  systemDark: boolean,
): string {
  if (theme === "system")
    return `화면 테마를 기기 설정에 맞춰요. 지금은 ${systemDark ? "다크" : "라이트"}예요.`;
  return `화면 테마를 ${themeOption(theme).label}로 바꿨어요.`;
}
