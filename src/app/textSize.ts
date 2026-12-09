/**
 * 글자 크기(설정 > 화면·데이터). 화면의 모든 글자 크기에 곱하는 배율(--text-scale)을 <html data-text-size>로 바꿔요.
 * 레이아웃(여백·버튼 높이)은 그대로 두고 글자만 커지거나 작아져요. 이 기기의 선택이에요(preferences.textSize).
 */
export const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const DEFAULT_TEXT_SIZE: TextSize = 'normal';

/** tokens.css의 :root[data-text-size] 값과 같아요 */
export const TEXT_SCALE: Record<TextSize, number> = { small: 0.92, normal: 1, large: 1.12, xlarge: 1.25 };

export const TEXT_SIZE_OPTIONS: readonly { value: TextSize; label: string }[] = [
  { value: 'small', label: '작게' },
  { value: 'normal', label: '보통' },
  { value: 'large', label: '크게' },
  { value: 'xlarge', label: '아주 크게' },
];

/** 앱 코드보다 먼저(boot.ts) 읽으려고 설정과 같은 값을 따로 적어 두는 키 */
export const TEXT_SIZE_KEY = 'ttotteona:text-size';

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === 'string' && (TEXT_SIZES as readonly string[]).includes(value);
}

/** 이 기기에 적어 둔 글자 크기. 없거나 모르는 값이면 보통. */
export function readTextSize(storage: Pick<Storage, 'getItem'> | null = safeLocalStorage()): TextSize {
  try {
    const value = storage?.getItem(TEXT_SIZE_KEY);
    return isTextSize(value) ? value : DEFAULT_TEXT_SIZE;
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

/** <html data-text-size>를 맞추고(보통이면 속성을 지워요) 이 기기에 적어 둬요. */
export function applyTextSize(size: TextSize, doc: Document = document, storage: Pick<Storage, 'setItem'> | null = safeLocalStorage()): void {
  if (size === DEFAULT_TEXT_SIZE) delete doc.documentElement.dataset.textSize;
  else doc.documentElement.dataset.textSize = size;
  try {
    storage?.setItem(TEXT_SIZE_KEY, size);
  } catch {
    /* 못 적으면 다음 방문 첫 화면은 설정에서 읽은 값으로 바뀌어요 */
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
