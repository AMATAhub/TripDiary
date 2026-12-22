import { useEffect, useMemo, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { afterPriorityImages, whenPageSettled } from '@/app/idle';
import { useAppState } from '@/data/hooks';
import { useFlag } from '@/parts';
import { keepNameFont, offlineSupported, startOffline, stopOffline } from '@/platform/offline';
import { Icon, Note, useToast } from '@/ui';
import { useOfflineNow, useOfflineUi, useWillSync } from './useOfflineUi';
import styles from './offline.module.css';

/** 준비됐다는 알림을 이 기기에서 이미 봤는지 */
const TOLD_KEY = 'tripi:offline-told';

function takeFirstTime(): boolean {
  try {
    if (localStorage.getItem(TOLD_KEY)) return false;
    localStorage.setItem(TOLD_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * 인터넷 없이 열기 켜고 끄기. 첫 화면을 다 그린 뒤 뒤에서 준비하고, 준비가 끝나면 한 번만 알려 줘요.
 * 기능을 끄면 워커와 담은 것을 지워요. 옛 디자인(?ui=classic)에서는 새로 켜지 않고, 켜져 있던 것은 그대로 둬요.
 */
export function OfflineHost() {
  const on = useFlag('shell.offline');
  const ui = useOfflineUi();
  const { trips, storage } = useAppState();
  const toast = useToast();
  const [ready, setReady] = useState(false);
  // 샘플 여행만 있으면 알릴 "내 일정"이 아직 없어요
  const mine = trips.some((trip) => !trip.isSample);
  const names = useMemo(() => trips.filter((trip) => !trip.isSample && !trip.archived).flatMap((trip) => [trip.name, ...trip.destinations.map((place) => place.city)]).join(' '), [trips]);
  const keeps = storage.kind === 'indexeddb';

  useEffect(() => {
    if (!offlineSupported()) return;
    if (!on) {
      void stopOffline();
      return;
    }
    if (!ui) return;
    let live = true;
    let cancelIdle: (() => void) | null = null;
    afterPriorityImages(() => {
      if (!live) return;
      cancelIdle = whenPageSettled(() => {
        void startOffline().then((done) => {
          if (live) setReady(done);
        });
      });
    });
    return () => {
      live = false;
      cancelIdle?.();
    };
  }, [on, ui]);

  useEffect(() => {
    if (ready) void keepNameFont([names]);
  }, [ready, names]);

  useEffect(() => {
    if (ready && mine && keeps && takeFirstTime()) toast.show({ message: '인터넷 없이도 볼 수 있어요. 일정·메모·경비·준비물이 이 기기에 있어요.', durationMs: 8000 });
  }, [ready, mine, keeps, toast]);
  return null;
}

/** 오프라인일 때 화면 맨 위 한 줄. 기기 저장소를 못 쓰면(StorageBanner가 알려요) 보여 주지 않아요. */
export function OfflineNote() {
  const offline = useOfflineNow();
  const sync = useWillSync();
  const { status, storage } = useAppState();
  if (!offline || status === 'loading' || storage.kind === 'memory') return null;
  return (
    <Note className={styles.note}>
      <span className={styles.mark}>
        <Icon icon={WifiOff} size={14} /> 오프라인
      </span>
      <span>저장된 일정이에요. 고친 내용은 {sync ? '연결되면 동기화할게요.' : '이 기기에 저장돼요.'}</span>
    </Note>
  );
}
