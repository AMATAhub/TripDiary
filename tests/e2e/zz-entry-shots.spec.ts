// 임시: 스크린샷 전용 (작업 후 지워요)
import { expect, openWith, settleLayout, test } from './fixtures';
const OUT = process.env.SHOT_DIR ?? '/tmp/claude-0/-home-user-TripDiary/a781c1af-e596-556a-9236-3b0d1b00a4b2/scratchpad/entry-tweak';
for (const scheme of ['light', 'dark'] as const) {
  test(`shots ${scheme}`, async ({ page }, info) => {
    const w = info.project.name === 'mobile' ? 390 : 1280;
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWith(page, 4, '/diary');
    await expect(page.getByRole('main').getByRole('button', { name: '사진으로 여행 만들기' })).toBeVisible();
    await settleLayout(page);
    await page.screenshot({ path: `${OUT}/shelf-top-${scheme}-${w}.png` });
    await page.getByRole('main').getByRole('button', { name: '사진으로 여행 만들기' }).click();
    const flow = page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });
    await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
    await settleLayout(page);
    await page.screenshot({ path: `${OUT}/pick-${scheme}-${w}.png` });
  });
}
import { lowContrastText } from './contrast';
for (const scheme of ['light', 'dark'] as const) {
  test(`widths ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWith(page, 0, '/diary');
    await page.getByRole('main').getByRole('button', { name: '사진으로 여행 만들기' }).click();
    const flow = page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });
    const out: string[] = [];
    for (const w of [320, 360, 375, 414, 430, 600, 768, 1024]) {
      await page.setViewportSize({ width: w, height: 844 });
      await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
      await settleLayout(page);
      for (const p of await lowContrastText(page)) out.push(`${w}: ${p}`);
    }
    expect(out).toEqual([]);
  });
}
