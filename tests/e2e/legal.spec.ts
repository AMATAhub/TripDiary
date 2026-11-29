/**
 * 저작권 표시(푸터), 이용약관·개인정보 처리방침 초안 화면, 설정 › 도움말의 출처·라이선스 (5회차 theme + legal).
 * 스크린샷은 R5_SHOTS=폴더 를 주었을 때만 저장해요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openWith, settleLayout, test } from './fixtures';

const SHOTS = process.env.R5_SHOTS;

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }));
}

/** 디버그 모드의 떠 있는 "디버그" 버튼이 모바일에서 푸터 링크를 가려서(실제 방문자에겐 없어요) 키보드로 눌러요. */
async function openFooterLink(page: Page, name: string): Promise<void> {
  const link = footerLinks(page).getByRole('link', { name });
  await link.focus();
  await page.keyboard.press('Enter');
}

const footerLinks = (page: Page) => page.getByRole('navigation', { name: '약관과 출처' });

test.describe('저작권 푸터', () => {
  test('홈에는 없고(한 화면 규칙), 다른 화면의 맨 아래에 저작권 문구와 세 링크가 있어요', async ({ page }) => {
    await openWith(page, 4, '/');
    await expect(page.getByRole('heading', { name: '파리, 프랑스' }).first()).toBeVisible();
    await expect(footerLinks(page)).toHaveCount(0);

    await page.goto('/trips?debug=1');
    const footer = page.locator('footer', { hasText: '© 2026 AMATAcop. All rights reserved.' });
    await expect(footer).toBeVisible();
    await expect(footerLinks(page).getByRole('link')).toHaveText(['이용약관', '개인정보 처리방침', '출처·라이선스']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('링크가 이용약관·개인정보 처리방침·설정 도움말로 가요', async ({ page }) => {
    await openWith(page, 0, '/stats');
    await openFooterLink(page, '이용약관');
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: '이용약관' })).toBeVisible();
    await openFooterLink(page, '개인정보 처리방침');
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: '개인정보 처리방침' })).toBeVisible();
    await openFooterLink(page, '출처·라이선스');
    await expect(page).toHaveURL(/\/settings\?tab=help$/);
    await expect(page.getByRole('heading', { name: '출처·라이선스' })).toBeVisible();
    for (const name of ['Pretendard', 'Gamja Flower', 'OpenStreetMap', 'Leaflet', '배경 사진']) await expect(page.getByRole('listitem').filter({ hasText: name }).first()).toBeVisible();
    await expect(page.getByText('© 2026 AMATAcop. All rights reserved.').first()).toBeVisible();
  });

  test('홈에서도 설정 › 도움말로 약관·방침에 닿을 수 있어요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=help');
    await page.getByRole('link', { name: '이용약관' }).first().click();
    await expect(page).toHaveURL(/\/terms$/);
  });
});

test.describe('이용약관·개인정보 처리방침 초안', () => {
  test('이용약관: 초안 표시와 조항 개요, 모르는 값은 "확인 필요"', async ({ page }) => {
    await openWith(page, 0, '/terms');
    await expect(page.getByText('초안이에요 · 법률 검토가 필요해요.')).toBeVisible();
    for (const heading of ['1. 서비스 내용', '2. 이용자 콘텐츠의 권리', '3. 금지 행위', '4. 책임의 제한', '5. 문의']) await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    await expect(page.getByText('권리는 이용자에게 있어요')).toBeVisible();
    await expect(page.getByText('확인 필요').first()).toBeVisible();
  });

  test('개인정보 처리방침: 기기 저장 항목, 로그인할 때만 서버 저장, 사진 정보 처리', async ({ page }) => {
    await openWith(page, 0, '/privacy');
    await expect(page.getByText('초안이에요 · 법률 검토가 필요해요.')).toBeVisible();
    for (const heading of ['1. 이 기기에 저장되는 정보', '2. 서버로 수집하는 정보', '3. 사진 정보(EXIF) 처리', '4. 이용자의 선택', '5. 문의']) await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    await expect(page.getByText('IndexedDB', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('로그인하지 않으면 서버로 보내는 기록은 없어요')).toBeVisible();
    await expect(page.getByText('사진 파일과 사진의 촬영 위치(GPS)·기기 이름은 올리지 않아요', { exact: false })).toBeVisible();
    await expect(page.getByText('회원탈퇴로 계정과 서버의 기록을 모두 지울 수 있어요', { exact: false })).toBeVisible();
    await expect(page.getByText('확인 필요').first()).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const path of ['/terms', '/privacy']) {
      test(`axe: ${path} (${scheme}) 심각·치명 위반 0`, async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await openWith(page, 0, path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await settleLayout(page);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${path.slice(1)}-${scheme}-${testInfo.project.name}.png`, fullPage: true });
        expect(await seriousViolations(page)).toEqual([]);
      });
    }
  }
});
