/**
 * 로그인 전 사용자의 화면 표시용 이름 "게스트-0000".
 * 처음 한 번 crypto.getRandomValues로 네 자리 코드를 만들어 이 기기(localStorage)에 두고, 새로고침·재방문에도 같은 코드를 써요.
 * 화면에만 써요 — 서버·다른 사용자·분석으로 보내지 않고, 동기화되는 환경설정(preferences)에도 넣지 않아요.
 * 헤더가 첫 번들에서 쓰니 로그인 상태 저장소(authState)만 읽어요(SDK 없음).
 */
import { useSyncExternalStore } from 'react';
import { getAuthState, subscribeAuth } from '@/data/supabase/authState';

export const GUEST_CODE_KEY = 'ttotteona:guest-code';
const GUEST_PREFIX = '게스트-';
const CODE_PATTERN = /^\d{4}$/;

/** 기기 저장소를 쓸 수 없을 때도 이번 방문 동안은 같은 코드를 쓰려고 기억해 둬요 */
let memo: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function newCode(): string {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(1000 + ((value[0] ?? 0) % 9000));
}

/** 이 기기의 게스트 코드(네 자리). 없거나 모양이 틀리면 새로 만들어 저장해요. */
export function getGuestCode(): string {
  const store = storage();
  try {
    const saved = store?.getItem(GUEST_CODE_KEY) ?? null;
    if (saved && CODE_PATTERN.test(saved)) {
      memo = saved;
      return saved;
    }
  } catch {
    // 읽을 수 없으면 아래에서 기억해 둔 코드나 새 코드를 써요
  }
  const code = memo ?? newCode();
  memo = code;
  try {
    store?.setItem(GUEST_CODE_KEY, code);
  } catch {
    // 저장할 수 없어도 이번 방문 동안은 memo로 같은 이름이에요
  }
  return code;
}

/** "게스트-4821" */
export function getGuestName(): string {
  return `${GUEST_PREFIX}${getGuestCode()}`;
}

/** 로그인 전(로그아웃 상태로 확인됨)이면 게스트 이름, 아니면 null. 로그인하면 원래 계정 이름을 써요. */
export function useGuestName(): string | null {
  const status = useSyncExternalStore(subscribeAuth, () => getAuthState().status, () => getAuthState().status);
  return status === 'signed-out' ? getGuestName() : null;
}
