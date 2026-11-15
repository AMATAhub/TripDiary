import { Moon, Sun } from 'lucide-react';
import { useStore } from '@/data/hooks';
import { IconButton } from '@/ui';
import { isSignedIn, persistThemeChoice, resolvedTheme, themeButtonLabel, toggledTheme, useSystemDark, useThemeChoice } from './theme';

/**
 * 상단 바의 화면 테마 버튼: 한 번 누르면 라이트 ↔ 다크로 바로 바뀌어요(메뉴 없음).
 * 접근 이름은 누르면 일어날 일("다크 모드로 바꾸기"), 아이콘은 지금 보이는 모드예요. 기기 설정 따르기 중이면 기기가 보여 주는 것의 반대로 가요.
 * 손님은 이번 방문에만 적용돼요(저장하지 않음). 세 가지 중에서 고르려면 설정 › 화면·데이터 › 화면 테마.
 */
export function ThemeMenu() {
  const theme = useThemeChoice();
  const systemDark = useSystemDark();
  const store = useStore();
  const shown = resolvedTheme(theme, systemDark);
  return <IconButton icon={shown === 'dark' ? Moon : Sun} label={themeButtonLabel(shown)} onClick={() => persistThemeChoice(isSignedIn(), toggledTheme(theme, systemDark), store)} />;
}
