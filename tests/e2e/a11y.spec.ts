import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { lowContrastTextScrolled } from './contrast';
import { expect, openWith, settleLayout, test } from './fixtures';

async function settle(page: Page, filled: boolean): Promise<void> {
  await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
  if (filled) await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
  await expect(page.locator('section[aria-labelledby="home-region"] li').first()).toBeVisible();
  // 페이지 전환·카드 애니메이션이 끝난 뒤에 재야 대비가 정확해요.
  await settleLayout(page);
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
    const define = test;
    define(`axe: 홈 (${scheme}, ${filled ? '채움' : '빈 상태'}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, filled ? 4 : 0);
      await settle(page, filled);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
}

// ───────────── 화면별 글자 대비 (axe color-contrast + 실제 픽셀) · 라이트/다크 × 배경 사진 두 장 ─────────────
// 배경은 "지난번과 다른 쪽"을 고르므로, 저장값에 반대쪽을 넣어 두면 원하는 사진이 떠요.
const CONTRAST_SCREENS = [
  { name: '홈', path: '/' },
  { name: '내 여행', path: '/trips' },
  { name: '새 여행', path: '/trips/new' },
  { name: '계획', path: '/plan?trip=demo-paris' },
  { name: '캘린더', path: '/calendar' },
  { name: '다이어리', path: '/diary?trip=demo-kyoto' },
  { name: '탐색', path: '/explore' },
  { name: '통계', path: '/stats' },
  { name: '프로필', path: '/profile' },
  { name: '알림', path: '/notifications' },
  { name: '설정', path: '/settings?tab=notifications' },
] as const;

for (const scheme of ['light', 'dark'] as const) {
  for (const bg of ['sunset', 'blue'] as const) {
    test(`대비: 모든 화면의 글자가 4.5:1 이상 (${scheme}, 배경 ${bg})`, async ({ page, context, allowConsole }) => {
      test.setTimeout(120_000);
      allowConsole(/Failed to load resource|ERR_/);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, 4);
      await context.addInitScript((shown) => {
        try {
          localStorage.setItem('ttotteona:bg', shown === 'sunset' ? 'blue' : 'sunset');
        } catch {
          /* 저장소를 못 쓰면 그대로 둬요 */
        }
      }, bg);
      const problems: string[] = [];
      for (const screen of CONTRAST_SCREENS) {
        await page.goto(`${screen.path}${screen.path.includes('?') ? '&' : '?'}debug=1`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('[data-bg]')).toHaveAttribute('data-bg', bg);
        await settleLayout(page);
        const axe = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withRules(['color-contrast']).exclude('[data-debug-root]').analyze();
        for (const violation of axe.violations) for (const node of violation.nodes) problems.push(`[${screen.name}] axe ${node.target.join(' ')}`);
        for (const item of await lowContrastTextScrolled(page)) problems.push(`[${screen.name}] ${item}`);
      }
      expect(problems).toEqual([]);
    });
  }
}

// 계획의 "날짜별 일정" 탭(데모 데이터, 하루 펼침)은 첫 화면 밖에 글자가 많아서 따로, 맨 아래까지 훑어요.
for (const scheme of ['light', 'dark'] as const) {
  test(`대비: 계획 "날짜별 일정" 탭 전체 스크롤 (${scheme})`, async ({ page, allowConsole }) => {
    test.setTimeout(90_000);
    allowConsole(/Failed to load resource|ERR_/);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWith(page, 4, '/plan?trip=demo-paris');
    await page.getByRole('tab', { name: /날짜별 일정/ }).click();
    await expect(page.getByRole('tabpanel', { name: '날짜별 일정' })).toBeVisible();
    await page.getByRole('button', { name: '모두 펴기' }).click();
    await expect(page.getByRole('button', { name: /일정 접기$/ }).first()).toBeVisible();
    await settleLayout(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    const axe = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withRules(['color-contrast']).exclude('[data-debug-root]').analyze();
    const problems = axe.violations.flatMap((violation) => violation.nodes.map((node) => `axe ${node.target.join(' ')}`));
    problems.push(...(await lowContrastTextScrolled(page)));
    expect(problems).toEqual([]);
  });
}

test('접근성: 계획 날짜 칩의 이름이 보이는 글자로 시작하고 레이블 불일치가 없어요', async ({ page }) => {
  await openWith(page, 4, '/plan?trip=demo-paris');
  await page.getByRole('tab', { name: /날짜별 일정/ }).click();
  const chip = page.getByRole('button', { name: /^1일 · / }).first();
  await expect(chip).toBeVisible();
  await expect(chip).not.toHaveAttribute('aria-label', /.+/);
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withRules(['label-content-name-mismatch']).exclude('[data-debug-root]').analyze();
  expect(results.violations).toEqual([]);
});

test('접근성: 지도 마커의 눌리는 칸이 24px 이상이에요 (axe target-size)', async ({ page, allowConsole }) => {
  allowConsole(/Failed to load resource|ERR_/);
  await openWith(page, 4, '/diary?trip=demo-kyoto');
  // 지도는 "지도" 탭에 있어요(기본 탭은 하루 기록).
  await page.getByRole('tab', { name: '지도' }).click();
  // 타일이 오면 Leaflet 마커, 못 오면 벡터 지도 대체 화면이 떠요 — 어느 쪽이든 지도가 자리 잡을 때까지 기다려요.
  await expect(page.locator('.leaflet-marker-icon, [role="region"][aria-label*="지도"] svg[role="img"]').first()).toBeVisible();
  await settleLayout(page);
  const sizes = await page.evaluate(() => Array.from(document.querySelectorAll('.leaflet-marker-icon')).map((el) => el.getBoundingClientRect().width));
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(24);
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withRules(['target-size']).exclude('[data-debug-root]').analyze();
  expect(results.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
});
