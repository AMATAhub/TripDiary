import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TEXT_SIZE, TEXT_SCALE, TEXT_SIZES, TEXT_SIZE_KEY, applyTextSize, readTextSize } from '@/app/textSize';
import { preferencesSchema } from '@/domain/types';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), data };
}

describe('글자 크기', () => {
  it('적어 둔 값이 없거나 모르는 값이면 보통', () => {
    expect(readTextSize(memoryStorage())).toBe(DEFAULT_TEXT_SIZE);
    expect(readTextSize(memoryStorage({ [TEXT_SIZE_KEY]: 'huge' }))).toBe('normal');
    expect(readTextSize(memoryStorage({ [TEXT_SIZE_KEY]: 'large' }))).toBe('large');
    expect(readTextSize(null)).toBe('normal');
  });

  it('고르면 <html data-text-size>와 이 기기 저장소에 적고, 보통이면 속성을 지워요', () => {
    const storage = memoryStorage();
    applyTextSize('xlarge', document, storage);
    expect(document.documentElement.dataset.textSize).toBe('xlarge');
    expect(storage.data.get(TEXT_SIZE_KEY)).toBe('xlarge');
    applyTextSize('normal', document, storage);
    expect(document.documentElement.dataset.textSize).toBeUndefined();
    expect(storage.data.get(TEXT_SIZE_KEY)).toBe('normal');
  });

  it('설정 값은 추가만: 없거나 틀린 값이면 버리고 나머지 설정은 살려요', () => {
    expect(preferencesSchema.parse({}).textSize).toBeUndefined();
    expect(preferencesSchema.parse({ textSize: 'large' }).textSize).toBe('large');
    const broken = preferencesSchema.parse({ textSize: 'giant', sampleDismissed: true });
    expect(broken.textSize).toBeUndefined();
    expect(broken.sampleDismissed).toBe(true);
  });

  it('tokens.css의 배율이 TEXT_SCALE과 같아요', () => {
    const css = readFileSync('src/ui/tokens.css', 'utf8');
    for (const size of TEXT_SIZES) {
      if (size === 'normal') continue;
      expect(css).toMatch(new RegExp(`data-text-size='${size}'\\]\\s*\\{\\s*--text-scale:\\s*${TEXT_SCALE[size]};`));
    }
  });
});
