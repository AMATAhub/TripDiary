/**
 * 새 디자인 7단계: 캘린더 한 줄 머리말·고른 날짜 칸·이 달 여행(calendar.head, calendar.day, calendar.monthTrips),
 * 탐색 사진 순위 카드·거르기 칸(explore.pick, explore.filters), 통계 숫자 여섯 칸·해마다 계획한 날(stats.head, stats.plannedYears).
 * 옛 디자인 동작은 explore-picks·inventory 등이 classic으로 고정해 따로 지켜요.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';

/** 탐색 거르기 칸: 넓은 화면은 왼쪽 칸, 폰은 "거르기" 버튼으로 여는 창 */
async function openFilters(page: Page): Promise<Locator> {
  const side = page.getByRole('complementary', { name: '여행지 거르기' });
  const button = page.getByRole('button', { name: /^거르기/ });
  await expect(side.or(button)).toBeVisible();
  if (await side.isVisible()) return side;
  await button.click();
  return page.getByRole('dialog', { name: '여행지 거르기' });
}

/** 폰이면 창을 닫고 결과를 봐요 */
async function showResults(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: '여행지 거르기' });
  if (await dialog.isVisible()) {
    await dialog.getByRole('button', { name: '결과 보기' }).click();
    await expect(dialog).toBeHidden();
  }
}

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

  test('한 줄 머리말: 제목 옆에 ‹ 연·월 ›·"오늘", 오른쪽에 여행 고르기가 있고 숫자 요약은 없어요', async ({ page }) => {
    await openWith(page, 4, '/calendar');
    const head = page.getByRole('main').locator('header').filter({ has: page.getByRole('heading', { level: 1, name: '캘린더' }) });
    await expect(head.getByRole('button', { name: '이전 달' })).toBeVisible();
    await expect(head.getByRole('button', { name: '다음 달' })).toBeVisible();
    await expect(head.getByRole('button', { name: '오늘' })).toBeVisible();
    await expect(head.getByRole('combobox', { name: '연도' })).toBeVisible();
    await expect(head.getByRole('combobox', { name: '월' })).toBeVisible();
    await expect(head.getByRole('combobox', { name: '여행별 보기' })).toBeVisible();
    await expect(page.getByText('이번 달 여행', { exact: true })).toHaveCount(0);
    // 달 이동은 머리말에서 바로 격자에 반영돼요
    const grid = page.getByRole('grid');
    const before = await grid.getAttribute('aria-label');
    await head.getByRole('button', { name: '다음 달' }).click();
    await expect(grid).not.toHaveAttribute('aria-label', before ?? '');
  });

  test('옛 디자인(calendar.head classic)에서는 달 이동·여행 고르기가 달력 카드 안에 있어요', async ({ page }) => {
    await openWith(page, 4, '/calendar?ui=classic');
    const card = page.getByRole('region', { name: '월별 여행 달력' });
    await expect(card.getByRole('button', { name: '다음 달' })).toBeVisible();
    await expect(card.getByRole('combobox', { name: '여행별 보기' })).toBeVisible();
  });

  test('옛 디자인(calendar.day classic)에서는 이 달 여행 목록이 없어요', async ({ page }) => {
    await openWith(page, 4, '/calendar?ui=classic');
    await expect(page.getByRole('region', { name: /^\d+월 여행 \d+$/ })).toHaveCount(0);
  });
});

test.describe('새 디자인: 탐색 사진 순위 카드', () => {
  test('카드는 순위·점수·도시와 한 줄 이유·예산, "점수 자세히"와 "여행 만들기"가 있어요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await (await openFilters(page)).getByRole('button', { name: '1분기(1~3월)' }).click();
    await showResults(page);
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

test.describe('새 디자인: 탐색 거르기 칸', () => {
  test('제목 줄에 탭·검색, 거르기 칸(넓은 화면 왼쪽·폰은 창)의 떠나는 때·분위기·기간 칩으로 거르고, 공유 일정 탭에서는 검색 칸이 빠져요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    // 떠나는 때: 이번 달 + 분기 + 전체
    let side = await openFilters(page);
    const when = side.getByRole('group', { name: '떠나는 때' });
    await expect(when.getByRole('button')).toHaveText([/^이번 달\(\d+월\)$/, '1분기(1~3월)', '2분기(4~6월)', '3분기(7~9월)', '4분기(10~12월)', '전체']);
    await when.getByRole('button', { name: '1분기(1~3월)' }).click();
    const mood = side.getByRole('group', { name: '분위기' }).getByRole('button', { name: '미식', exact: true });
    await mood.click();
    await expect(mood).toHaveAttribute('aria-pressed', 'true');
    const days = side.getByRole('group', { name: '추천일 수' }).getByRole('button', { name: '4일', exact: true });
    await days.click();
    await showResults(page);
    await expect(page.getByRole('heading', { name: /^1분기\(1~3월\)에 가기 좋은 곳 TOP 10 · 미식 · 4일$/ })).toBeVisible();
    side = await openFilters(page);
    await side.getByRole('group', { name: '분위기' }).getByRole('button', { name: '미식', exact: true }).click();
    await side.getByRole('group', { name: '추천일 수' }).getByRole('button', { name: '4일', exact: true }).click();
    await showResults(page);
    await expect(page.getByRole('heading', { name: '1분기(1~3월)에 가기 좋은 곳 TOP 10' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: '여행지 검색' })).toBeVisible();
    await page.getByRole('tab', { name: '공유 일정' }).click();
    await expect(page.getByRole('searchbox', { name: '여행지 검색' })).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: '여행지 거르기' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^거르기/ })).toHaveCount(0);
  });
});

test.describe('새 디자인: 통계 숫자 여섯 칸', () => {
  // 본문이 옛 디자인일 때 위쪽은 여섯 칸이에요. 본문까지 새 디자인이면 세 칸(아래 '통계 본문(시안)')
  test.use({ parts: { 'stats.body': 'classic' } });
  test('카드 상자 없이 숫자 여섯 칸이 이름과 함께 읽혀요', async ({ page }) => {
    await openWith(page, 4, '/stats');
    const head = page.getByRole('region', { name: '한눈에' });
    await expect(head.locator('dt')).toHaveText(['여행한 날', '다녀온 나라', '다녀온 여행', '계획한 여행', '담은 장소', '사진 수']);
    await expect(head.locator('dd').first()).toHaveText(/^\d+$/);
  });
});

test.describe('새 디자인: 통계 해마다 계획한 날', () => {
  test.use({ parts: { 'stats.body': 'classic' } });
  test('다가오는 여행이 있으면 계획한 날 막대와 범례, 읽어 주는 표에 "계획한 날" 칸이 있어요', async ({ page }) => {
    await openWith(page, 4, '/stats');
    await expect(page.getByText('계획한 날', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '계획한 날' })).toBeAttached();
  });
});

test.describe('새 디자인: 통계 본문(시안)', () => {
  test('숫자 세 칸, 해마다 막대 아래 해·일수(계획은 "계획 N일"), 나라별 국기 목록, "전체 ▾"로 해를 고르면 그 해만 세요', async ({ page }) => {
    await openWith(page, 4, '/stats');
    const head = page.getByRole('region', { name: '한눈에' });
    await expect(head.locator('dt')).toHaveText(['여행한 날', '다녀온 나라', '담은 장소']);
    const years = page.getByRole('region', { name: '해마다 여행한 날' });
    await expect(years.getByText(/계획 \d+일/).first()).toBeVisible();
    const countries = page.getByRole('region', { name: '나라별' });
    await expect(countries.getByRole('listitem').first()).toContainText(/다녀옴|계획/);
    const map = page.getByRole('region', { name: '다녀온 나라' });
    const bigger = map.getByRole('button', { name: '지도 크게' });
    await bigger.click();
    await expect(map.getByRole('button', { name: '지도 작게' })).toHaveAttribute('aria-pressed', 'true');

    const total = Number(await head.locator('dd').first().textContent());
    const picker = page.getByRole('combobox', { name: '통계 기간' });
    await expect(picker).toHaveValue('all');
    const options = await picker.locator('option').allTextContents();
    expect(options[0]).toBe('전체');
    expect(options.length).toBeGreaterThan(1);
    await picker.selectOption({ index: options.length - 1 });
    await expect(picker).not.toHaveValue('all');
    expect(Number(await head.locator('dd').first().textContent())).toBeLessThanOrEqual(total);
  });
});
