/**
 * 앱 안 사진 고르기 (src/platform/native/photos.ts + src/platform/photos.ts의 photoPlatform).
 * 가짜 window.TripDiaryApp·ReactNativeWebView로 iOS 앱을 흉내 내고, 앱 응답(photos.result_v1·photos.chunk_v1)을 돌려줘요.
 * - 기능이 있으면: 앱 선택기 → 자리표 File → 분석 때 원본 바이트를 조각으로 받아 EXIF(GPS)를 그대로 읽어요.
 * - 기능이 없으면(브라우저·안드로이드·옛 앱): 지금처럼 <input type=file>.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type NativeAppInfo, receiveBridgeMessage, resetBridgeForTests } from '@/platform/native/bridge';
import {
  CHUNK_BYTES,
  PHOTOS_CHUNK,
  PHOTOS_PICK,
  PHOTOS_READ,
  PHOTOS_RELEASE,
  PHOTOS_RESULT,
  nativePhotosAvailable,
  parseChunk,
  parsePickedPhotos,
  pickNativePhotos,
  readNativePhoto,
  withNativeLocation,
} from '@/platform/native/photos';
import { renderPhoto } from '@/platform/imageResize';
import { NATIVE_PICK_FAILED, PHOTO_ACCESS_NATIVE, PHOTO_ACCESS_WEB, nativePickOf, photoAccessMessage, photoPlatform, pickFailureMessage, systemPhotoAskNote } from '@/platform/photos';

vi.mock('@/platform/imageResize', () => ({
  renderThumb: vi.fn(async () => ({ thumb: new Blob(['thumb'], { type: 'image/jpeg' }), width: 64, height: 48 })),
  renderPhoto: vi.fn(async (blob: Blob) => ({ full: blob, thumb: new Blob(['thumb']), width: 64, height: 48 })),
}));


/** exifRealBytes.test.ts와 같은 64×48 JPEG (GPS 37.560033, 126.977917 · 2026-11-28 15:12 +09:00 · Apple iPhone 15) */
const PHONE_JPEG =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4QEyRXhpZgAATU0AKgAAAAgABAEPAAIAAAAGAAAAPgEQAAIAAAAKAAAARIdpAAQAAAABAAAAToglAAQAAAABAAAAiAAAAABBcHBsZQBpUGhvbmUgMTUAAAKQAwACAAAAFAAAAGyQEQACAAAABwAAAIAAAAAAMjAyNjoxMToyOCAxNToxMjowMAArMDk6MDAAAAAGAAEAAgAAAAJOAAAAAAIABQAAAAMAAADWAAMAAgAAAAJFAAAAAAQABQAAAAMAAADuAAcABQAAAAMAAAEGAB0AAgAAAAsAAAEeAAAAAAAAACUAAAABAAAAIQAAAAEAAAOHAAAAGQAAAH4AAAABAAAAOgAAAAEAAABRAAAAAgAAAAYAAAABAAAADAAAAAEAAAAAAAAAATIwMjY6MTE6MjgAAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIADAAQAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/ANmiiivYPLCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//Z';

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;

const REF_A = `p${'a'.repeat(32)}`;
const REF_B = `p${'b'.repeat(32)}`;

const iosWithPhotos: NativeAppInfo = {
  bridge: 1,
  platform: 'ios',
  capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1', PHOTOS_PICK, PHOTOS_READ, PHOTOS_RELEASE],
  authRedirect: 'tripdiary://auth',
};
/** release_v1 이전의 사진 연결 앱 (내부 빌드) */
const iosNoRelease: NativeAppInfo = { ...iosWithPhotos, capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1', PHOTOS_PICK, PHOTOS_READ] };
/** 사진 연결이 없는 옛 iOS 앱 */
const oldIos: NativeAppInfo = { ...iosWithPhotos, capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1'] };
const android: NativeAppInfo = { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };

let posted: Record<string, unknown>[] = [];
/** ref → 앱이 가진 파일 바이트 */
let appFiles = new Map<string, Uint8Array>();
/** 앱이 pick에 어떻게 답할지 */
let pickAnswer: Record<string, unknown> = { ok: false, reason: 'cancel' };
/** 앱이 read에 답하기 전에 바꿀 수 있어요(오류 흉내) */
let chunkHook: ((answer: Record<string, unknown>) => Record<string, unknown>) | null = null;

function jpegBytes(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(PHONE_JPEG, 'base64'));
}

/** 앱처럼: 메시지를 받으면 다음 차례에 응답을 TripDiaryBridge.receive로 넣어요 */
function fakeApp(text: string) {
  const message = JSON.parse(text) as Record<string, unknown>;
  posted.push(message);
  const id = message.id;
  setTimeout(() => {
    if (message.type === PHOTOS_PICK) {
      receiveBridgeMessage({ type: PHOTOS_RESULT, id, ...pickAnswer });
      return;
    }
    if (message.type === PHOTOS_READ) {
      const bytes = appFiles.get(message.ref as string);
      if (!bytes) {
        receiveBridgeMessage({ type: PHOTOS_CHUNK, id, ok: false, reason: 'invalid' });
        return;
      }
      const offset = message.offset as number;
      const slice = bytes.subarray(offset, offset + (message.length as number));
      let answer: Record<string, unknown> = { ok: true, offset, data: Buffer.from(slice).toString('base64'), eof: offset + slice.length >= bytes.length };
      if (chunkHook) answer = chunkHook(answer);
      receiveBridgeMessage({ type: PHOTOS_CHUNK, id, ...answer });
    }
  }, 0);
}

function installApp(info: NativeAppInfo) {
  win.TripDiaryApp = info;
  win.ReactNativeWebView = { postMessage: fakeApp };
}

beforeEach(() => {
  posted = [];
  appFiles = new Map();
  pickAnswer = { ok: false, reason: 'cancel' };
  chunkHook = null;
  resetBridgeForTests();
});

afterEach(() => {
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
  resetBridgeForTests();
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe('nativePhotosAvailable: 앱이 사진 기능을 알렸을 때만', () => {
  it('브라우저·안드로이드 앱·옛 iOS 앱은 false, 새 iOS 앱은 true', () => {
    expect(nativePhotosAvailable()).toBe(false);
    installApp(android);
    expect(nativePhotosAvailable()).toBe(false);
    installApp(oldIos);
    expect(nativePhotosAvailable()).toBe(false);
    installApp({ ...iosWithPhotos, capabilities: [PHOTOS_PICK] });
    expect(nativePhotosAvailable()).toBe(false);
    installApp(iosWithPhotos);
    expect(nativePhotosAvailable()).toBe(true);
  });
});

describe('photoPlatform.pick: 기능이 없으면 지금처럼 파일 고르기', () => {
  it.each([
    ['브라우저', null],
    ['안드로이드 앱', android],
    ['사진 연결이 없는 옛 iOS 앱', oldIos],
  ])('%s: <input type=file>을 열고 앱에 메시지를 보내지 않아요', async (_name, info) => {
    if (info) installApp(info);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const picked = photoPlatform.pick();
    const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(click).toHaveBeenCalledTimes(1);
    input.dispatchEvent(new Event('cancel'));
    await expect(picked).resolves.toEqual([]);
    expect(posted).toEqual([]);
    expect(photoPlatform.kind).toBe('web');
    click.mockRestore();
  });
});

describe('photoPlatform: iOS 앱 사진 선택기', () => {
  it('고르기 → 자리표 File, 분석 때 원본 바이트를 받아 GPS·시각을 그대로 읽어요', async () => {
    installApp(iosWithPhotos);
    expect(photoPlatform.kind).toBe('native');
    const bytes = jpegBytes();
    appFiles.set(REF_A, bytes);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'IMG_0001.jpg', mime: 'image/jpeg', size: bytes.length }] };
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');

    const files = await photoPlatform.pick();
    expect(click).not.toHaveBeenCalled();
    expect(posted[0]).toMatchObject({ type: PHOTOS_PICK, max: 30 });
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe('IMG_0001.jpg');
    expect(nativePickOf(files[0] as File)?.ref).toBe(REF_A);

    const result = await photoPlatform.analyse(files[0] as File);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.photo.facts).toEqual({
      takenAt: '2026-11-28T15:12:00',
      offset: '+09:00',
      lat: 37.560033,
      lng: 126.977917,
      gpsUtc: '2026-11-28T06:12:00Z',
      device: 'Apple iPhone 15',
    });
    expect(result.photo.size).toBe(bytes.length);
    expect(result.photo.format).toBe('jpeg');
    // 원본 바이트를 들고 있지 않고 자리표를 남겨요
    expect(result.photo.file).toBe(files[0]);
    expect(posted.filter((message) => message.type === PHOTOS_READ)).toEqual([
      expect.objectContaining({ ref: REF_A, offset: 0, length: CHUNK_BYTES }),
    ]);
    click.mockRestore();
  });

  it('지문(SHA-256)은 같은 바이트를 웹에서 고른 것과 같아요(중복 확인이 앱 안팎에서 같게)', async () => {
    const bytes = jpegBytes();
    const fromWeb = await photoPlatform.analyse(new File([bytes], 'IMG_0001.jpg', { type: 'image/jpeg' }));
    installApp(iosWithPhotos);
    appFiles.set(REF_A, bytes);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'IMG_0001.jpg', mime: 'image/jpeg', size: bytes.length }] };
    const [file] = await photoPlatform.pick();
    const fromApp = await photoPlatform.analyse(file as File);
    expect(fromWeb.ok && fromApp.ok).toBe(true);
    if (fromWeb.ok && fromApp.ok) expect(fromApp.photo.hash).toBe(fromWeb.photo.hash);
  });

  it('큰 파일은 여러 조각으로 이어 받아요', async () => {
    installApp(iosWithPhotos);
    const jpeg = jpegBytes();
    // JPEG 뒤에 군더더기를 붙여 1.2MB로 (형식·EXIF는 앞부분만 봐요)
    const bytes = new Uint8Array(CHUNK_BYTES * 2 + 1234);
    bytes.set(jpeg);
    appFiles.set(REF_A, bytes);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'big.jpg', mime: 'image/jpeg', size: bytes.length }] };
    const [file] = await photoPlatform.pick();
    const read = await readNativePhoto(nativePickOf(file as File)!);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.size).toBe(bytes.length);
    expect(new Uint8Array(await read.file.arrayBuffer())).toEqual(bytes);
    expect(posted.filter((message) => message.type === PHOTOS_READ).map((message) => message.offset)).toEqual([0, CHUNK_BYTES, CHUNK_BYTES * 2]);
  });

  it('파일에 위치가 없으면 앱이 알려 준 위치(PHAsset)로 채우고, 있으면 파일 값을 써요', async () => {
    installApp(iosWithPhotos);
    // 위치 없는 JPEG: 같은 사진에서 GPS를 뺀 것 대신, EXIF가 없는 최소 JPEG 머리만
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, ...new Array(80).fill(1), 0xff, 0xd9]);
    appFiles.set(REF_A, plain);
    appFiles.set(REF_B, jpegBytes());
    pickAnswer = {
      ok: true,
      photos: [
        { ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: plain.length, location: { lat: 35.1, lng: 129.04 } },
        { ref: REF_B, name: 'b.jpg', mime: 'image/jpeg', size: jpegBytes().length, location: { lat: 1, lng: 2 } },
      ],
    };
    const [a, b] = await photoPlatform.pick();
    const first = await photoPlatform.analyse(a as File);
    const second = await photoPlatform.analyse(b as File);
    expect(first.ok && first.photo.facts).toEqual({ lat: 35.1, lng: 129.04 });
    expect(second.ok && second.photo.facts.lat).toBe(37.560033);
  });

  it('저장 사본은 앱에서 다시 받아 만든 진짜 파일로 그려요', async () => {
    installApp(iosWithPhotos);
    const bytes = jpegBytes();
    appFiles.set(REF_A, bytes);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'IMG_0001.jpg', mime: 'image/jpeg', size: bytes.length }] };
    const [file] = await photoPlatform.pick();
    await photoPlatform.render(file as File);
    const drawn = vi.mocked(renderPhoto).mock.calls.at(-1)?.[0] as File;
    expect(drawn).not.toBe(file);
    expect(drawn.size).toBe(bytes.length);
    // 웹에서 고른 파일은 그대로 그려요
    const plainFile = new File([bytes], 'x.jpg', { type: 'image/jpeg' });
    await photoPlatform.render(plainFile);
    expect(vi.mocked(renderPhoto).mock.calls.at(-1)?.[0]).toBe(plainFile);
  });

  it('취소하면 빈 배열, 앱 오류·바쁨이면 고르기 실패로 끝나요(웹 고르기를 몰래 열지 않아요)', async () => {
    installApp(iosWithPhotos);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    pickAnswer = { ok: false, reason: 'cancel' };
    await expect(photoPlatform.pick()).resolves.toEqual([]);
    pickAnswer = { ok: false, reason: 'error' };
    await expect(photoPlatform.pick()).rejects.toThrow('native-pick-error');
    pickAnswer = { ok: false, reason: 'busy' };
    await expect(photoPlatform.pick()).rejects.toThrow('native-pick-busy');
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it('바이트를 받지 못하면(앱이 다시 켜져 ref를 잊음 등) 그 사진만 "읽지 못함"이에요', async () => {
    installApp(iosWithPhotos);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'gone.jpg', mime: 'image/jpeg', size: 100 }] };
    const [file] = await photoPlatform.pick();
    const result = await photoPlatform.analyse(file as File);
    expect(result).toEqual({ ok: false, failure: expect.objectContaining({ fileName: 'gone.jpg', problem: 'unreadable' }) });
    await expect(photoPlatform.render(file as File)).rejects.toThrow('native-read-invalid');
  });

  it('20MB를 넘거나 빈 사진은 받아 오지 않고 웹과 같은 안내로 끝내요', async () => {
    installApp(iosWithPhotos);
    pickAnswer = {
      ok: true,
      photos: [
        { ref: REF_A, name: 'huge.jpg', mime: 'image/jpeg', size: 30 * 1024 * 1024 },
        { ref: REF_B, name: 'empty.jpg', mime: 'image/jpeg', size: 0 },
      ],
    };
    const [huge, empty] = await photoPlatform.pick();
    expect(await photoPlatform.analyse(huge as File)).toMatchObject({ ok: false, failure: { problem: 'too-large' } });
    expect(await photoPlatform.analyse(empty as File)).toMatchObject({ ok: false, failure: { problem: 'empty' } });
    expect(posted.some((message) => message.type === PHOTOS_READ)).toBe(false);
  });

  it('조각 자리가 어긋나거나 알린 크기와 다르면 실패로 봐요', async () => {
    installApp(iosWithPhotos);
    const bytes = jpegBytes();
    appFiles.set(REF_A, bytes);
    const photo = { ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: bytes.length };
    chunkHook = (answer) => ({ ...answer, offset: 7 });
    expect(await readNativePhoto(photo)).toEqual({ ok: false, reason: 'error' });
    chunkHook = null;
    expect(await readNativePhoto({ ...photo, size: bytes.length + 1 })).toEqual({ ok: false, reason: 'error' });
    expect(await readNativePhoto({ ...photo, size: bytes.length - 1 })).toEqual({ ok: false, reason: 'error' });
    chunkHook = (answer) => ({ ...answer, data: '', eof: false });
    expect(await readNativePhoto(photo)).toEqual({ ok: false, reason: 'error' });
  });

  it('조각 요청은 한 줄로 세워 보내요(동시에 두 장을 분석해도 busy가 나지 않아요)', async () => {
    installApp(iosWithPhotos);
    const bytes = jpegBytes();
    appFiles.set(REF_A, bytes);
    appFiles.set(REF_B, bytes);
    const results = await Promise.all([
      readNativePhoto({ ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: bytes.length }),
      readNativePhoto({ ref: REF_B, name: 'b.jpg', mime: 'image/jpeg', size: bytes.length }),
    ]);
    expect(results.map((result) => result.ok)).toEqual([true, true]);
  });
});

describe('메시지 모양 검사', () => {
  const good = { ref: REF_A, name: 'IMG_1.jpg', mime: 'image/jpeg', size: 10 };

  it('사진 목록: 맞는 모양만, 이름의 경로·제어 문자는 빼요', () => {
    expect(parsePickedPhotos({ photos: [good] })).toEqual([good]);
    expect(parsePickedPhotos({ photos: [{ ...good, name: '../a\u202e.jpg' }] })?.[0]?.name).toBe('..a.jpg');
    expect(parsePickedPhotos({ photos: [{ ...good, location: { lat: 0, lng: 0 } }] })?.[0]?.location).toBeUndefined();
    expect(parsePickedPhotos({ photos: [{ ...good, location: { lat: 37.12345678, lng: 127 } }] })?.[0]?.location).toEqual({ lat: 37.123457, lng: 127 });
    expect(parsePickedPhotos({ photos: [] })).toEqual([]);
  });

  it.each([
    ['목록 아님', { photos: 'x' }],
    ['500장 넘음', { photos: Array.from({ length: 501 }, (_, index) => ({ ...good, ref: `p${index.toString(16).padStart(32, '0')}` })) }],
    ['ref가 경로', { photos: [{ ...good, ref: 'file:///etc/passwd' }] }],
    ['같은 ref 두 번', { photos: [good, good] }],
    ['이름 없음', { photos: [{ ...good, name: '' }] }],
    ['이미지 아님', { photos: [{ ...good, mime: 'text/html' }] }],
    ['크기 음수', { photos: [{ ...good, size: -1 }] }],
    ['크기 소수', { photos: [{ ...good, size: 1.5 }] }],
    ['크기 64MB 넘음', { photos: [{ ...good, size: 64 * 1024 * 1024 + 1 }] }],
  ])('%s이면 null', (_name, message) => {
    expect(parsePickedPhotos(message as Record<string, unknown>)).toBeNull();
  });

  it('조각: base64·offset·eof 모양을 봐요', () => {
    expect(parseChunk({ offset: 0, data: 'AAEC', eof: true })).toEqual({ offset: 0, bytes: new Uint8Array([0, 1, 2]), eof: true });
    expect(parseChunk({ offset: 0, data: 'AAE', eof: true })).toBeNull();
    expect(parseChunk({ offset: 0, data: '<scr', eof: true })).toBeNull();
    expect(parseChunk({ offset: -1, data: 'AAEC', eof: true })).toBeNull();
    expect(parseChunk({ offset: 0, data: 'AAEC', eof: 'yes' })).toBeNull();
    expect(parseChunk({ offset: 0, data: 'A'.repeat(Math.ceil(CHUNK_BYTES / 3) * 4 + 4), eof: false })).toBeNull();
  });

  it('withNativeLocation: 파일 위치가 우선, 없을 때만 채우고 시각은 그대로', () => {
    expect(withNativeLocation({ takenAt: '2026-01-01T10:00:00' }, { lat: 1, lng: 2 })).toEqual({ takenAt: '2026-01-01T10:00:00', lat: 1, lng: 2 });
    expect(withNativeLocation({ lat: 5, lng: 6 }, { lat: 1, lng: 2 })).toEqual({ lat: 5, lng: 6 });
    expect(withNativeLocation({}, undefined)).toEqual({});
  });

  it('pickNativePhotos: 기능이 없으면 메시지 없이 unavailable', async () => {
    installApp(oldIos);
    await expect(pickNativePhotos(10)).resolves.toEqual({ ok: false, reason: 'unavailable' });
    expect(posted).toEqual([]);
  });
});

describe('photoPlatform.release: 저장까지 끝난 앱 사진의 사본을 지우라고 알려요 (photos.release_v1)', () => {
  it('앱에서 고른 사진의 ref만 모아 한 번 보내고, 답을 기다리지 않아요', async () => {
    installApp(iosWithPhotos);
    pickAnswer = {
      ok: true,
      photos: [
        { ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: 10 },
        { ref: REF_B, name: 'b.jpg', mime: 'image/jpeg', size: 10 },
      ],
    };
    const [a, b] = await photoPlatform.pick();
    const webFile = new File(['x'], 'web.jpg', { type: 'image/jpeg' });
    posted = [];
    photoPlatform.release([a as File, webFile, b as File, a as File]);
    expect(posted).toEqual([{ type: PHOTOS_RELEASE, id: expect.stringMatching(/^[0-9a-f]{32}$/), refs: [REF_A, REF_B] }]);
    // 같은 사진을 다시 놓아도 또 보내지 않아요
    photoPlatform.release([a as File]);
    expect(posted).toHaveLength(1);
  });

  it('500장을 넘으면 나눠 보내요', async () => {
    installApp(iosWithPhotos);
    const refs = Array.from({ length: 501 }, (_, index) => `p${index.toString(16).padStart(32, '0')}`);
    // 한 번에 30장씩(PHOTO_PICK_MAX) 여러 번 골라 501장을 모아요
    const picked: File[] = [];
    for (let at = 0; at < refs.length; at += 30) {
      pickAnswer = { ok: true, photos: refs.slice(at, at + 30).map((ref) => ({ ref, name: `${ref}.jpg`, mime: 'image/jpeg', size: 1 })) };
      picked.push(...(await photoPlatform.pick()));
    }
    expect(picked).toHaveLength(501);
    posted = [];
    photoPlatform.release(picked);
    expect(posted.map((message) => (message.refs as string[]).length)).toEqual([500, 1]);
  });

  it('브라우저·release 기능이 없는 앱·웹에서 고른 파일만이면 아무것도 보내지 않아요', async () => {
    const webFile = new File(['x'], 'web.jpg', { type: 'image/jpeg' });
    expect(() => photoPlatform.release([webFile])).not.toThrow();
    installApp(iosNoRelease);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: 10 }] };
    const [a] = await photoPlatform.pick();
    posted = [];
    photoPlatform.release([a as File]);
    expect(posted).toEqual([]);
    installApp(iosWithPhotos);
    photoPlatform.release([webFile]);
    expect(posted).toEqual([]);
  });
});

describe('analyse(file, { fileExifOnly }): 카메라 확인은 파일 자체의 EXIF만 봐요', () => {
  it('파일에 위치가 없으면 앱이 알려 준 위치(PHAsset)로 채우지 않아요', async () => {
    installApp(iosWithPhotos);
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, ...new Array(80).fill(1), 0xff, 0xd9]);
    appFiles.set(REF_A, plain);
    pickAnswer = { ok: true, photos: [{ ref: REF_A, name: 'a.jpg', mime: 'image/jpeg', size: plain.length, location: { lat: 35.1, lng: 129.04 } }] };
    const [a] = await photoPlatform.pick();
    const result = await photoPlatform.analyse(a as File, { fileExifOnly: true });
    expect(result.ok && result.photo.facts).toEqual({});
    // 기본(사진 흐름·가져오기)은 그대로 채워요
    const filled = await photoPlatform.analyse(a as File);
    expect(filled.ok && filled.photo.facts).toEqual({ lat: 35.1, lng: 129.04 });
  });
});

describe('고르기 실패·권한 안내 문구', () => {
  it('앱 고르기 실패(native-pick-*)만 앱 실패 안내, 그 밖은 null(화면이 원래 안내를 써요)', () => {
    for (const reason of ['error', 'busy', 'timeout', 'invalid']) expect(pickFailureMessage(new Error(`native-pick-${reason}`))).toBe(NATIVE_PICK_FAILED);
    expect(NATIVE_PICK_FAILED).toBe('앱에서 사진을 고르지 못했어요. 다시 눌러 주세요.');
    expect(pickFailureMessage(new Error('boom'))).toBeNull();
    expect(pickFailureMessage('native-pick-error')).toBeNull();
    expect(pickFailureMessage(undefined)).toBeNull();
  });

  it('사진 권한 안내: 사진 연결이 있는 iOS 앱만 사진 보관함 권한을 묻는다고 알려요', () => {
    expect(photoAccessMessage()).toBe(PHOTO_ACCESS_WEB);
    expect(systemPhotoAskNote()).toBeNull();
    installApp(android);
    expect(photoAccessMessage()).toBe(PHOTO_ACCESS_WEB);
    installApp(iosWithPhotos);
    expect(photoAccessMessage()).toBe(PHOTO_ACCESS_NATIVE);
    expect(PHOTO_ACCESS_NATIVE).toContain('사진 보관함 권한');
    expect(PHOTO_ACCESS_NATIVE).toContain('거절해도 사진은 넣을 수 있어요');
    expect(systemPhotoAskNote()).toContain('사진 보관함 권한');
  });
});
