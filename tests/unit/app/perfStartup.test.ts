import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLoadVariant } from '@/app/background';
import { DISPLAY_FONT_KEY, applyDisplayFont, attachFontStylesheets, fontStylesheets, fontsLikelyCached, readDisplayFont, scheduleFontStylesheets, switchDisplayFont } from '@/app/fonts';
import { preferencesSchema } from '@/domain/types';
import { whenPageSettled } from '@/app/idle';
import { routeLoaderFor } from '@/app/routes';
import { mayHaveLegacyData } from '@/data/createStore';

const fontLinks = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.getAttribute('href'));

afterEach(() => {
  document.head.querySelectorAll('link').forEach((link) => link.remove());
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('배경 사진 (P29)', () => {
  it('이번 로드의 변형은 한 번 정하면 바뀌지 않아요. <link rel=preload>를 만들지 않아요 (사진은 첫 화면 사진 뒤 CSS가 받아요)', () => {
    const first = getLoadVariant();
    expect(getLoadVariant()).toBe(first);
    expect(document.querySelectorAll('link[rel="preload"]')).toHaveLength(0);
  });
});

describe('서체 CSS 붙이기', () => {
  it('두 서체 CSS를 한 번씩만 붙여요', () => {
    attachFontStylesheets();
    attachFontStylesheets();
    expect(fontLinks()).toEqual(fontStylesheets('gamja'));
  });

  it('캐시에서 받은 CSS(전송 0바이트)면 재방문으로 봐요. 기록이 없거나 네트워크에서 받았으면 아니에요', () => {
    const cached = () => [{ transferSize: 0, decodedBodySize: 100 }];
    const network = () => [{ transferSize: 14000, decodedBodySize: 55000 }];
    expect(fontsLikelyCached(cached)).toBe(true);
    expect(fontsLikelyCached(() => [{ transferSize: 300, decodedBodySize: 100, deliveryType: 'cache' }])).toBe(true);
    expect(fontsLikelyCached(network)).toBe(false);
    expect(fontsLikelyCached(() => [])).toBe(false);
  });

  it('첫 화면에 우선순위 사진이 없으면 바로 붙여요 (글자 화면의 자리 밀림 방지)', () => {
    scheduleFontStylesheets();
    expect(fontLinks()).toEqual(fontStylesheets('gamja'));
  });

  it('덜 받은 우선순위 사진이 있으면 그 사진을 받은 뒤에 붙여요', () => {
    const image = document.createElement('img');
    image.setAttribute('fetchpriority', 'high');
    Object.defineProperty(image, 'complete', { value: false });
    document.body.append(image);
    vi.useFakeTimers();
    scheduleFontStylesheets();
    expect(fontLinks()).toEqual([]);
    image.dispatchEvent(new Event('load'));
    // 사진이 화면에 칠해진 다음(다음 프레임)에 붙여요
    vi.advanceTimersByTime(100);
    expect(fontLinks()).toEqual(fontStylesheets('gamja'));
  });

  it('사진이 끝내 안 와도 load 뒤 2.5초에는 붙여요', () => {
    vi.useFakeTimers();
    const image = document.createElement('img');
    image.setAttribute('fetchpriority', 'high');
    Object.defineProperty(image, 'complete', { value: false });
    document.body.append(image);
    scheduleFontStylesheets(); // jsdom의 readyState는 complete
    vi.advanceTimersByTime(2400);
    expect(fontLinks()).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(fontLinks()).toEqual(fontStylesheets('gamja'));
  });
});

describe('whenPageSettled', () => {
  it('load가 끝난 뒤 한가할 때 한 번 불러요. 취소하면 부르지 않아요', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    whenPageSettled(run);
    const cancelled = vi.fn();
    whenPageSettled(cancelled)();
    vi.advanceTimersByTime(2500);
    expect(run).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });
});

describe('첫 화면 코드 미리 받기', () => {
  it('주소마다 같은 화면 코드를 골라요', () => {
    expect(routeLoaderFor('/')).toBe(routeLoaderFor(''));
    expect(routeLoaderFor('/trips/new')).toBe(routeLoaderFor('/trips/abc/edit'));
    expect(routeLoaderFor('/plan')).not.toBe(routeLoaderFor('/diary'));
    expect(routeLoaderFor('/stats/')).toBe(routeLoaderFor('/stats'));
    expect(routeLoaderFor('/shared/tok123')).not.toBeNull();
    expect(routeLoaderFor('/nope')).toBeNull();
    expect(routeLoaderFor('/trips/a/b')).toBeNull();
  });
});

describe('원본 기록 옮기기 코드는 필요할 때만', () => {
  const storage = (keys: string[]) => ({ length: keys.length, key: (index: number) => keys[index] ?? null });
  it('원본 저장 범위 키가 있을 때만 true', () => {
    expect(mayHaveLegacyData(storage([]))).toBe(false);
    expect(mayHaveLegacyData(storage(['ttotteona:bg', 'ttotteona:permission-history:v1']))).toBe(false);
    expect(mayHaveLegacyData(storage(['other', 'ttotteona:v1:guest']))).toBe(true);
    expect(mayHaveLegacyData(null)).toBe(false);
  });
  it('저장소를 읽다 던지면 옮기기 쪽이 판단하게 true', () => {
    expect(
      mayHaveLegacyData({
        get length(): number {
          throw new Error('denied');
        },
        key: () => null,
      }),
    ).toBe(true);
  });
});

describe('디스플레이 서체 선택', () => {
  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.displayFont;
  });

  it('고른 서체의 CSS 하나만 본문 서체와 같이 받아요', () => {
    expect(fontStylesheets('gamja')).toEqual(['/fonts/pretendard.css', '/fonts/gamja-flower.css']);
    expect(fontStylesheets('jua')).toEqual(['/fonts/pretendard.css', '/fonts/jua.css']);
    expect(fontStylesheets('body')).toEqual(['/fonts/pretendard.css']);
  });

  it('이 기기에 적어 둔 값을 읽어요: 없거나 모르는 값이면 기본(gamja)', () => {
    expect(readDisplayFont()).toBe('gamja');
    window.localStorage.setItem(DISPLAY_FONT_KEY, 'jua');
    expect(readDisplayFont()).toBe('jua');
    window.localStorage.setItem(DISPLAY_FONT_KEY, 'comic-sans');
    expect(readDisplayFont()).toBe('gamja');
    expect(readDisplayFont({ getItem: () => { throw new Error('blocked'); } })).toBe('gamja');
  });

  it('서체를 바꾸면 <html data-display-font>·기기 저장값이 바뀌고, 안 쓰는 디스플레이 서체 CSS는 떼요', () => {
    attachFontStylesheets(document, 'gamja');
    switchDisplayFont('jua');
    expect(document.documentElement.dataset.displayFont).toBe('jua');
    expect(window.localStorage.getItem(DISPLAY_FONT_KEY)).toBe('jua');
    expect(fontLinks()).toEqual(fontStylesheets('jua'));
    switchDisplayFont('body');
    expect(fontLinks()).toEqual(['/fonts/pretendard.css']);
    applyDisplayFont('gamja');
    expect(document.documentElement.dataset.displayFont).toBe('gamja');
  });

  it('preferences.displayFont: 없으면 undefined, 알려진 값만 받고 모르는 값은 버려요(나머지 설정은 살려요)', () => {
    expect(preferencesSchema.parse({}).displayFont).toBeUndefined();
    expect(preferencesSchema.parse({ displayFont: 'jua' }).displayFont).toBe('jua');
    const bad = preferencesSchema.parse({ name: '민지', displayFont: 'wingdings' });
    expect(bad.displayFont).toBeUndefined();
    expect(bad.name).toBe('민지');
    expect(preferencesSchema.parse({ displayFont: 42 }).displayFont).toBeUndefined();
  });
});
