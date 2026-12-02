/**
 * 회원탈퇴 때 Sign in with Apple 연결 끊기 (서버 규칙). App Store 심사 지침 5.1.1(v).
 * 실행부는 api/apple-revoke.ts(Vercel Edge)이고, 여기는 fetch·시계·환경 값을 받아 쓰는 순수 규칙이라 단위 테스트로 확인해요.
 *
 * 흐름 (근거: Apple TN3194, Sign in with Apple REST API "Generate and validate tokens"·"Revoke tokens"):
 * 1. 요청한 사람이 로그인한 Supabase 사용자인지: 사용자 JWT로 `GET <SUPABASE_URL>/auth/v1/user` → identities에 provider 'apple'이 있어야 해요.
 * 2. Apple에 받은 값을 확인해요(`POST https://appleid.apple.com/auth/token`, client_secret = ES256 JWT):
 *    - 아이폰 앱: 방금 Apple 로그인 창에서 받은 authorizationCode → client_id = 번들 ID(APPLE_BUNDLE_ID)
 *    - 웹(Supabase OAuth로 다시 확인): 세션의 provider_refresh_token → client_id = Services ID(APPLE_SERVICES_ID).
 *      Supabase는 Apple 설정의 Client IDs 첫 번째 값으로 Apple과 code를 바꿔요(supabase/auth provider/apple.go `ClientID[0]`).
 *    Apple이 돌려준 id_token의 sub가 이 사용자의 Apple identity와 같을 때만 다음으로 가요(다른 Apple 계정의 연결을 끊지 않게).
 *    id_token은 Apple 토큰 주소에서 TLS로 직접 받은 것이라 서명 대신 TLS 서버 확인으로 발급자를 믿어요(OpenID Connect Core 3.1.3.7 6번).
 * 3. `POST https://appleid.apple.com/auth/revoke`로 refresh token(없으면 access token)을 철회해요. 200이면 끝.
 *
 * 비밀 값(.p8)은 서버 환경 변수에만 있어요. 받은 code·token·Apple 응답 원문은 기록하지 않고, 응답에도 넣지 않아요.
 */

export const APPLE_ISSUER = 'https://appleid.apple.com';
export const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
export const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';

/** 브라우저 요청을 받는 출처(운영 웹만). 앱 WebView도 이 주소를 띄워요(docs/PLATFORMS.md §1). */
export const ALLOWED_ORIGINS: readonly string[] = ['https://tripdiary-ashy.vercel.app'];

/** client_secret JWT 수명(초). Apple은 최대 6개월까지 받지만 요청 하나에만 쓰니 5분이에요. */
const CLIENT_SECRET_TTL_S = 5 * 60;
const MAX_BODY_CHARS = 8 * 1024;
/** Apple authorization code·refresh token: 공백 없는 출력 가능한 ASCII */
const TOKEN_RE = /^[\x21-\x7e]{8,4096}$/;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;
const TEAM_OR_KEY_RE = /^[A-Z0-9]{10}$/;

export interface AppleRevokeEnv {
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  /** .p8 파일 내용(PKCS#8 PEM). 줄바꿈 대신 \n 글자로 넣어도 돼요. */
  APPLE_PRIVATE_KEY?: string;
  /** 웹 Services ID (예: com.amatacompany.tripdiary.web) */
  APPLE_SERVICES_ID?: string;
  /** 앱 번들 ID (com.amatacompany.tripdiary) */
  APPLE_BUNDLE_ID?: string;
  /** Supabase 프로젝트 주소와 공개(anon) 키. 서버 함수는 VITE_ 값을 읽지 못할 수 있어 따로 둬요. */
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface AppleRevokeDeps {
  env: AppleRevokeEnv;
  fetch: FetchLike;
  /** 지금 시각(초). client_secret의 iat·exp에 써요. */
  nowSeconds: () => number;
}

export type AppleRevokeError =
  | 'method'
  | 'origin'
  | 'not_configured'
  | 'unauthorized'
  | 'invalid'
  | 'too_large'
  | 'not_apple'
  | 'apple_mismatch'
  | 'apple_failed'
  | 'upstream';

/** 응답 본문: { ok: true } 또는 { ok: false, error }. GET(설정 확인)은 { configured } 하나만이에요. */
export type AppleRevokeBody = { ok: true } | { ok: false; error: AppleRevokeError } | { configured: boolean };

type Proof = { kind: 'code'; value: string } | { kind: 'refresh_token'; value: string };

// ───────────── 응답 ─────────────

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin');
  return origin !== null && ALLOWED_ORIGINS.includes(origin) ? origin : null;
}

function baseHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function respond(status: number, body: AppleRevokeBody, origin: string | null, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...baseHeaders(origin), ...extra } });
}

const fail = (status: number, error: AppleRevokeError, origin: string | null, extra?: Record<string, string>) => respond(status, { ok: false, error }, origin, extra);

// ───────────── base64url·JWT ─────────────

function base64UrlFromBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlFromText(text: string): string {
  return base64UrlFromBytes(new TextEncoder().encode(text));
}

function bytesFromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function textFromBase64Url(text: string): string {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  return new TextDecoder().decode(bytesFromBase64(padded));
}

/** PEM(.p8) → PKCS#8 바이트. 환경 변수에 줄바꿈을 \n 글자로 넣은 경우도 받아요. */
export function pemToPkcs8(pem: string): Uint8Array<ArrayBuffer> | null {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  if (!body || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return null;
  try {
    return bytesFromBase64(body);
  } catch {
    return null;
  }
}

/**
 * Apple client_secret (ES256 JWT). header { alg: 'ES256', kid }, payload { iss: Team ID, iat, exp, aud: Apple, sub: client_id }.
 * Web Crypto의 ECDSA 서명은 r‖s 64바이트(IEEE P1363)라 JWS ES256 모양 그대로예요.
 */
export async function createClientSecret(input: { teamId: string; keyId: string; privateKeyPem: string; clientId: string; nowSeconds: number }): Promise<string> {
  const pkcs8 = pemToPkcs8(input.privateKeyPem);
  if (!pkcs8) throw new Error('bad key');
  const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = base64UrlFromText(JSON.stringify({ alg: 'ES256', kid: input.keyId }));
  const payload = base64UrlFromText(
    JSON.stringify({ iss: input.teamId, iat: input.nowSeconds, exp: input.nowSeconds + CLIENT_SECRET_TTL_S, aud: APPLE_ISSUER, sub: input.clientId }),
  );
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${base64UrlFromBytes(new Uint8Array(signature))}`;
}

/** JWT 본문(서명 확인 없이). Apple 토큰 주소에서 직접 받은 id_token에만 써요. */
export function decodeJwtPayload(token: unknown): Record<string, unknown> | null {
  if (typeof token !== 'string' || token.length > 16 * 1024 || !JWT_RE.test(token)) return null;
  try {
    const value: unknown = JSON.parse(textFromBase64Url(token.split('.')[1] ?? ''));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ───────────── 입력 ─────────────

function readConfig(env: AppleRevokeEnv) {
  const teamId = env.APPLE_TEAM_ID?.trim() ?? '';
  const keyId = env.APPLE_KEY_ID?.trim() ?? '';
  const privateKeyPem = env.APPLE_PRIVATE_KEY ?? '';
  const servicesId = env.APPLE_SERVICES_ID?.trim() ?? '';
  const bundleId = env.APPLE_BUNDLE_ID?.trim() ?? '';
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
  const anonKey = env.SUPABASE_ANON_KEY?.trim() ?? '';
  if (!TEAM_OR_KEY_RE.test(teamId) || !TEAM_OR_KEY_RE.test(keyId) || !privateKeyPem || !servicesId || !bundleId || !anonKey) return null;
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(supabaseUrl)) return null;
  return { teamId, keyId, privateKeyPem, servicesId, bundleId, supabaseUrl, anonKey };
}

/** 본문: { authorizationCode } (아이폰 앱) 또는 { refreshToken } (웹) 중 하나만 */
export function parseProof(raw: string): Proof | null {
  if (raw.length > MAX_BODY_CHARS) return null;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { authorizationCode, refreshToken } = body as Record<string, unknown>;
  if (authorizationCode !== undefined && refreshToken !== undefined) return null;
  if (typeof authorizationCode === 'string' && TOKEN_RE.test(authorizationCode)) return { kind: 'code', value: authorizationCode };
  if (typeof refreshToken === 'string' && TOKEN_RE.test(refreshToken)) return { kind: 'refresh_token', value: refreshToken };
  return null;
}

function bearer(request: Request): string | null {
  const match = /^Bearer ([A-Za-z0-9._-]{20,8192})$/.exec(request.headers.get('Authorization') ?? '');
  return match?.[1] ?? null;
}

/** Supabase 사용자의 Apple identity sub 목록. 사용자를 확인하지 못하면 null. */
async function appleSubsOf(deps: AppleRevokeDeps, supabaseUrl: string, anonKey: string, jwt: string): Promise<string[] | null> {
  let response: Response;
  try {
    response = await deps.fetch(`${supabaseUrl}/auth/v1/user`, { method: 'GET', headers: { Authorization: `Bearer ${jwt}`, apikey: anonKey } });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let user: unknown;
  try {
    user = await response.json();
  } catch {
    return null;
  }
  if (typeof user !== 'object' || user === null || typeof (user as { id?: unknown }).id !== 'string') return null;
  const identities = (user as { identities?: unknown }).identities;
  const subs: string[] = [];
  for (const identity of Array.isArray(identities) ? identities : []) {
    if (typeof identity !== 'object' || identity === null) continue;
    const row = identity as { provider?: unknown; provider_id?: unknown; id?: unknown; identity_data?: { sub?: unknown } | null };
    if (row.provider !== 'apple') continue;
    for (const value of [row.identity_data?.sub, row.provider_id, row.id]) {
      if (typeof value === 'string' && value && !subs.includes(value)) subs.push(value);
    }
  }
  return subs;
}

async function postForm(deps: AppleRevokeDeps, url: string, form: Record<string, string>): Promise<Response | null> {
  try {
    return await deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(form).toString(),
    });
  } catch {
    return null;
  }
}

function audienceMatches(aud: unknown, clientId: string): boolean {
  return aud === clientId || (Array.isArray(aud) && aud.includes(clientId));
}

// ───────────── 처리 ─────────────

/** GET /api/apple-revoke — { configured }만. POST /api/apple-revoke — Authorization: Bearer <Supabase 사용자 JWT>, 본문 { authorizationCode } 또는 { refreshToken } */
export async function handleAppleRevoke(request: Request, deps: AppleRevokeDeps): Promise<Response> {
  const origin = allowedOrigin(request);
  const sentOrigin = request.headers.get('Origin');
  if (sentOrigin !== null && !origin) return fail(403, 'origin', null);

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...baseHeaders(origin), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' },
    });
  }
  // 설정 확인: 화면이 Apple 확인 단계를 보여 줄지 정해요. 값이 다 있는지만 알려 주고, 어떤 값이 빠졌는지는 말하지 않아요.
  if (request.method === 'GET') {
    const ready = readConfig(deps.env);
    return respond(200, { configured: ready !== null && pemToPkcs8(ready.privateKeyPem) !== null }, origin);
  }
  if (request.method !== 'POST') return fail(405, 'method', origin, { Allow: 'GET, POST, OPTIONS' });

  const config = readConfig(deps.env);
  if (!config) return fail(503, 'not_configured', origin);

  const jwt = bearer(request);
  if (!jwt) return fail(401, 'unauthorized', origin);

  // 본문 크기: Content-Length가 있으면 읽기 전에, 없으면 읽은 뒤에 봐요
  const declared = request.headers.get('Content-Length')?.trim();
  if (declared) {
    if (!/^\d+$/.test(declared)) return fail(400, 'invalid', origin);
    if (Number(declared) > MAX_BODY_CHARS) return fail(413, 'too_large', origin);
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return fail(400, 'invalid', origin);
  }
  if (raw.length > MAX_BODY_CHARS) return fail(413, 'too_large', origin);
  const proof = parseProof(raw);
  if (!proof) return fail(400, 'invalid', origin);

  const subs = await appleSubsOf(deps, config.supabaseUrl, config.anonKey, jwt);
  if (subs === null) return fail(401, 'unauthorized', origin);
  if (subs.length === 0) return fail(403, 'not_apple', origin);

  const clientId = proof.kind === 'code' ? config.bundleId : config.servicesId;
  let clientSecret: string;
  try {
    clientSecret = await createClientSecret({ teamId: config.teamId, keyId: config.keyId, privateKeyPem: config.privateKeyPem, clientId, nowSeconds: deps.nowSeconds() });
  } catch {
    return fail(503, 'not_configured', origin);
  }

  // Apple에 받은 값을 확인하고, 누구의 Apple 계정인지(id_token sub) 봐요
  const tokenForm: Record<string, string> =
    proof.kind === 'code'
      ? { client_id: clientId, client_secret: clientSecret, code: proof.value, grant_type: 'authorization_code' }
      : { client_id: clientId, client_secret: clientSecret, refresh_token: proof.value, grant_type: 'refresh_token' };
  const tokenResponse = await postForm(deps, APPLE_TOKEN_URL, tokenForm);
  if (!tokenResponse) return fail(502, 'upstream', origin);
  if (!tokenResponse.ok) return fail(502, 'apple_failed', origin);
  let tokens: Record<string, unknown>;
  try {
    const parsed: unknown = await tokenResponse.json();
    if (typeof parsed !== 'object' || parsed === null) return fail(502, 'apple_failed', origin);
    tokens = parsed as Record<string, unknown>;
  } catch {
    return fail(502, 'apple_failed', origin);
  }
  const claims = decodeJwtPayload(tokens.id_token);
  if (!claims || claims.iss !== APPLE_ISSUER || !audienceMatches(claims.aud, clientId)) return fail(502, 'apple_failed', origin);
  if (typeof claims.sub !== 'string' || !subs.includes(claims.sub)) return fail(403, 'apple_mismatch', origin);

  // 철회: refresh token을 끊으면 이 사용자와 앱의 연결(authorization)이 함께 끊겨요
  let token: string;
  let hint: 'refresh_token' | 'access_token';
  if (proof.kind === 'refresh_token') {
    token = proof.value;
    hint = 'refresh_token';
  } else if (typeof tokens.refresh_token === 'string' && tokens.refresh_token) {
    token = tokens.refresh_token;
    hint = 'refresh_token';
  } else if (typeof tokens.access_token === 'string' && tokens.access_token) {
    token = tokens.access_token;
    hint = 'access_token';
  } else {
    return fail(502, 'apple_failed', origin);
  }
  const revoked = await postForm(deps, APPLE_REVOKE_URL, { client_id: clientId, client_secret: clientSecret, token, token_type_hint: hint });
  if (!revoked) return fail(502, 'upstream', origin);
  if (!revoked.ok) return fail(502, 'apple_failed', origin);
  return respond(200, { ok: true }, origin);
}
