/**
 * 홈 화면 위젯 연결 (웹 쪽). 위젯 기능을 알리는 앱(지금은 iOS 앱만)에서만 보내요. 브라우저·안드로이드 앱·옛 앱은 아무것도 안 해요.
 *
 * 연결 메시지 v1 (docs/PLATFORMS.md §3, 추가만. 앱 쪽 규칙은 mobile/src/widgetBridge.ts):
 * - 기능 이름: 'widget.snapshot_v1'과 'widget.photo_v1'이 둘 다 있을 때만 써요.
 * - 웹→앱 'widget.snapshot_v1' { id, snapshot }  (snapshot은 src/domain/widget.ts의 WidgetSnapshot)
 *   앱→웹 'widget.result_v1' { id, ok: true, missing: string[] }  — 앱 공유 폴더에 아직 없는 사진 id
 *                           { id, ok: false, reason }
 *   앱은 시간표를 위젯에 넘기고, snapshot.photoIds에 없는 사진 파일은 공유 폴더에서 지워요(빈 목록이면 모두 지워요).
 * - 웹→앱 'widget.photo_v1' { id, photoId, mime: 'image/jpeg', data: base64 }  (작은 사진, 한 장씩)
 *   앱→웹 'widget.result_v1' { id, ok: true } | { id, ok: false, reason }
 *   사진은 기기 안 썸네일(짧은 변 320px, 캔버스로 다시 만든 JPEG이라 EXIF·GPS가 없어요)이에요. 서버로는 보내지 않아요.
 * 사진 내용·메모는 콘솔에 남기지 않아요.
 */
import { WIDGET_PHOTO_ID, type WidgetSnapshot } from '@/domain/widget';
import { hasCapability, sendBridgeRequest } from './bridge';

export const WIDGET_SNAPSHOT = 'widget.snapshot_v1';
export const WIDGET_PHOTO = 'widget.photo_v1';
export const WIDGET_RESULT = 'widget.result_v1';

/** 사진 한 장 크기 한도 (앱 PHOTO_MAX_BYTES와 같아요) */
export const WIDGET_PHOTO_MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 15 * 1000;
const PHOTO_ID_RE = WIDGET_PHOTO_ID;

/** 이 앱이 위젯 연결을 알려 줬는지 */
export function widgetBridgeAvailable(): boolean {
  return hasCapability(WIDGET_SNAPSHOT) && hasCapability(WIDGET_PHOTO);
}

function parseMissing(message: Record<string, unknown>): string[] | null {
  const missing = message.missing;
  if (!Array.isArray(missing) || missing.length > 64) return null;
  const ids: string[] = [];
  for (const value of missing as unknown[]) {
    if (typeof value !== 'string' || !PHOTO_ID_RE.test(value)) return null;
    ids.push(value);
  }
  return ids;
}

/** 시간표를 보내요. 앱에 없는 사진 id 목록, 실패하면 null */
export async function sendWidgetSnapshot(snapshot: WidgetSnapshot): Promise<string[] | null> {
  const result = await sendBridgeRequest({
    type: WIDGET_SNAPSHOT,
    payload: { snapshot },
    responseType: WIDGET_RESULT,
    parse: parseMissing,
    timeoutMs: TIMEOUT_MS,
  });
  return result.ok ? result.value.filter((id) => snapshot.photoIds.includes(id)) : null;
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

/** 사진 한 장을 보내요. JPEG이 아니거나 너무 크면 보내지 않고 false */
export async function sendWidgetPhoto(photoId: string, blob: Blob): Promise<boolean> {
  if (!PHOTO_ID_RE.test(photoId) || blob.type !== 'image/jpeg' || blob.size === 0 || blob.size > WIDGET_PHOTO_MAX_BYTES) return false;
  const data = await toBase64(blob);
  const result = await sendBridgeRequest({
    type: WIDGET_PHOTO,
    payload: { photoId, mime: 'image/jpeg', data },
    responseType: WIDGET_RESULT,
    parse: () => true,
    timeoutMs: TIMEOUT_MS,
  });
  return result.ok;
}
