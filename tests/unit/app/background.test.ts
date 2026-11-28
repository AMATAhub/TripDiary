import { describe, expect, it } from 'vitest';
import { BG_STORAGE_KEY, bgUrl, bgWidthForViewport, chooseLoadVariant, nextVariant, readStoredVariant, writeStoredVariant } from '@/app/background';

const memory = (initial?: string) => {
  const data = new Map<string, string>(initial ? [[BG_STORAGE_KEY, initial]] : []);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};
const broken = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  },
};

describe('background', () => {
  it('nextVariant는 번갈아요', () => {
    expect(nextVariant('sunset')).toBe('blue');
    expect(nextVariant('blue')).toBe('sunset');
  });

  it('저장된 값이 없거나 이상하면 sunset으로 시작해요', () => {
    expect(chooseLoadVariant(memory())).toBe('sunset');
    expect(chooseLoadVariant(memory('purple'))).toBe('sunset');
    expect(chooseLoadVariant(null)).toBe('sunset');
  });

  it('지난번과 다른 쪽을 골라요', () => {
    expect(chooseLoadVariant(memory('sunset'))).toBe('blue');
    expect(chooseLoadVariant(memory('blue'))).toBe('sunset');
  });

  it('저장소 읽기·쓰기가 던져도 조용히 실패해요', () => {
    expect(readStoredVariant(broken)).toBeNull();
    expect(chooseLoadVariant(broken)).toBe('sunset');
    expect(writeStoredVariant('blue', broken)).toBe(false);
    expect(writeStoredVariant('blue', null)).toBe(false);
  });

  it('쓴 값을 다시 읽어요', () => {
    const storage = memory();
    expect(writeStoredVariant('blue', storage)).toBe(true);
    expect(storage.data.get(BG_STORAGE_KEY)).toBe('blue');
    expect(readStoredVariant(storage)).toBe('blue');
  });

  it('파일 이름과 크기 구간', () => {
    expect(bgUrl('sunset', 1280)).toBe('/bg/sea-1280.webp');
    expect(bgUrl('blue', 768)).toBe('/bg/sea-blue-768.webp');
    expect([767, 768, 1399, 1400].map(bgWidthForViewport)).toEqual([768, 1280, 1280, 1920]);
  });
});
