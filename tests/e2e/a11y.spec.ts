import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';

async function settle(page: Page, filled: boolean): Promise<void> {
  await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
  if (filled) await expect(page.locator('section[aria-labelledby="home-past"] article').first()).toBeVisible();
  // 페이지 전환·카드 애니메이션이 끝난 뒤에 재야 대비가 정확해요.
  await page.waitForTimeout(600);
}

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).exclude('[data-debug-root]').analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ rule: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary?.split('\n').slice(0, 3).join(' | ') })) }));
}

for (const scheme of ['light', 'dark'] as const) {
  for (const filled of [true, false]) {
    test(`axe: 홈 (${scheme}, ${filled ? '채움' : '빈 상태'}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, filled ? 4 : 0);
      await settle(page, filled);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
}
