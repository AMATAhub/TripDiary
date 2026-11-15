/* global PerformanceObserver */
// 대표 조작의 반응 시간(이벤트 → 다음 화면 칠하기, Event Timing duration)을 한 번씩 재요.
// 모바일 에뮬레이션(390×844) + CPU 4배 감속, 데모 여행 4개. preview가 떠 있어야 해요.
//   PERF_NEW=http://localhost:4920 node tests/perf/interactions.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.PERF_NEW ?? 'http://localhost:4206';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
await page.goto(`${BASE}/?debug=1`);
await page.waitForFunction(() => window.__ttotteona?.demoTrips);
await page.evaluate(async () => { const w = window.__ttotteona; await w.store.importTrips(w.demoTrips(4), [], { overwrite: true }); await w.store.flush(); });
const cdp = await ctx.newCDPSession(page);

async function measure(name, path, prepare, act) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.goto(`${BASE}${path}`);
  await page.waitForTimeout(2500);
  if (prepare) await prepare();
  await page.evaluate(() => {
    window.__ev = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.interactionId) window.__ev.push({ name: e.name, d: e.duration }); }).observe({ type: 'event', durationThreshold: 16 });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await act();
  await page.waitForTimeout(800);
  const ev = await page.evaluate(() => window.__ev);
  const worst = ev.reduce((m, e) => Math.max(m, e.d), 0);
  console.log(`${name.padEnd(28)} ${worst ? `${Math.round(worst)}ms` : '<16ms'}  ${ev.map((e) => `${e.name}:${Math.round(e.d)}`).join(' ')}`);
}

await measure('홈: 지역 둘러보기 다음 ›', '/', null, () => page.getByRole('button', { name: '다음 장소' }).click());
await measure('홈: 메뉴 "내 여행"', '/', null, () => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '내 여행' }).click());
await measure('계획: 일정 위로', '/plan?trip=demo-paris&debug=1', () => page.getByRole('tab', { name: /날짜별 일정/ }).click(), () => page.getByRole('button', { name: /위로$/ }).and(page.locator(':not([disabled])')).first().click());
await measure('계획: 일정 지우기', '/plan?trip=demo-paris&debug=1', () => page.getByRole('tab', { name: /날짜별 일정/ }).click(), () => page.getByRole('button', { name: /일정 지우기$/ }).first().click());
await browser.close();
