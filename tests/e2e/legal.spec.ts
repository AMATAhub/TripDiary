/**
 * 저작권 표시(푸터), 이용약관·개인정보 처리방침 화면, 설정 › 도움말의 출처·라이선스 (5회차 theme + legal).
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

test.describe('이용약관·개인정보 처리방침', () => {
  test('이용약관: 시행일과 조항, 초안 표시와 빈 자리가 없어요', async ({ page }) => {
    await openWith(page, 0, '/terms');
    await expect(page.getByText('TripDiary 서비스 이용약관 · 2026년 12월 23일 시행')).toBeVisible();
    for (const heading of ['1. 목적', '2. 서비스 내용', '3. 계정', '4. 이용자 콘텐츠의 권리', '5. 공유 일정과 같이 편집', '6. 금지 행위', '7. 서비스의 변경과 중단', '8. 책임의 제한', '9. 약관의 변경', '10. 준거법과 분쟁 해결', '11. 문의', '부칙'])
      await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toBeVisible();
    await expect(page.getByText('권리는 이용자에게 있어요')).toBeVisible();
    await expect(page.getByText('대한민국 법을 적용해요')).toBeVisible();
    await expect(page.getByText('초안이에요')).toHaveCount(0);
    await expect(page.getByText('확인 필요')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('개인정보 처리방침: 법정 기재 항목 순서, 기기 저장·서버 수집 항목, 구제 기관', async ({ page }) => {
    await openWith(page, 0, '/privacy');
    await expect(page.getByText('TripDiary 개인정보 처리방침 · 2026년 12월 23일 시행')).toBeVisible();
    const headings = [
      '1. 개인정보의 처리 목적',
      '2. 처리하는 개인정보 항목',
      '3. 보유·이용 기간',
      '4. 파기 절차와 방법',
      '5. 개인정보의 제3자 제공',
      '6. 개인정보 처리 위탁',
      '7. 개인정보의 국외 이전',
      '8. 기능을 쓸 때 연결되는 외부 서비스',
      '9. 이용자의 권리와 행사 방법',
      '10. 안전성 확보 조치',
      '11. 자동 수집 장치의 설치·운영과 거부',
      '12. 만 14세 미만 아동의 개인정보',
      '13. 개인정보 보호책임자',
      '14. 권익침해 구제 방법',
      '15. 처리방침의 변경',
    ];
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['들어가며', ...headings]);
    await expect(page.getByText('IndexedDB', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('로그인하지 않으면 여행 기록을 서버에 올리지 않아요.')).toBeVisible();
    await expect(page.getByText('개인정보 보호책임자: AMATA company 운영자')).toBeVisible();
    for (const line of ['국번 없이 118', '1833-6972', '국번 없이 1301', '국번 없이 182']) await expect(page.getByText(line, { exact: false })).toBeVisible();
    await expect(page.getByText('초안이에요')).toHaveCount(0);
    await expect(page.getByText('확인 필요')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
