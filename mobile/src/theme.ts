/**
 * 앱 껍데기(로딩·오류 화면, 안내 시트, 상태바 둘레)의 색이에요. 값은 웹에서 가져왔어요.
 * - background: 웹 index.html의 theme-color(#cfe6f5)와 다크일 때 theme-color(#14262f, src/features/profile/themeSession.ts)
 * - 나머지: src/ui/tokens.css의 --solid-card, --ink, --muted, --pink, --pink-btn-text, --danger
 * - border는 웹 --hairline-strong이 바탕 위에서 1.3:1이라 버튼 테두리로는 흐려서, 3:1이 넘는 진한 값을 따로 골랐어요
 * 웹 토큰을 바꾸면 여기도 같이 맞춰요.
 */
import { useColorScheme } from 'react-native';

export type Palette = {
  /** 안전 영역(상태바·내비게이션 바 둘레)과 화면 바탕 */
  background: string;
  /** 시트·대화상자 면 */
  surface: string;
  text: string;
  muted: string;
  /** 주요 버튼 (웹의 분홍 주요 행동) */
  accent: string;
  onAccent: string;
  /** 보조 버튼 테두리 — background·surface 위에서 3:1 이상 (라이트 3.5·4.1, 다크 4.9·4.4) */
  border: string;
  danger: string;
  /** 시트 뒤를 덮는 막 */
  scrim: string;
  /** 상태바 글자색 */
  statusBar: 'dark' | 'light';
};

export const lightPalette: Palette = {
  background: '#cfe6f5',
  surface: '#eef4f9',
  text: '#182838',
  muted: '#485963',
  accent: '#f5bcea',
  onAccent: '#2a2630',
  border: '#66788a',
  danger: '#a3201a',
  scrim: 'rgba(16, 28, 38, 0.45)',
  statusBar: 'dark',
};

export const darkPalette: Palette = {
  background: '#14262f',
  surface: '#1c2e3a',
  text: '#f1f6fa',
  muted: '#b3c3cd',
  accent: '#f5bcea',
  onAccent: '#2a2630',
  border: '#7f94a1',
  danger: '#ffb4ab',
  scrim: 'rgba(0, 0, 0, 0.55)',
  statusBar: 'light',
};

/** 기기의 라이트/다크 설정을 따라요 (app.json userInterfaceStyle: automatic) */
export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? darkPalette : lightPalette;
}

/** 버튼 최소 높이 — 44pt 이상 */
export const TOUCH_MIN = 48;
