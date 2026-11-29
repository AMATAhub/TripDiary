/**
 * WebView의 첫 문서 불러오기 실패를 '인터넷 없음'과 '그 밖의 오류'로 나눠요. 순수 함수라 tests/loadError.test.ts로 확인해요.
 * Android는 WebViewClient.ERROR_* 코드와 net::ERR_* 설명을, iOS는 NSURLErrorDomain 코드를 줘요.
 */

export type LoadFailure = 'offline' | 'error';

// Android WebViewClient: ERROR_HOST_LOOKUP(-2), ERROR_CONNECT(-6), ERROR_IO(-7), ERROR_TIMEOUT(-8)
const ANDROID_OFFLINE_CODES = new Set([-2, -6, -7, -8]);
// iOS NSURLErrorDomain: 시간 초과, 호스트 못 찾음, 연결 못 함, 연결 끊김, DNS 실패, 인터넷 없음, 로밍 꺼짐, 데이터 사용 막힘
const IOS_OFFLINE_CODES = new Set([-1001, -1003, -1004, -1005, -1006, -1009, -1018, -1020]);
const OFFLINE_DESCRIPTIONS = [
  'ERR_INTERNET_DISCONNECTED',
  'ERR_NAME_NOT_RESOLVED',
  'ERR_NETWORK_CHANGED',
  'ERR_ADDRESS_UNREACHABLE',
  'ERR_CONNECTION_',
  'ERR_TIMED_OUT',
  'ERR_PROXY_CONNECTION_FAILED',
];

export function classifyLoadError(error: { code?: number; domain?: string; description?: string }): LoadFailure {
  const code = typeof error.code === 'number' ? error.code : NaN;
  if (error.domain === 'NSURLErrorDomain') return IOS_OFFLINE_CODES.has(code) ? 'offline' : 'error';
  if (!error.domain && ANDROID_OFFLINE_CODES.has(code)) return 'offline';
  const description = (error.description ?? '').toUpperCase();
  if (OFFLINE_DESCRIPTIONS.some((part) => description.includes(part))) return 'offline';
  return 'error';
}

/** 첫 문서가 서버 오류(5xx)로 왔는지 */
export function isServerError(statusCode: number): boolean {
  return statusCode >= 500 && statusCode <= 599;
}
