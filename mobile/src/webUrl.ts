/**
 * 앱이 띄울 웹 주소를 정해요. 순수 함수라 tests/webUrl.test.ts로 확인해요.
 * - 기본은 운영 주소예요.
 * - 내부 빌드는 EXPO_PUBLIC_WEB_URL로 미리보기 주소를 줄 수 있어요. https가 아니거나 읽을 수 없으면 무시해요.
 * - production 프로필(eas.json)에는 이 값을 넣지 않아요.
 */

export const PRODUCTION_WEB_URL = 'https://tripdiary-ashy.vercel.app/';

export type WebTarget = {
  /** WebView가 처음 여는 주소 */
  url: string;
  /** 같은 웹인지 비교할 host (포트 포함) */
  host: string;
  /** 운영 주소가 아니면 true — 로딩 화면에 주소를 작게 보여요 */
  isPreview: boolean;
};

const PRODUCTION_HOST = new URL(PRODUCTION_WEB_URL).host;

function production(): WebTarget {
  return { url: PRODUCTION_WEB_URL, host: PRODUCTION_HOST, isPreview: false };
}

export function resolveWebUrl(raw: string | undefined | null): WebTarget {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return production();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return production();
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return production();
  url.hash = '';
  const host = url.host.toLowerCase();
  return { url: url.href, host, isPreview: host !== PRODUCTION_HOST };
}
