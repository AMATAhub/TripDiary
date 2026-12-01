// App Store(iPhone) 스크린샷 합성. Play 세트(../../play-assets/scripts/compose.cjs)와 같은 문구 띠 모양을 화면 크기에 맞춰 늘려요.
// 사용: node compose.cjs <원본 폴더> <출력 폴더> <CSS 너비> <CSS 높이> [이름…]
//   예) node compose.cjs shots-69 .../app-store-assets/iphone-6.9 440 956
//   Play 01 다시 만들기: node compose.cjs shots-play .../play-assets 360 640 play
// 배율 3으로 찍어요 → 440×956=1320×2868, 428×926=1284×2778, 360×640=1080×1920.
const path = require('path');
const fs = require('fs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../../../..')] }));
const SHOTS = [
  ['01-home', 'raw-home', '여행 한눈에 보기'],
  ['02-photo-map', 'raw-preview', '사진 속 길이 지도로'],
  ['03-diary-route', 'raw-route', '다녀온 길을 다이어리에'],
  ['04-location-notice', 'raw-notice-top', '위치가 없으면 알려드려요'],
  ['05-explore', 'raw-explore', '이번 달 어디 갈까요'],
  ['06-plan', 'raw-plan', '일정은 가볍게 짜요'],
  ['07-packing-flights', 'raw-packing', '준비물과 항공편 한 곳에'],
  ['08-expenses', 'raw-expenses', '경비도 나눠서 정산'],
];
const [SRC, OUT, W0, H0, ...rest] = process.argv.slice(2);
const W = Number(W0), H = Number(H0);
const play = rest.includes('play');
const only = rest.filter((r) => r !== 'play');
fs.mkdirSync(OUT, { recursive: true });
const dataUri = (p, type) => `data:${type};base64,${fs.readFileSync(p).toString('base64')}`;
const FONT = '<link rel="stylesheet" href="/fonts/pretendard.css">';
const base = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:100%;height:100%}body{background:#eaf4fb;color:#182838;font-family:'Pretendard Variable',sans-serif;overflow:hidden;word-break:keep-all}`;

// Play(360×640)와 같은 값이 k=1이에요. 세로가 긴 iPhone은 띠와 화면을 조금 키우고 남는 높이를 앱 화면에 줘요.
function layout() {
  if (play) return { k: 1, cap: 124, top: 128, h: 490 };
  const k = W / 360;
  const cap = Math.round(140 * k);
  const top = cap + Math.round(4 * k);
  return { k, cap, top, h: H - top - Math.round(30 * k) };
}
function shotHtml(img, caption) {
  const { k, cap, top, h } = layout();
  const px = (v) => `${(v * k).toFixed(2)}px`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">${FONT}<style>${base}
  .wrap{position:relative;width:${W}px;height:${H}px;overflow:hidden}
  .blob{position:absolute;border-radius:50%;background:#dcebf6}
  .cap{position:absolute;top:0;left:0;right:0;height:${cap}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${px(12)}}
  .bar{width:${px(34)};height:${px(6)};border-radius:${px(3)};background:#c7469c}
  .cap h1{font-size:${px(29)};font-weight:800;letter-spacing:-0.02em;text-align:center;line-height:1.2}
  .shot{position:absolute;left:50%;top:${top}px;transform:translateX(-50%);height:${h}px;aspect-ratio:${W}/${H};border-radius:${px(22)};overflow:hidden;box-shadow:0 ${px(10)} ${px(30)} rgb(24 40 56 / .18),0 0 0 1px rgb(24 40 56 / .08)}
  .shot img{display:block;width:100%;height:100%}
  </style></head><body><div class="wrap">
  <div class="blob" style="width:${px(260)};height:${px(260)};left:${px(-120)};top:${(300 / 640) * H}px"></div>
  <div class="blob" style="width:${px(200)};height:${px(200)};right:${px(-90)};top:${px(60)}"></div>
  <div class="cap"><div class="bar"></div><h1>${caption}</h1></div>
  <div class="shot"><img src="${img}"></div></div></body></html>`;
}

(async () => {
  const browser = await chromium.launch();
  for (const [name, raw, caption] of SHOTS) {
    if (only.length && !only.some((o) => name.startsWith(o) || raw === o)) continue;
    const src = `${SRC}/${raw}.png`;
    if (!fs.existsSync(src)) { console.log('skip (no raw)', name); continue; }
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    await page.route('**/__wrap.html', (r) => r.fulfill({ body: shotHtml(dataUri(src, 'image/png'), caption), contentType: 'text/html; charset=utf-8' }));
    await page.goto('http://localhost:4310/__wrap.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await page.evaluate(() => document.fonts.ready);
    const fam = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
    if (!fam.some((f) => f.includes('Pretendard'))) throw new Error('Pretendard not loaded for ' + name);
    const out = `${OUT}/screenshot-${name}.png`;
    await page.screenshot({ path: out });
    console.log('saved', out);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
