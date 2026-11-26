import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openWith, settleLayout, test } from './fixtures';

/** 탐색 > 여행지: 월별 추천 TOP 10 (100점 만점)과 "점수 자세히" 대화상자 */

async function axeSerious(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .exclude('[data-debug-root]')
    .analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

test.describe('탐색 여행지: 월별 추천 TOP 10', () => {
  test('달을 바꾸면 그 달의 순위가 점수 내림차순으로 보여요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '1월', exact: true }).click();
    await expect(page.getByRole('heading', { name: '1월 추천 TOP 10' })).toBeVisible();
    const list = page.getByRole('main').getByRole('list').filter({ has: page.getByRole('heading', { level: 3 }) }).first();
    await expect(list.getByRole('listitem').first()).toContainText('1위');
    await expect.poll(async () => {
      const texts = await list.getByRole('listitem').locator('p:has(> span:nth-child(2))').allInnerTexts();
      const scores = texts.map((t) => Number(t.replace(/\D/g, '')));
      return scores.length > 1 && scores.every((v, i) => i === 0 || (scores[i - 1] ?? 0) >= v);
    }).toBe(true);
    await page.getByRole('button', { name: '2월', exact: true }).click();
    await expect(page.getByRole('heading', { name: '2월 추천 TOP 10' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('참고 정보 · 출처');
    await expect(page.getByRole('main')).not.toContainText('샘플 정보');
  });

  test('카드의 세부 점수는 글로도 읽혀요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '1월', exact: true }).click();
    await expect(page.getByRole('main').getByText(/세부 점수: 안전 \d+\/25, 날씨 \d+\/25, 시기 볼거리 \d+\/20, 혼잡·가격 \d+\/15, 평균 여행경비 \d+\/15/).first()).toBeAttached();
  });

  test('"점수 자세히"로 대화상자를 열고 닫으면 열었던 버튼으로 초점이 돌아와요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '1월', exact: true }).click();
    const opener = page.getByRole('button', { name: /점수 자세히/ }).first();
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2 })).toContainText(/1위 .+ · 1월 · \d+점/);
    for (const [label, max] of [['안전', 25], ['날씨', 25], ['시기 볼거리', 20], ['혼잡·가격', 15], ['평균 여행경비', 15]] as const) {
      await expect(dialog.getByText(new RegExp(`^\\d+/${max}$`)).first()).toBeVisible();
      await expect(dialog.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(dialog).toContainText('점수 기준');
    await expect(dialog).toContainText('기준일');
    await expect(dialog.getByRole('link', { name: /이곳으로 여행 계획 만들기/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    // 카드 아무 곳이나 눌러도 열려요
    // 카드를 덮은 버튼이 눌림을 받아요 (제목 자리를 눌러도 열려요)
    const box = await page.getByRole('heading', { level: 3 }).first().boundingBox();
    console.log('DBGZ', await page.evaluate(() => { const out: string[] = []; for (const [x, y] of [[157, 399], [180, 408], [400, 450], [160, 600]]) out.push(`${x},${y}:${document.elementFromPoint(x!, y!)?.tagName}.${document.elementFromPoint(x!, y!)?.className.slice(0, 20)}`); return out.join(' | ') + ' scroll=' + window.scrollY; }));
    console.log('DBGX', JSON.stringify(box), await page.evaluate(() => { const b = document.querySelector('[class*=detailBtn]') as HTMLElement; const r = b.getBoundingClientRect(); const a = getComputedStyle(b, '::after'); const bp = getComputedStyle(b).position; return [r.x, r.y, r.width, r.height, a.position, a.width, a.height, bp, document.elementFromPoint(160, 400)?.tagName].join(' '); }));
    await page.mouse.click((box?.x ?? 0) + 4, (box?.y ?? 0) + 4);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
    console.log('DBGY', await page.evaluate(() => [...document.querySelectorAll('dialog')].map((d) => d.open + ':' + d.innerHTML.length + ':' + document.activeElement?.outerHTML.slice(0, 60)).join(' ')));
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '닫기' }).click();
    await expect(dialog).toBeHidden();
  });

  test('출처 링크는 https 새 창이고 noopener noreferrer예요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '1월', exact: true }).click();
    await page.getByRole('button', { name: /점수 자세히/ }).first().click();
    const links = page.getByRole('dialog').getByRole('link', { name: /\(새 창\)|새 창/ });
    await expect(links.first()).toBeVisible();
    const count = await links.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const link = links.nth(i);
      await expect(link).toHaveAttribute('href', /^https:\/\//);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
      await expect(link).toHaveAttribute('rel', /noreferrer/);
    }
  });

  test('"전체"는 도시마다 한 번씩 보여요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '전체', exact: true }).click();
    await expect(page.getByRole('heading', { name: '도시별 최고 점수 순위' })).toBeVisible();
    const names = await page.getByRole('main').getByRole('heading', { level: 3 }).allInnerTexts();
    expect(names.length).toBeGreaterThan(3);
    expect(new Set(names.map((n) => n.replace(/^\d+위\s*/, ''))).size).toBe(names.length);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 목록과 대화상자 · ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, 0, '/explore');
      await page.getByRole('button', { name: '1월', exact: true }).click();
      await expect(page.getByRole('heading', { name: '1월 추천 TOP 10' })).toBeVisible();
      await settleLayout(page);
      expect(await axeSerious(page)).toEqual([]);
      await page.getByRole('button', { name: /점수 자세히/ }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await settleLayout(page);
      expect(await axeSerious(page)).toEqual([]);
    });
  }
});

test('TMP mouse', async ({ page }) => {
  await openWith(page, 0, '/explore');
  await page.getByRole('button', { name: '1월', exact: true }).click();
  const box = await page.getByRole('heading', { level: 3 }).first().boundingBox();
  await page.mouse.click((box?.x ?? 0) + 4, (box?.y ?? 0) + 4);
  await expect(page.getByRole('dialog')).toBeVisible();
});
