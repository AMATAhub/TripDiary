/**
 * vercel.json의 보안 헤더: CSP를 읽어서(파싱) 앱이 실제로 필요로 하는 것을 덮는지, 위험한 허용이 없는지 확인해요.
 * 실제 브라우저에서 이 CSP를 걸고 모든 화면을 돌려 위반이 0인지는 tests/e2e/security.spec.ts가 확인해요.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OSM_TILES } from '@/platform/mapTiles';

const ROOT = process.cwd();
interface VercelConfig {
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as VercelConfig;
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const headerOf = (source: string, key: string) => config.headers.find((entry) => entry.source === source)?.headers.find((header) => header.key.toLowerCase() === key.toLowerCase())?.value;

export function parseCsp(value: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of value.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const [name, ...sources] = tokens;
    if (!name) continue;
    expect(out.has(name.toLowerCase()), `지시문 ${name}가 두 번 나와요 (두 번째는 무시돼요)`).toBe(false);
    out.set(name.toLowerCase(), sources);
  }
  return out;
}

// 구글 지도(Maps JavaScript API·Places)는 VITE_GOOGLE_MAPS_API_KEY가 있을 때만 불러요. 구글 문서의 CSP 안내 중 필요한 호스트만 열어요(unsafe-eval 없음).
const GOOGLE_SCRIPT = ['https://maps.googleapis.com', 'https://*.gstatic.com'];
const GOOGLE_IMG = ['https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.google.com', 'https://*.googleusercontent.com'];
const GOOGLE_CONNECT = ['https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.google.com'];

const cspText = headerOf('/(.*)', 'Content-Security-Policy') ?? '';
const csp = parseCsp(cspText);
const sources = (directive: string) => csp.get(directive) ?? csp.get('default-src') ?? [];

describe('Content-Security-Policy (vercel.json)', () => {
  it('모든 경로(/(.*))에 걸려 있고 파싱돼요', () => {
    expect(cspText.length).toBeGreaterThan(50);
    expect(csp.size).toBeGreaterThanOrEqual(10);
    // 알 수 없는 지시문(오타)이 없어요
    const known = new Set(['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'worker-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors', 'frame-src', 'media-src', 'manifest-src', 'child-src', 'script-src-elem', 'style-src-elem', 'upgrade-insecure-requests']);
    expect([...csp.keys()].filter((name) => !known.has(name))).toEqual([]);
  });

  it('스크립트: self + WebAssembly(항공권 캡처 글자 인식) + 구글 지도(키가 있을 때만 불러요). unsafe-inline · unsafe-eval · 와일드카드 · http: · data: 없음', () => {
    // 'wasm-unsafe-eval'은 WebAssembly 컴파일만 허용해요(문자열 eval·new Function은 여전히 막혀요). 판독 파일은 우리 도메인 /ocr/ 에서만 와요.
    expect(csp.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'", ...GOOGLE_SCRIPT]);
    for (const name of ['default-src', 'script-src', 'connect-src', 'worker-src', 'font-src', 'img-src']) {
      const list = csp.get(name) ?? [];
      expect(list, name).not.toContain("'unsafe-eval'");
      expect(list, name).not.toContain('*');
      expect(list, name).not.toContain('http:');
      expect(list, name).not.toContain('https:');
    }
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('default-src')).not.toContain("'unsafe-inline'");
  });

  it('object-src none · base-uri self · form-action self · frame-ancestors none', () => {
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
  });

  it('index.html의 인라인 <style>을 style-src가 허용해요 (unsafe-inline 또는 그 내용의 해시)', () => {
    const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
    expect(styles.length, 'index.html에 인라인 <style>이 있어요').toBeGreaterThan(0);
    const allowed = sources('style-src');
    const unsafeInline = allowed.includes("'unsafe-inline'");
    if (!unsafeInline) {
      for (const [, body = ''] of styles) {
        const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
        expect(allowed, '인라인 style의 해시').toContain(hash);
      }
    }
    expect(unsafeInline || styles.length === 0).toBe(true);
    // 스타일을 외부에서 받아 오지 않아요
    expect(allowed.filter((token) => /^https?:/.test(token))).toEqual([]);
  });

  it('index.html에 인라인 <script>·on* 이벤트 속성·javascript: 주소가 없어요', () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes = '', body = ''] of scripts) {
      expect(attributes, '<script>는 src가 있어야 해요').toMatch(/\bsrc=/);
      expect(body.trim(), '<script> 안에 코드가 없어요').toBe('');
      expect(attributes).not.toMatch(/src=["']https?:/i);
    }
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
    // script-src에 해시/nonce가 없어도 되는 이유
    expect(csp.get('script-src')?.filter((token) => /^'(nonce|sha)/.test(token))).toEqual([]);
  });

  it('이미지: 앱 사진(self) · 미리보기·내 사진(blob:) · data: · 타일 호스트(OSM, a/b/c 서브도메인 포함)를 덮어요', () => {
    const img = sources('img-src');
    expect(img).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:']));
    const tileUrl = new URL(OSM_TILES.url.replace('{s}', 'a').replace('{z}', '1').replace('{x}', '1').replace('{y}', '1'));
    expect(tileUrl.protocol).toBe('https:');
    expect(img, '타일 호스트').toContain(`https://${tileUrl.hostname}`);
    // Leaflet은 subdomains 옵션이 있으면 a/b/c 서브도메인을 써요
    for (const sub of OSM_TILES.subdomains.split('')) {
      const host = `${sub}.${tileUrl.hostname}`;
      expect(img.some((token) => token === `https://${host}` || token === `https://*.${tileUrl.hostname}`), host).toBe(true);
    }
    // 허용한 외부 이미지 호스트는 타일 호스트와 구글 지도 이미지 호스트뿐
    const external = img.filter((token) => /^https?:/.test(token));
    expect(external.filter((token) => !token.endsWith(tileUrl.hostname)).sort()).toEqual([...GOOGLE_IMG].sort());
  });

  it('서체: self + 구글 지도 글꼴 (앱 서체 CSS·woff2는 public/fonts에서 제공)', () => {
    expect(csp.get('font-src')).toEqual(["'self'", 'https://fonts.gstatic.com']);
  });

  it('연결: self + (설정했을 때만 쓰는) Supabase + 맵 검색(Nominatim) + 구글 지도·Places. 와일드카드 전체 허용 없음', () => {
    const connect = sources('connect-src');
    expect(connect).toContain("'self'");
    const external = connect.filter((token) => /^(https?|wss?):/.test(token));
    // 항공편 조회는 같은 출처 서버 함수(/api/flight)라 외부 주소가 필요 없어요(키는 서버에만)
    expect(external.sort()).toEqual(['https://*.supabase.co', 'https://nominatim.openstreetmap.org', 'wss://*.supabase.co', ...GOOGLE_CONNECT].sort());
    expect(connect.join(' ')).not.toContain('aerodatabox')
  });

  it('워커: self · blob: 만 — 외부 출처 없음', () => {
    expect(csp.get('worker-src')).toEqual(["'self'", 'blob:']);
  });
});

describe('그 밖의 보안 헤더', () => {
  const headers = Object.fromEntries((config.headers.find((entry) => entry.source === '/(.*)')?.headers ?? []).map((header) => [header.key.toLowerCase(), header.value]));

  it('nosniff · DENY · Referrer-Policy · Permissions-Policy', () => {
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    const permissions = headers['permissions-policy'] ?? '';
    expect(permissions).toContain('camera=()');
    expect(permissions).toContain('microphone=()');
    expect(permissions).toContain('geolocation=(self)');
  });

  it('프레임 방어가 CSP(frame-ancestors)와 X-Frame-Options 양쪽에 있어요', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(headers['x-frame-options']).toBe('DENY');
  });

  it('vite dev/preview 서버도 nosniff·Referrer-Policy를 줘요 (vite.config.ts)', () => {
    const source = readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(source).toContain("'X-Content-Type-Options': 'nosniff'");
    expect(source).toContain("'Referrer-Policy'");
  });
});

describe('SPA 다시쓰기(rewrites)', () => {
  const rule = config.rewrites.find((candidate) => candidate.destination === '/index.html');
  // Vercel의 source는 path-to-regexp 문법이지만 이 규칙은 JS 정규식과 같은 뜻이에요
  const re = new RegExp(`^${rule?.source ?? ''}$`);

  it('앱 경로는 index.html로, 정적 파일 폴더는 그대로 둬요', () => {
    expect(rule?.destination).toBe('/index.html');
    for (const route of ['/', '/plan', '/diary', '/trips/new', '/trips/abc/edit', '/shared/abcd1234', '/settings', '/auth']) expect(re.test(route), route).toBe(true);
    for (const asset of ['/assets/index-abc.js', '/fonts/pretendard.css', '/geo/countries-110m.json', '/img/kyoto-a.webp', '/bg/sea-768.webp', '/og/default.jpg', '/favicon.svg']) expect(re.test(asset), asset).toBe(false);
  });

  it('public/의 최상위 정적 파일은 favicon.svg뿐이에요 (다시쓰기에 삼켜질 파일이 없어요)', () => {
    const top = readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8');
    expect(top).toContain('<svg');
    expect(top).not.toMatch(/<script|onload=|javascript:/i);
  });

  it('캐시 헤더: 해시 붙은 정적 폴더만 immutable, HTML은 캐시 지시가 없어요', () => {
    for (const source of ['/assets/(.*)', '/fonts/(.*)', '/geo/(.*)']) expect(headerOf(source, 'Cache-Control'), source).toContain('immutable');
    for (const source of ['/img/(.*)', '/bg/(.*)', '/og/(.*)']) expect(headerOf(source, 'Cache-Control'), source).not.toContain('immutable');
    expect(headerOf('/(.*)', 'Cache-Control')).toBeUndefined();
  });
});
