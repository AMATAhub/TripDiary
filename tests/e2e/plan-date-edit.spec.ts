/**
 * 여행 계획 맨 위 날짜 칩은 버튼(링크)이에요: 누르면 여행 수정 화면의 날짜 달력으로 바로 가서, 지금 고른 날에 포커스가 있어요.
 * 날짜를 잘못 골랐을 때 '여행 설정'을 찾지 않고 바로 고치려고요.
 */
import { expect, openWith, test } from './fixtures';

test('날짜 칩을 누르면 여행 수정의 날짜 달력으로 가고, 고른 날에 포커스가 있어요', async ({ page }) => {
  await openWith(page, 4, '/plan?trip=demo-paris');
  const info = page.getByRole('list', { name: '여행 정보' });
  const chip = info.getByRole('link', { name: /^여행 기간 .+, 날짜 바꾸기$/ });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('href', '/trips/demo-paris/edit?focus=dates');
  await chip.click();
  await expect(page).toHaveURL(/\/trips\/demo-paris\/edit\?focus=dates$/);
  await expect(page.getByRole('heading', { level: 1, name: '여행 수정' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute('data-date') ?? false)).toBe(true);
});

test('날짜 칩은 키보드로도 열려요(Enter)', async ({ page }) => {
  await openWith(page, 4, '/plan?trip=demo-paris');
  const chip = page.getByRole('list', { name: '여행 정보' }).getByRole('link', { name: /날짜 바꾸기$/ });
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trips\/demo-paris\/edit\?focus=dates$/);
});
