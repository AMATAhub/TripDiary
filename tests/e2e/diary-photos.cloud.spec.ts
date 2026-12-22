/**
 * 여행 사진을 계정에 저장해 다른 기기에서도 똑같이 보기 (npm run e2e:cloud, 가짜 서버).
 * 전에 넣어 둔 사진은 묻고 올리고, 새로 넣은 사진은 저절로 올려요. 휴대폰(새 브라우저)에 같은 사진이 보이고, 지우면 양쪽에서 사라져요.
 */
import type { Page } from '@playwright/test';
import { createCloudServer, mockCloud } from './cloud-mock';
import { debugReady, expect, flushStore, test } from './fixtures';
import { addPhoto, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-12-22T03:00:00Z';
const TRIP = { id: 'kyoto', name: '가을 교토', startDate: '2026-11-19', endDate: '2026-11-20', destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 }] };

const dayOne = (page: Page) => page.getByRole('main').getByRole('region', { name: /^펼친 다이어리/ }).getByRole('link', { name: /1일 차.*사진 1장/ });
const painted = (page: Page) => dayOne(page).locator('img').first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
async function diary(page: Page): Promise<void> {
  await page.goto('/diary?debug=1');
  await debugReady(page);
}

test('PC에서 넣은 사진을 계정에 저장하면 휴대폰에서도 똑같이 보이고, 지우면 함께 사라져요', async ({ page, context, browser }) => {
  const server = createCloudServer();
  await mockCloud(context, { signedIn: true, server });
  await openWithTrips(page, [TRIP], '/');
  await setFakeNow(page, NOW);
  await addPhoto(page, { id: 'k1', tripId: 'kyoto', date: '2026-11-19' });
  await diary(page);

  // 고르기 전에는 서버에 아무 사진도 없어요
  const card = page.getByRole('region', { name: '전에 넣은 사진 1장이 이 기기에만 있어요' });
  await expect(card).toBeVisible({ timeout: 20_000 });
  expect(server.photos.size + server.files.size).toBe(0);
  await card.getByRole('button', { name: '모두 계정에 저장' }).click();
  await expect.poll(() => server.photos.size, { timeout: 15_000 }).toBe(1);
  expect(server.files.size).toBe(2);
  await expect(card).toHaveCount(0);

  // 새로 넣은 사진은 묻지 않고 올라가요
  await addPhoto(page, { id: 'k2', tripId: 'kyoto', date: '2026-11-20', createdAt: '2027-01-01T00:00:00.000Z' });
  await expect.poll(() => server.photos.size, { timeout: 15_000 }).toBe(2);
  await expect(card).toHaveCount(0);

  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: new URL(page.url()).origin });
  await mockCloud(phoneContext, { signedIn: true, server });
  const phone = await phoneContext.newPage();
  await phone.goto('/?debug=1');
  await debugReady(phone);
  await setFakeNow(phone, NOW);
  await diary(phone);
  await expect(dayOne(phone)).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => painted(phone)).toBe(true);

  await page.evaluate(() => (window as unknown as { __ttotteona: { store: { removePhotos: (ids: string[], grace: number) => void } } }).__ttotteona.store.removePhotos(['k1'], 0));
  await flushStore(page);
  await expect.poll(() => server.files.size, { timeout: 15_000 }).toBe(2);
  await diary(phone);
  await expect(dayOne(phone)).toHaveCount(0, { timeout: 20_000 });
  await phoneContext.close();
});
