import { accountMenuItem, expect, flushStore, openWith, test } from './fixtures';

/** 이름 서체(디스플레이 서체) 선택: 설정 > 화면·데이터. 고른 서체의 CSS만 받고, 새로고침해도 남아요. */
const CASES = [
  { value: 'gamja', radio: /^감자꽃/, family: /Gamja Flower/, css: '/fonts/gamja-flower.css', others: ['/fonts/jua.css'] },
  { value: 'jua', radio: /^주아/, family: /Jua/, css: '/fonts/jua.css', others: ['/fonts/gamja-flower.css'] },
  { value: 'body', radio: /^본문과 같게/, family: /Pretendard/, css: null, others: ['/fonts/jua.css', '/fonts/gamja-flower.css'] },
] as const;

/** 라디오 입력은 화면 밖에 숨겨 두고 카드(label)가 대신 눌려요 */
const pick = (page: import('@playwright/test').Page, name: RegExp) => page.getByRole('radiogroup', { name: '이름 서체' }).locator('label').filter({ hasText: new RegExp(name.source.replace(/^\^/, '')) }).click();

const fontVar = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-display'));

test.describe('이름 서체 고르기', () => {
  test('세 가지 중에 고르면 --font-display가 바뀌고, 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=general');
    const group = page.getByRole('radiogroup', { name: '이름 서체' });
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(group.getByRole('radio', { name: CASES[0].radio })).toBeChecked();
    for (const item of CASES) {
      await pick(page, item.radio);
      await expect(page.locator('html')).toHaveAttribute('data-display-font', item.value);
      await expect.poll(() => fontVar(page)).toMatch(item.family);
      await flushStore(page);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-display-font', item.value);
      await expect(page.getByRole('radiogroup', { name: '이름 서체' }).getByRole('radio', { name: item.radio })).toBeChecked();
      await expect.poll(() => fontVar(page)).toMatch(item.family);
    }
  });

  for (const item of CASES) {
    test(`${item.value}: 홈에서는 고른 서체 CSS만 받고 서체 파일 합계가 400KB 이하예요`, async ({ page }) => {
      await openWith(page, 0, '/settings?tab=general');
      await pick(page, item.radio);
      await flushStore(page);
      const sheets: string[] = [];
      let bytes = 0;
      const pending: Promise<void>[] = [];
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (path.endsWith('.css') && path.startsWith('/fonts/')) sheets.push(path);
      });
      page.on('response', (response) => {
        if (/\.woff2(\?|$)/.test(response.url())) pending.push(response.body().then((body) => void (bytes += body.length)).catch(() => undefined));
      });
      await page.goto('/');
      await expect(page.locator('section[aria-labelledby="home-calendar"]')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-display-font', item.value);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForLoadState('networkidle');
      await Promise.all(pending);
      for (const other of item.others) expect(sheets, other).not.toContain(other);
      if (item.css) expect(sheets).toContain(item.css);
      expect(sheets).toContain('/fonts/pretendard.css');
      expect(bytes, `woff2 ${(bytes / 1024).toFixed(0)}KB`).toBeLessThanOrEqual(400 * 1024);
    });
  }

  test('설정을 떠나면 고르지 않은 서체 CSS는 문서에서 떼요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=general');
    await pick(page, /^주아/);
    await (await accountMenuItem(page, '프로필')).click();
    await expect(page.locator('link[rel="stylesheet"][href="/fonts/gamja-flower.css"]')).toHaveCount(0);
    await expect(page.locator('link[rel="stylesheet"][href="/fonts/jua.css"]')).toHaveCount(1);
  });
});
