/**
 * WebView↔앱 연결(src/platform/native/bridge.ts): 앱 정보 모양 검사, 기능 질문, 요청·응답 짝 맞추기.
 * 가짜 window.TripDiaryApp·ReactNativeWebView로 앱 안을 흉내 내요.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getNativeApp,
  hasCapability,
  isNativeApp,
  parseNativeAppInfo,
  receiveBridgeMessage,
  resetBridgeForTests,
  sendBridgeRequest,
} from '@/platform/native/bridge';

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;

const GOOD = { bridge: 1, platform: 'ios', capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1'], authRedirect: 'tripdiary://auth' };

let posted: Record<string, unknown>[] = [];

function installApp(info: unknown = GOOD, postMessage: unknown = (text: string) => posted.push(JSON.parse(text) as Record<string, unknown>)) {
  win.TripDiaryApp = info;
  win.ReactNativeWebView = { postMessage };
}

function removeApp() {
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
}

const parseOk = (message: Record<string, unknown>) => (message.ok === true ? { echoed: message.value } : null);

function request(type = 'auth.openExternal_v1', timeoutMs = 1000) {
  return sendBridgeRequest({ type, payload: { url: 'https://x.supabase.co/auth/v1/authorize' }, responseType: 'auth.result_v1', parse: parseOk, timeoutMs });
}

beforeEach(() => {
  posted = [];
  removeApp();
  resetBridgeForTests();
});

afterEach(() => {
  vi.useRealTimers();
  removeApp();
  resetBridgeForTests();
});

describe('parseNativeAppInfo: 앱 정보 모양 검사', () => {
  it('맞는 모양이면 복사본을 돌려줘요', () => {
    const info = parseNativeAppInfo(GOOD);
    expect(info).toEqual(GOOD);
    expect(info).not.toBe(GOOD);
    expect(Object.isFrozen(info)).toBe(true);
    expect(Object.isFrozen(info?.capabilities)).toBe(true);
  });

  it('테스트 앱 복귀 주소(tripdiary-test://auth)와 안드로이드도 받아요', () => {
    expect(parseNativeAppInfo({ ...GOOD, platform: 'android', authRedirect: 'tripdiary-test://auth' })?.platform).toBe('android');
  });

  it.each([
    ['null', null],
    ['문자열', 'app'],
    ['배열', [GOOD]],
    ['bridge 없음', { ...GOOD, bridge: undefined }],
    ['bridge 0', { ...GOOD, bridge: 0 }],
    ['bridge 소수', { ...GOOD, bridge: 1.5 }],
    ['bridge 문자열', { ...GOOD, bridge: '1' }],
    ['모르는 platform', { ...GOOD, platform: 'web' }],
    ['capabilities가 배열이 아님', { ...GOOD, capabilities: 'auth.openExternal_v1' }],
    ['capabilities에 문자열 아닌 값', { ...GOOD, capabilities: ['auth.openExternal_v1', 3] }],
    ['capabilities 이름에 이상한 글자', { ...GOOD, capabilities: ['auth open'] }],
    ['capabilities가 너무 많음', { ...GOOD, capabilities: Array.from({ length: 65 }, (_, index) => `cap${index}`) }],
    ['복귀 주소가 웹 주소', { ...GOOD, authRedirect: 'https://evil.example/auth' }],
    ['복귀 주소가 다른 scheme', { ...GOOD, authRedirect: 'otherapp://auth' }],
    ['복귀 주소 없음', { ...GOOD, authRedirect: undefined }],
  ])('%s이면 앱 정보로 보지 않아요', (_name, raw) => {
    expect(parseNativeAppInfo(raw)).toBeNull();
  });

  it('읽다가 예외가 나는 값도 조용히 무시해요', () => {
    const trap = new Proxy({}, { get: () => { throw new Error('boom'); } });
    expect(parseNativeAppInfo(trap)).toBeNull();
  });
});

describe('getNativeApp · hasCapability', () => {
  it('브라우저(앱 정보 없음)에서는 null이고 기능도 없어요', () => {
    expect(getNativeApp()).toBeNull();
    expect(isNativeApp()).toBe(false);
    expect(hasCapability('auth.openExternal_v1')).toBe(false);
  });

  it('앱 정보와 보낼 통로가 모두 있어야 앱으로 봐요', () => {
    win.TripDiaryApp = GOOD;
    expect(getNativeApp()).toBeNull(); // ReactNativeWebView 없음
    installApp(GOOD, 'not-a-function');
    expect(getNativeApp()).toBeNull();
    installApp();
    expect(getNativeApp()?.platform).toBe('ios');
    expect(isNativeApp()).toBe(true);
  });

  it('앱이 알려 준 기능만 있다고 답해요', () => {
    installApp({ ...GOOD, capabilities: ['auth.openExternal_v1'] });
    expect(hasCapability('auth.openExternal_v1')).toBe(true);
    expect(hasCapability('auth.appleNative_v1')).toBe(false);
  });

  it('모양이 틀린 앱 정보는 무시하고 웹으로 동작해요', () => {
    installApp({ ...GOOD, bridge: 'x' });
    expect(getNativeApp()).toBeNull();
    expect(hasCapability('auth.openExternal_v1')).toBe(false);
  });
});

describe('sendBridgeRequest · receiveBridgeMessage', () => {
  it('앱이 없으면 보내지 않고 unavailable이에요', async () => {
    await expect(request()).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('앱이 모르는 기능이면 보내지 않고 unavailable이에요', async () => {
    installApp({ ...GOOD, capabilities: [] });
    await expect(request()).resolves.toEqual({ ok: false, reason: 'unavailable' });
    expect(posted).toHaveLength(0);
  });

  it('type·id를 붙여 JSON으로 보내고, 같은 id의 응답으로 끝나요', async () => {
    installApp();
    const pending = request();
    expect(posted).toHaveLength(1);
    const sent = posted[0]!;
    expect(sent.type).toBe('auth.openExternal_v1');
    expect(sent.url).toBe('https://x.supabase.co/auth/v1/authorize');
    expect(typeof sent.id).toBe('string');
    expect(String(sent.id)).toMatch(/^[0-9a-f]{32}$/);
    expect(receiveBridgeMessage({ type: 'auth.result_v1', id: sent.id, ok: true, value: 7 })).toBe(true);
    await expect(pending).resolves.toEqual({ ok: true, value: { echoed: 7 } });
  });

  it('앱이 받는 함수 window.TripDiaryBridge.receive를 만들고, JSON 문자열도 받아요', async () => {
    installApp();
    const pending = request();
    const bridge = win.TripDiaryBridge as { receive: (message: unknown) => boolean };
    expect(typeof bridge.receive).toBe('function');
    expect(bridge.receive(JSON.stringify({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, value: 'a' }))).toBe(true);
    await expect(pending).resolves.toEqual({ ok: true, value: { echoed: 'a' } });
  });

  it('모르는 id, 다른 응답 이름, 망가진 메시지는 무시해요', async () => {
    installApp();
    const pending = request();
    const id = posted[0]!.id;
    expect(receiveBridgeMessage({ type: 'auth.result_v1', id: 'other', ok: true })).toBe(false);
    expect(receiveBridgeMessage({ type: 'photos.result_v1', id, ok: true })).toBe(false);
    expect(receiveBridgeMessage('{not json')).toBe(false);
    expect(receiveBridgeMessage(null)).toBe(false);
    expect(receiveBridgeMessage(42)).toBe(false);
    expect(receiveBridgeMessage({ type: 'auth.result_v1', ok: true })).toBe(false);
    expect(receiveBridgeMessage('x'.repeat(70_000))).toBe(false);
    receiveBridgeMessage({ type: 'auth.result_v1', id, ok: false, reason: 'cancel' });
    await expect(pending).resolves.toEqual({ ok: false, reason: 'cancel' });
  });

  it.each(['cancel', 'error', 'busy', 'invalid'] as const)('앱의 실패 이유 %s를 그대로 전해요', async (reason) => {
    installApp();
    const pending = request();
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: false, reason });
    await expect(pending).resolves.toEqual({ ok: false, reason });
  });

  it('모르는 실패 이유, ok가 없는 응답, 해석하지 못한 성공은 error예요', async () => {
    installApp();
    for (const message of [{ ok: false, reason: 'weird' }, { ok: 'yes' }, { ok: true /* value가 없어 parse가 null */ }]) {
      const pending = sendBridgeRequest({ type: 'auth.openExternal_v1', payload: {}, responseType: 'auth.result_v1', parse: (m) => (m.ok === true && 'value' in m ? m.value : null), timeoutMs: 1000 });
      receiveBridgeMessage({ type: 'auth.result_v1', id: posted.at(-1)!.id, ...message });
      await expect(pending).resolves.toEqual({ ok: false, reason: 'error' });
    }
  });

  it('같은 종류는 한 번에 하나만: 두 번째는 보내지 않고 busy예요', async () => {
    installApp();
    const first = request();
    await expect(request()).resolves.toEqual({ ok: false, reason: 'busy' });
    expect(posted).toHaveLength(1);
    // 다른 종류는 따로 보낼 수 있어요
    const other = request('auth.appleNative_v1');
    expect(posted).toHaveLength(2);
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, value: 1 });
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[1]!.id, ok: true, value: 2 });
    await expect(first).resolves.toEqual({ ok: true, value: { echoed: 1 } });
    await expect(other).resolves.toEqual({ ok: true, value: { echoed: 2 } });
    // 끝난 뒤에는 다시 보낼 수 있어요
    void request();
    expect(posted).toHaveLength(3);
  });

  it('응답이 없으면 정한 시간 뒤 timeout으로 끝나고, 늦은 응답은 무시해요', async () => {
    vi.useFakeTimers();
    installApp();
    const pending = request('auth.openExternal_v1', 5000);
    const id = posted[0]!.id;
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toEqual({ ok: false, reason: 'timeout' });
    expect(receiveBridgeMessage({ type: 'auth.result_v1', id, ok: true, value: 1 })).toBe(false);
  });

  it('보내다가 예외가 나면 error로 끝나고 다음 요청을 막지 않아요', async () => {
    installApp(GOOD, () => {
      throw new Error('bridge gone');
    });
    await expect(request()).resolves.toEqual({ ok: false, reason: 'error' });
    installApp();
    void request();
    expect(posted).toHaveLength(1);
  });

  it('payload가 type·id를 덮어쓰지 못해요', () => {
    installApp();
    void sendBridgeRequest({ type: 'auth.openExternal_v1', payload: { type: 'evil', id: 'fixed' }, responseType: 'auth.result_v1', parse: parseOk, timeoutMs: 1000 });
    expect(posted[0]!.type).toBe('auth.openExternal_v1');
    expect(posted[0]!.id).not.toBe('fixed');
  });

  it('주고받는 내용을 콘솔에 남기지 않아요(토큰 보호)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    installApp();
    const pending = request();
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, value: 'secret-token' });
    receiveBridgeMessage('{broken');
    await pending;
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    spies.forEach((spy) => spy.mockRestore());
  });
});
