const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../../../..')] }));
const BASE = 'http://localhost:4310';
async function start() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, locale: 'ko-KR', timezoneId: 'Asia/Seoul', colorScheme: 'light', isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  return { browser, context, page };
}
async function ready(page) {
  await page.waitForFunction(() => { const a = window.__ttotteona; return !!a && a.store.getState().status === 'ready' && typeof a.demoTrips === 'function'; }, null, { timeout: 30000 });
}
async function seed(page, mutate) {
  await page.goto(BASE + '/?debug=1');
  await ready(page);
  await page.evaluate(async (mutateSrc) => {
    const api = window.__ttotteona;
    await api.store.clearAll();
    await api.store.repository.setMeta('first-run-done', true);
    let trips = api.demoTrips(4);
    if (mutateSrc) trips = (0, eval)('(' + mutateSrc + ')')(trips);
    await api.store.importTrips(trips, [], { overwrite: true });
    await api.store.flush?.();
  }, mutate ? mutate.toString() : null);
}
async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForFunction(() => document.fonts.status === 'loaded' && Array.from(document.images).every((i) => i.complete || i.loading === 'lazy'), null, { timeout: 15000 }).catch(() => console.log('settle timeout'));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400)))));
}
async function go(page, p) {
  const url = p.includes('?') ? `${p}&debug=0` : `${p}?debug=0`;
  await page.goto(BASE + url);
  await settle(page);
}
module.exports = { start, seed, go, settle, ready, BASE };
