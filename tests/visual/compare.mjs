/* global document, window, getComputedStyle, localStorage, Image, process, console */
/**
 * 시안 대조 스크립트 (홈 7개 점검 + 화면별 대조 이미지).
 *
 *   npm run build -- --outDir .e2e/4705 --emptyOutDir
 *   npx vite preview --outDir .e2e/4705 --port 4705 --strictPort &
 *   node tests/visual/compare.mjs [--port 4705] [--only home|screens|extra]
 *
 * 만드는 것 (모두 tests/visual/):
 *   compare-home.png (1440×1080), compare-home-1280.png (1280×800),
 *   compare-<화면>.png (1440×900, 왼쪽 시안 · 오른쪽 구현),
 *   dark-*.png, mobile-*.png (구현만)
 * 그리고 홈 측정값을 콘솔에 JSON으로 찍어요. 앱 코드(src/)는 건드리지 않아요.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const REF = join(root, 'docs', 'reference', 'dashboard.png');
const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const PORT = Number(argValue('--port', '4705'));
const ONLY = argValue('--only', 'all');
const BASE = `http://localhost:${PORT}`;

const SCREENS = [
  ['trips', '/trips'],
  ['trips-new', '/trips/new'],
  ['plan', '/plan'],
  ['calendar', '/calendar'],
  ['diary', '/diary'],
  ['explore', '/explore'],
  ['explore-shared', '/explore?tab=shared'],
  ['shared-detail', '/shared/sample-kyoto'],
  ['stats', '/stats'],
  ['settings', '/settings'],
  ['auth', '/auth'],
];

const browser = await chromium.launch();

/** 블루 배경(시안과 같은 분위기)이 뜨도록: 저장된 "지난번"을 sunset으로 두면 이번엔 blue를 골라요. */
async function newContext(viewport, colorScheme = 'light') {
  const context = await browser.newContext({ viewport, colorScheme, locale: 'ko-KR', timezoneId: 'Asia/Seoul', deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('ttotteona:bg', 'sunset');
    } catch {
      /* 저장소를 못 쓰면 그대로 */
    }
  });
  return context;
}

async function seedDemo(context) {
  const page = await context.newPage();
  await page.goto(`${BASE}/?debug=1`);
  await page.waitForFunction(() => {
    const api = window.__ttotteona;
    return !!api && api.store.getState().status === 'ready' && typeof api.demoTrips === 'function';
  });
  await page.evaluate(async () => {
    const api = window.__ttotteona;
    await api.store.clearAll();
    await api.store.repository.setMeta('first-run-done', true);
    await api.store.importTrips(api.demoTrips(4), [], { overwrite: true });
  });
  await page.close();
}

async function open(context, path) {
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
  await page.waitForSelector('main', { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1800); // 레이지 청크·지도·배경 페이드(600ms)
  page.problems = problems;
  return page;
}

/** 시안 옆에 구현을 붙인 이미지: 높이를 맞추고 시안을 같은 높이로 늘려요. */
async function sideBySide(oursBuffer, outPath, height) {
  const refB64 = readFileSync(REF).toString('base64');
  const oursB64 = oursBuffer.toString('base64');
  const refW = Math.round((789 / 592) * height);
  const oursW = await measureWidth(oursBuffer);
  const page = await browser.newPage({ viewport: { width: refW + oursW + 8, height } });
  await page.setContent(
    `<body style="margin:0;background:#fff;display:flex;gap:8px"><img style="height:${height}px;width:${refW}px" src="data:image/png;base64,${refB64}"><img style="height:${height}px;width:${oursW}px" src="data:image/png;base64,${oursB64}"></body>`,
  );
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.screenshot({ path: outPath });
  await page.close();
}
function measureWidth(buffer) {
  // PNG IHDR: 폭은 바이트 16~19
  return buffer.readUInt32BE(16);
}

/** 스크린샷 버퍼에서 영역별 휘도 평균·표준편차 (브라우저 캔버스로 읽어요) */
async function lumaStats(buffer, rects) {
  const page = await browser.newPage();
  const b64 = buffer.toString('base64');
  const result = await page.evaluate(
    async ({ b64: data, rects: rs }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return rs.map(([x, y, w, h]) => {
        const d = ctx.getImageData(Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
        let n = 0, sum = 0, sum2 = 0, r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          sum += l;
          sum2 += l * l;
          r += d[i]; g += d[i + 1]; b += d[i + 2];
          n++;
        }
        const mean = sum / n;
        return { mean: +mean.toFixed(1), std: +Math.sqrt(Math.max(0, sum2 / n - mean * mean)).toFixed(1), rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)] };
      });
    },
    { b64, rects },
  );
  await page.close();
  return result;
}

/** 시안 이미지 직접 측정 (789×592): 셸 안쪽 가장자리 띠 vs 셸 밖 띠 */
async function referenceGlass() {
  const buf = readFileSync(REF);
  const rects = [
    [44, 135, 30, 350], // 셸 안 왼쪽 띠(카드 밖)
    [716, 135, 28, 350], // 셸 안 오른쪽 띠
    [2, 135, 30, 350], // 셸 밖 왼쪽
    [754, 135, 30, 350], // 셸 밖 오른쪽
  ];
  const s = await lumaStats(buf, rects);
  return { shellInnerLeft: s[0], shellInnerRight: s[1], outsideLeft: s[2], outsideRight: s[3] };
}

/** 홈 측정 (브라우저 안) */
function measureHome() {
  const num = (v) => +v.toFixed(2);
  const secs = ['home-account', 'home-calendar', 'home-next', 'home-past', 'home-map'].map((id) => {
    const h = document.getElementById(id);
    const card = h?.closest('section,article,div[class*="card"],[aria-labelledby]');
    const el = h ? h.closest(`[aria-labelledby="${id}"]`) || card : null;
    if (!el) return { id, missing: true };
    const r = el.getBoundingClientRect();
    return { id, x: num(r.x), y: num(r.y), w: num(r.width), h: num(r.height) };
  });
  const [acc, cal, next, past, map] = secs;
  const ok = secs.every((s) => !s.missing);
  const doc = document.documentElement;
  const shell = document.querySelector('header')?.parentElement;
  const sr = shell?.getBoundingClientRect();
  const out = { cards: secs, scroll: { scrollHeight: doc.scrollHeight, innerHeight: window.innerHeight, scrollWidth: doc.scrollWidth, innerWidth: window.innerWidth } };
  if (ok) {
    out.row1 = { ratio: [1, num(cal.w / acc.w), num(next.w / acc.w)], target: [1, 1.7, 1.35] };
    out.row2 = { ratio: [1, num(map.w / past.w)], target: [1, 2.03] };
    const h1 = Math.max(acc.h, cal.h, next.h);
    const h2 = Math.max(past.h, map.h);
    out.rowHeights = { row1: num(h1), row2: num(h2), row1Pct: num((h1 / (h1 + h2)) * 100), row2Pct: num((h2 / (h1 + h2)) * 100), target: [43, 57] };
  }
  if (sr) out.shell = { x: num(sr.x), y: num(sr.y), w: num(sr.width), h: num(sr.height), widthPct: num((sr.width / window.innerWidth) * 100) };
  const cs = shell ? getComputedStyle(shell) : null;
  if (cs) out.shellStyle = { background: cs.backgroundColor, backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter, boxShadow: cs.boxShadow, border: cs.border, radius: cs.borderRadius };
  // 카드 그림자·테두리 (규칙 3: 그림자는 셸에만)
  out.cardChrome = secs.map((s) => {
    const el = document.getElementById(s.id)?.closest(`[aria-labelledby="${s.id}"]`);
    if (!el) return null;
    const c = getComputedStyle(el);
    return { id: s.id, boxShadow: c.boxShadow, border: `${c.borderTopWidth} ${c.borderTopStyle}`, bg: c.backgroundColor, radius: c.borderTopLeftRadius, filter: c.backdropFilter };
  });
  // 존재 점검
  const q = (sel, scope = document) => scope.querySelectorAll(sel).length;
  const calEl = document.getElementById('home-calendar')?.closest('[aria-labelledby]');
  const nextEl = document.getElementById('home-next')?.closest('[aria-labelledby]');
  const pastEl = document.getElementById('home-past')?.closest('[aria-labelledby]');
  const mapEl = document.getElementById('home-map')?.closest('[aria-labelledby]');
  out.presence = {
    calendarChips: calEl ? q('a', calEl) : 0,
    calendarThumbImgs: calEl ? q('img, [style*="background-image"], canvas, svg image', calEl) : 0,
    nextTagsAndLinks: nextEl ? [...nextEl.querySelectorAll('a,button,span')].map((e) => e.textContent.trim()).filter((t) => t && t.length < 14).slice(0, 14) : [],
    nextSvgs: nextEl ? q('svg', nextEl) : 0,
    nextImgs: nextEl ? q('img', nextEl) : 0,
    stack3d: pastEl ? [...pastEl.querySelectorAll('*')].filter((e) => /perspective|3d/.test(getComputedStyle(e).transform + getComputedStyle(e).perspective + getComputedStyle(e).transformStyle) || getComputedStyle(e).perspective !== 'none').length : 0,
    stackCards: pastEl ? q('a, [class*="stack"] > *', pastEl) : 0,
    hatchPattern: q('pattern#ttn-hatch'),
    hatchedPaths: mapEl ? [...mapEl.querySelectorAll('path')].filter((p) => (p.getAttribute('fill') || getComputedStyle(p).fill).includes('hatch')).length : 0,
    visitedPaths: mapEl ? [...mapEl.querySelectorAll('path')].filter((p) => !getComputedStyle(p).fill.includes('url') && /rgb\(24[0-9], 18[0-9], 2[0-3][0-9]\)/.test(getComputedStyle(p).fill)).length : 0,
    mapStats: mapEl ? [...mapEl.querySelectorAll('dd,dt,strong,b,span,p')].map((e) => e.textContent.trim()).filter((t) => /^\d/.test(t) || /일|나라|국가|도시|계획/.test(t)).slice(0, 8) : [],
  };
  return out;
}

/** 강조색·서체 사용처 (브라우저 안) */
function measureColorsAndFont() {
  const probe = (cssVar) => {
    const e = document.createElement('i');
    e.style.cssText = `position:absolute;visibility:hidden;color:var(${cssVar})`;
    document.body.appendChild(e);
    const c = getComputedStyle(e).color;
    e.remove();
    return c;
  };
  const parse = (s) => {
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(s || '');
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  const tokens = { pink: '--pink', 'pink-ink': '--pink-ink', lime: '--lime', 'lime-soft': '--lime-soft', 'lime-ink': '--lime-ink' };
  const tok = Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, parse(probe(v))]));
  const near = (c) => {
    if (!c) return null;
    for (const [k, t] of Object.entries(tok)) if (t && Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2]) <= 14) return k;
    return null;
  };
  const where = (el) => {
    const sec = el.closest('[aria-labelledby]');
    if (sec) return document.getElementById(sec.getAttribute('aria-labelledby'))?.textContent?.trim() || sec.getAttribute('aria-labelledby');
    if (el.closest('header')) return '(상단 바)';
    return '(본문)';
  };
  const uses = new Map();
  const fonts = new Map();
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const ownText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    const label = (ownText || el.getAttribute('aria-label') || el.tagName.toLowerCase()).slice(0, 24);
    const add = (kind, color) => {
      const t = near(color);
      if (!t) return;
      const key = `${where(el)} | ${kind}:${t} | ${label}`;
      uses.set(key, (uses.get(key) || 0) + 1);
    };
    if (ownText) add('글자', parse(cs.color));
    const bg = cs.backgroundColor;
    if (bg && !/rgba\(0, 0, 0, 0\)/.test(bg)) {
      const p = parse(bg);
      if (p) add('배경', p);
    }
    if (el instanceof window.SVGElement && ['path', 'rect', 'circle', 'polygon', 'line'].includes(el.tagName.toLowerCase())) {
      add('SVG채움', parse(cs.fill));
      add('SVG선', parse(cs.stroke));
    }
    if (ownText && /Gamja Flower/i.test(cs.fontFamily.split(',')[0])) {
      const key = `${where(el)} | ${ownText.slice(0, 30)} | ${cs.fontSize}`;
      fonts.set(key, (fonts.get(key) || 0) + 1);
    }
  }
  // 11px 미만 글자
  const tiny = [...all]
    .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 11)
    .map((el) => el.textContent.trim().slice(0, 20));
  return {
    tokens: Object.fromEntries(Object.entries(tok).map(([k, v]) => [k, v ? v.join(',') : null])),
    accentUses: [...uses.keys()].slice(0, 80),
    displayFont: [...fonts.keys()].slice(0, 60),
    displayFontLoaded: document.fonts.check("16px 'Gamja Flower'"),
    tinyText: tiny.slice(0, 10),
  };
}

/** 레이아웃 요약 (화면 비교용): 제목 줄·카드 수·그림자 */
function measureScreen() {
  const main = document.querySelector('main');
  const heads = [...document.querySelectorAll('h1,h2')].map((h) => `${h.tagName}:${h.textContent.trim().slice(0, 24)}@${Math.round(parseFloat(getComputedStyle(h).fontSize))}px`);
  const doc = document.documentElement;
  const cardsWithShadow = [...(main?.querySelectorAll('*') ?? [])].filter((e) => {
    const c = getComputedStyle(e);
    return c.boxShadow !== 'none' && !e.matches('button,a,input,select,textarea,[role=tab]');
  }).length;
  const imgs = main ? main.querySelectorAll('img,svg,canvas').length : 0;
  const longParas = main ? [...main.querySelectorAll('p')].filter((p) => p.textContent.trim().length > 45).map((p) => p.textContent.trim().slice(0, 40)) : [];
  return {
    headings: heads.slice(0, 8),
    scrollH: doc.scrollHeight,
    innerH: window.innerHeight,
    hScroll: doc.scrollWidth > window.innerWidth,
    mediaNodes: imgs,
    nonControlShadows: cardsWithShadow,
    longParagraphs: longParas.slice(0, 6),
  };
}

// ---------------------------------------------------------------- 홈
async function runHome() {
  const out = {};
  for (const [name, vp, file] of [
    ['1440x1080', { width: 1440, height: 1080 }, 'compare-home.png'],
    ['1280x800', { width: 1280, height: 800 }, 'compare-home-1280.png'],
  ]) {
    const context = await newContext(vp);
    await seedDemo(context);
    const page = await open(context, '/');
    const m = await page.evaluate(measureHome);
    const cf = await page.evaluate(measureColorsAndFont);
    const shot = await page.screenshot();
    await sideBySide(shot, join(here, file), vp.height);

    // 셸 너머 배경: 카드를 숨기고 (1) 그대로 (2) 셸 유리를 끈 상태를 비교
    await page.addStyleTag({ content: 'main > * { visibility: hidden !important; }' });
    const withShell = await page.screenshot();
    await page.evaluate(() => {
      const shell = document.querySelector('header').parentElement;
      shell.style.setProperty('background', 'none', 'important');
      shell.style.setProperty('backdrop-filter', 'none', 'important');
      shell.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
      shell.style.setProperty('border', 'none', 'important');
      shell.style.setProperty('box-shadow', 'none', 'important');
    });
    const noShell = await page.screenshot();
    const sr = m.shell;
    const body = [sr.x + 40, sr.y + 90, sr.w - 80, sr.h - 140];
    const outside = [2, sr.y + 90, Math.max(6, sr.x - 6), sr.h - 140];
    const [a, b, o] = await lumaStats(withShell, [body, body, outside]).then(async (first) => {
      const second = await lumaStats(noShell, [body]);
      return [first[0], second[0], first[2]];
    });
    m.glass = {
      shellBodyWithGlass: a,
      sameRegionWithoutGlass: b,
      outsideShellMargin: o,
      stdRetained: +(a.std / Math.max(0.1, b.std)).toFixed(2),
      meanShift: +(a.mean - b.mean).toFixed(1),
    };
    await page.close();
    await context.close();
    out[name] = { ...m, accents: cf, consoleProblems: page.problems };
  }
  out.referenceGlass = await referenceGlass();
  console.log(JSON.stringify(out, null, 1));
}

// ---------------------------------------------------------------- 화면별
async function runScreens() {
  const context = await newContext({ width: 1440, height: 900 });
  await seedDemo(context);
  const report = {};
  for (const [name, path] of SCREENS) {
    const page = await open(context, path);
    const info = await page.evaluate(measureScreen);
    const cf = await page.evaluate(measureColorsAndFont);
    const shot = await page.screenshot();
    await sideBySide(shot, join(here, `compare-${name}.png`), 900);
    report[name] = { path, ...info, accentUses: cf.accentUses.slice(0, 14), displayFont: cf.displayFont.slice(0, 14), tinyText: cf.tinyText, consoleProblems: page.problems };
    await page.close();
  }
  await context.close();
  console.log(JSON.stringify(report, null, 1));
}

// ---------------------------------------------------------------- 다크·모바일
async function runExtra() {
  const report = {};
  const dark = await newContext({ width: 1440, height: 900 }, 'dark');
  await seedDemo(dark);
  for (const [name, path] of [['home', '/'], ['plan', '/plan'], ['stats', '/stats'], ['diary', '/diary']]) {
    const page = await open(dark, path);
    await page.screenshot({ path: join(here, `dark-${name}.png`) });
    report[`dark-${name}`] = { ...(await page.evaluate(measureScreen)), consoleProblems: page.problems };
    await page.close();
  }
  await dark.close();
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await mobile.addInitScript(() => localStorage.setItem('ttotteona:bg', 'sunset'));
  await seedDemo(mobile);
  for (const [name, path] of [['home', '/'], ['diary', '/diary'], ['plan', '/plan']]) {
    const page = await open(mobile, path);
    await page.screenshot({ path: join(here, `mobile-${name}.png`), fullPage: true });
    report[`mobile-${name}`] = { ...(await page.evaluate(measureScreen)), consoleProblems: page.problems };
    await page.close();
  }
  await mobile.close();
  console.log(JSON.stringify(report, null, 1));
}

try {
  if (ONLY === 'all' || ONLY === 'home') await runHome();
  if (ONLY === 'all' || ONLY === 'screens') await runScreens();
  if (ONLY === 'all' || ONLY === 'extra') await runExtra();
} finally {
  await browser.close();
}
