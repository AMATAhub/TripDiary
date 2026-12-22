/**
 * WebView↔앱 연결 (웹 쪽). 앱 밖 브라우저에서는 아무것도 하지 않아요.
 *
 * 앱이 알려 주는 것 (앱이 injectedJavaScriptBeforeContentLoaded로 넣어요, 웹은 읽기만 해요):
 *   window.TripDiaryApp = { bridge: 1, platform: 'ios' | 'android', capabilities: string[], authRedirect: 'tripdiary://auth' }
 * 웹 → 앱: window.ReactNativeWebView.postMessage(JSON.stringify({ type, id, ...payload }))
 *   type은 앱이 capabilities로 알려 준 이름이어야 해요(예: 'auth.openExternal_v1').
 * 앱 → 웹: window.TripDiaryBridge.receive({ type, id, ok: true, ... } | { type, id, ok: false, reason })
 *   (객체나 JSON 문자열 모두 받아요. 앱은 injectJavaScript로 불러요.)
 *
 * 규칙 (docs/PLATFORMS.md §3): 메시지는 추가만 해요. 모양을 바꿔야 하면 새 이름(_v2)을 만들어요.
 * 웹은 기능이 있는지 먼저 확인하고(hasCapability), 없으면 웹 구현으로 돌아가요.
 * 주고받는 내용(토큰 등)은 콘솔에 남기지 않아요.
 */

export type NativePlatform = 'ios' | 'android';

export interface NativeAppInfo {
  readonly bridge: number;
  readonly platform: NativePlatform;
  readonly capabilities: readonly string[];
  /** 외부 로그인 뒤 앱으로 돌아올 주소. Supabase Redirect URLs에 등록된 것만 받아요. */
  readonly authRedirect: string;
}

/** 앱이 쓸 수 있는 로그인 복귀 주소 (운영 앱, 테스트 앱) */
export const NATIVE_AUTH_REDIRECTS: readonly string[] = ['tripdiary://auth', 'tripdiary-test://auth'];

const PLATFORMS: readonly NativePlatform[] = ['ios', 'android'];
const CAPABILITY_RE = /^[a-z][A-Za-z0-9._-]{0,63}$/;
const MAX_CAPABILITIES = 64;
const MAX_MESSAGE_CHARS = 64 * 1024;

type Bag = Record<string, unknown>;

function isPlainObject(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** window.TripDiaryApp 모양을 엄격하게 확인해요. 하나라도 틀리면 null(앱이 아닌 것으로 봐요). */
export function parseNativeAppInfo(raw: unknown): NativeAppInfo | null {
  try {
    if (!isPlainObject(raw)) return null;
    const { bridge, platform, capabilities, authRedirect } = raw;
    if (typeof bridge !== 'number' || !Number.isInteger(bridge) || bridge < 1 || bridge > 1000) return null;
    if (typeof platform !== 'string' || !PLATFORMS.includes(platform as NativePlatform)) return null;
    if (!Array.isArray(capabilities) || capabilities.length > MAX_CAPABILITIES) return null;
    const caps: string[] = [];
    for (const cap of capabilities as unknown[]) {
      if (typeof cap !== 'string' || !CAPABILITY_RE.test(cap)) return null;
      caps.push(cap);
    }
    if (typeof authRedirect !== 'string' || !NATIVE_AUTH_REDIRECTS.includes(authRedirect)) return null;
    return Object.freeze({ bridge, platform: platform as NativePlatform, capabilities: Object.freeze(caps), authRedirect });
  } catch {
    return null;
  }
}

type BridgeWindow = Window & {
  TripDiaryApp?: unknown;
  ReactNativeWebView?: { postMessage?: unknown };
  TripDiaryBridge?: unknown;
};

function bridgeWindow(): BridgeWindow | null {
  return typeof window === 'undefined' ? null : (window as BridgeWindow);
}

function postFunction(win: BridgeWindow): ((text: string) => void) | null {
  try {
    const target = win.ReactNativeWebView;
    if (!target || typeof target.postMessage !== 'function') return null;
    const post = target.postMessage as (text: string) => void;
    return (text) => post.call(target, text);
  } catch {
    return null;
  }
}

/** 앱 안 WebView면 앱 정보, 아니면 null. 앱 정보와 보낼 통로(ReactNativeWebView.postMessage)가 모두 있어야 해요. */
export function getNativeApp(): NativeAppInfo | null {
  const win = bridgeWindow();
  if (!win) return null;
  let raw: unknown;
  try {
    raw = win.TripDiaryApp;
  } catch {
    return null;
  }
  const info = parseNativeAppInfo(raw);
  if (!info || !postFunction(win)) return null;
  return info;
}

/**
 * 앱 안 WebView에서 열렸는지 (앱 정보가 늦게 오거나 옛 앱이라 모양이 달라도 앱으로 봐요).
 * 앱에서는 안 되는 웹 기능(파일 내려받기, 서비스 워커)을 숨기거나 끌 때만 써요. 다리로 무언가 보낼 때는 getNativeApp·hasCapability를 봐요.
 */
export function inNativeWebView(): boolean {
  const win = bridgeWindow();
  if (!win) return false;
  try {
    return win.ReactNativeWebView !== undefined || win.TripDiaryApp !== undefined;
  } catch {
    return false;
  }
}

/** 앱이 이 기능(메시지 이름)을 지원한다고 알려 줬는지 */
export function hasCapability(name: string): boolean {
  return getNativeApp()?.capabilities.includes(name) ?? false;
}

// ───────────── 요청·응답 ─────────────

/** 앱이 보내는 실패 이유: cancel·error·busy·invalid. 웹이 붙이는 이유: timeout(응답 없음)·unavailable(앱·기능 없음). */
export type BridgeFailureReason = 'cancel' | 'error' | 'busy' | 'invalid' | 'timeout' | 'unavailable';
const APP_REASONS: readonly BridgeFailureReason[] = ['cancel', 'error', 'busy', 'invalid'];

export type BridgeResult<T> = { ok: true; value: T } | { ok: false; reason: BridgeFailureReason };

export interface BridgeRequest<T> {
  /** 메시지 이름이자 기능 이름 (예: 'auth.openExternal_v1') */
  type: string;
  payload: Bag;
  /** 기다리는 응답 이름 (예: 'auth.result_v1') */
  responseType: string;
  /** ok: true 응답에서 값을 꺼내요. 모양이 틀리면 null(→ error). */
  parse: (message: Bag) => T | null;
  timeoutMs: number;
}

interface Pending {
  type: string;
  responseType: string;
  parse: (message: Bag) => unknown;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: BridgeResult<unknown>) => void;
}

/** 하나뿐인 대기 목록: id → 요청. 종류마다 한 번에 하나만 보내요. */
const pendingById = new Map<string, Pending>();
const pendingIdByType = new Map<string, string>();

function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function settle(id: string, result: BridgeResult<unknown>): void {
  const pending = pendingById.get(id);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingById.delete(id);
  if (pendingIdByType.get(pending.type) === id) pendingIdByType.delete(pending.type);
  pending.resolve(result);
}

/** 앱이 부르는 받는 곳. 처리한 응답이면 true. */
export function receiveBridgeMessage(raw: unknown): boolean {
  let message: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_MESSAGE_CHARS) return false;
    try {
      message = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  if (!isPlainObject(message)) return false;
  const { type, id } = message;
  if (typeof type !== 'string' || typeof id !== 'string') return false;
  const pending = pendingById.get(id);
  if (!pending || pending.responseType !== type) return false;
  if (message.ok === true) {
    let value: unknown;
    try {
      value = pending.parse(message);
    } catch {
      value = null;
    }
    settle(id, value === null || value === undefined ? { ok: false, reason: 'error' } : { ok: true, value });
  } else if (message.ok === false) {
    const reason = APP_REASONS.find((known) => known === message.reason) ?? 'error';
    settle(id, { ok: false, reason });
  } else {
    settle(id, { ok: false, reason: 'error' });
  }
  return true;
}

/** window.TripDiaryBridge.receive를 한 번만 만들어요. */
export function installBridgeReceiver(): void {
  const win = bridgeWindow();
  if (!win) return;
  const current = win.TripDiaryBridge;
  if (isPlainObject(current) && current.receive === receiveBridgeMessage) return;
  try {
    Object.defineProperty(win, 'TripDiaryBridge', {
      value: Object.freeze({ receive: receiveBridgeMessage }),
      configurable: true,
      enumerable: false,
      writable: false,
    });
  } catch {
    /* 이미 고정된 값이 있으면 응답을 못 받아 시간 초과로 끝나요 */
  }
}

/**
 * 앱에 요청을 보내고 응답(같은 id)을 기다려요. 예외를 던지지 않아요.
 * - 앱이 아니거나 기능이 없으면 보내지 않고 unavailable
 * - 같은 종류가 이미 기다리는 중이면 보내지 않고 busy
 * - timeoutMs 안에 응답이 없으면 timeout
 */
export function sendBridgeRequest<T>(request: BridgeRequest<T>): Promise<BridgeResult<T>> {
  const win = bridgeWindow();
  const post = win ? postFunction(win) : null;
  if (!win || !post || !hasCapability(request.type)) return Promise.resolve({ ok: false, reason: 'unavailable' });
  if (pendingIdByType.has(request.type)) return Promise.resolve({ ok: false, reason: 'busy' });
  installBridgeReceiver();

  const id = newId();
  return new Promise<BridgeResult<T>>((resolve) => {
    const timer = setTimeout(() => settle(id, { ok: false, reason: 'timeout' }), request.timeoutMs);
    pendingById.set(id, {
      type: request.type,
      responseType: request.responseType,
      parse: request.parse,
      timer,
      resolve: resolve as (result: BridgeResult<unknown>) => void,
    });
    pendingIdByType.set(request.type, id);
    try {
      post(JSON.stringify({ ...request.payload, type: request.type, id }));
    } catch {
      settle(id, { ok: false, reason: 'error' });
    }
  });
}

/**
 * 답을 기다리지 않는 알림을 보내요(예: 'photos.release_v1'). 예외를 던지지 않아요.
 * 앱이 아니거나 기능이 없으면 보내지 않고 false.
 */
export function postBridgeNotice(type: string, payload: Bag): boolean {
  const win = bridgeWindow();
  const post = win ? postFunction(win) : null;
  if (!win || !post || !hasCapability(type)) return false;
  try {
    post(JSON.stringify({ ...payload, type, id: newId() }));
    return true;
  } catch {
    return false;
  }
}

/** 테스트 전용: 기다리는 요청을 모두 비워요. */
export function resetBridgeForTests(): void {
  for (const pending of pendingById.values()) clearTimeout(pending.timer);
  pendingById.clear();
  pendingIdByType.clear();
}
