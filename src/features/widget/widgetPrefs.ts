/**
 * 위젯 시간표 보내기의 작은 규칙 (React 없이 테스트해요).
 * - 설정 "위젯에 사진·메모 보이기": 이 기기에만 두는 값이라 localStorage에 둬요(공용 스키마 types.ts를 바꾸지 않아요). 기본은 켜짐.
 * - 사진 섞기 난수: 같은 날에는 같은 순서가 나오게 날짜로 씨앗을 정해요(데이터가 바뀌어 다시 보내도 사진이 덜 바뀌어요).
 * - 같은 시간표를 또 보내지 않게 서명을 만들어요(첫 항목의 시각은 "지금"이라 빼요).
 */
import type { WidgetSnapshot } from '@/domain/widget';

export const WIDGET_SHOW_PRIVATE_KEY = 'ttotteona:widget-show-private';
const CHANGE_EVENT = 'ttotteona:widget-pref';

export function readWidgetShowPrivate(): boolean {
  try {
    return localStorage.getItem(WIDGET_SHOW_PRIVATE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeWidgetShowPrivate(value: boolean): void {
  try {
    if (value) localStorage.removeItem(WIDGET_SHOW_PRIVATE_KEY);
    else localStorage.setItem(WIDGET_SHOW_PRIVATE_KEY, '0');
  } catch {
    /* 저장하지 못해도 이번 화면에는 반영해요 */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeWidgetShowPrivate(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === WIDGET_SHOW_PRIVATE_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** 글자 씨앗으로 [0, 1) 난수를 만들어요 (FNV-1a → mulberry32) */
export function seededRandom(seed: string): () => number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 같은 내용인지 비교할 서명. 첫 항목의 시각(만든 순간)과 generatedAt은 빼요. */
export function snapshotSignature(snapshot: WidgetSnapshot): string {
  const entries = snapshot.entries.map((entry, index) => (index === 0 ? { ...entry, at: 0 } : entry));
  return JSON.stringify({ v: snapshot.v, entries, photoIds: snapshot.photoIds });
}
