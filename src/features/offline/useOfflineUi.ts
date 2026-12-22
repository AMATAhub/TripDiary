import { useEffect, useState } from 'react';
import { usePreferences } from '@/data/hooks';
import { useSignedIn } from '@/data/supabase/authState';
import { useFlag, useSkin } from '@/parts';
import { offlineReady, offlineSupported, useOnline } from '@/platform/offline';

/** "인터넷 없이 열기" 화면 조각을 쓰는지 (기능이 켜져 있고 새 디자인일 때) */
export function useOfflineUi(): boolean {
  const on = useFlag('shell.offline');
  return useSkin('home.next') === 'tripi' && on;
}

/** 지금 오프라인이고, 오프라인 안내를 보여 줘도 되는지 */
export function useOfflineNow(): boolean {
  const ui = useOfflineUi();
  return !useOnline() && ui;
}

/** 고친 내용이 연결된 뒤 서버로 올라가는 계정인지. 손님에게는 동기화를 말하지 않아요. */
export function useWillSync(): boolean {
  const signedIn = useSignedIn();
  return !usePreferences().cloudSyncOff && signedIn;
}

/** 오프라인에서 저장한 뒤의 한 줄 */
export function useOfflineSavedMessage(): string | null {
  const offline = useOfflineNow();
  const sync = useWillSync();
  if (!offline) return null;
  return sync ? '이 기기에 저장했어요. 연결되면 동기화할게요.' : '이 기기에 저장했어요.';
}

/** 설정 › 저장 상태에 보여 줄 준비 상태. 이 기능을 쓰지 않는 화면·브라우저·앱이면 null */
export function useOfflineReady(): boolean | null {
  const ui = useOfflineUi();
  const [ready, setReady] = useState(false);
  const usable = ui && offlineSupported();
  useEffect(() => {
    if (!usable) return;
    let live = true;
    const check = () => void offlineReady().then((done) => live && setReady(done));
    check();
    // 이 화면을 보는 동안 준비가 끝나면 바꿔 보여요
    void navigator.serviceWorker.ready.then(check);
    return () => {
      live = false;
    };
  }, [usable]);
  return usable ? ready : null;
}
