// 임시: autoPick 경로 확인 (작업 후 지워요)
import type { Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';
const flowScreen = (page: Page) => page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });
const perm = (page: Page) => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { permissions: { photos: string } } } } } }).__ttotteona.store.getState().preferences.permissions.photos);
async function grant(page: Page) {
  await openWith(page, 0, '/diary');
  const bar = page.getByRole('main').getByRole('button', { name: '사진으로 여행 만들기' });
  await bar.click();
  const flow = flowScreen(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
  await page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' }).getByRole('button', { name: '사진 고르기' }).click();
  await (await chooser).setFiles([]);
  await expect.poll(() => perm(page)).toBe('granted');
  await flow.getByRole('button', { name: '닫기' }).last().click();
  await expect(flowScreen(page)).toHaveCount(0);
  return bar;
}
test('autoPick: 허용한 기기에서는 같은 누름으로 파일 선택 창이 열려요', async ({ page }) => {
  const bar = await grant(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await bar.click();
  const fc = await chooser;
  expect(fc.isMultiple()).toBe(true);
  await fc.setFiles([]);
  await expect(flowScreen(page).getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
});
test('autoPick: 듣는 쪽이 없어도 화면은 멀쩡하고 다시 고를 수 있어요', async ({ page }) => {
  const bar = await grant(page);
  await bar.click();
  const flow = flowScreen(page);
  await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
  await (await chooser).setFiles([]);
  await flow.getByRole('button', { name: '닫기' }).last().click();
  await expect(flowScreen(page)).toHaveCount(0);
});
test('autoPick: 주소로 바로 열면(사용자 동작 없음) 창이 열리지 않아요', async ({ page }) => {
  await grant(page);
  let opened = false;
  page.on('filechooser', () => { opened = true; });
  await page.goto('/diary?flow=photos&debug=1');
  await expect(flowScreen(page).getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(opened).toBe(false);
});
