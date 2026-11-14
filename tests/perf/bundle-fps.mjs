// 초기 번들(첫 화면 네트워크)과 모바일 에뮬레이션 스크롤 fps를 재요. preview가 떠 있어야 해요(기본 4206).
// 환경 변수: PERF_NEW(주소), PERF_CPU(CPU 감속 배수, 기본 4), PERF_PATHS(쉼표로 구분한 경로, 기본 전체),
//            PERF_OUT(결과 폴더, 기본 test-results/perf), PERF_SKIP_BUNDLE=1(번들 측정 건너뛰기)
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import fs from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.PERF_NEW ?? 'http://localhost:4206';
const cpu = Number(process.env.PERF_CPU ?? 4);
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const phone = { ...devices['Pixel 5'], locale: 'ko-KR', timezoneId: 'Asia/Seoul' };

// 3. 번들: 홈 첫 방문(빈 프로필)에서 실제로 받은 파일.
if (!process.env.PERF_SKIP_BUNDLE) {
  const ctx = await browser.newContext(phone); const page = await ctx.newPage();
  const files = []; page.on('response', async (r) => {
    try { const b = await r.body(); files.push({ url: r.url().replace(BASE, ''), type: r.request().resourceType(), raw: b.length, gz: zlib.gzipSync(b).length, enc: r.headers()['content-encoding'] ?? '-' }); } catch { /* 응답 본문을 못 읽으면 건너뛰어요 */ }
  });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const sum = (f) => f.reduce((s, x) => s + x.gz, 0);
  const js = files.filter((f) => f.url.endsWith('.js')); const fonts = files.filter((f) => /woff2?$/.test(f.url));
  console.log('JS files', js.length, 'gzip bytes', sum(js), 'raw', js.reduce((s, x) => s + x.raw, 0));
  js.sort((a, b) => b.gz - a.gz).forEach((f) => console.log('  ', f.url, f.gz, f.enc));
  console.log('fonts', fonts.length, 'woff2 bytes', fonts.reduce((s, x) => s + x.raw, 0), fonts.map((f) => f.url.split('/').pop() + ':' + f.raw).join(' '));
  console.log('css', files.filter((f) => f.url.endsWith('.css')).map((f) => f.url + ':' + f.gz).join(' '));
  console.log('img', files.filter((f) => f.type === 'image').map((f) => f.url + ':' + f.raw).join(' '));
  console.log('leaflet/geo in initial:', files.filter((f) => /leaflet|TileMap|WorldMap|geo\/|topojson|d3-geo|countries-/.test(f.url)).map((f) => f.url));
  console.log('all other:', files.filter((f) => !/\.(js|css|woff2?)$/.test(f.url) && f.type !== 'image').map((f) => f.url));
  await ctx.close();
}

// 4. fps
async function fps(path, { glass, seed50 }) {
  const ctx = await browser.newContext(phone); const page = await ctx.newPage();
  await page.goto(`${BASE}/?debug=1`);
  await page.waitForFunction(() => window.__ttotteona?.demoTrips, null, { timeout: 20000 });
  await page.evaluate(async (n) => { const w = window.__ttotteona; await w.store.importTrips(w.demoTrips(n), [], { overwrite: true }); await w.store.flush(); }, seed50 ? 50 : 4);
  await page.goto(`${BASE}${path}`); await page.waitForTimeout(2500);
  if (!glass) await page.evaluate(() => { document.documentElement.dataset.glass = 'off'; });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate(() => { window.__f = []; let l = performance.now(); const t = (n) => { window.__f.push(n - l); l = n; window.__raf = requestAnimationFrame(t); }; window.__raf = requestAnimationFrame(t); });
  const h = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const dist = Math.min(h, 6000);
  for (let i = 0; i < 4; i++) { // 아래로·위로 2번
    await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: i % 2 ? 150 : 700, yDistance: (i % 2 ? 1 : -1) * Math.min(dist, 3000), speed: 1500, gestureSourceType: 'touch' });
    await page.waitForTimeout(300);
  }
  const f = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__f.slice(1); });
  await ctx.close();
  const s = [...f].sort((a, b) => a - b); const total = f.reduce((a, b) => a + b, 0);
  return { scrollable: h, frames: f.length, avgFps: +(1000 * f.length / total).toFixed(1), p95ms: +s[Math.floor(s.length * .95)].toFixed(1), worstMs: +s.at(-1).toFixed(1), over33ms: f.filter((x) => x > 33.4).length };
}
const out = {};
const PATHS = process.env.PERF_PATHS ? process.env.PERF_PATHS.split(',') : ['/trips', '/plan', '/diary', '/calendar', '/'];
const OUT_DIR = process.env.PERF_OUT ?? 'test-results/perf';
for (const p of PATHS) for (const seed50 of [true, false]) for (const glass of [true, false]) {
  const k = `${p} trips=${seed50 ? 50 : 5} glass=${glass ? 'on' : 'off'} cpu=${cpu}x`;
  out[k] = await fps(p, { glass, seed50 }); console.log(k, JSON.stringify(out[k]));
}
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(`${OUT_DIR}/bundle-fps.json`, JSON.stringify(out, null, 2));
await browser.close();
