const path = require('path');
const fs = require('fs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../../../..')] }));
const OUT = path.resolve(__dirname, '..');
const ROOT = path.resolve(__dirname, '../../../..');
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
const dataUri = (p, type) => `data:${type};base64,${fs.readFileSync(p).toString('base64')}`;
const FONT = '<link rel="stylesheet" href="/fonts/pretendard.css">';
const base = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:100%;height:100%}body{background:#eaf4fb;color:#182838;font-family:'Pretendard Variable',sans-serif;overflow:hidden;word-break:keep-all}`;

function shotHtml(img, caption) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">${FONT}<style>${base}
  .wrap{position:relative;width:360px;height:640px;overflow:hidden}
  .blob{position:absolute;border-radius:50%;background:#dcebf6}
  .cap{position:absolute;top:0;left:0;right:0;height:124px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
  .bar{width:34px;height:6px;border-radius:3px;background:#c7469c}
  .cap h1{font-size:29px;font-weight:800;letter-spacing:-0.02em;text-align:center;line-height:1.2}
  .shot{position:absolute;left:50%;top:128px;transform:translateX(-50%);height:490px;aspect-ratio:1080/1920;border-radius:22px;overflow:hidden;box-shadow:0 10px 30px rgb(24 40 56 / .18),0 0 0 1px rgb(24 40 56 / .08)}
  .shot img{display:block;width:100%;height:100%}
  </style></head><body><div class="wrap">
  <div class="blob" style="width:260px;height:260px;left:-120px;top:300px"></div>
  <div class="blob" style="width:200px;height:200px;right:-90px;top:60px"></div>
  <div class="cap"><div class="bar"></div><h1>${caption}</h1></div>
  <div class="shot"><img src="${img}"></div></div></body></html>`;
}

function featureHtml(logo, img) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">${FONT}<style>${base}
  .wrap{position:relative;width:1024px;height:500px;overflow:hidden;background:#dcebf6}
  .blob{position:absolute;border-radius:50%}
  .left{position:absolute;left:72px;top:0;bottom:0;width:520px;display:flex;flex-direction:column;justify-content:center;gap:22px}
  .logo{height:74px;width:auto;align-self:flex-start}
  h1{font-size:50px;font-weight:800;letter-spacing:-0.03em;line-height:1.18}
  h1 em{font-style:normal;color:#c7469c}
  p{font-size:23px;font-weight:500;color:#33485c;letter-spacing:-0.01em}
  .phone{position:absolute;right:92px;top:44px;width:282px;height:500px;border-radius:30px 30px 0 0;overflow:hidden;background:#fff;box-shadow:0 18px 40px rgb(24 40 56 / .22),0 0 0 6px #182838}
  .phone img{display:block;width:100%}
  </style></head><body><div class="wrap">
  <div class="blob" style="width:420px;height:420px;right:-60px;top:-40px;background:#eaf4fb"></div>
  <div class="blob" style="width:180px;height:180px;left:-70px;bottom:-80px;background:#eaf4fb"></div>
  <div class="blob" style="width:22px;height:22px;left:520px;top:70px;background:#f9cfee"></div>
  <div class="blob" style="width:14px;height:14px;left:600px;top:400px;background:#c9e680"></div>
  <div class="left"><img class="logo" src="${logo}" alt=""><h1>여행 계획부터<br><em>사진 기록</em>까지</h1><p>사진 속 위치로 그리는 나의 여행 지도</p></div>
  <div class="phone"><img src="${img}"></div></div></body></html>`;
}

(async () => {
  const browser = await chromium.launch();
  const render = async (html, w, h, dsf, out) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf });
    const page = await ctx.newPage();
    await page.route('**/__wrap.html', (r) => r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }));
    await page.goto('http://localhost:4310/__wrap.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await page.evaluate(() => document.fonts.ready);
    const fam = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
    if (!fam.some((f) => f.includes('Pretendard'))) throw new Error('Pretendard not loaded for ' + out);
    await page.screenshot({ path: out });
    await ctx.close();
  };
  for (const [name, raw, caption] of SHOTS) {
    await render(shotHtml(dataUri(`shots/${raw}.png`, 'image/png'), caption), 360, 640, 3, `${OUT}/screenshot-${name}.png`);
  }
  await render(featureHtml(dataUri(path.join(ROOT, 'docs/brand/tripdiary-logo.svg'), 'image/svg+xml'), dataUri('shots/raw-preview.png', 'image/png')), 1024, 500, 1, `${OUT}/feature-graphic-1024x500.png`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
