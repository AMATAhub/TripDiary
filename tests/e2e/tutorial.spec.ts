/**
 * 앱 사용법 튜토리얼: 홈 첫 방문에 한 번, 건너뛰면 새로고침해도 다시 뜨지 않고, 설정 › 도움말에서 다시 볼 수 있어요.
 * 이 설정의 빌드는 클라우드 없는 로컬 빌드라 로그인 화면 없이 홈 첫 방문에 바로 떠요.
 */
import { expect, test } from './fixtures';

test.use({ tutorial: true });

test('홈 첫 방문에 떠요 → 건너뛰면 새로고침해도 다시 뜨지 않아요', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: '여행 만들기' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('4단계 중 1단계')).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await dialog.getByRole('button', { name: '건너뛰기' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('키보드로 끝까지 넘기고 "첫 여행 만들기"로 새 여행 화면에 가요', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('dialog', { name: '여행 만들기' })).toBeVisible();
  for (const [index, next] of ['일정 짜기', '사진으로 다이어리', '어디서든 이어 쓰기'].entries()) {
    await page.getByRole('dialog').getByRole('button', { name: index === 0 ? '사용법 계속 보기' : '다음', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: next })).toBeVisible();
  }
  await page.getByRole('dialog').getByRole('button', { name: '첫 여행 만들기' }).click();
  await expect(page).toHaveURL(/\/trips\/new$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('첫 안내의 "내 여행 만들기"는 빈 새 여행 폼을 열고 여행을 만들지 않아요', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: '여행 만들기' });
  await dialog.getByRole('button', { name: '내 여행 만들기' }).click();
  await expect(page).toHaveURL(/\/trips\/new$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('여행 이름')).toHaveValue('');
});

test('건너뛰면 홈에서 글자로 된 "내 여행 만들기" 버튼으로 시작해요', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: '건너뛰기' }).click();
  const create = page.getByRole('main').getByRole('link', { name: '내 여행 만들기' });
  await expect(create).toBeVisible();
  await create.click();
  await expect(page).toHaveURL(/\/trips\/new$/);
});

test('설정 › 도움말의 "앱 사용법 다시 보기"로 다시 열고 Esc로 닫아요', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog').getByRole('button', { name: '건너뛰기' }).click();
  await page.goto('/settings?tab=help');
  await page.getByRole('button', { name: '앱 사용법 다시 보기' }).click();
  await expect(page.getByRole('dialog', { name: '여행 만들기' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
