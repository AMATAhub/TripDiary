/**
 * 같이 편집 화면이 함께 쓰는 작은 훅 (로그인 상태·동기화 상태·결과 문구).
 * 동기화 상태(sync.ts)는 크기가 커서 화면 코드에 직접 넣지 않고, 필요할 때 불러와 구독해요.
 */
import { useEffect, useState } from 'react';
import type { CloudStatus } from '@/data/supabase/sync';
import { COLLAB_MESSAGES, type CollabFailure } from '@/data/supabase/membersApi';

export { COLLAB_MESSAGES };
export type { CollabFailure };
export { useAuthState } from './authHook';

/** 동기화 상태. 처음에는 null이고, 동기화 코드를 받은 뒤 채워요. */
export function useLazyCloudStatus(): CloudStatus | null {
  const [status, setStatus] = useState<CloudStatus | null>(null);
  useEffect(() => {
    let live = true;
    let unsubscribe: (() => void) | null = null;
    void import('@/data/supabase/sync').then(
      (sync) => {
        if (!live) return;
        setStatus(sync.getCloudStatus());
        unsubscribe = sync.subscribeCloudStatus(() => setStatus(sync.getCloudStatus()));
      },
      () => undefined,
    );
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);
  return status;
}

/** 실패 문구 끝에 "이 기기의 기록은 그대로예요."를 붙여요(이미 있으면 그대로) */
export function withKeepNote(message: string): string {
  return /그대로(예요|이에요)/.test(message) ? message : `${message} 이 기기의 기록은 그대로예요.`;
}

/** 'YYYY-MM-DDTHH…' ISO 시각 → "11월 30일" (기기 시간대) */
export function monthDayOf(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

/** ISO 시각 → "11월 30일 오후 3:00" (기기 시간대) */
export function dateTimeOf(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
