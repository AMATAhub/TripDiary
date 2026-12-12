/**
 * 프로필: 이름·사진은 "변경 적용"을 눌러야 저장되고 "취소"로 되돌려요. 사진을 누르면 팝업(새 사진 고르기·기본 사진으로).
 */
import type { Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';

type Win = { __ttotteona: { store: { getState: () => { preferences: { name: string; avatar?: string } } } } };

const prefs = (page: Page) => page.evaluate(() => (window as unknown as Win).__ttotteona.store.getState().preferences);

/** 브라우저에서 400×400 PNG를 만들어 파일 입력에 넣어요 */
async function pickPhoto(page: Page) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#e66';
    context.fillRect(0, 0, 400, 400);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  await page.getByRole('button', { name: '프로필 사진 바꾸기' }).click();
  const dialog = page.getByRole('dialog', { name: '프로필 사진' });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name: '새 사진 고르기' }).click()]);
  await chooser.setFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
  await expect(dialog).toBeHidden();
}

// 이름 칸이 바로 보이는 옛 디자인으로 재요. 새 디자인(버튼 뒤로 접힘)은 stage8-tripi.spec.ts
test.use({ parts: { 'profile.body': 'classic' } });

test('이름·사진은 변경 적용을 눌러야 저장되고, 취소하면 되돌아가요. 기본 사진은 사진 팝업에서', async ({ page }) => {
  await openWith(page, 0, '/profile');
  const name = page.getByRole('textbox', { name: '이름' });
  const apply = page.getByRole('button', { name: '변경 적용' });
  const cancel = page.getByRole('button', { name: '취소' });
  const avatarImage = page.getByRole('button', { name: '프로필 사진 바꾸기' }).locator('img');
  // 버튼은 늘 보이고(흐리게 끄지 않아요), 바꾼 게 없을 때 적용을 누르면 이미 저장됐다고 알려요
  await expect(page.getByText('저장된 상태예요.', { exact: true })).toBeVisible();
  await apply.click();
  await expect(page.getByText('이미 저장된 상태예요.')).toBeVisible();

  // 이름 + 사진을 바꾸면 미리보기만 하고 저장하지 않아요 → 취소로 되돌려요
  await name.fill('또니');
  await pickPhoto(page);
  await expect(avatarImage).toHaveAttribute('src', /^blob:/);
  await expect(page.getByText('바꾼 내용은 "변경 적용"을 눌러야 저장돼요.')).toBeVisible();
  expect(await prefs(page)).toMatchObject({ name: '' });
  expect((await prefs(page)).avatar).toBeUndefined();
  await cancel.click();
  await expect(name).toHaveValue('');
  await expect(avatarImage).not.toHaveAttribute('src', /^blob:/);
  await expect(page.getByText('저장된 상태예요.', { exact: true })).toBeVisible();

  // 다시 바꾸고 적용하면 저장돼요
  await name.fill('또니');
  await pickPhoto(page);
  await apply.click();
  await expect(page.getByText('프로필을 저장했어요.')).toBeVisible();
  await expect(page.getByText('저장된 상태예요.', { exact: true })).toBeVisible();
  await expect.poll(async () => (await prefs(page)).avatar).toMatch(/^photo:/);
  expect((await prefs(page)).name).toBe('또니');

  // 기본 사진으로: 사진 팝업에서 고르고, 적용해야 바뀌어요
  await page.getByRole('button', { name: '프로필 사진 바꾸기' }).click();
  await page.getByRole('dialog', { name: '프로필 사진' }).getByRole('button', { name: '기본 사진으로' }).click();
  expect((await prefs(page)).avatar).toMatch(/^photo:/);
  await apply.click();
  await expect.poll(async () => (await prefs(page)).avatar).toBeUndefined();
  // 기본 사진일 때는 팝업에 "기본 사진으로"가 없어요
  await page.getByRole('button', { name: '프로필 사진 바꾸기' }).click();
  const dialog = page.getByRole('dialog', { name: '프로필 사진' });
  await expect(dialog.getByRole('button', { name: '새 사진 고르기' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '기본 사진으로' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
