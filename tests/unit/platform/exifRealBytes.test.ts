// @vitest-environment node
/**
 * 실제 JPEG 바이트(가짜 exifr 없이)로 위치·시각·기기 이름을 읽는지 확인해요.
 * 휴대폰 카메라처럼 GPS를 도·분·초 유리수 + N/E 기호로 넣은 64×48 JPEG예요(Pillow로 만듦).
 * "위치가 있는 사진인데 위치 없음으로 나와요" 같은 문의가 오면, 앱이 아니라 사진 고르는 창이 위치를 뺐는지부터 보도록 남겨 둬요.
 */
import { describe, expect, it } from 'vitest';
import { readPhotoFacts } from '@/platform/exif';

const PHONE_JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QEyRXhpZgAATU0AKgAAAAgABAEPAAIAAAAGAAAAPgEQAAIAAAAKAAAARIdpAAQAAAABAAAAToglAAQAAAABAAAAiAAAAABBcHBsZQBpUGhvbmUgMTUAAAKQAwACAAAAFAAAAGyQEQACAAAABwAAAIAAAAAAMjAyNjoxMToyOCAxNToxMjowMAArMDk6MDAAAAAGAAEAAgAAAAJOAAAAAAIABQAAAAMAAADWAAMAAgAAAAJFAAAAAAQABQAAAAMAAADuAAcABQAAAAMAAAEGAB0AAgAAAAsAAAEeAAAAAAAAACUAAAABAAAAIQAAAAEAAAOHAAAAGQAAAH4AAAABAAAAOgAAAAEAAABRAAAAAgAAAAYAAAABAAAADAAAAAEAAAAAAAAAATIwMjY6MTE6MjgAAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIADAAQAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/ANmiiivYPLCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//Z';

function bytes(base64: string): ArrayBuffer {
  return new Uint8Array(Buffer.from(base64, 'base64')).buffer;
}

describe('readPhotoFacts — 실제 JPEG 바이트', () => {
  it('휴대폰 방식(도·분·초 + N/E)의 GPS, 촬영 시각, 시간대, 기기 이름을 읽어요', async () => {
    expect(await readPhotoFacts(bytes(PHONE_JPEG))).toEqual({
      takenAt: '2026-11-28T15:12:00',
      offset: '+09:00',
      lat: 37.560033,
      lng: 126.977917,
      gpsUtc: '2026-11-28T06:12:00Z',
      device: 'Apple iPhone 15',
    });
  });
});
