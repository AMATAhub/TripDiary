// App Store(iPhone) 앱 화면 원본 찍기. Play 파이프라인(../../play-assets/scripts)의 데이터·사진·이동 도구를 그대로 써요.
// 사용: VW=440 VH=956 OUT=shots-69 node capture.cjs [home plan packing expenses explore notice flow]
// 달라진 점: 화면 크기를 VW×VH(배율 3)로 바꾸고, 파리 여행에 앱의 생성 그림 표지(`art:`)를 넣어 홈 카드가
// 제3자 샘플 사진(public/img/places/*, src/platform/samplePhotoCredits.json)을 쓰지 않게 해요.
const fs = require('fs');
const path = require('path');
const PLAY = path.resolve(__dirname, '../../play-assets/scripts');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../../../..')] }));
const { seed, go, settle } = require(path.join(PLAY, 'lib.cjs'));
const playMutate = require(path.join(PLAY, 'mutate.cjs'));
const { makePhotos } = require(path.join(PLAY, 'photos.cjs'));

const VW = Number(process.env.VW || 440);
const VH = Number(process.env.VH || 956);
const OUT = process.env.OUT || 'shots';
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const want = (k) => only.length === 0 || only.includes(k);

// seed()가 함수 소스를 페이지에서 eval하니 바깥 변수 없이 스스로 완결돼야 해요 → Play mutate 소스를 안에 넣어요.
const mutate = new Function(`return function mutate(trips) {
  const play = (${playMutate.toString()});
  return play(trips).map((trip) => (trip.id === 'demo-paris' ? { ...trip, cover: 'art:' + trip.name } : trip));
}`)();

async function start() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 3, locale: 'ko-KR', timezoneId: 'Asia/Seoul', colorScheme: 'light', isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  return { browser, page };
}
async function scrollTo(page, locator, y) {
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  await page.evaluate((dy) => window.scrollBy(0, dy), box.y - y);
  await settle(page);
}
/** 화면 안에 번들 제3자 샘플 사진(/img/places/)이 보이면 멈춰요. */
async function shot(page, name, opts = {}) {
  const bad = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => {
    const s = (i.currentSrc || i.src || '') + ' ' + (i.srcset || '');
    if (!s.includes('/img/places/')) return false;
    const r = i.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  }).map((i) => i.currentSrc || i.src));
  if (bad.length) throw new Error(`${name}: third-party sample photo visible: ${bad.join(', ')}`);
  await page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
  console.log('saved', `${OUT}/${name}.png`);
}
const flowOf = (page) => page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });
async function pick(page, files) {
  const flow = flowOf(page);
  const chooserP = page.waitForEvent('filechooser', { timeout: 30000 });
  await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
  const consent = page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' });
  const shown = await consent.waitFor({ timeout: 3000 }).then(() => true, () => false);
  if (shown) await consent.getByRole('button', { name: '사진 고르기' }).click();
  const chooser = await chooserP;
  await chooser.setFiles(files);
  await flow.getByRole('heading', { level: 2, name: '이렇게 다니셨어요' }).waitFor({ timeout: 20000 });
  await settle(page);
}

(async () => {
  const { browser, page } = await start();
  await seed(page, mutate);
  const { s, n, rs } = await page.evaluate(() => {
    const st = window.__ttotteona.store;
    const s = st.getTrip('demo-kyoto').startDate; const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1);
    return { s, n: d.toISOString().slice(0, 10), rs: st.getTrip('demo-rome').startDate };
  });
  const o = '+09:00';
  const kyoto = await makePhotos(page, [
    ['IMG_0101.jpg', `${s}T09:10:00`, o, 34.9949, 135.785, 'pagoda', 'morning'],
    ['IMG_0102.jpg', `${s}T09:40:00`, o, 34.995, 135.7851, 'maple', 'morning'],
    ['IMG_0103.jpg', `${s}T10:40:00`, o, 34.9959, 135.7809, 'street', 'noon'],
    ['IMG_0104.jpg', `${s}T12:40:00`, o, 35.005, 135.7649, 'market', 'noon'],
    ['IMG_0105.jpg', `${s}T17:10:00`, o, 35.003, 135.778, 'lantern', 'dusk'],
    ['IMG_0106.jpg', `${n}T09:20:00`, o, 34.9671, 135.7727, 'torii', 'morning', -1],
    ['IMG_0107.jpg', `${n}T10:05:00`, o, 34.9676, 135.7736, 'torii', 'noon', 1],
    ['IMG_0108.jpg', `${n}T14:30:00`, o, 35.017, 135.6715, 'bamboo', 'noon'],
  ]);
  const ro = '+01:00';
  const d2 = (k) => { const d = new Date(rs + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
  const noGps = await makePhotos(page, [
    ['IMG_2201.jpg', `${d2(0)}T10:00:00`, ro, undefined, undefined, 'street', 'morning'],
    ['IMG_2202.jpg', `${d2(0)}T13:20:00`, ro, undefined, undefined, 'market', 'noon'],
    ['IMG_2203.jpg', `${d2(0)}T18:40:00`, ro, undefined, undefined, 'lantern', 'dusk'],
    ['IMG_2204.jpg', `${d2(1)}T09:30:00`, ro, undefined, undefined, 'maple', 'morning'],
    ['IMG_2205.jpg', `${d2(1)}T15:10:00`, ro, undefined, undefined, 'bamboo', 'noon'],
    ['IMG_2206.jpg', `${d2(1)}T17:50:00`, ro, 41.9009, 12.4833, 'street', 'evening'],
  ]);

  if (want('home')) { await go(page, '/'); await shot(page, 'raw-home'); }
  if (want('plan')) {
    await go(page, '/plan?trip=demo-paris');
    await scrollTo(page, page.getByText(/^전체 12\./).first(), 14);
    await shot(page, 'raw-plan');
  }
  if (want('packing')) {
    await go(page, '/diary?trip=demo-paris');
    await scrollTo(page, page.getByText(process.env.PACK_ANCHOR || '가는 편', { exact: true }), Number(process.env.PACK_Y || 44));
    await shot(page, 'raw-packing');
  }
  if (want('expenses')) {
    await go(page, '/plan?trip=demo-paris&tab=expenses');
    await scrollTo(page, page.getByRole('tabpanel', { name: '여행 경비' }), 8);
    await shot(page, 'raw-expenses');
  }
  if (want('explore')) {
    await go(page, '/explore');
    await scrollTo(page, page.getByText(/^\d+월 추천 TOP 10$/), 18);
    await shot(page, 'raw-explore');
  }
  if (want('notice')) {
    await go(page, '/diary?trip=demo-rome');
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    await pick(page, noGps);
    await flowOf(page).getByRole('region', { name: /위치 정보가 없어요/ }).waitFor();
    await shot(page, 'raw-notice-top');
    await page.keyboard.press('Escape');
  }
  if (want('flow')) {
    await go(page, '/diary?trip=demo-kyoto');
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    await pick(page, kyoto);
    await shot(page, 'raw-preview');
    await flowOf(page).getByRole('button', { name: /^사진 \d+장 저장$/ }).click();
    await flowOf(page).waitFor({ state: 'detached', timeout: 20000 });
    const toast = page.getByRole('status').filter({ hasText: /흐름을 채웠어요/ });
    await toast.waitFor({ state: 'detached', timeout: 30000 }).catch(() => console.log('toast still visible'));
    await settle(page);
    await scrollTo(page, page.getByRole('region', { name: '사진 동선' }), 8);
    await shot(page, 'raw-route');
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
