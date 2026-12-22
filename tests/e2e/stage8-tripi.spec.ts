/**
 * 새 디자인 8단계: 설정 왼쪽 세로 메뉴(settings.nav)·권한 요청 흰 버튼(settings.quietButtons),
 * 프로필 본문(profile.body), 알림이 꺼져 있을 때 미리 보기(notifications.off).
 * 옛 디자인 동작은 shell-topbar·profile-apply·save-on-unload가 classic으로 고정해 따로 지켜요.
 */
import { expect, openWith, test } from './fixtures';

test.describe('새 디자인: 설정 메뉴', () => {
  test('넓은 화면은 왼쪽 세로 메뉴: 위·아래 방향키로 옮기고 주소(?tab=)도 따라가요', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWith(page, 4, '/settings');
    const menu = page.getByRole('tablist', { name: '설정 메뉴' });
    await expect(menu).toHaveAttribute('aria-orientation', 'vertical');
    const first = menu.getByRole('tab', { name: '권한' });
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('tab', { name: '알림 설정' })).toBeFocused();
    await expect(page).toHaveURL(/tab=notifications/);
    await expect(page.getByRole('tabpanel', { name: '알림 설정' })).toBeVisible();
  });

  test('폰 첫 화면은 묶음 목록(상태 알약·›), 줄을 누르면 그 설정만 열고 ‹로 목록에 돌아와요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4, '/settings');
    const menu = page.getByRole('navigation', { name: '설정 메뉴' });
    for (const group of ['권한', '화면', '기록·계정', '더 보기']) await expect(menu.getByRole('heading', { name: group, exact: true })).toBeVisible();
    await expect(page.getByRole('tablist', { name: '설정 메뉴' })).toHaveCount(0);
    const notif = menu.getByRole('link', { name: /^알림 출발 전·여행 중 알림/ });
    await expect(notif).toContainText('꺼짐');
    await expect(menu.getByRole('link', { name: /^사진 연결 기준/ })).toContainText('150m · 90분');
    await notif.click();
    await expect(page).toHaveURL(/tab=notifications/);
    await expect(page.getByRole('heading', { level: 1, name: '알림 설정' })).toBeVisible();
    // 꺼져 있으면 알림 화면과 같은 예시 카드(settings.notifPreview)
    await expect(page.getByRole('region', { name: '여행 알림이 꺼져 있어요' }).getByRole('listitem')).toHaveCount(3);
    await page.getByRole('link', { name: '설정 목록으로' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(menu).toBeVisible();
  });

  test('폰 권한은 한 줄 목록이고, 펼치지 않아도 흰 허용 요청 버튼이 줄에 있어요 (settings.rowAction)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4, '/settings?tab=permissions');
    const row = page.getByRole('region', { name: '알림' });
    await expect(row.getByText('출발 전·여행 중 알림')).toBeVisible();
    const ask = row.getByRole('button', { name: '알림 허용 요청' });
    await expect(ask).toBeVisible();
    expect(await ask.evaluate((el) => el.className)).not.toMatch(/primary/i);
    const toggle = row.getByRole('button', { name: '알림 자세히' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // 펼쳐도 같은 버튼이 두 번 나오지 않아요
    await expect(ask).toHaveCount(1);
  });

  test.describe('줄에 바로 버튼을 끄면', () => {
    test.use({ flags: { 'settings.rowAction': false } });
    test('상태 알약이 보이고 줄을 펼쳐야 흰 허용 요청 버튼이에요', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openWith(page, 4, '/settings?tab=permissions');
      const row = page.getByRole('region', { name: '알림' });
      await expect(row.getByRole('button', { name: '알림 허용 요청' })).toBeHidden();
      const toggle = row.getByRole('button', { name: '알림 자세히' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const ask = row.getByRole('button', { name: '알림 허용 요청' });
      await expect(ask).toBeVisible();
      expect(await ask.evaluate((el) => el.className)).not.toMatch(/primary/i);
    });
  });
});

test.describe('새 디자인: 프로필', () => {
  test('이름·사진 고치기는 버튼 뒤에 있고, 옆에 최근 여행과 바로가기가 있어요', async ({ page }) => {
    await openWith(page, 4, '/profile');
    await expect(page.getByRole('textbox', { name: '이름', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '이름·사진 바꾸기' }).click();
    await expect(page.getByRole('textbox', { name: '이름', exact: true })).toBeVisible();
    const recent = page.getByRole('region', { name: '최근 여행' });
    await expect(recent.getByRole('link').first()).toHaveAttribute('href', /\/(diary|plan)\?trip=/);
    const shortcuts = page.getByRole('region', { name: '바로가기' });
    await expect(shortcuts.getByRole('link', { name: /내 다이어리/ })).toHaveAttribute('href', '/diary');
    await expect(shortcuts.getByRole('link', { name: /^통계/ })).toHaveAttribute('href', '/stats');
  });
});

test.describe('새 디자인: 알림 꺼짐 미리 보기', () => {
  test('켜면 오는 알림 예시 세 개와 "알림 켜기": 누르면 켜지고 알림함으로 바뀌어요', async ({ page }) => {
    await openWith(page, 4, '/notifications');
    const card = page.getByRole('region', { name: '여행 알림이 꺼져 있어요' });
    await expect(card.getByRole('listitem')).toHaveCount(3);
    await expect(card.getByRole('link', { name: '알림 설정' })).toHaveAttribute('href', '/settings?tab=notifications');
    await card.getByRole('button', { name: '알림 켜기' }).click();
    await expect(page.getByRole('region', { name: '여행 알림이 꺼져 있어요' })).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { notifications: { enabled: boolean } } } } } }).__ttotteona.store.getState().preferences.notifications.enabled)).toBe(true);
  });
});
