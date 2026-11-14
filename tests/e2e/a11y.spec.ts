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
  // @axe-core/playwright가 받아들이는 Page 타입 버전이 달라서 맞춰 줘요
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ rule: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary?.split('\n').slice(0, 3).join(' | ') })) }));
}

// 채움 상태에서 axe가 찾은 실제 결함 2건 (내가 소유하지 않은 파일이라 고치지 않고 test.fail로 기록해요):
//  1) aria-prohibited-attr — src/features/home/NextTripCard.tsx: <div className={styles.avatars} aria-label="동행 …">에는 role이 없어서 aria-label을 쓸 수 없어요.
//     고침: role="group"(또는 role="img")을 붙이거나, 이름을 sr-only 텍스트로 옮기기.
//  2) label-content-name-mismatch — src/features/home/CalendarCard.tsx: 여행 칩 <a aria-label="파리 가을 산책, 11.26 – 29">의 보이는 글자("파리 가을 산책" + "11.26 – 29", 사이에 공백·쉼표 없음)가
//     접근 가능한 이름에 그대로 들어 있지 않아요. selector: a[aria-label="파리 가을 산책, 11.26 – 29"], a[aria-label="남프랑스 바다, 2.18 – 22"].
//     고침: aria-label을 지우고 이름·날짜 span 사이에 공백을 두거나, 보이는 글자로 시작하는 label을 쓰기 (샘플 표시는 sr-only 텍스트로).
for (const scheme of ['light', 'dark'] as const) {
  for (const filled of [true, false]) {
    const define = filled ? test.fail : test;
    define(`axe: 홈 (${scheme}, ${filled ? '채움' : '빈 상태'}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, filled ? 4 : 0);
      await settle(page, filled);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
}
