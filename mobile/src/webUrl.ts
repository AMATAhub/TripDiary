/**
 * 앱이 띄울 웹 주소를 정해요. 순수 함수라 tests/webUrl.test.ts로 확인해요.
 * - 기본은 운영 주소예요.
 * - 내부 빌드는 EXPO_PUBLIC_WEB_URL로 이 프로젝트의 Vercel 미리보기 주소를 줄 수 있어요.
 *   https이고 host가 운영 주소이거나 이 프로젝트의 미리보기 host일 때만 받아요. 나머지는 모두 운영 주소로 돌아가요.
 * - production 프로필(eas.json)은 운영 주소로 못 박아 둬요.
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
/** 이 프로젝트의 Vercel 미리보기 host: tripdiary-<해시>-amatacop-8457.vercel.app, tripdiary-git-<브랜치>-amatacop-8457.vercel.app */
const PREVIEW_HOST = /^tripdiary-[a-z0-9-]+-amatacop-8457\.vercel\.app$/;

/** 앱이 띄워도 되는 웹 host인지 (포트 없이) */
export function isAllowedWebHost(host: string): boolean {
  return host === PRODUCTION_HOST || PREVIEW_HOST.test(host);
}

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
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return production();
  const host = url.host.toLowerCase();
  if (!isAllowedWebHost(host)) return production();
  url.hash = '';
  return { url: url.href, host, isPreview: host !== PRODUCTION_HOST };
}
