import { Cloud, HardDrive, Monitor, Palette, Type } from 'lucide-react';
import { usePreferences } from '@/data/hooks';
import { DEFAULT_TEXT_SIZE, TEXT_SIZE_OPTIONS } from '@/app/textSize';
import { isSignedIn, themeOption, useThemeChoice } from '@/features/profile/theme';
import { Nothing, UI_PARTS, resolveSkin, skinned, usePartsChoice } from '@/parts';
import { StatusPill } from '@/ui';
import styles from './settings.module.css';

/** (새 디자인) 설정 맨 위: 지금 상태를 알약으로 한눈에 (저장 위치 · 테마 · 글자 크기 · 디자인) */
function SettingsHeadTripi() {
  const theme = useThemeChoice();
  const textSize = usePreferences().textSize ?? DEFAULT_TEXT_SIZE;
  const choice = usePartsChoice();
  const classic = UI_PARTS.filter((part) => resolveSkin(part.id, choice) === 'classic').length;
  const signedIn = isSignedIn();
  return (
    <ul className={styles.headPills} aria-label="지금 설정">
      <li>
        <StatusPill tone={signedIn ? 'lime' : 'chip'} icon={signedIn ? Cloud : HardDrive}>
          {signedIn ? '계정에 동기화' : '이 기기에 저장'}
        </StatusPill>
      </li>
      <li>
        <StatusPill icon={Monitor}>{`테마 ${themeOption(theme).short}`}</StatusPill>
      </li>
      <li>
        <StatusPill icon={Type}>{`글자 ${TEXT_SIZE_OPTIONS.find((option) => option.value === textSize)?.label ?? '보통'}`}</StatusPill>
      </li>
      <li>
        <StatusPill icon={Palette} tone={classic > 0 ? 'warn' : 'chip'}>
          {classic > 0 ? `옛 디자인 ${classic}곳` : '모두 새 디자인'}
        </StatusPill>
      </li>
    </ul>
  );
}

/** 설정 위쪽: 옛 디자인은 없음 (조각 id settings.head) */
export const SettingsHead = skinned('settings.head', { classic: Nothing, tripi: SettingsHeadTripi });
