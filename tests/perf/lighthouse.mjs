// Lighthouse 모바일 프리셋(기본값)으로 새 앱과 원본을 재요. 사용법:
//   node tests/perf/lighthouse.mjs [시나리오 접두어]   (예: `new` = 새 앱만, `new-home` = 홈만)
// 새 앱은 먼저 빌드해 preview로 띄워 둬야 해요. 기본 주소는 4206이고 환경 변수로 바꿔요:
//   PERF_NEW=http://localhost:4401  재는 주소
//   PERF_OUT=test-results/perf      보고서 폴더
//   PERF_RUNS=3                     시나리오마다 몇 번 재서 중앙값을 낼지
//   PERF_CDP_PORT=9333              Lighthouse가 붙는 원격 디버깅 포트(동시에 여러 명이 재면 다르게)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import lighthouse from 'lighthouse';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const NEW = process.env.PERF_NEW ?? 'http://localhost:4206';
const LEGACY_PORT = Number(process.env.PERF_LEGACY_PORT ?? 42060);
const RUNS = Number(process.env.PERF_RUNS ?? 3);
const OUT = path.resolve(process.env.PERF_OUT ?? 'test-results/perf');
fs.mkdirSync(OUT, { recursive: true });

const legacyDir = path.resolve('legacy');
const legacyServer = http.createServer((req, res) => {
  const file = path.join(legacyDir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(buf);
  });
}).listen(LEGACY_PORT);

const LEGACY = `http://localhost:${LEGACY_PORT}`;
const scenarios = [
  { id: 'new-home-first', url: `${NEW}/` },
  { id: 'new-home-demo', url: `${NEW}/`, seed: true },
  { id: 'new-plan-demo', url: `${NEW}/plan`, seed: true },
  { id: 'new-diary-demo', url: `${NEW}${process.env.PERF_PATH ?? '/diary'}`, seed: true },
  { id: 'new-stats-demo', url: `${NEW}/stats`, seed: true },
  { id: 'new-plan-first', url: `${NEW}/plan` },
  { id: 'new-diary-first', url: `${NEW}/diary` },
  { id: 'new-stats-first', url: `${NEW}/stats` },
  { id: 'old-home', url: `${LEGACY}/ttotteona-ux-review.html#/` },
  { id: 'old-plan', url: `${LEGACY}/ttotteona-ux-review.html#/plan` },
  { id: 'old-diary', url: `${LEGACY}/ttotteona-ux-review.html#/diary` },
];
const only = process.argv[2];

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const PORT = Number(process.env.PERF_CDP_PORT ?? 9333);

/** LCP 요소의 HTML 조각 (Lighthouse 버전에 따라 위치가 달라요) */
function lcpSnippet(a) {
  const items = a['lcp-breakdown-insight']?.details?.items ?? [];
  return items.find((item) => item.type === 'node')?.snippet;
}

async function runOne(sc, i) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    executablePath: chromium.executablePath(),
    args: ['--no-sandbox', `--remote-debugging-port=${PORT}`],
  });
  try {
    if (sc.seed) {
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      await page.goto(`${NEW}/?debug=1`);
      await page.waitForFunction(() => window.__ttotteona?.demoTrips, null, { timeout: 20000 });
      await page.evaluate(async () => {
        const w = window.__ttotteona;
        await w.store.importTrips(w.demoTrips(4), [], { overwrite: true });
        await w.store.flush();
      });
      // PERF_WARM=1: 같은 화면을 한 번 열어 첫 화면 사진 힌트(src/app/lcpHint.ts)를 적어 둬요 = "다시 찾아온 사용자" 측정
      if (process.env.PERF_WARM) {
        await page.goto(sc.url);
        await page.waitForFunction(() => !!localStorage.getItem('ttotteona:lcp'), null, { timeout: 20000 });
      }
      if (process.env.PERF_NOFONTSEEN) await page.evaluate(() => localStorage.removeItem('ttotteona:fonts'));
      // 저장 데이터는 남기고 HTTP 캐시만 비워서 전송량이 콜드 로드 기준이 되게 해요.
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.clearBrowserCache');
      await page.goto('about:blank');
    }
    const r = await lighthouse(sc.url, {
      port: PORT, output: 'json', logLevel: 'error',
      onlyCategories: ['performance', 'accessibility'],
      disableStorageReset: !!sc.seed,
    });
    fs.writeFileSync(path.join(OUT, `${sc.id}-run${i + 1}.json`), r.report);
    const l = r.lhr; const a = l.audits;
    return {
      perf: Math.round(l.categories.performance.score * 100),
      a11y: Math.round(l.categories.accessibility.score * 100),
      lcp: a['largest-contentful-paint'].numericValue,
      cls: a['cumulative-layout-shift'].numericValue,
      tbt: a['total-blocking-time'].numericValue,
      tti: a.interactive?.numericValue,
      lcpEl: a['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet ?? lcpSnippet(a),
      fcp: a['first-contentful-paint'].numericValue,
      si: a['speed-index'].numericValue,
      bytes: a['total-byte-weight'].numericValue,
      js: (a['network-requests'].details?.items ?? []).filter((x) => x.resourceType === 'Script').reduce((s, x) => s + (x.transferSize ?? 0), 0),
      runtimeError: l.runtimeError?.message,
    };
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const summary = {};
for (const sc of scenarios) {
  if (only && !sc.id.startsWith(only)) continue;
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await runOne(sc, i));
  const med = {};
  for (const k of Object.keys(runs[0])) if (typeof runs[0][k] === 'number') med[k] = median(runs.map((r) => r[k]));
  summary[sc.id] = { median: med, runs };
  console.log(sc.id, JSON.stringify(med));
}
fs.writeFileSync(path.join(OUT, `summary${only ? '-' + only : ''}.json`), JSON.stringify(summary, null, 2));
legacyServer.close();
process.exit(0);
