import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
import lighthouse from 'lighthouse';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const NEW = 'http://localhost:4662';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-'));
const ctx = await chromium.launchPersistentContext(dir, { headless: true, executablePath: chromium.executablePath(), args: ['--no-sandbox', '--remote-debugging-port=9334'] });
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(`${NEW}/?debug=1`);
await page.waitForFunction(() => window.__ttotteona?.demoTrips);
await page.evaluate(async () => { const w = window.__ttotteona; await w.store.importTrips(w.demoTrips(4), [], { overwrite: true }); await w.store.flush(); });
const cdp = await ctx.newCDPSession(page); await cdp.send('Network.clearBrowserCache'); await page.goto('about:blank');
const r = await lighthouse(`${NEW}/diary`, { port: 9334, output: 'json', logLevel: 'error', onlyCategories: ['performance'], disableStorageReset: true, throttlingMethod: process.env.TM ?? 'simulate' });
{const d=r.lhr.audits.metrics.details.items[0];console.log(process.env.TM,'lcp',Math.round(r.lhr.audits['largest-contentful-paint'].numericValue),'fcp',Math.round(r.lhr.audits['first-contentful-paint'].numericValue),'obsLCP',Math.round(d.observedLargestContentfulPaint));}
await ctx.close(); process.exit(0);
