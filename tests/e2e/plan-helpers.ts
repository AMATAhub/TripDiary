/**
 * 날짜별 일정 줄 도우미. 줄의 인라인 버튼은 없어지고, 줄을 누르면 뜨는 팝업(ScheduleItemDialog)에서 고쳐요.
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "09:00–10:00 이름 자세히 보기·고치기" 버튼(폰·데스크톱 중 보이는 쪽) */
export const openButton = (scope: Page | Locator, name: string): Locator =>
  scope.getByRole('button', { name: new RegExp(`^\\d\\d:\\d\\d–\\d\\d:\\d\\d ${escapeRegExp(name)} 자세히 보기·고치기$`) });

/** 이름으로 일정 줄(li)을 찾아요 */
export const scheduleRow = (page: Page, name: string): Locator => page.locator('li[data-item-id]').filter({ has: openButton(page, name) });

/** 줄을 눌러 팝업을 열고 팝업 위치를 돌려줘요 */
export async function openScheduleItem(page: Page, name: string): Promise<Locator> {
  await openButton(page, name).click();
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** 팝업 닫기 */
export async function closeScheduleItem(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** 팝업을 잠깐 열어 내용을 확인할 때: 열고 콜백을 돌린 뒤 닫아요 */
export async function peekScheduleItem(page: Page, name: string, check: (dialog: Locator) => Promise<void>): Promise<void> {
  const dialog = await openScheduleItem(page, name);
  await check(dialog);
  await closeScheduleItem(page.getByRole('dialog', { name }));
}
