/**
 * 공유 일정 링크(/shared/:token)의 메신저 미리보기 (서버 규칙). 실행부는 api/shared-preview.ts예요.
 *
 * vercel.json이 미리보기를 만드는 봇(카카오톡·페이스북·슬랙 등)의 요청만 이 함수로 보내요. 사람은 지금처럼 정적 index.html을 받아요
 * → 이 함수가 고장 나도 공유 화면은 그대로 열려요.
 *
 * 내보내는 것은 여행 이름 · 일수 · 다녀온 곳 수 · 첫 도시의 샘플 사진뿐이에요. 서버 함수 get_shared_by_token은 작성자·달·좌표·메모까지
 * 돌려주지만 여기서 읽지 않아요(공유 화면을 연 사람만 봐요).
 * 없는 링크·멈춘 링크·틀린 링크·서버 오류는 모두 같은 기본 미리보기예요. 링크가 있는지 없는지 알려 주지 않아요.
 */
import { OG_CITIES } from './ogCities';

export interface SharedPreviewEnv {
  SUPABASE_URL?: string;
  /** 공개(anon) 키. 비밀 키는 쓰지 않아요 */
  SUPABASE_ANON_KEY?: string;
  /** 'off'면 늘 기본 미리보기 (끄는 스위치) */
  SHARE_PREVIEW?: string;
}

export interface SharedPreviewDeps {
  env: SharedPreviewEnv;
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

/** 공유 토큰 모양 (src/domain/share.ts TOKEN_PATTERN과 같아요. preview:… 는 받지 않아요) */
const TOKEN_RE = /^[A-Za-z0-9_-]{4,120}$/;
const TIMEOUT_MS = 2_000;
const MAX_TITLE = 80;

const DEFAULT_TITLE = 'TripDiary 공유 일정';
const DEFAULT_DESCRIPTION = '여행 일정을 보고 내 여행으로 복사해요.';
const DEFAULT_IMAGE = 'default.jpg';

export interface SharedPreview {
  title: string;
  description: string;
  /** public/og 안의 파일 이름 */
  image: string;
}

const FALLBACK: SharedPreview = { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, image: DEFAULT_IMAGE };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 보이지 않는 제어·서식 문자(방향 바꾸기 등)를 빼고 한 줄로 */
function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}

/** 공유 일정 응답 → 미리보기에 넣을 것만 */
export function previewFrom(shared: unknown): SharedPreview {
  if (!isRecord(shared)) return FALLBACK;
  const title = cleanText(shared.title, MAX_TITLE);
  if (!title) return FALLBACK;
  const days = typeof shared.days === 'number' && Number.isInteger(shared.days) && shared.days >= 1 && shared.days <= 400 ? shared.days : null;
  const items = Array.isArray(shared.items) ? shared.items : [];
  // 같은 곳을 두 번 가도 한 곳이에요
  const places = new Set(items.flatMap((item) => (isRecord(item) && typeof item.name === 'string' && item.name.trim() ? [item.name.trim()] : [])));
  const first: unknown = Array.isArray(shared.destinations) ? shared.destinations[0] : undefined;
  const city = isRecord(first) && typeof first.city === 'string' ? first.city.trim() : '';
  const facts = [days === null ? '' : days === 1 ? '당일' : `${days - 1}박 ${days}일`, places.size > 0 ? `${places.size}곳` : ''].filter(Boolean);
  return {
    title,
    description: [...facts, 'TripDiary에서 일정 보기'].join(' · '),
    image: (Object.hasOwn(OG_CITIES, city) ? OG_CITIES[city] : undefined) ?? DEFAULT_IMAGE,
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 봇에게 주는 작은 HTML. og:url은 받은 주소 그대로예요(카카오톡은 og:url이 다르면 그 주소를 다시 읽어요). */
export function previewHtml(preview: SharedPreview, origin: string, path: string): string {
  const title = escapeHtml(preview.title);
  const description = escapeHtml(preview.description);
  const url = escapeHtml(`${origin}${path}`);
  const image = escapeHtml(`${origin}/og/${preview.image}`);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<meta name="robots" content="noindex" />
<meta name="description" content="${description}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="TripDiary" />
<meta property="og:locale" content="ko_KR" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="960" />
<meta property="og:image:height" content="504" />
<meta name="twitter:card" content="summary_large_image" />
</head>
<body><p><a href="${url}">${title}</a></p></body>
</html>
`;
}

async function loadShared(token: string, deps: SharedPreviewDeps): Promise<unknown> {
  const url = deps.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = deps.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), deps.timeoutMs ?? TIMEOUT_MS);
  try {
    const response = await deps.fetch(`${url}/rest/v1/rpc/get_shared_by_token`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
      signal: abort.signal,
    });
    if (!response.ok) return null;
    // 본문까지 시간 안에 받아야 해요
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 다시쓰기를 거쳐도 요청 주소가 원래 주소(/shared/:token)로 올 수 있어요 → 주소를 먼저, 없으면 token 값을 봐요. */
function tokenOf(url: URL): string {
  return /^\/shared\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? url.searchParams.get('token') ?? '';
}

export async function handleSharedPreview(request: Request, deps: SharedPreviewDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  const token = tokenOf(url);
  const valid = TOKEN_RE.test(token);
  const off = deps.env.SHARE_PREVIEW?.trim().toLowerCase() === 'off';
  const preview = valid && !off ? previewFrom(await loadShared(token, deps)) : FALLBACK;
  return new Response(request.method === 'HEAD' ? null : previewHtml(preview, url.origin, valid ? `/shared/${token}` : '/'), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // 중간 서버(CDN)에 남기지 않아요: 공유를 멈추면 다음 미리보기부터 바로 기본 모습이고, 봇용 HTML이 사람에게 섞여 나갈 일이 없어요.
      // 메신저가 따로 저장한 미리보기는 우리가 지울 수 없어요.
      'Cache-Control': 'private, max-age=60',
      'X-Robots-Tag': 'noindex',
    },
  });
}
