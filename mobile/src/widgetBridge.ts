/**
 * WebView↔앱 홈 화면 위젯 연결 v1의 규칙 (앱 쪽, 순수 함수). React Native·Expo에 기대지 않아서
 * `npm test`(node --experimental-strip-types --test)로 확인해요(tests/widgetBridge.test.ts).
 * 이 파일은 다른 앱 파일을 불러오지 않아요(node가 확장자 없는 경로를 찾지 못해서예요).
 *
 * 메시지 (docs/PLATFORMS.md §3, 추가만. 웹 쪽은 src/platform/native/widget.ts):
 * - 기능 이름: 'widget.snapshot_v1', 'widget.photo_v1' (iOS 앱만 알려요. 안드로이드 위젯은 다음 버전)
 * - 웹→앱 'widget.snapshot_v1' { id, snapshot }  → 앱→웹 'widget.result_v1' { id, ok: true, missing: string[] }
 *   snapshot은 웹 src/domain/widget.ts의 WidgetSnapshot. 앱은 아래 규칙으로 다시 확인하고(글자 길이·경로·사진 id),
 *   통과한 항목만 위젯 시간표로 넘겨요. photoIds에 없는 사진 파일은 공유 폴더에서 지워요.
 * - 웹→앱 'widget.photo_v1' { id, photoId, mime: 'image/jpeg', data: base64 }  → 'widget.result_v1' { id, ok: true }
 *   snapshot.photoIds에 있는 사진만, JPEG만(앞 바이트 FF D8 FF), 512KB까지 받아요.
 * - 실패: { id, ok: false, reason: 'invalid' | 'error' | 'busy' }
 *
 * 위젯을 누르면 `<scheme>://widget?path=<웹 경로>`로 앱이 열려요. 앱은 아래 허용 경로만 WebView에 열어요:
 *   /plan?trip=<id>[&date=YYYY-MM-DD], /diary?trip=<id>[&date=YYYY-MM-DD], /explore?tab=shared
 * 사진 내용·메모는 기록하지 않아요.
 */

export const WIDGET_SNAPSHOT = 'widget.snapshot_v1';
export const WIDGET_PHOTO = 'widget.photo_v1';
export const WIDGET_RESULT = 'widget.result_v1';

/** 앱 공유 폴더에 두는 사진 한 장 한도 (웹 WIDGET_PHOTO_MAX_BYTES와 같아요) */
export const PHOTO_MAX_BYTES = 512 * 1024;
/** 시간표 항목 한도 (웹 WIDGET_LIMITS.maxEntries와 같아요) */
export const MAX_ENTRIES = 100;
/** 사진 수 한도 (웹은 6장까지 보내요. 여유를 둬요) */
export const MAX_PHOTOS = 12;
/** 웹 WIDGET_PHOTO_ID와 같아요. 공유 폴더 파일 이름 `<id>.jpg`로 써요 */
export const PHOTO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
/** 위젯 공유 폴더 안에서 사진을 두는 하위 폴더 */
export const PHOTO_DIR = 'trip-photos';

export type WidgetPlatform = 'ios' | 'android';

/** 웹에 알릴 위젯 기능. 지금은 iOS만 위젯이 있어요 */
export function widgetCapabilitiesFor(platform: WidgetPlatform): string[] {
  return platform === 'ios' ? [WIDGET_SNAPSHOT, WIDGET_PHOTO] : [];
}

export type WidgetKind = 'trip' | 'countdown' | 'memory' | 'empty';
const KINDS: readonly WidgetKind[] = ['trip', 'countdown', 'memory', 'empty'];

export type WidgetSlot = { time: string; name: string };

/** 웹 WidgetEntry와 같은 모양 (확인을 마친 것) */
export type WidgetEntry = {
  at: number;
  kind: WidgetKind;
  path: string;
  badge: string;
  title: string;
  place: string;
  dateLabel: string;
  now?: WidgetSlot;
  next?: WidgetSlot;
  message?: string;
  photoId?: string;
  photoLabel?: string;
  caption?: string;
};

export type WidgetSnapshot = { v: 1; generatedAt: number; entries: WidgetEntry[]; photoIds: string[] };

export type WidgetMessage =
  | { type: typeof WIDGET_SNAPSHOT; id: string; snapshot: WidgetSnapshot }
  | { type: typeof WIDGET_PHOTO; id: string; photoId: string; data: string };

export type WidgetReply =
  | { type: typeof WIDGET_RESULT; id: string; ok: true; missing?: string[] }
  | { type: typeof WIDGET_RESULT; id: string; ok: false; reason: 'invalid' | 'error' | 'busy' };

const ID_RE = /^[0-9a-f]{32}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 웹 domain/types.ts의 여행 id (1~80자). 경로에서는 인코딩돼 와요 */
const TRIP_ID_MAX = 80;
const TEXT_MAX = { badge: 20, title: 60, place: 60, dateLabel: 40, time: 20, name: 60, message: 120, photoLabel: 80, caption: 120 } as const;
/** 2000-01-01 ~ 2100-01-01 */
const INSTANT_MIN = 946_684_800_000;
const INSTANT_MAX = 4_102_444_800_000;

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 길이 한도 안의 글자만 받아요. 제어 문자·줄 나눔 글자는 공백으로, 보이지 않는 글자·글 방향 바꾸기 글자는 지워요(웹 src/domain/widget.ts의 clip과 같은 규칙).
 * 이모지를 잇는 U+200D는 둬요.
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const INVISIBLE_CHARS = /[\u00ad\u061c\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(CONTROL_CHARS, ' ').replace(INVISIBLE_CHARS, '').trim();
  return Array.from(clean).length <= max ? clean : null;
}

function optionalText(bag: Bag, key: keyof typeof TEXT_MAX): string | undefined | null {
  if (bag[key] === undefined) return undefined;
  const value = text(bag[key], TEXT_MAX[key]);
  return value === null || value === '' ? null : value;
}

function slot(value: unknown): WidgetSlot | undefined | null {
  if (value === undefined) return undefined;
  if (!isBag(value)) return null;
  const time = text(value.time, TEXT_MAX.time);
  const name = text(value.name, TEXT_MAX.name);
  return time && name ? { time, name } : null;
}

function instant(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= INSTANT_MIN && value <= INSTANT_MAX ? value : null;
}

/**
 * 위젯이 열어도 되는 웹 경로인지: /plan?trip=…[&date=…], /diary?trip=…[&date=…], /explore?tab=shared.
 * 다른 쿼리·조각(#)·상대 경로·다른 host는 받지 않아요.
 */
export function isWidgetPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 300 || !/^[\x21-\x7e]+$/.test(path)) return false;
  if (path === '/explore?tab=shared') return true;
  const match = /^\/(plan|diary)\?trip=([^&#?]+)(?:&date=([^&#?]+))?$/.exec(path);
  if (!match) return false;
  let trip: string;
  try {
    trip = decodeURIComponent(match[2] ?? '');
  } catch {
    return false;
  }
  if (!trip || Array.from(trip).length > TRIP_ID_MAX) return false;
  const date = match[3];
  return date === undefined || DATE_RE.test(date);
}

function entry(raw: unknown): WidgetEntry | null {
  if (!isBag(raw)) return null;
  const at = instant(raw.at);
  const kind = KINDS.find((known) => known === raw.kind);
  const path = isWidgetPath(raw.path) ? raw.path : null;
  const badge = text(raw.badge, TEXT_MAX.badge);
  const title = text(raw.title, TEXT_MAX.title);
  const place = text(raw.place, TEXT_MAX.place);
  const dateLabel = text(raw.dateLabel, TEXT_MAX.dateLabel);
  if (at === null || !kind || !path || badge === null || !title || place === null || dateLabel === null) return null;
  const result: WidgetEntry = { at, kind, path, badge, title, place, dateLabel };
  const now = slot(raw.now);
  const next = slot(raw.next);
  const message = optionalText(raw, 'message');
  const photoLabel = optionalText(raw, 'photoLabel');
  const caption = optionalText(raw, 'caption');
  if (now === null || next === null || message === null || photoLabel === null || caption === null) return null;
  if (raw.photoId !== undefined && (typeof raw.photoId !== 'string' || !PHOTO_ID_RE.test(raw.photoId))) return null;
  if (now) result.now = now;
  if (next) result.next = next;
  if (message) result.message = message;
  if (typeof raw.photoId === 'string') result.photoId = raw.photoId;
  if (photoLabel) result.photoLabel = photoLabel;
  if (caption) result.caption = caption;
  return result;
}

/** 웹이 보낸 시간표를 엄격하게 확인해요. 하나라도 틀리면 null(아무것도 바꾸지 않아요). */
export function parseWidgetSnapshot(raw: unknown): WidgetSnapshot | null {
  if (!isBag(raw) || raw.v !== 1) return null;
  const generatedAt = instant(raw.generatedAt);
  if (generatedAt === null || !Array.isArray(raw.entries) || !Array.isArray(raw.photoIds)) return null;
  if (raw.entries.length === 0 || raw.entries.length > MAX_ENTRIES || raw.photoIds.length > MAX_PHOTOS) return null;
  const photoIds: string[] = [];
  for (const id of raw.photoIds as unknown[]) {
    if (typeof id !== 'string' || !PHOTO_ID_RE.test(id) || photoIds.includes(id)) return null;
    photoIds.push(id);
  }
  const entries: WidgetEntry[] = [];
  let last = -Infinity;
  for (const item of raw.entries as unknown[]) {
    const parsed = entry(item);
    if (!parsed || parsed.at <= last) return null;
    if (parsed.photoId && !photoIds.includes(parsed.photoId)) return null;
    last = parsed.at;
    entries.push(parsed);
  }
  return { v: 1, generatedAt, entries, photoIds };
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** base64 글자 수로 바이트 수를 셈해요 (디코드하지 않고) */
export function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

/** base64 앞부분이 JPEG(FF D8 FF)로 시작하는지. '/9j/'가 FF D8 FF의 base64예요 */
export function isJpegBase64(data: string): boolean {
  return data.startsWith('/9j/');
}

/** 웹 메시지를 읽어요. 위젯 메시지가 아니거나 모양이 틀리면 null (id가 있으면 invalid로 답해요) */
export function parseWidgetMessage(raw: unknown, platform: WidgetPlatform): WidgetMessage | { type: 'invalid'; id: string } | null {
  if (platform !== 'ios') return null;
  let message: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > 2 * 1024 * 1024) return null;
    try {
      message = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isBag(message)) return null;
  const { type, id } = message;
  if (type !== WIDGET_SNAPSHOT && type !== WIDGET_PHOTO) return null;
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (type === WIDGET_SNAPSHOT) {
    const snapshot = parseWidgetSnapshot(message.snapshot);
    return snapshot ? { type, id, snapshot } : { type: 'invalid', id };
  }
  const { photoId, mime, data } = message;
  if (typeof photoId !== 'string' || !PHOTO_ID_RE.test(photoId) || mime !== 'image/jpeg') return { type: 'invalid', id };
  if (typeof data !== 'string' || data.length % 4 !== 0 || !BASE64_RE.test(data) || !isJpegBase64(data)) return { type: 'invalid', id };
  const bytes = base64Bytes(data);
  if (bytes <= 0 || bytes > PHOTO_MAX_BYTES) return { type: 'invalid', id };
  return { type, id, photoId, data };
}

/** 공유 폴더의 사진 파일 이름 */
export function photoFileName(photoId: string): string {
  return `${photoId}.jpg`;
}

/** 공유 폴더의 파일 중 이번 시간표에 없는 사진 (지울 것). 사진 파일 이름 모양이 아닌 것은 건드리지 않아요 */
export function photosToRemove(files: readonly string[], keep: readonly string[]): string[] {
  const keepNames = new Set(keep.map(photoFileName));
  return files.filter((name) => /^[A-Za-z0-9_-]{1,80}\.jpg$/.test(name) && !keepNames.has(name));
}

/** 시간표가 쓰는 사진 중 공유 폴더에 아직 없는 것 */
export function missingPhotos(snapshot: Pick<WidgetSnapshot, 'photoIds'>, files: readonly string[]): string[] {
  const have = new Set(files);
  return snapshot.photoIds.filter((id) => !have.has(photoFileName(id)));
}

/** 위젯 화면이 받는 값 (위젯 런타임은 바깥 값을 못 읽어서 모두 여기 담아요) */
export type WidgetProps = Omit<WidgetEntry, 'at' | 'path' | 'photoId'> & {
  /** 누르면 열 앱 주소 `<scheme>://widget?path=…` */
  url: string;
  /** 공유 폴더 사진 파일 주소 (file://…). 파일이 있을 때만 */
  photoUri?: string;
};

/** 위젯을 누르면 열 앱 주소 */
export function widgetDeepLink(scheme: string, path: string): string {
  return `${scheme}://widget?path=${encodeURIComponent(path)}`;
}

/**
 * 앱이 받은 주소가 위젯 주소면 열 웹 경로, 아니면 null. 이 앱의 scheme(운영 tripdiary, 테스트·개발 tripdiary-test)만 받아요.
 */
export function parseWidgetDeepLink(raw: unknown, schemes: readonly string[]): string | null {
  if (typeof raw !== 'string' || raw.length > 1000) return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/widget\/?\?path=([^&#]+)$/i.exec(raw);
  if (!match || !schemes.includes((match[1] ?? '').toLowerCase())) return null;
  let path: string;
  try {
    path = decodeURIComponent(match[2] ?? '');
  } catch {
    return null;
  }
  return isWidgetPath(path) ? path : null;
}

/** 웹 경로를 앱이 띄우는 웹 주소로 (https://<host><path>) */
export function widgetPageUrl(appHost: string, path: string): string | null {
  if (!isWidgetPath(path)) return null;
  return `https://${appHost}${path}`;
}

/**
 * 위젯 시간표(iOS updateTimeline에 넘길 것). 사진 파일이 아직 없는 항목은 사진 없이 보여요
 * (웹이 사진을 보내면 다시 만들어요).
 */
export function timelineFor(snapshot: WidgetSnapshot, scheme: string, photoDirUri: string, haveFiles: readonly string[]): { date: Date; props: WidgetProps }[] {
  const have = new Set(haveFiles);
  const dir = photoDirUri.endsWith('/') ? photoDirUri : `${photoDirUri}/`;
  return snapshot.entries.map(({ at, path, photoId, ...rest }) => {
    const props: WidgetProps = { ...rest, url: widgetDeepLink(scheme, path) };
    if (photoId && have.has(photoFileName(photoId))) props.photoUri = `${dir}${photoFileName(photoId)}`;
    return { date: new Date(at), props };
  });
}

export function widgetOkReply(id: string, missing?: string[]): WidgetReply {
  return missing ? { type: WIDGET_RESULT, id, ok: true, missing } : { type: WIDGET_RESULT, id, ok: true };
}

export function widgetFailReply(id: string, reason: 'invalid' | 'error' | 'busy'): WidgetReply {
  return { type: WIDGET_RESULT, id, ok: false, reason };
}

/**
 * 위젯 주소에 쓸 이 앱의 scheme. 테스트·개발 앱(tripdiary-test)이면 그것, 아니면 운영 tripdiary예요
 * (authBridge.ts의 로그인 복귀 주소 규칙과 같아요).
 */
export function widgetSchemeFor(schemes: readonly string[]): string {
  return schemes.some((scheme) => scheme.toLowerCase() === 'tripdiary-test') ? 'tripdiary-test' : 'tripdiary';
}

/**
 * 웹이 아직 시간표를 보내기 전(앱을 깔고 처음 열었을 때)에 보일 위젯 내용. 누르면 앱 첫 화면이 열려요
 * (경로가 없는 주소라 useWidgetLinks가 아무 화면도 바꾸지 않아요).
 */
export function placeholderWidgetProps(scheme: string): WidgetProps {
  return {
    kind: 'empty',
    badge: 'TripDiary',
    title: '여행 일정을 여기서 볼 수 있어요',
    place: '',
    dateLabel: '',
    message: '앱을 열면 다음 여행이 위젯에 나와요',
    url: `${scheme}://widget`,
  };
}
