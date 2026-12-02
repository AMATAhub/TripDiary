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

test('여행 만들기: 나라·도시 칸이 여행 이름 칸보다 먼저 나와요(고르면 이름이 저절로 채워져서)', async ({ page }) => {
  await openWith(page, 0, '/trips/new');
  const destination = page.getByRole('combobox', { name: '나라·도시' });
  const name = page.getByRole('textbox', { name: '여행 이름' });
  await expect(destination).toBeVisible();
  await expect(name).toBeVisible();
  const destinationFirst = await destination.evaluate((dest, nameHandle) => Boolean(dest.compareDocumentPosition(nameHandle as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await name.elementHandle());
  expect(destinationFirst).toBe(true);
});
