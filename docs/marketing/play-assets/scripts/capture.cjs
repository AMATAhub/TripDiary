const fs = require('fs');
const { start, seed, go, settle } = require('./lib.cjs');
const mutate = require('./mutate.cjs');
const { makePhotos } = require('./photos.cjs');
const only = process.argv.slice(2);
const want = (k) => only.length === 0 || only.includes(k);

/** scroll so the element's top lands at y (css px) in the viewport */
async function scrollTo(page, locator, y) {
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  await page.evaluate((dy) => window.scrollBy(0, dy), box.y - y);
  await settle(page);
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
  const check = await makePhotos(page, [['IMG_3001.jpg', `2026-11-29T11:20:00`, o, 37.5665, 126.978, 'maple', 'noon']]);

  if (want('home')) { await go(page, '/'); await page.screenshot({ path: 'shots/raw-home.png' }); }

  if (want('plan')) {
    await go(page, '/plan?trip=demo-paris');
    await scrollTo(page, page.getByText(/^전체 12\./).first(), 14);
    await page.screenshot({ path: 'shots/raw-plan.png' });
  }
  if (want('packing')) {
    await go(page, '/diary?trip=demo-paris');
    await scrollTo(page, page.getByText('오는 편', { exact: true }), 44);
    await page.screenshot({ path: 'shots/raw-packing.png' });
  }
  if (want('expenses')) {
    await go(page, '/plan?trip=demo-paris&tab=expenses');
    await scrollTo(page, page.getByRole('tabpanel', { name: '여행 경비' }), 8);
    await page.screenshot({ path: 'shots/raw-expenses.png' });
  }
  if (want('explore')) {
    await go(page, '/explore');
    await scrollTo(page, page.getByText(/^\d+월 추천 TOP 10$/), 18);
    await page.screenshot({ path: 'shots/raw-explore.png' });
  }
  if (want('camera')) {
    await go(page, '/settings?tab=permissions');
    await page.getByRole('main').getByRole('button', { name: '카메라 확인하기' }).click();
    const dlg = page.getByRole('dialog').last();
    await settle(page);
    await page.screenshot({ path: 'shots/raw-camera-intro.png' });
    console.log('camera buttons:', (await dlg.getByRole('button').allInnerTexts()).join(' | '));
    const pickBtn = dlg.getByRole('button', { name: /방금 찍은 사진 고르기/ }).first();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pickBtn.click()]);
    await chooser.setFiles(check);
    await page.waitForTimeout(1500);
    await settle(page);
    await page.screenshot({ path: 'shots/raw-camera.png' });
    await page.keyboard.press('Escape');
  }
  if (want('notice')) {
    await go(page, '/diary?trip=demo-rome');
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    await pick(page, noGps);
    const notice = flowOf(page).getByRole('region', { name: /위치 정보가 없어요/ });
    await notice.waitFor();
    await page.screenshot({ path: 'shots/raw-notice-top.png' });
    await page.keyboard.press('Escape');
  }
  if (want('flow')) {
    await go(page, '/diary?trip=demo-kyoto');
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    await pick(page, kyoto);
    await page.screenshot({ path: 'shots/raw-preview.png' });
    await flowOf(page).getByRole('button', { name: /^사진 \d+장 저장$/ }).click();
    await flowOf(page).waitFor({ state: 'detached', timeout: 20000 });
    const toast = page.getByRole('status').filter({ hasText: /흐름을 채웠어요/ });
    await toast.waitFor({ state: 'detached', timeout: 30000 }).catch(() => console.log('toast still visible'));
    await settle(page);
    await scrollTo(page, page.getByRole('region', { name: '사진 동선' }), 8);
    await page.screenshot({ path: 'shots/raw-route.png' });
    await page.screenshot({ path: 'shots/raw-route-full.png', fullPage: true });
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
