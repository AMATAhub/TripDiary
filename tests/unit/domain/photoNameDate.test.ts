import { describe, expect, it } from 'vitest';
import { fileNumber, namesComeBefore, risingShare, timeFromFileName } from '@/domain/photoNameDate';

describe('파일 이름의 시각', () => {
  it.each([
    ['IMG_20190501_101112.jpg', '2019-05-01T10:11:12'],
    ['20190501_101112.jpg', '2019-05-01T10:11:12'],
    ['MVIMG_20190501_101112.jpg', '2019-05-01T10:11:12'],
    ['Screenshot_20190501-101112_Maps.png', '2019-05-01T10:11:12'],
    ['2019-05-01 10.11.12.jpg', '2019-05-01T10:11:12'],
    ['IMG_20190501_101112345.jpg', '2019-05-01T10:11:12'],
  ])('%s', (name, wall) => expect(timeFromFileName(name)).toEqual({ wall }));
  it('Pixel 이름은 UTC예요', () => expect(timeFromFileName('PXL_20210501_011112345.jpg')).toEqual({ wall: '2021-05-01T01:11:12', utc: true }));
  it.each(['KakaoTalk_20190501_101112345.jpg', 'IMG-20190501-WA0003.jpg', 'IMG_1234.JPG', 'IMG_20191301_101112.jpg', 'IMG_20190501_251112.jpg', '사진 3.jpg'])('%s 는 쓰지 않아요', (name) => expect(timeFromFileName(name)).toBeUndefined());
});

describe('파일 번호', () => {
  it('끝 번호와 방향', () => {
    expect(fileNumber('IMG_1234.JPG')).toEqual({ prefix: 'IMG_', number: 1234 });
    expect(risingShare(['IMG_4.JPG', 'IMG_3.JPG', 'IMG_2.JPG', 'IMG_1.JPG'])).toBe(0);
    expect(risingShare(['a.jpg', 'b.jpg'])).toBeUndefined();
  });
  it('나중에 올렸지만 먼저 찍은 번호', () => {
    expect(namesComeBefore(['IMG_1.JPG', 'IMG_2.JPG'], ['IMG_10.JPG'])).toBe(true);
    expect(namesComeBefore(['IMG_1.JPG', 'IMG_20.JPG'], ['IMG_10.JPG'])).toBe(false);
    expect(namesComeBefore(['A_1.JPG'], ['B_10.JPG'])).toBe(false);
    expect(namesComeBefore([], ['B_10.JPG'])).toBe(false);
  });
});
