/** 임시: 그림 여행 지도 스크린숏 (보고 뒤 지워요) */
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, openWith, settleLayout, test } from './fixtures';

const OUT = '/tmp/claude-0/-home-user-TripDiary/a781c1af-e596-556a-9236-3b0d1b00a4b2/scratchpad/board-map';
type Spec = [name: string, takenAt: string, offset: string | undefined, lat?: number, lng?: number];

async function makePhotos(page: Page, specs: Spec[]) {
  const raw = await page.evaluate(async (list) => {
    const api = (window as unknown as { __ttotteona: { testPhotosFrom: (s: unknown[]) => Promise<File[]> } }).__ttotteona;
    const files = await api.testPhotosFrom(list.map(([fileName, takenAt, offset, lat, lng]) => ({ fileName, label: fileName, takenAt, offset, gps: lat !== undefined ? { lat, lng } : undefined })));
    return Promise.all(files.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
  }, specs);
  return raw.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) }));
}
const flowScreen = (page: Page): Locator => page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });
const day = (start: string, plus: number) => {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + plus);
  return d.toISOString().slice(0, 10);
};

function specs(s: string): Spec[] {
  const o = '+09:00';
  const [d1, d2, d3] = [s, day(s, 1), day(s, 2)];
  return [
    ['a01.jpg', `${d1}T08:10:00`, o, 37.5587, 126.7945],
    ['a02.jpg', `${d1}T13:30:00`, o, 34.9858, 135.7588],
    ['a03.jpg', `${d1}T15:00:00`, o, 34.9949, 135.785],
    ['a04.jpg', `${d1}T15:30:00`, o, 34.995, 135.7851],
    ['a05.jpg', `${d1}T17:30:00`, o, 35.0037, 135.7756],
    ['a06.jpg', `${d1}T21:40:00`, o, 35.004, 135.76],
    ['a07.jpg', `${d2}T08:40:00`, o, 35.004, 135.76],
    ['a08.jpg', `${d2}T10:30:00`, o, 34.9671, 135.7727],
    ['a09.jpg', `${d2}T13:00:00`, o, 35.005, 135.7649],
    ['a10.jpg', `${d2}T15:00:00`, o, 35.017, 135.6715],
    ['a11.jpg', `${d2}T21:00:00`, o, 35.004, 135.76],
    ['a12.jpg', `${d3}T09:00:00`, o, 35.0394, 135.7292],
    ['a13.jpg', `${d3}T12:00:00`, o, 34.9858, 135.7588],
    ['a14.jpg', `${d3}T18:00:00`, o, 37.5587, 126.7945],
  ];
}

for (const scheme of ['light', 'dark'] as const) {
  test(`board ${scheme}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWith(page, 4);
    const start = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getTrip: (id: string) => { startDate: string } | undefined } } }).__ttotteona.store.getTrip('demo-kyoto')?.startDate ?? '');
    const files = await makePhotos(page, specs(start));
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    const flow = flowScreen(page);
    const chooser = page.waitForEvent('filechooser');
    await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
    const consent = page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' });
    await consent.getByRole('button', { name: '사진 고르기' }).click();
    await (await chooser).setFiles(files);
    await expect(flow.getByRole('heading', { level: 2, name: '이렇게 다니셨어요' })).toBeVisible({ timeout: 20_000 });
    await settleLayout(page);
    const tag = `${info.project.name}-${scheme}`;
    const vp = page.viewportSize() ?? { width: 1280, height: 800 };
    await page.setViewportSize({ width: vp.width, height: 3200 });
    await settleLayout(page);
    const card = flow.locator('#flow-map');
    await card.screenshot({ path: `${OUT}/preview-all-${tag}.png` });
    await page.screenshot({ path: `${OUT}/preview-page-${tag}.png` });
    await card.getByLabel('지도에 보일 날').selectOption({ index: 2 });
    await settleLayout(page);
    await card.screenshot({ path: `${OUT}/preview-day2-${tag}.png` });
    // 저장 → 다이어리 사진 동선
    await flow.getByRole('button', { name: /^사진 \d+장 저장$/ }).click();
    await expect(flowScreen(page)).toHaveCount(0, { timeout: 20_000 });
    const route = page.getByRole('region', { name: '사진 동선' });
    await route.scrollIntoViewIfNeeded();
    await settleLayout(page);
    await route.screenshot({ path: `${OUT}/diary-day1-${tag}.png` });
  });
}
