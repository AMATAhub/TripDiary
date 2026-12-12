/**
 * 새 디자인 7단계: 캘린더 고른 날짜 칸·이 달 여행(calendar.day, calendar.monthTrips),
 * 탐색 사진 순위 카드(explore.pick), 통계 해마다 계획한 날(stats.plannedYears).
 * 옛 디자인 동작은 explore-picks·inventory 등이 classic으로 고정해 따로 지켜요.
 */
import { expect, openWith, test } from './fixtures';

test.describe('새 디자인: 캘린더 고른 날짜', () => {
  test('일정이 있는 날을 고르면 몇 일 차·"일정 보기"·시각 줄이 보이고, 이 달 여행 목록이 있어요', async ({ page }) => {
    await openWith(page, 4, '/calendar');
    const cell = page.locator('[role="gridcell"][aria-label*="일정 "]').first();
    await cell.click();
    const panel = page.getByRole('complementary', { name: /\d+월 \d+일/ });
    await expect(panel).toContainText(/\d+일 차/);
    const open = panel.getByRole('link', { name: /일정 보기$/ });
    await expect(open).toHaveAttribute('href', /\/plan\?trip=.+&date=\d{4}-\d{2}-\d{2}/);
    const rows = panel.getByRole('list', { name: /^일정 \d+개$/ }).getByRole('listitem');
    await expect(rows.first()).toContainText(/^\d{2}:\d{2}/);
    // 여행이 있는 날은 분홍 "새 여행" 버튼을 흰 버튼으로 둬요(화면당 분홍 하나)
    await expect(panel.getByRole('link', { name: '이 날짜로 새 여행 만들기' })).toBeVisible();

    const month = page.getByRole('region', { name: /^\d+월 여행 \d+$/ });
    await expect(month.getByRole('link').first()).toHaveAttribute('href', /\/plan\?trip=/);
  });

  test('옛 디자인(calendar.day classic)에서는 이 달 여행 목록이 없어요', async ({ page }) => {
    await openWith(page, 4, '/calendar?ui=classic');
    await expect(page.getByRole('region', { name: /^\d+월 여행 \d+$/ })).toHaveCount(0);
  });
});

test.describe('새 디자인: 탐색 사진 순위 카드', () => {
  test('카드는 순위·점수·도시와 한 줄 이유·예산, "점수 자세히"와 "여행 만들기"가 있어요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '1월', exact: true }).click();
    const first = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { name: /^1위 / }) }).first();
    await expect(first).toContainText(/\d+점/);
    await expect(first).toContainText(/1인 \d+~\d+만원/);
    const city = ((await first.getByRole('heading').textContent()) ?? '').replace(/^1위\s*/, '').trim();
    await expect(first.getByRole('link', { name: `${city} 여행 만들기` })).toHaveAttribute('href', /\/trips\/new\?city=/);
    await first.getByRole('button', { name: `${city} 점수 자세히` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { level: 2 })).toContainText(`1위 ${city}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
});

test.describe('새 디자인: 통계 해마다 계획한 날', () => {
  test('다가오는 여행이 있으면 계획한 날 막대와 범례, 읽어 주는 표에 "계획한 날" 칸이 있어요', async ({ page }) => {
    await openWith(page, 4, '/stats');
    await expect(page.getByText('계획한 날', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '계획한 날' })).toBeAttached();
  });
});
