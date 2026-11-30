/**
 * 클라우드(Supabase) 설정. 환경변수 두 개가 모두 있을 때만 클라우드 기능이 켜져요.
 * 없으면 앱은 이 기기에만 저장하는 로컬 전용으로 완전히 동작하고, SDK도 불러오지 않아요.
 *
 * 클라이언트에는 공개용 anon 키만 둬요. service_role 키는 절대 VITE_ 변수로 넣지 마세요
 * (VITE_ 로 시작하는 값은 빌드 결과물에 그대로 들어가요).
 */

export interface CloudConfig {
  url: string;
  anonKey: string;
}

function readEnv(): Partial<CloudConfig> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return { url: url?.trim(), anonKey: anonKey?.trim() };
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    // 로컬 개발용 supabase start(http://127.0.0.1:54321)는 허용해요.
    return url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

/** service_role 키(JWT payload의 role)가 들어오면 거부해요. 실수로 비밀 키를 넣는 것을 막아요. */
function looksLikeServiceRole(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const payload = key.split('.')[1];
  if (!payload) return false;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: unknown };
    return json.role === 'service_role';
  } catch {
    return false;
  }
}

let cached: CloudConfig | null | undefined;

export function getCloudConfig(): CloudConfig | null {
  if (cached !== undefined) return cached;
  const { url, anonKey } = readEnv();
  if (!url || !anonKey || !isHttpsUrl(url)) {
    cached = null;
  } else if (looksLikeServiceRole(anonKey)) {
    console.error('[cloud] VITE_SUPABASE_ANON_KEY에 service_role 키가 들어 있어요. 클라우드 기능을 끄고 로컬 전용으로 동작해요.');
    cached = null;
  } else {
    cached = { url: url.replace(/\/+$/, ''), anonKey };
  }
  return cached;
}

/** 클라우드(로그인·동기화·공유 링크)를 쓸 수 있는 빌드인지 */
export function isCloudConfigured(): boolean {
  return getCloudConfig() !== null;
}

/**
 * 브라우저에서 외부 계정 로그인 뒤 돌아올 주소. Supabase 대시보드의 Redirect URLs에 `<origin>/auth`를 등록해요.
 * 앱은 이 주소 대신 앱이 알려 준 `tripdiary://auth`를 써요(src/platform/native/bridge.ts).
 */
export function authRedirectUrl(): string {
  return `${window.location.origin}/auth`;
}

/** 테스트 전용: 환경값 캐시를 비워요. */
export function resetCloudConfigForTests(): void {
  cached = undefined;
}
