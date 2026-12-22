import { useEffect } from 'react';
import { DEFAULT_DISPLAY_FONT, attachAllDisplayFonts, type DisplayFont } from '@/app/fonts';
import { usePreferences, useStore } from '@/data/hooks';
import styles from './settings.module.css';

interface FontOption {
  value: DisplayFont;
  label: string;
  note: string;
  /** 미리보기에 쓰는 font-family */
  family: string;
}

const OPTIONS: readonly FontOption[] = [
  { value: 'gamja', label: '감자꽃 (기본)', note: '손글씨 느낌', family: "'Gamja Flower', 'Pretendard Variable', 'Malgun Gothic', 'Pretendard Fallback', sans-serif" },
  { value: 'jua', label: '주아', note: '둥글고 굵어서 또렷해요', family: "'Jua', 'Pretendard Variable', 'Malgun Gothic', 'Pretendard Fallback', sans-serif" },
  { value: 'body', label: '본문과 같게', note: '가장 읽기 쉬운 고딕(Pretendard)', family: 'var(--font-body)' },
];

const SAMPLE = '파리, 프랑스';

/** 설정 목록 줄에 쓰는 짧은 서체 이름 */
export const FONT_NAMES: Record<DisplayFont, string> = { gamja: '감자꽃', jua: '주아', body: '본문과 같게' };

/** 디스플레이 서체(도시·나라·여행 이름·사용자 이름) 고르기. 이 기기에만 저장돼요(preferences.displayFont). */
export function DisplayFontPicker() {
  const store = useStore();
  const current = usePreferences().displayFont ?? DEFAULT_DISPLAY_FONT;
  // 미리보기를 각 서체로 그리려면 서체 CSS가 모두 필요해요. 이 화면에 있는 동안만 붙여요.
  useEffect(() => attachAllDisplayFonts(), []);
  return (
    <div className={styles.fontPicker} role="radiogroup" aria-label="이름 서체">
      {OPTIONS.map((option) => (
        <label key={option.value} className={styles.fontOption}>
          <input
            type="radio"
            name="display-font"
            className="sr-only"
            value={option.value}
            checked={current === option.value}
            onChange={() => store.updatePreferences((p) => ({ ...p, displayFont: option.value }))}
          />
          <span className={styles.fontCard}>
            <span className={styles.fontSample} style={{ fontFamily: option.family }} aria-hidden="true">
              {SAMPLE}
            </span>
            <span className={styles.fontName}>{option.label}</span>
            <span className={styles.desc}>{option.note}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
