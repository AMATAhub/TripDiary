// @vitest-environment node
/**
 * 회원탈퇴 때 Apple 연결 끊기 서버 함수 (api/_lib/appleRevoke.ts).
 * 가짜 fetch로 Supabase(/auth/v1/user)와 Apple(/auth/token·/auth/revoke) 응답을 흉내 내요. 실제 Apple 호출은 하지 않아요.
 * 키는 테스트마다 새로 만든 P-256 키예요(실제 값 아님).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_ORIGINS,
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  type AppleRevokeEnv,
  type FetchLike,
  createClientSecret,
  decodeJwtPayload,
  handleAppleRevoke,
  parseProof,
  pemToPkcs8,
} from '../../../api/_lib/appleRevoke';

const ORIGIN = ALLOWED_ORIGINS[0]!;
const SUPABASE = 'https://project.supabase.co';
const USER_JWT = 'user.jwt-token-for-tests.signature';
const APPLE_SUB = '001234.abcdef0123456789.0123';
const NOW = 1_800_000_000;

let pem = '';
let publicKey: CryptoKey;

function b64(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function b64url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const idToken = (claims: Record<string, unknown>) => `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify(claims))}.sig`;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  publicKey = pair.publicKey;
  const body = b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----`;
});

const env = (): AppleRevokeEnv => ({
  APPLE_TEAM_ID: 'TEAM123456',
  APPLE_KEY_ID: 'KEY1234567',
  APPLE_PRIVATE_KEY: pem,
  APPLE_SERVICES_ID: 'com.example.web',
  APPLE_BUNDLE_ID: 'com.example.app',
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: 'anon-public-key',
});

type Call = { url: string; init: RequestInit; form: URLSearchParams | null };

interface FakeOptions {
  user?: { status: number; body?: unknown };
  token?: { status: number; body?: unknown };
  revoke?: { status: number };
  throwOn?: 'user' | 'token' | 'revoke';
}

function fakeFetch(options: FakeOptions = {}) {
  const calls: Call[] = [];
  const json = (status: number, body: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const fetch: FetchLike = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init, form: typeof init.body === 'string' ? new URLSearchParams(init.body) : null });
    if (url === `${SUPABASE}/auth/v1/user`) {
      if (options.throwOn === 'user') throw new Error('network');
      const user = options.user ?? { status: 200, body: { id: 'u1', identities: [{ provider: 'apple', identity_data: { sub: APPLE_SUB } }] } };
      return json(user.status, user.body);
    }
    if (url === APPLE_TOKEN_URL) {
      if (options.throwOn === 'token') throw new Error('network');
      const form = new URLSearchParams(init.body as string);
      const token = options.token ?? { status: 200, body: { access_token: 'apple-access', refresh_token: 'apple-refresh', id_token: idToken({ iss: 'https://appleid.apple.com', aud: form.get('client_id'), sub: APPLE_SUB }) } };
      return json(token.status, token.body);
    }
    if (url === APPLE_REVOKE_URL) {
      if (options.throwOn === 'revoke') throw new Error('network');
      return new Response(null, { status: options.revoke?.status ?? 200 });
    }
    return json(404, {});
  });
  return { fetch, calls };
}

function request(body: unknown, init: { method?: string; origin?: string | null; auth?: string | null } = {}): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (init.origin !== null) headers.set('Origin', init.origin ?? ORIGIN);
  if (init.auth !== null) headers.set('Authorization', init.auth ?? `Bearer ${USER_JWT}`);
  const method = init.method ?? 'POST';
  return new Request('https://tripdiary-ashy.vercel.app/api/apple-revoke', { method, headers, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
}

async function run(req: Request, options: FakeOptions = {}, overrides: Partial<AppleRevokeEnv> = {}) {
  const fake = fakeFetch(options);
  const response = await handleAppleRevoke(req, { env: { ...env(), ...overrides }, fetch: fake.fetch, nowSeconds: () => NOW });
  const text = await response.text();
  return { response, body: text ? (JSON.parse(text) as Record<string, unknown>) : null, calls: fake.calls };
}

describe('client_secret (ES256 JWT)', () => {
  it('Apple이 요구하는 머리·본문이고, 서명이 공개 키로 확인돼요', async () => {
    const secret = await createClientSecret({ teamId: 'TEAM123456', keyId: 'KEY1234567', privateKeyPem: pem, clientId: 'com.example.app', nowSeconds: NOW });
    const [header, payload, signature] = secret.split('.');
    expect(JSON.parse(atob(header!.replace(/-/g, '+').replace(/_/g, '/')))).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(decodeJwtPayload(secret)).toEqual({ iss: 'TEAM123456', iat: NOW, exp: NOW + 300, aud: 'https://appleid.apple.com', sub: 'com.example.app' });
    const raw = Uint8Array.from(atob(signature!.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(signature!.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
    expect(raw.length).toBe(64);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, raw, new TextEncoder().encode(`${header}.${payload}`));
    expect(ok).toBe(true);
  });

  it('환경 변수에 줄바꿈을 \\n 글자로 넣어도 읽어요, 깨진 키는 null', () => {
    expect(pemToPkcs8(pem.replace(/\n/g, '\\n'))?.length).toBe(pemToPkcs8(pem)?.length);
    expect(pemToPkcs8('-----BEGIN PRIVATE KEY-----\n***\n-----END PRIVATE KEY-----')).toBeNull();
    expect(pemToPkcs8('')).toBeNull();
  });
});

describe('본문 읽기', () => {
  it.each([
    [{ authorizationCode: 'c0de.value-123' }, { kind: 'code', value: 'c0de.value-123' }],
    [{ refreshToken: 'r.efresh-token-1' }, { kind: 'refresh_token', value: 'r.efresh-token-1' }],
    [{ authorizationCode: 'c0de.value-123', refreshToken: 'r.efresh-token-1' }, null],
    [{ authorizationCode: 'has space here' }, null],
    [{ authorizationCode: 'short' }, null],
    [{ refreshToken: 42 }, null],
    [[], null],
  ])('%o → %o', (body, expected) => {
    expect(parseProof(JSON.stringify(body))).toEqual(expected);
  });

  it('JSON이 아니거나 너무 길면 null', () => {
    expect(parseProof('{')).toBeNull();
    expect(parseProof(JSON.stringify({ refreshToken: 'a'.repeat(9000) }))).toBeNull();
  });
});

describe('요청 검사 (Apple을 부르기 전)', () => {
  it('다른 출처는 403이고 CORS 허용 머리를 주지 않아요', async () => {
    const { response, body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }, { origin: 'https://evil.example' }));
    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: 'origin' });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('운영 출처의 사전 요청(OPTIONS)은 204와 허용 머리', async () => {
    const { response } = await run(request(null, { method: 'OPTIONS' }));
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST');
  });

  it('PUT은 405', async () => {
    const { response, body } = await run(request(null, { method: 'PUT' }));
    expect(response.status).toBe(405);
    expect(body).toEqual({ ok: false, error: 'method' });
    expect(response.headers.get('Allow')).toBe('GET, POST, OPTIONS');
  });
});

describe('설정 확인 (GET)', () => {
  it('값이 모두 있으면 { configured: true }만 돌려주고 아무 곳도 부르지 않아요(로그인 없이도)', async () => {
    const { response, body, calls } = await run(request(null, { method: 'GET', auth: null }));
    expect(response.status).toBe(200);
    expect(body).toEqual({ configured: true });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(calls).toHaveLength(0);
  });

  it('같은 출처 GET은 Origin 머리 없이도 받아요', async () => {
    const { body } = await run(request(null, { method: 'GET', origin: null, auth: null }));
    expect(body).toEqual({ configured: true });
  });

  it.each(['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY', 'APPLE_SERVICES_ID', 'APPLE_BUNDLE_ID', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const)('%s가 없으면 { configured: false }이고 어떤 값이 빠졌는지는 말하지 않아요', async (name) => {
    const { response, body, calls } = await run(request(null, { method: 'GET' }), {}, { [name]: '' });
    expect(response.status).toBe(200);
    expect(body).toEqual({ configured: false });
    expect(calls).toHaveLength(0);
  });

  it('비밀 키가 PEM으로 읽히지 않으면 { configured: false }', async () => {
    const { body } = await run(request(null, { method: 'GET' }), {}, { APPLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\n***\n-----END PRIVATE KEY-----' });
    expect(body).toEqual({ configured: false });
  });

  it('다른 출처의 GET은 403', async () => {
    const { response, body } = await run(request(null, { method: 'GET', origin: 'https://evil.example' }));
    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: 'origin' });
  });
});

describe('요청 검사 (계속)', () => {

  it.each(['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY', 'APPLE_SERVICES_ID', 'APPLE_BUNDLE_ID', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const)('%s가 없으면 503 not_configured', async (name) => {
    const { response, body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }), {}, { [name]: '' });
    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, error: 'not_configured' });
    expect(calls).toHaveLength(0);
  });

  it('Supabase 주소가 https가 아니면 503', async () => {
    const { response } = await run(request({ refreshToken: 'r.efresh-token-1' }), {}, { SUPABASE_URL: 'http://project.supabase.co' });
    expect(response.status).toBe(503);
  });

  it('사용자 JWT가 없으면 401', async () => {
    const { response, body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }, { auth: null }));
    expect(response.status).toBe(401);
    expect(body).toEqual({ ok: false, error: 'unauthorized' });
    expect(calls).toHaveLength(0);
  });

  it('본문이 틀리면 400', async () => {
    const { response, body } = await run(request({ token: 'x' }));
    expect(response.status).toBe(400);
    expect(body).toEqual({ ok: false, error: 'invalid' });
  });

  it('Content-Length가 8KB를 넘으면 본문을 읽지 않고 413, 다른 곳은 부르지 않아요', async () => {
    const req = new Request('https://tripdiary-ashy.vercel.app/api/apple-revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Authorization: `Bearer ${USER_JWT}`, 'Content-Length': String(8 * 1024 + 1) },
      body: JSON.stringify({ refreshToken: 'r.efresh-token-1' }),
    });
    const text = vi.spyOn(req, 'text');
    const { response, body, calls } = await run(req);
    expect(response.status).toBe(413);
    expect(body).toEqual({ ok: false, error: 'too_large' });
    expect(text).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('Content-Length가 8KB 이하면 지금처럼 읽어요', async () => {
    const payload = JSON.stringify({ refreshToken: 'r.efresh-token-1' });
    const req = new Request('https://tripdiary-ashy.vercel.app/api/apple-revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Authorization: `Bearer ${USER_JWT}`, 'Content-Length': String(payload.length) },
      body: payload,
    });
    const { response } = await run(req);
    expect(response.status).toBe(200);
  });

  it('Content-Length가 없으면 읽은 뒤 검사해서 8KB를 넘으면 413', async () => {
    const req = request(JSON.stringify({ refreshToken: 'a'.repeat(9000) }));
    expect(req.headers.get('Content-Length')).toBeNull();
    const { response, body, calls } = await run(req);
    expect(response.status).toBe(413);
    expect(body).toEqual({ ok: false, error: 'too_large' });
    expect(calls).toHaveLength(0);
  });
});

describe('사용자 검사 실패', () => {
  it('Supabase가 JWT를 거절하면 401이고 Apple은 부르지 않아요', async () => {
    const { response, body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }), { user: { status: 401, body: { msg: 'bad jwt' } } });
    expect(response.status).toBe(401);
    expect(body).toEqual({ ok: false, error: 'unauthorized' });
    expect(calls.map((call) => call.url)).toEqual([`${SUPABASE}/auth/v1/user`]);
    expect(new Headers(calls[0]!.init.headers).get('Authorization')).toBe(`Bearer ${USER_JWT}`);
    expect(new Headers(calls[0]!.init.headers).get('apikey')).toBe('anon-public-key');
  });

  it('Supabase에 닿지 못해도 401', async () => {
    const { response } = await run(request({ refreshToken: 'r.efresh-token-1' }), { throwOn: 'user' });
    expect(response.status).toBe(401);
  });

  it('Apple identity가 없는 계정(구글만)은 403 not_apple', async () => {
    const { response, body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }), { user: { status: 200, body: { id: 'u1', identities: [{ provider: 'google', identity_data: { sub: 'g-1' } }] } } });
    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: 'not_apple' });
    expect(calls).toHaveLength(1);
  });

  it('Apple이 돌려준 id_token의 sub가 이 사용자 것이 아니면 철회하지 않아요 (403 apple_mismatch)', async () => {
    const { response, body, calls } = await run(request({ authorizationCode: 'c0de.value-123' }), {
      token: { status: 200, body: { refresh_token: 'other-refresh', id_token: idToken({ iss: 'https://appleid.apple.com', aud: 'com.example.app', sub: '009999.other.0001' }) } },
    });
    expect(response.status).toBe(403);
    expect(body).toEqual({ ok: false, error: 'apple_mismatch' });
    expect(calls.some((call) => call.url === APPLE_REVOKE_URL)).toBe(false);
  });
});

describe('Apple 실패', () => {
  it('code 확인이 거절되면(invalid_grant) 502 apple_failed, 철회는 부르지 않아요', async () => {
    const { response, body, calls } = await run(request({ authorizationCode: 'c0de.value-123' }), { token: { status: 400, body: { error: 'invalid_grant' } } });
    expect(response.status).toBe(502);
    expect(body).toEqual({ ok: false, error: 'apple_failed' });
    expect(calls.some((call) => call.url === APPLE_REVOKE_URL)).toBe(false);
  });

  it('id_token 발급자·대상이 다르면 apple_failed', async () => {
    const { body } = await run(request({ authorizationCode: 'c0de.value-123' }), {
      token: { status: 200, body: { refresh_token: 'apple-refresh', id_token: idToken({ iss: 'https://evil.example', aud: 'com.example.app', sub: APPLE_SUB }) } },
    });
    expect(body).toEqual({ ok: false, error: 'apple_failed' });
    const other = await run(request({ authorizationCode: 'c0de.value-123' }), {
      token: { status: 200, body: { refresh_token: 'apple-refresh', id_token: idToken({ iss: 'https://appleid.apple.com', aud: 'com.example.web', sub: APPLE_SUB }) } },
    });
    expect(other.body).toEqual({ ok: false, error: 'apple_failed' });
  });

  it('철회가 거절되면 502 apple_failed', async () => {
    const { response, body } = await run(request({ refreshToken: 'r.efresh-token-1' }), { revoke: { status: 400 } });
    expect(response.status).toBe(502);
    expect(body).toEqual({ ok: false, error: 'apple_failed' });
  });

  it('Apple에 닿지 못하면 502 upstream', async () => {
    expect((await run(request({ refreshToken: 'r.efresh-token-1' }), { throwOn: 'token' })).body).toEqual({ ok: false, error: 'upstream' });
    expect((await run(request({ refreshToken: 'r.efresh-token-1' }), { throwOn: 'revoke' })).body).toEqual({ ok: false, error: 'upstream' });
  });

  it('응답에 Apple 원문·토큰을 넣지 않아요', async () => {
    const { response } = await run(request({ authorizationCode: 'c0de.value-123' }), { token: { status: 400, body: { error: 'invalid_grant', error_description: 'secret detail' } } });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const again = await run(request({ authorizationCode: 'c0de.value-123' }), { token: { status: 400, body: { error: 'invalid_grant' } } });
    expect(JSON.stringify(again.body)).not.toMatch(/invalid_grant|c0de/);
  });
});

describe('성공', () => {
  it('아이폰 앱: code를 번들 ID로 바꾸고, 받은 refresh token을 철회해요', async () => {
    const { response, body, calls } = await run(request({ authorizationCode: 'c0de.value-123' }));
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const token = calls.find((call) => call.url === APPLE_TOKEN_URL)!.form!;
    expect(token.get('grant_type')).toBe('authorization_code');
    expect(token.get('client_id')).toBe('com.example.app');
    expect(token.get('code')).toBe('c0de.value-123');
    expect(token.has('redirect_uri')).toBe(false);
    expect(decodeJwtPayload(token.get('client_secret'))).toMatchObject({ iss: 'TEAM123456', sub: 'com.example.app', aud: 'https://appleid.apple.com' });
    const revoke = calls.find((call) => call.url === APPLE_REVOKE_URL)!.form!;
    expect(Object.fromEntries(revoke)).toMatchObject({ client_id: 'com.example.app', token: 'apple-refresh', token_type_hint: 'refresh_token' });
    expect(calls.map((call) => call.url)).toEqual([`${SUPABASE}/auth/v1/user`, APPLE_TOKEN_URL, APPLE_REVOKE_URL]);
  });

  it('아이폰 앱: refresh token이 없으면 access token을 철회해요', async () => {
    const { body, calls } = await run(request({ authorizationCode: 'c0de.value-123' }), {
      token: { status: 200, body: { access_token: 'apple-access', id_token: idToken({ iss: 'https://appleid.apple.com', aud: 'com.example.app', sub: APPLE_SUB }) } },
    });
    expect(body).toEqual({ ok: true });
    expect(Object.fromEntries(calls.find((call) => call.url === APPLE_REVOKE_URL)!.form!)).toMatchObject({ token: 'apple-access', token_type_hint: 'access_token' });
  });

  it('웹: refresh token을 Services ID로 확인하고 그 토큰을 철회해요', async () => {
    const { body, calls } = await run(request({ refreshToken: 'r.efresh-token-1' }), { user: { status: 200, body: { id: 'u1', identities: [{ provider: 'google' }, { provider: 'apple', provider_id: APPLE_SUB }] } } });
    expect(body).toEqual({ ok: true });
    const token = calls.find((call) => call.url === APPLE_TOKEN_URL)!.form!;
    expect(Object.fromEntries(token)).toMatchObject({ grant_type: 'refresh_token', client_id: 'com.example.web', refresh_token: 'r.efresh-token-1' });
    expect(Object.fromEntries(calls.find((call) => call.url === APPLE_REVOKE_URL)!.form!)).toMatchObject({ client_id: 'com.example.web', token: 'r.efresh-token-1', token_type_hint: 'refresh_token' });
  });

  it('Origin 머리가 없는 요청(서버 간)도 사용자 JWT로만 판단해요', async () => {
    const { response } = await run(request({ refreshToken: 'r.efresh-token-1' }, { origin: null }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
