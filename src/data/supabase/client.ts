/**
 * Supabase 클라이언트 (지연 싱글턴).
 * - 환경값이 없으면 null을 돌려주고, SDK 청크(@supabase/supabase-js)를 아예 불러오지 않아요.
 * - 있으면 처음 필요할 때 한 번만 동적 import 해요 (초기 번들 밖).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCloudConfig } from './config';

/** SDK가 이 기기에 로그인(세션)을 적어 두는 키 */
export const AUTH_STORAGE_KEY = 'ttotteona:auth';

let clientPromise: Promise<SupabaseClient | null> | null = null;

export function getSupabase(): Promise<SupabaseClient | null> {
  if (clientPromise) return clientPromise;
  const config = getCloudConfig();
  if (!config) {
    clientPromise = Promise.resolve(null);
    return clientPromise;
  }
  clientPromise = import('@supabase/supabase-js')
    .then(({ createClient }) =>
      createClient(config.url, config.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // BrowserRouter의 /auth 로 돌아온 인증 링크(?code=…)를 SDK가 읽어 세션으로 바꿔요.
          detectSessionInUrl: true,
          // PKCE: 토큰이 주소창(해시)에 노출되지 않아요. 인증 메일은 요청한 브라우저에서 열어야 해요.
          flowType: 'pkce',
          storageKey: AUTH_STORAGE_KEY,
        },
      }),
    )
    .catch((error: unknown) => {
      console.warn('[cloud] SDK를 불러오지 못했어요', error);
      clientPromise = null; // 다음에 다시 시도해요 (오프라인에서 청크 로드 실패 등)
      return null;
    });
  return clientPromise;
}

/** 이미 불러온 경우에만 동기적으로 확인할 때 써요. */
export function isSupabaseLoaded(): boolean {
  return clientPromise !== null;
}
