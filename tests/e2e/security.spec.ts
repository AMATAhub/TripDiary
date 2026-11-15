/**
 * 보안 E2E (web-security-checklist):
 *  1) 네트워크 허용 목록 — 데모 데이터가 있는 모든 화면에서 요청을 전부 기록해 같은 출처 + (계획·다이어리 지도의) 타일 호스트만 허용.
 *     이 빌드는 Supabase를 설정하지 않아서 그 밖의 출처는 하나도 없어야 해요.
 *  2) CSP — vercel.json의 헤더를 실제 문서 응답에 붙여서 모든 화면을 돌려 보고 위반(securitypolicyviolation)이 0인지, 그리고
 *     같은 정책이 인라인 스크립트·eval을 실제로 막는지(반례) 확인.
 *  3) 믿을 수 없는 입력 — 공유 일정·여행·방문·감상·가져온 백업의 HTML/스크립트 문자열이 글자로만 나오고 실행되지 않는지.
 *
 * 정적 점검(innerHTML 등)·주소 걸러내기·CSP 파싱은 tests/unit/security/*.test.ts, 백업/ZIP 필드 검증은 tests/unit/data/backup*.test.ts·zip.test.ts가 다뤄요.
 * 이 환경의 Chromium은 한글 경로 업로드를 읽지 못해서 파일은 ASCII 임시 경로에 써요.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page, Request, TestInfo } from '@playwright/test';
import { debugReady, expect, openWith, test } from './fixtures';

type Rec = Record<string, unknown> & { places: Rec[]; startDate: string };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const TILE_HOST = /^https:\/\/([abc]\.)?tile\.openstreetmap\.org\//;

/** 타일은 실제 인터넷으로 나가지 않게 막되, 요청 자체는 기록돼요(context 'request' 이벤트). */
async function stubTiles(page: Page): Promise<void> {
  await page.route(TILE_HOST, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
}

interface RouteCase {
  name: string;
  path: string;
  /** 계획·다이어리처럼 지도 타일 호스트로 나가도 되는 화면 */
  tiles: boolean;
  after?: (page: Page) => Promise<void>;
}

const mapRoot = (page: Page) => page.locator('[role="region"][aria-label*="지도"]').first();

const ROUTES: RouteCase[] = [
  { name: '홈', path: '/', tiles: false, after: async (page) => void (await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible()) },
  { name: '내 여행', path: '/trips', tiles: false },
  { name: '새 여행', path: '/trips/new', tiles: false },
  { name: '여행 고치기', path: '/trips/demo-paris/edit', tiles: false },
  { name: '여행 계획', path: '/plan?trip=demo-paris', tiles: true, after: async (page) => void (await expect(mapRoot(page).locator('.leaflet-tile-loaded').first()).toBeAttached()) },
  { name: '캘린더', path: '/calendar', tiles: false },
  {
    name: '다이어리 (지도 탭)',
    path: '/diary?trip=demo-kyoto',
    tiles: true,
    after: async (page) => {
      await page.getByRole('tab', { name: /^지도/ }).click();
      await expect(mapRoot(page).locator('.leaflet-tile-loaded').first()).toBeAttached();
    },
  },
  { name: '다이어리 (앨범 탭)', path: '/diary?trip=demo-kyoto', tiles: false, after: async (page) => void (await page.getByRole('tab', { name: /사진 앨범/ }).click()) },
  { name: '탐색 (여행지)', path: '/explore', tiles: false },
  { name: '탐색 (공유 일정)', path: '/explore?tab=shared', tiles: false },
  { name: '공유 일정 보기', path: '/shared/sample-kyoto', tiles: false },
  { name: '통계', path: '/stats', tiles: false, after: async (page) => void (await expect(page.getByText('다녀온 나라 지도')).toBeVisible()) },
  { name: '설정 (프로필)', path: '/settings?tab=profile', tiles: false },
  { name: '설정 (권한)', path: '/settings?tab=permissions', tiles: false },
  { name: '설정 (알림)', path: '/settings?tab=notifications', tiles: false },
  { name: '설정 (계정·보안)', path: '/settings?tab=security', tiles: false },
  { name: '설정 (도움말)', path: '/settings?tab=help', tiles: false },
  { name: '로그인', path: '/auth', tiles: false },
];

// ───────────────────────── 1) 네트워크 허용 목록 ─────────────────────────

test.describe('네트워크 허용 목록', () => {
  for (const route of ROUTES) {
    test(`${route.name} (${route.path}): 같은 출처${route.tiles ? ' + 지도 타일 호스트' : ''}만 요청해요`, async ({ page, context, baseURL }) => {
      const origin = new URL(baseURL ?? 'http://localhost:4704').origin;
      const seen: string[] = [];
      const sockets: string[] = [];
      const record = (request: Request) => seen.push(request.url());
      context.on('request', record);
      page.on('websocket', (socket) => sockets.push(socket.url()));
      await stubTiles(page);

      await openWith(page, 4, route.path);
      if (route.after) await route.after(page);
      await page.waitForLoadState('networkidle');

      const external = seen.filter((url) => {
        if (/^(data|blob|about):/.test(url)) return false;
        return new URL(url).origin !== origin;
      });
      const tileRequests = external.filter((url) => TILE_HOST.test(url));
      const unexpected = external.filter((url) => !(route.tiles && TILE_HOST.test(url)));
      expect(unexpected, '허용 목록 밖으로 나간 요청').toEqual([]);
      expect(sockets, '웹소켓 연결 없음(Supabase 미설정)').toEqual([]);
      expect(seen.filter((url) => /supabase/i.test(url)), 'Supabase로 나간 요청 없음').toEqual([]);
      if (route.tiles) expect(tileRequests.length, '이 화면은 타일을 실제로 요청해요(점검이 지도를 거쳤다는 증거)').toBeGreaterThan(0);
      // 모든 외부 타일 요청은 https
      expect(tileRequests.every((url) => url.startsWith('https://'))).toBe(true);
    });
  }

  test('요청이 http(s)·data·blob 말고 다른 스킴으로 나가지 않아요 (전 화면 훑기)', async ({ page, context }) => {
    const urls: string[] = [];
    context.on('request', (request) => urls.push(request.url()));
    await stubTiles(page);
    for (const route of ROUTES.slice(0, 6)) {
      await openWith(page, 4, route.path);
      await page.waitForLoadState('networkidle');
    }
    expect(urls.filter((url) => !/^(https?|data|blob):/.test(url))).toEqual([]);
    expect(urls.filter((url) => url.startsWith('http://') && !url.startsWith('http://localhost'))).toEqual([]);
  });
});

// ───────────────────────── 2) CSP ─────────────────────────

const vercel = JSON.parse(readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const CSP = vercel.headers.find((entry) => entry.source === '/(.*)')?.headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';

/** vercel.json의 CSP를 문서 응답에 붙이고, 위반을 모아요 (vite preview는 vercel.json 헤더를 주지 않아서 대신 붙여요). */
async function enforceCsp(page: Page, policy = CSP): Promise<void> {
  await page.context().addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => w.__csp.push(`${event.violatedDirective} ← ${event.blockedURI || 'inline'} @${event.sourceFile ?? ''}:${event.lineNumber}`));
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
}

const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);

test.describe('CSP (vercel.json)', () => {
  test('헤더가 비어 있지 않아요', () => {
    expect(CSP).toContain("script-src 'self'");
  });

  // 결함 D5: zod 4가 첫 파싱 때 `new Function("")`으로 eval 가능 여부를 떠봐요. script-src 'self'(unsafe-eval 없음)에서는 예외가 잡혀도
  // 브라우저가 CSP 위반을 기록해요 → 운영(Vercel)에서 모든 화면의 콘솔에 "Refused to evaluate a string as JavaScript" 오류가 한 줄씩 떠요.
  // (앱은 동작해요: zod가 JIT 없이 느린 길로 가요.) zod의 소스 주석도 이 경우 `jitless`로 프로브를 건너뛰라고 해요.
  // 재현: vercel.json의 CSP를 문서 응답에 붙이고 홈을 열어 콘솔과 securitypolicyviolation 이벤트 확인 (이 테스트).
  // 고칠 곳: zod 스키마가 만들어지기 전에 `z.config({ jitless: true })` — 예: src/domain/types.ts 맨 위(첫 z.object보다 앞) 또는 main.tsx 첫 import.
  test.fail('결함 D5: 운영 CSP에서 홈을 열면 위반·콘솔 오류가 0이어야 해요 (지금은 zod의 new Function 프로브가 위반을 만들어요)', async ({ page }) => {
    await enforceCsp(page);
    await stubTiles(page);
    await openWith(page, 4, '/');
    await page.waitForLoadState('networkidle');
    expect(await violations(page)).toEqual([]);
  });

  for (const route of ROUTES) {
    test(`이 CSP를 걸고 ${route.name} (${route.path})을 열어도 (zod eval 프로브 D5 말고는) 위반이 0이에요`, async ({ page, allowConsole }) => {
      allowConsole(/Refused to evaluate a string as JavaScript/); // D5: 위 test.fail이 따로 추적해요
      await enforceCsp(page);
      await stubTiles(page);
      await openWith(page, 4, route.path);
      if (route.after) await route.after(page);
      await page.waitForLoadState('networkidle');
      const others = (await violations(page)).filter((line) => !/^script-src.* ← eval /.test(line));
      expect(others).toEqual([]);
    });
  }

  test('CSP 아래에서 사진(blob:)·인라인 style·서체가 막히지 않아요 (다이어리 사진 가져오기 → 앨범)', async ({ page, allowConsole }) => {
    allowConsole(/Refused to evaluate a string as JavaScript/); // D5
    await enforceCsp(page);
    await stubTiles(page);
    await openWith(page, 4, '/diary?trip=demo-paris');
    const files = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; startDate: string; places: { name: string; lat?: number; lng?: number }[] }[] } }; testPhotos: (o: object) => Promise<File[]> } }).__ttotteona;
      const trip = api.store.getState().trips.find((item) => item.id === 'demo-paris')!;
      const place = trip.places[0]!;
      const all = await api.testPhotos({ startDate: trip.startDate, lat: place.lat, lng: place.lng });
      return Promise.all(all.slice(0, 2).map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
    });
    const startDate = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; startDate: string }[] } } } }).__ttotteona.store.getState().trips.find((item) => item.id === 'demo-paris')!.startDate);
    await page.goto(`/diary?trip=demo-paris&date=${startDate}&debug=1`);
    await debugReady(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
    const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
    if (await consent.isVisible().catch(() => false)) await consent.getByRole('button', { name: '사진 고르기' }).click();
    await (await chooser).setFiles(files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })));
    const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
    await dialog.getByRole('button', { name: /장 적용$/ }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await page.getByRole('tab', { name: /사진 앨범/ }).click();
    await page.getByRole('group', { name: '앨범 범위' }).getByRole('button', { name: /여행 전체/ }).click();
    const images = page.getByRole('tabpanel').locator('img[src^="blob:"]');
    await expect.poll(() => images.evaluateAll((list) => list.filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0).length)).toBeGreaterThan(0);
    expect((await violations(page)).filter((line) => !/^script-src.* ← eval /.test(line))).toEqual([]);
  });

  test('반례: 같은 정책이 인라인 스크립트·외부 스크립트·외부 이미지·외부 연결을 실제로 막아요 (정책이 걸려 있다는 증거)', async ({ page, allowConsole }) => {
    // eval은 Playwright의 page.evaluate가 CSP의 eval 제한을 건너뛰어서 여기서 시험할 수 없어요 → 위 D5의 위반 기록이 eval 차단의 증거예요.
    allowConsole(/Refused to (execute inline script|load the script|load the image|connect to|evaluate a string as JavaScript)/);
    allowConsole(/Content Security Policy/i);
    allowConsole(/Failed to load resource/);
    await enforceCsp(page);
    await openWith(page, 0, '/');
    const result = await page.evaluate(async () => {
      const w = window as unknown as Record<string, unknown>;
      const script = document.createElement('script');
      script.textContent = 'window.__inline = 1';
      document.head.append(script);
      const external = document.createElement('script');
      external.src = 'https://example.com/x.js';
      document.head.append(external);
      const img = document.createElement('img');
      img.src = 'https://evil.example/pixel.png';
      document.body.append(img);
      const fetched = await fetch('https://evil.example/steal').then(
        () => 'ok',
        () => 'blocked',
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { inline: w.__inline, fetched };
    });
    expect(result.inline).toBeUndefined();
    expect(result.fetched).toBe('blocked');
    const found = await violations(page);
    expect(found.some((line) => line.startsWith('script-src') && line.includes('inline')), '인라인 스크립트 차단').toBe(true);
    expect(found.some((line) => line.startsWith('script-src') && line.includes('example.com')), '외부 스크립트 차단').toBe(true);
    expect(found.some((line) => line.startsWith('img-src')), '외부 이미지 차단').toBe(true);
    expect(found.some((line) => line.startsWith('connect-src')), '외부 연결 차단').toBe(true);
    expect(found.some((line) => /^script-src.* ← eval /.test(line)), 'eval 차단 기록(zod 프로브)').toBe(true);
  });

  test('빌드된 index.html: 인라인 <script> 없음, 스크립트는 같은 출처, 인라인 <style>은 있음', async ({ request }) => {
    const html = await (await request.get('/')).text();
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes = '', body = ''] of scripts) {
      expect(attributes).toMatch(/\bsrc="\/assets\/[^"]+\.js"/);
      expect(body.trim()).toBe('');
    }
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).toMatch(/<style\b/);
    // 같은 출처가 아닌 script/link가 없어요
    expect([...html.matchAll(/(?:src|href)="(https?:)?\/\/[^"]+"/g)].map((match) => match[0])).toEqual([]);
  });

  test('서버 응답 헤더: nosniff · Referrer-Policy (vite preview), 문서 응답은 HTML', async ({ request }) => {
    const response = await request.get('/plan');
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers()['content-type']).toContain('text/html');
  });
});

// ───────────────────────── 3) 믿을 수 없는 입력 ─────────────────────────

const XSS_TITLE = '<img src=x onerror=window.__xss=1>';
const XSS_SCRIPT = '<script>window.__xss=2</script>';
const XSS_SVG = '"><svg onload=window.__xss=3>';
const XSS_LINK = '[x](javascript:window.__xss=4)';

/** 스크립트가 실행되지 않았고, 입력에서 만들어진 태그·이벤트 속성이 DOM에 없어요 */
async function expectInert(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const w = window as unknown as { __xss?: unknown };
    const withHandlers = [...document.querySelectorAll('*')].filter((el) => [...el.attributes].some((attr) => /^on/i.test(attr.name))).map((el) => el.outerHTML.slice(0, 120));
    const injected = [...document.querySelectorAll('main script, main img[src="x"], main svg[onload], #root script')].map((el) => el.outerHTML.slice(0, 120));
    const jsLinks = [...document.querySelectorAll('a[href], area[href], form[action], iframe[src]')].filter((el) => /^\s*javascript:/i.test(el.getAttribute('href') ?? el.getAttribute('action') ?? el.getAttribute('src') ?? '')).map((el) => el.outerHTML.slice(0, 120));
    return { xss: w.__xss, withHandlers, injected, jsLinks };
  });
  expect(state.xss, `${label}: 스크립트가 실행됐어요`).toBeUndefined();
  expect(state.withHandlers, `${label}: on* 속성`).toEqual([]);
  expect(state.injected, `${label}: 입력에서 생긴 태그`).toEqual([]);
  expect(state.jsLinks, `${label}: javascript: 링크`).toEqual([]);
}

function trackDialogs(page: Page): string[] {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  return dialogs;
}

test.describe('믿을 수 없는 입력 → 글자로만 보여요', () => {
  test('공유 일정 payload의 제목·작성자·메모·장소 이름·태그에 HTML/스크립트가 있어도 글자로만 나와요', async ({ page }) => {
    const dialogs = trackDialogs(page);
    await openWith(page, 4, '/');
    await page.evaluate(
      ({ title, script, svg, link }) => {
        const api = (window as unknown as { __ttotteona: { store: { putShared: (item: object) => unknown; flush: () => Promise<void> } } }).__ttotteona;
        api.store.putShared({
          token: 'xss-test-1',
          title,
          author: { id: 'u-evil', name: svg.slice(0, 40) },
          destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.0116, lng: 135.7681 }],
          timezone: 'Asia/Tokyo',
          month: '2026-10',
          days: 2,
          companionStyle: '친구',
          themes: [script.slice(0, 20), link.slice(0, 20)],
          visibility: 'public',
          items: [
            { day: 1, start: '09:00', name: script, category: '문화', stayMinutes: 60, lat: 35.01, lng: 135.76, note: `${title}${svg}${link}` },
            { day: 2, start: '10:00', name: title, category: '카페', stayMinutes: 30, note: script },
          ],
          copies: 0,
          isSample: false,
          createdAt: new Date().toISOString(),
        });
        return api.store.flush();
      },
      { title: XSS_TITLE, script: XSS_SCRIPT, svg: XSS_SVG, link: XSS_LINK },
    );

    await page.goto('/shared/xss-test-1?debug=1');
    await debugReady(page);
    const main = page.getByRole('main');
    await expect(main).toContainText(XSS_TITLE); // 태그가 아니라 글자로 보여요
    await expect(main).toContainText(XSS_SCRIPT);
    await expect(main).toContainText(XSS_LINK);
    await expectInert(page, '공유 일정 보기');

    await page.goto('/explore?tab=shared&debug=1');
    await debugReady(page);
    await expect(page.getByRole('main')).toContainText(XSS_TITLE);
    await expectInert(page, '탐색 공유 목록');

    // 내 여행으로 복사 → 계획 화면에서도 글자로만
    await page.goto('/shared/xss-test-1?debug=1');
    await debugReady(page);
    await page.getByRole('main').getByRole('button', { name: '내 여행으로 복사' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: '복사하기' }).click();
    await expect(page).toHaveURL(/\/plan\?trip=/);
    await expect(page.getByRole('main')).toContainText(XSS_TITLE);
    await expectInert(page, '복사한 여행의 계획');
    await page.goto('/trips?debug=1');
    await debugReady(page);
    await expectInert(page, '내 여행');
    expect(dialogs, 'alert/confirm/prompt가 뜨지 않았어요').toEqual([]);
  });

  test('모양이 틀리거나 한도를 넘는 공유 payload(저장소에 직접 들어온 것)는 "읽을 수 없음"으로 처리되고 화면이 무너지지 않아요', async ({ page }) => {
    const dialogs = trackDialogs(page);
    await openWith(page, 4, '/');
    await page.evaluate(async ({ title }) => {
      const api = (window as unknown as { __ttotteona: { store: { repository: { putShared: (item: unknown) => Promise<void> }; reloadAll: () => Promise<void> } } }).__ttotteona;
      const base = {
        author: { id: 'u', name: 'x' },
        destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
        timezone: 'Asia/Tokyo',
        month: '2026-10',
        days: 1,
        visibility: 'public',
        items: [],
        copies: 0,
        isSample: false,
        createdAt: new Date().toISOString(),
      };
      await api.store.repository.putShared({ ...base, token: 'bad-long', title: `${title}${'가'.repeat(5000)}` });
      await api.store.repository.putShared({ ...base, token: 'bad-items', title: '큰 일정', items: Array.from({ length: 5000 }, (_, i) => ({ day: 1, name: `<b>${i}</b>`, category: '문화', stayMinutes: 60, note: '' })) });
      await api.store.repository.putShared({ ...base, token: 'bad-type', title: { $html: title }, days: '1' });
      await api.store.repository.putShared({ ...base, token: 'bad-month', title: '달 모양', month: '<script>' });
      await api.store.reloadAll();
    }, { title: XSS_TITLE });

    for (const token of ['bad-long', 'bad-items', 'bad-type', 'bad-month']) {
      await page.goto(`/shared/${token}?debug=1`);
      await debugReady(page);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText(XSS_TITLE.slice(0, 12));
      await expectInert(page, token);
    }
    await page.goto('/explore?tab=shared&debug=1');
    await debugReady(page);
    await expect(page.getByRole('main')).toBeVisible();
    await expectInert(page, '탐색(깨진 payload가 섞인 목록)');
    // 토큰 모양이 틀린 주소도 안전하게 "없음"
    for (const bad of ['%3Cscript%3Ewindow.__xss%3D5%3C%2Fscript%3E', 'a', 'x'.repeat(300), '..%2F..%2Fetc%2Fpasswd', 'preview:%3Cimg%20src%3Dx%3E']) {
      await page.goto(`/shared/${bad}?debug=1`);
      await debugReady(page);
      await expect(page.getByRole('main')).toBeVisible();
      await expectInert(page, `토큰 ${bad.slice(0, 20)}`);
    }
    expect(dialogs).toEqual([]);
  });

  test('내 여행·장소·방문·감상·숙소 이름에 HTML/스크립트가 있어도 모든 화면에서 글자로만 보여요', async ({ page }) => {
    const dialogs = trackDialogs(page);
    await openWith(page, 4, '/');
    await page.evaluate(
      async ({ title, script, svg, link }) => {
        const api = (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, fn: (trip: Rec) => Record<string, unknown>) => unknown; flush: () => Promise<void> } } }).__ttotteona;
        api.store.updateTrip('demo-paris', (trip) => ({
          ...trip,
          name: title,
          lodging: { name: svg.slice(0, 60) },
          themes: [script.slice(0, 20)],
          places: trip.places.map((place: Record<string, unknown>, index: number) => (index === 0 ? { ...place, name: script, note: `${svg}${link}` } : place)),
          visits: [{ id: 'v-xss', title: svg.slice(0, 70), memo: `${title}${script}`, date: trip.startDate, time: '10:00', updatedAt: new Date().toISOString() }],
          notes: [{ date: trip.startDate, text: `${script}\n${title}\n${svg}\n${link}`, updatedAt: new Date().toISOString() }],
        }));
        await api.store.flush();
      },
      { title: XSS_TITLE, script: XSS_SCRIPT, svg: XSS_SVG, link: XSS_LINK },
    );
    const startDate = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; startDate: string }[] } } } }).__ttotteona.store.getState().trips.find((trip) => trip.id === 'demo-paris')!.startDate);

    for (const [label, url, shows] of [
      ['홈', '/?debug=1', XSS_TITLE],
      ['내 여행', '/trips?debug=1', XSS_TITLE],
      ['캘린더', '/calendar?debug=1', null],
      ['여행 계획', '/plan?trip=demo-paris&debug=1', XSS_TITLE],
      ['여행 고치기', '/trips/demo-paris/edit?debug=1', null],
      ['통계', '/stats?debug=1', null],
      ['다이어리', `/diary?trip=demo-paris&date=${startDate}&debug=1`, XSS_SCRIPT],
    ] as const) {
      await stubTiles(page);
      await page.goto(url);
      await debugReady(page);
      await page.waitForLoadState('networkidle');
      if (shows) await expect(page.locator('body')).toContainText(shows);
      await expectInert(page, label);
    }
    // 감상 칸은 값(value)이지 HTML이 아니에요
    await page.goto(`/diary?trip=demo-paris&date=${startDate}&debug=1`);
    await debugReady(page);
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue(new RegExp(XSS_SCRIPT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    expect(dialogs).toEqual([]);
  });
});

// ───────────────────────── 3b) 가져온 백업 ─────────────────────────

function asciiTemp(testInfo: TestInfo, name: string): string {
  return path.join(tmpdir(), `ttotteona-e2e-${process.pid}-${testInfo.workerIndex}-${testInfo.project.name}-${name}`);
}

test.describe('가져온 백업 파일의 이상한 값 (설정 > 계정·보안)', () => {
  test('HTML 이름·javascript: 주소·외부 이미지·__proto__ 키·너무 긴 이름: 걸러내거나 글자로만, 객체 오염 없음', async ({ page }, testInfo) => {
    const dialogs = trackDialogs(page);
    const file = asciiTemp(testInfo, 'odd-backup.json');
    await openWith(page, 1, '/');
    const trip = await page.evaluate(
      ({ title }) => {
        const api = (window as unknown as { __ttotteona: { demoTrips: (n: number) => Rec[] } }).__ttotteona;
        const base = api.demoTrips(1)[0]!;
        const place = base.places[0];
        return {
          ...base,
          id: 'import-odd-1',
          name: title,
          cover: 'https://evil.example/cover.png',
          places: [{ ...place, id: 'pl-odd', name: title, image: 'javascript:alert(1)', url: 'javascript:alert(1)' }, ...base.places.slice(1)],
          schedule: [],
          visits: [],
          notes: [],
        };
      },
      { title: XSS_TITLE },
    );
    const tooLong = { ...trip, id: 'import-odd-2', name: 'ㄱ'.repeat(5000) };
    const backup = JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-15T00:00:00.000Z', trips: [trip, tooLong] }).replace('"trips":[{', '"trips":[{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},');
    writeFileSync(file, backup, 'utf8');
    try {
      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      const card = page.locator('section[aria-labelledby="set-backup"]');
      await page.getByLabel('기록 파일 선택').setInputFiles(file);
      // 이상한 여행 하나는 건너뛰고(이유가 보여요) 나머지는 가져올 수 있어요
      await expect(card).toContainText('건너뜀');
      await card.getByRole('button', { name: '가져오기' }).click();
      await expect(card.getByRole('button', { name: '다른 파일 가져오기' })).toBeVisible();

      const state = await page.evaluate(() => {
        const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; name: string; cover?: string; places: { image?: string; url?: string }[] }[] } } } }).__ttotteona;
        const imported = api.store.getState().trips.find((item) => item.name.startsWith('<img'));
        return {
          ids: api.store.getState().trips.map((item) => item.id),
          cover: imported?.cover,
          image: imported?.places[0]?.image,
          url: imported?.places[0]?.url,
          polluted: ({} as Record<string, unknown>).polluted,
          polluted2: ({} as Record<string, unknown>).polluted2,
          protoClean: Object.keys(Object.prototype).length,
        };
      });
      expect(state.ids.some((id) => id.startsWith('import-odd-2')), '5000자 이름 여행은 들어오지 않아요').toBe(false);
      expect(state.ids.some((id) => id.startsWith('import-odd-1')), '글자만 이상한 여행은 들어와요').toBe(true);
      expect(state.cover ?? '', '외부 커버 이미지 주소가 남지 않아요').not.toMatch(/^https?:/);
      expect(state.image ?? '').not.toMatch(/^(https?|javascript|data):/);
      expect(state.url, 'javascript: 주소가 남지 않아요').toBeUndefined();
      expect(state.polluted).toBeUndefined();
      expect(state.polluted2).toBeUndefined();
      expect(state.protoClean).toBe(0);

      await page.goto('/trips?debug=1');
      await debugReady(page);
      await expect(page.getByRole('main')).toContainText(XSS_TITLE);
      await expectInert(page, '가져온 여행 목록');
      expect(dialogs).toEqual([]);
    } finally {
      rmSync(file, { force: true });
    }
  });

  test('8MB를 넘는 파일은 읽기 전에 거절하고 지금 기록은 그대로예요', async ({ page }, testInfo) => {
    const file = asciiTemp(testInfo, 'huge-backup.json');
    writeFileSync(file, `{"app":"ttotteona","schemaVersion":2,"pad":"${'x'.repeat(8 * 1024 * 1024 + 10)}"}`, 'utf8');
    try {
      await openWith(page, 4, '/settings?tab=security');
      await page.getByLabel('기록 파일 선택').setInputFiles(file);
      await expect(page.locator('section[aria-labelledby="set-backup"]').getByRole('alert')).toContainText('8MB 이하');
      expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(5);
    } finally {
      rmSync(file, { force: true });
    }
  });

  test('다른 앱의 JSON·배열·깊게 중첩된 JSON·미래 버전은 거절하고 크래시하지 않아요', async ({ page }, testInfo) => {
    await openWith(page, 4, '/settings?tab=security');
    const card = page.locator('section[aria-labelledby="set-backup"]');
    const deep = `${'['.repeat(3000)}${']'.repeat(3000)}`;
    const cases: [string, string, RegExp][] = [
      ['other.json', '{"hello":"world"}', /다른 앱 형식/],
      ['array.json', '[1,2,3]', /다른 앱 형식/],
      ['deep.json', deep, /다른 앱 형식|읽지 못했어요/],
      ['future.json', JSON.stringify({ app: 'ttotteona', schemaVersion: 99, exportedAt: '2026-11-15T00:00:00.000Z', trips: [] }), /더 새로운 버전|읽지 못했어요|다른 앱/],
      ['broken.json', '{"app":"ttotteona",', /JSON 기록 파일을 읽지 못했어요/],
    ];
    for (const [name, content, message] of cases) {
      const file = asciiTemp(testInfo, name);
      writeFileSync(file, content, 'utf8');
      try {
        await page.getByLabel('기록 파일 선택').setInputFiles(file);
        await expect(card.getByRole('alert'), name).toContainText(message);
      } finally {
        rmSync(file, { force: true });
      }
    }
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(5);
  });
});
