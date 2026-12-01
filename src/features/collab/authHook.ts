/** 로그인 상태 (인증 코드를 끌어오지 않고 상태만 읽어요). 셸이 쓰는 같이 편집 조각도 가볍게 쓸 수 있게 따로 뒀어요. */
import { useSyncExternalStore } from 'react';
import { type AuthState, getAuthState, subscribeAuth } from '@/data/supabase/authState';

export function useAuthState(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
}
