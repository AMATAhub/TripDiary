import { useEffect, useRef, useState } from 'react';
import { useAppState, useStore } from '@/data/hooks';
import type { AppStore } from '@/data/store';
import { dateInTimeZone, deviceTimeZone } from '@/domain/date';
import { buildWidgetSnapshot } from '@/domain/widget';
import { getNow, subscribeClock } from '@/platform/clock';
import { renderThumb } from '@/platform/imageResize';
import { WIDGET_PHOTO_MAX_BYTES, sendWidgetPhoto, sendWidgetSnapshot, widgetBridgeAvailable } from '@/platform/native/widget';
import { readWidgetShowPrivate, seededRandom, snapshotSignature, subscribeWidgetShowPrivate } from './widgetPrefs';

/** 저장이 이어질 때 모아서 한 번 보내요 */
const DEBOUNCE_MS = 1500;

/** 마지막으로 앱이 다 받은 시간표 서명 (같은 내용을 또 보내지 않아요) */
let lastSent: string | null = null;
let running: Promise<void> | null = null;
let again = false;

/**
 * 위젯에 보낼 사진을 늘 캔버스로 다시 그려요(JPEG, 짧은 변 320px). 저장된 썸네일이 백업 복원·옛 데이터 이전으로
 * 원본(EXIF 위치 포함, 큰 그림)일 수 있어서, 위젯 공유 폴더에는 다시 그린 것만 보내요.
 */
async function widgetThumb(blob: Blob): Promise<Blob> {
  return (await renderThumb(blob)).thumb;
}

/** 시간표를 한 번 보내요 (테스트에서도 불러요. encode는 테스트가 바꿔 끼워요) */
export async function pushOnce(
  store: Pick<AppStore, 'getState' | 'getPhotoBlob'>,
  encode: (blob: Blob) => Promise<Blob> = widgetThumb,
): Promise<void> {
  const state = store.getState();
  if (state.status !== 'ready') return;
  const now = getNow();
  const snapshot = buildWidgetSnapshot({
    trips: state.trips,
    photos: state.photos,
    now,
    random: seededRandom(`widget:${dateInTimeZone(now, deviceTimeZone())}`),
    showPrivate: readWidgetShowPrivate(),
  });
  const signature = snapshotSignature(snapshot);
  if (signature === lastSent) return;
  const missing = await sendWidgetSnapshot(snapshot);
  if (!missing) return;
  let complete = true;
  for (const id of missing) {
    const stored = await store.getPhotoBlob(id, 'thumb').catch(() => undefined);
    const thumb = stored ? await encode(stored).catch(() => undefined) : undefined;
    // 읽거나 다시 그릴 수 없는 사진은 이번 시간표에서 건너뛰어요(위젯은 그 칸에 사진 없이 글만 보여요).
    // 같은 내용으로 계속 다시 보내지 않게 완료로 쳐요 — 데이터가 바뀌면 다시 시도해요.
    if (!thumb || thumb.type !== 'image/jpeg' || thumb.size === 0 || thumb.size > WIDGET_PHOTO_MAX_BYTES) continue;
    if (!(await sendWidgetPhoto(id, thumb))) complete = false;
  }
  // 연결이 실패해 사진을 다 못 보냈으면 다음 기회(데이터 변경·앱 다시 열기)에 다시 보내요
  lastSent = complete ? signature : null;
}

/** 한 번에 하나만 보내고, 보내는 중에 또 요청이 오면 끝난 뒤 한 번 더 보내요 */
function push(store: Pick<AppStore, 'getState' | 'getPhotoBlob'>): void {
  if (running) {
    again = true;
    return;
  }
  running = pushOnce(store)
    .catch(() => {
      /* 위젯은 다음 기회에 다시 맞춰요 */
    })
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        push(store);
      }
    });
}

/**
 * 홈 화면 위젯에 보여 줄 시간표를 앱에 보내요(위젯 기능을 알리는 앱 안에서만, src/domain/widget.ts).
 * 보내는 때: 앱이 처음 열릴 때, 여행·사진이 바뀔 때(잠깐 모아서), 앱이 앞으로 오거나 뒤로 갈 때, 설정을 바꿀 때.
 * 브라우저·안드로이드 앱·옛 앱에서는 아무것도 하지 않아요.
 */
export function WidgetSync() {
  const store = useStore();
  const app = useAppState();
  const [available] = useState(widgetBridgeAvailable);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 여행·사진이 바뀌면 잠깐 모았다가 보내요
  useEffect(() => {
    if (!available || app.status !== 'ready') return;
    if (timer.current) clearTimeout(timer.current);
    // 여행이 모두 없어지면(초기화·삭제) 위젯에서 지난 내용·사진을 바로 지우게 기다리지 않아요
    timer.current = setTimeout(
      () => {
        timer.current = null;
        push(store);
      },
      app.trips.length === 0 ? 0 : DEBOUNCE_MS,
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [available, app.status, app.trips, app.photos, store]);

  // 앱이 앞으로 오거나 뒤로 갈 때, 설정을 바꿀 때, 디버그 시각을 옮길 때는 바로
  useEffect(() => {
    if (!available) return;
    const now = () => push(store);
    document.addEventListener('visibilitychange', now);
    const offPref = subscribeWidgetShowPrivate(() => {
      lastSent = null;
      now();
    });
    const offClock = subscribeClock(now);
    return () => {
      document.removeEventListener('visibilitychange', now);
      offPref();
      offClock();
    };
  }, [available, store]);

  return null;
}

/** 테스트 전용 */
export function resetWidgetSyncForTests(): void {
  lastSent = null;
  running = null;
  again = false;
}

export default WidgetSync;
