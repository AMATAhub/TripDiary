/**
 * 홈 화면 위젯 연결 (src/platform/native/widget.ts + src/features/widget/WidgetSync.tsx의 pushOnce).
 * 가짜 window.TripDiaryApp·ReactNativeWebView로 iOS 앱을 흉내 내고, 앱 응답(widget.result_v1)을 돌려줘요.
 * AC-W8: 위젯 기능을 알리지 않는 앱(브라우저·안드로이드·옛 앱)에서는 아무것도 보내지 않아요.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type NativeAppInfo, receiveBridgeMessage, resetBridgeForTests } from '@/platform/native/bridge';
import { WIDGET_PHOTO, WIDGET_RESULT, WIDGET_SNAPSHOT, sendWidgetPhoto, sendWidgetSnapshot, widgetBridgeAvailable } from '@/platform/native/widget';
import { buildWidgetSnapshot } from '@/domain/widget';
import { pushOnce, resetWidgetSyncForTests } from '@/features/widget/WidgetSync';
import { WIDGET_SHOW_PRIVATE_KEY, readWidgetShowPrivate, seededRandom, snapshotSignature, writeWidgetShowPrivate } from '@/features/widget/widgetPrefs';
import { setFakeNow } from '@/platform/clock';
import { makePhoto, makeTrip } from '../helpers/factories';

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;

const iosWithWidget: NativeAppInfo = {
  bridge: 1,
  platform: 'ios',
  capabilities: ['auth.openExternal_v1', WIDGET_SNAPSHOT, WIDGET_PHOTO],
  authRedirect: 'tripdiary://auth',
};
const oldIos: NativeAppInfo = { ...iosWithWidget, capabilities: ['auth.openExternal_v1'] };
const android: NativeAppInfo = { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };

let posted: Record<string, unknown>[] = [];
/** 앱 공유 폴더에 이미 있는 사진 id */
let appPhotos = new Set<string>();
let answer: (message: Record<string, unknown>) => Record<string, unknown> = () => ({ ok: true });

function fakeApp(text: string) {
  const message = JSON.parse(text) as Record<string, unknown>;
  posted.push(message);
  setTimeout(() => {
    if (message.type === WIDGET_SNAPSHOT) {
      const snapshot = message.snapshot as { photoIds: string[] };
      receiveBridgeMessage({ type: WIDGET_RESULT, id: message.id, missing: snapshot.photoIds.filter((id) => !appPhotos.has(id)), ...answer(message) });
    } else if (message.type === WIDGET_PHOTO) {
      appPhotos.add(message.photoId as string);
      receiveBridgeMessage({ type: WIDGET_RESULT, id: message.id, ...answer(message) });
    }
  }, 0);
}

function installApp(info: NativeAppInfo) {
  win.TripDiaryApp = info;
  win.ReactNativeWebView = { postMessage: fakeApp };
}

const jpeg = (text = 'jpeg') => new Blob([text], { type: 'image/jpeg' });

beforeEach(() => {
  posted = [];
  appPhotos = new Set();
  answer = () => ({ ok: true });
  resetBridgeForTests();
  resetWidgetSyncForTests();
  localStorage.removeItem(WIDGET_SHOW_PRIVATE_KEY);
});

afterEach(() => {
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
  resetBridgeForTests();
  setFakeNow(null);
});

describe('AC-W8 위젯 기능을 알린 앱에서만', () => {
  it('is unavailable in the browser, Android and old iOS apps, and sends nothing there', async () => {
    expect(widgetBridgeAvailable()).toBe(false);
    for (const info of [android, oldIos]) {
      installApp(info);
      expect(widgetBridgeAvailable()).toBe(false);
      const snapshot = buildWidgetSnapshot({ trips: [], photos: [], now: new Date('2026-11-01T00:00:00Z') });
      await expect(sendWidgetSnapshot(snapshot)).resolves.toBeNull();
      await expect(sendWidgetPhoto('ph_1', jpeg())).resolves.toBe(false);
    }
    expect(posted).toEqual([]);
  });

  it('is available when both widget messages are advertised', () => {
    installApp(iosWithWidget);
    expect(widgetBridgeAvailable()).toBe(true);
    installApp({ ...iosWithWidget, capabilities: [WIDGET_SNAPSHOT] });
    expect(widgetBridgeAvailable()).toBe(false);
  });
});

describe('sendWidgetSnapshot / sendWidgetPhoto', () => {
  it('sends the snapshot and returns only missing ids it asked for', async () => {
    installApp(iosWithWidget);
    const snapshot = { v: 1 as const, generatedAt: 0, entries: [], photoIds: ['a', 'b'] };
    appPhotos = new Set(['a']);
    await expect(sendWidgetSnapshot(snapshot)).resolves.toEqual(['b']);
    expect(posted[0]).toMatchObject({ type: WIDGET_SNAPSHOT, snapshot });
  });

  it('treats a bad or failed answer as failure', async () => {
    installApp(iosWithWidget);
    answer = () => ({ ok: false, reason: 'error' });
    await expect(sendWidgetSnapshot({ v: 1, generatedAt: 0, entries: [], photoIds: [] })).resolves.toBeNull();
    answer = () => ({ ok: true, missing: ['../x'] });
    // missing이 틀린 모양이면 실패
    await expect(sendWidgetSnapshot({ v: 1, generatedAt: 0, entries: [], photoIds: ['a'] })).resolves.toBeNull();
  });

  it('sends a small JPEG as base64 and refuses other files', async () => {
    installApp(iosWithWidget);
    await expect(sendWidgetPhoto('ph_1', jpeg('hello'))).resolves.toBe(true);
    expect(posted[0]).toMatchObject({ type: WIDGET_PHOTO, photoId: 'ph_1', mime: 'image/jpeg', data: btoa('hello') });
    await expect(sendWidgetPhoto('ph_2', new Blob(['x'], { type: 'image/png' }))).resolves.toBe(false);
    await expect(sendWidgetPhoto('../evil', jpeg())).resolves.toBe(false);
    await expect(sendWidgetPhoto('ph_3', new Blob([new Uint8Array(600 * 1024)], { type: 'image/jpeg' }))).resolves.toBe(false);
    expect(posted).toHaveLength(1);
  });
});

describe('pushOnce: 시간표와 빠진 사진만 보내요', () => {
  const trip = makeTrip({ id: 'k', startDate: '2026-10-01', endDate: '2026-10-02' });
  const photos = [makePhoto('ph_a', 'k', { lat: 1, lng: 1, note: '메모' }), makePhoto('ph_b', 'k', { lat: 1, lng: 1 })];
  const blobs = new Map([
    ['ph_a', jpeg('A')],
    ['ph_b', jpeg('B')],
  ]);
  const store = {
    getState: () => ({ status: 'ready', trips: [trip], photos }) as never,
    getPhotoBlob: async (id: string, variant: string) => (variant === 'thumb' ? blobs.get(id) : undefined),
  };
  /** 테스트 환경에는 캔버스가 없어서 다시 그리기를 흉내 내요(표시를 붙인 새 JPEG) */
  const reencode = async (blob: Blob) => new Blob(['re:', await blob.text()], { type: 'image/jpeg' });

  it('sends missing thumbnails once, then skips an identical snapshot', async () => {
    installApp(iosWithWidget);
    setFakeNow(new Date('2026-11-01T00:00:00Z'));
    await pushOnce(store, reencode);
    const types = posted.map((message) => message.type);
    expect(types[0]).toBe(WIDGET_SNAPSHOT);
    expect(types.filter((type) => type === WIDGET_PHOTO)).toHaveLength(2);
    posted = [];
    // 몇 분 뒤 같은 데이터면 다시 보내지 않아요
    setFakeNow(new Date('2026-11-01T00:05:00Z'));
    await pushOnce(store, reencode);
    expect(posted).toEqual([]);
  });

  it('removes photos from the widget when the user hides them', async () => {
    installApp(iosWithWidget);
    setFakeNow(new Date('2026-11-01T00:00:00Z'));
    writeWidgetShowPrivate(false);
    expect(readWidgetShowPrivate()).toBe(false);
    await pushOnce(store, reencode);
    expect(posted).toHaveLength(1);
    const snapshot = posted[0]!.snapshot as { photoIds: string[]; entries: { photoId?: string; caption?: string }[] };
    expect(snapshot.photoIds).toEqual([]);
    expect(JSON.stringify(snapshot)).not.toMatch(/메모|"photoId"/);
  });

  it('sends only re-encoded thumbnails (never the stored bytes as they are)', async () => {
    installApp(iosWithWidget);
    setFakeNow(new Date('2026-11-01T00:00:00Z'));
    await pushOnce(store, reencode);
    const sent = posted.filter((message) => message.type === WIDGET_PHOTO).map((message) => atob(String(message.data)));
    expect(sent.sort()).toEqual(['re:A', 're:B']);
  });

  it('skips a photo it cannot re-encode and does not resend the same snapshot again and again', async () => {
    installApp(iosWithWidget);
    setFakeNow(new Date('2026-11-01T00:00:00Z'));
    const failing = async (blob: Blob) => {
      if ((await blob.text()) === 'A') throw new Error('decode-failed');
      return reencode(blob);
    };
    await pushOnce(store, failing);
    expect(posted.filter((message) => message.type === WIDGET_PHOTO)).toHaveLength(1);
    posted = [];
    setFakeNow(new Date('2026-11-01T00:05:00Z'));
    await pushOnce(store, failing);
    expect(posted).toEqual([]);
  });

  it('does nothing outside the widget app', async () => {
    installApp(android);
    await pushOnce(store, reencode);
    expect(posted).toEqual([]);
  });
});

describe('widgetPrefs', () => {
  it('seeded random is stable for the same seed and in [0, 1)', () => {
    const a = seededRandom('widget:2026-11-01');
    const b = seededRandom('widget:2026-11-01');
    const c = seededRandom('widget:2026-11-02');
    const seqA = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(seqA);
    expect([c(), c(), c()]).not.toEqual(seqA);
    for (const value of seqA) expect(value >= 0 && value < 1).toBe(true);
  });

  it('signature ignores when the snapshot was made', () => {
    const one = buildWidgetSnapshot({ trips: [], photos: [], now: new Date('2026-11-01T00:00:00Z') });
    const two = buildWidgetSnapshot({ trips: [], photos: [], now: new Date('2026-11-01T01:00:00Z') });
    expect(snapshotSignature(one)).toBe(snapshotSignature(two));
  });
});
