/**
 * New-Test 점검(2026-12-21)에서 나온 다듬기: 사진 없는 여행의 도시 사진 표지(trip.cityCover) · 폰 홈 짧게(home.compactPhone)
 * · 겹친 여행 "+1" 대신 얇은 띠 · 폰 "+ 새 여행" 버튼이 둘째 줄을 가리지 않기 · 넓은 화면 설정 한눈에(settings.overview) · 기록 가져오기 칸.
 */
import type { Page } from '@playwright/test';
import { expect, openWith, settleLayout, test } from './fixtures';
import { PARIS, type TripSeed, openWithTrips } from './prd-helpers';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-15T03:00:00Z') });
});

const paris = (over: Partial<TripSeed> = {}): TripSeed => ({ id: 'cover-paris', name: '파리 여행', startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Europe/Paris', destinations: [PARIS], ...over });
const coverOf = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; cover?: string }[] } } } }).__ttotteona.store;
    return store.getState().trips.find((trip) => trip.id === 'cover-paris')?.cover ?? null;
  });
/** 일정 만들기의 접혀 있는 여행지 샘플 장소 목록을 펴요 */
const openSamples = async (page: Page) => {
  const samples = page.getByRole('button', { name: /^샘플 정보/ });
  if ((await samples.getAttribute('aria-expanded')) !== 'true') await samples.click();
};
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('사진 없는 여행의 표지', () => {
  test('여행지 사진으로 채우고 "샘플 사진"이라고 알려요. 여행 기록에는 저장하지 않아요', async ({ page }) => {
    await openWithTrips(page, [paris()], '/trips');
    const card = page.getByRole('article', { name: '파리 여행' });
    await expect(card.getByText(/^샘플 사진 · /)).toBeVisible();
    const image = card.locator('img').first();
    await expect(image).toHaveAttribute('src', /\/img\/places\/small\/[\w-]+-720\.webp$/);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    expect(await coverOf(page)).toBeNull();
  });

  test('도시 사진이 없는 곳은 지금처럼 자체 그림이에요', async ({ page }) => {
    await openWithTrips(page, [paris({ destinations: [{ city: '없는도시', country: '프랑스', countryCode: '250' }] })], '/trips');
    const card = page.getByRole('article', { name: '파리 여행' });
    await expect(card).toBeVisible();
    await settleLayout(page);
    await expect(card.getByText(/^샘플 사진/)).toHaveCount(0);
  });

  test.describe('기능을 끄면', () => {
    test.use({ flags: { 'trip.cityCover': false } });
    test('예전처럼 자체 그림만 보여요', async ({ page }) => {
      await openWithTrips(page, [paris()], '/trips');
      await expect(page.getByRole('article', { name: '파리 여행' })).toBeVisible();
      await settleLayout(page);
      await expect(page.getByText(/^샘플 사진/)).toHaveCount(0);
      await expect(page.locator('img[src*="/places/small/"]')).toHaveCount(0);
    });
  });

  test.describe('옛 여행 목록', () => {
    test.use({ parts: { 'trips.list': 'classic' } });
    test('옛 디자인 카드에는 샘플 사진을 넣지 않아요', async ({ page }) => {
      await openWithTrips(page, [paris()], '/trips');
      await expect(page.getByRole('article').first()).toBeVisible();
      await settleLayout(page);
      await expect(page.locator('img[src*="/places/small/"]')).toHaveCount(0);
    });
  });
});

test.describe('폰 홈', () => {
  test('데모 여행으로 두 화면(1688px) 안에 끝나고 옆으로 넘치지 않아요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4);
    await settleLayout(page);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(844 * 2);
    expect(await noSideScroll(page)).toBe(true);
  });
});

test.describe('홈 달력에 여행이 많이 겹칠 때', () => {
  const overlapping = [1, 2, 3].map((n) => paris({ id: `overlap-${n}`, name: `겹친 여행 ${n}` }));

  test('"+1" 글자 대신 얇은 띠로 보이고, 읽어 주는 이름에는 셋 다 있어요. 띠가 숫자를 덮지 않아요', async ({ page }) => {
    await openWithTrips(page, overlapping);
    const calendar = page.locator('section[aria-labelledby="home-calendar"]');
    await calendar.getByRole('tab', { name: '날짜별 보기' }).click();
    const cell = calendar.locator('button[data-date="2026-11-21"]');
    await expect(cell).toHaveAccessibleName(/겹친 여행 1.*겹친 여행 2.*겹친 여행 3/);
    await expect(cell.getByText(/^\+\d$/)).toHaveCount(0);
    const overlap = await cell.evaluate((el) => {
      const spans = [...el.querySelectorAll('span[aria-hidden="true"]')];
      const number = spans.find((span) => span.textContent === '21')!;
      const range = document.createRange();
      range.selectNodeContents(number);
      const digits = range.getBoundingClientRect();
      // 글자 상자에는 위아래 여백이 있어서 1px까지는 닿은 것으로 보지 않아요
      return spans.filter((span) => span !== number && /band/i.test(span.className) && span.getBoundingClientRect().top < digits.bottom - 3).length;
    });
    expect(overlap, '숫자를 덮는 띠').toBe(0);
  });

  test.describe('옛 캘린더', () => {
    test.use({ parts: { 'home.calendar': 'classic' } });
    test('옛 디자인은 예전처럼 "+n"으로 알려요', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openWithTrips(page, overlapping);
      const calendar = page.locator('section[aria-labelledby="home-calendar"]');
      const toggle = calendar.getByRole('button', { name: '달력 펼치기' });
      if (await toggle.count()) await toggle.click();
      await calendar.getByRole('tab', { name: '날짜별 보기' }).click();
      await expect(calendar.locator('button[data-date="2026-11-21"]').getByText(/^\+\d$/)).toBeVisible();
    });
  });
});

test.describe('내 여행', () => {
  test('폰: 떠 있는 "+ 새 여행"이 둘째 여행 줄을 가리지 않아요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4, '/trips');
    await settleLayout(page);
    const fab = (await page.getByRole('link', { name: '새 여행', exact: true }).last().boundingBox())!;
    const second = (await page.getByRole('main').getByRole('article').nth(1).boundingBox())!;
    expect(second.y + second.height).toBeLessThanOrEqual(fab.y);
  });
});

test.describe('설정', () => {
  test('넓은 화면 첫 화면에 다른 설정 바로가기가 있고 누르면 그 탭이 열려요', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWith(page, 4, '/settings');
    const overview = page.getByRole('navigation', { name: '다른 설정 바로가기' });
    await expect(overview.getByRole('heading', { name: '화면', exact: true })).toBeVisible();
    await overview.getByRole('link', { name: /^디자인/ }).click();
    await expect(page.getByRole('tab', { name: '디자인' })).toHaveAttribute('aria-selected', 'true');
    await expect(overview).toHaveCount(0);
  });

  test('기록 가져오기: 브라우저 기본 파일 칸은 숨고, 끌어다 놓는 큰 칸만 보여요', async ({ page }) => {
    await openWith(page, 4, '/settings?tab=security');
    const input = page.getByLabel('기록 파일 선택');
    await expect(input).toHaveCount(1);
    const box = await input.boundingBox();
    expect(Math.max(box?.width ?? 0, box?.height ?? 0)).toBeLessThanOrEqual(1);
  });
});

test.describe('옛 디자인은 예전 그대로', () => {
  test.use({ parts: { 'home.next': 'classic', 'plan.summary': 'classic' } });

  test('홈: 새로 더한 "내 여행 만들기"·지금 보는 곳이 없고, 지역 카드 제목과 추천 버튼 글이 예전 글이에요', async ({ page }) => {
    await openWith(page, 0);
    await expect(page.getByRole('heading', { level: 2, name: '지역 둘러보기', exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: '이곳으로 계획' })).toBeVisible();
    await expect(page.getByRole('main').getByText('내 여행 만들기')).toHaveCount(0);
    await expect(page.getByText(/^지금 보는 곳/)).toHaveCount(0);
  });

  test('일정 만들기: 장소를 담으면 예전처럼 그 장소 카드를 보여 주고, "일정에 넣기" 칸은 뜨지 않아요', async ({ page }) => {
    await openWithTrips(page, [paris()], '/plan?trip=cover-paris&tab=places');
    await openSamples(page);
    await page.getByRole('button', { name: '에펠탑 내 장소에 담기' }).click();
    await expect(page.locator('section[aria-labelledby="plan-saved-title"]').getByText('에펠탑').first()).toBeInViewport();
    await expect(page.locator('section[aria-labelledby="plan-just-added"]')).toHaveCount(0);
  });
});

test.describe('방금 담은 장소 바로 넣기 (plan.justAdded)', () => {
  test('새로 담으면 검색칸 아래에서 바로 넣고, 이미 담은 장소를 누르면 그 장소 카드로 가요', async ({ page }) => {
    await openWithTrips(page, [paris()], '/plan?trip=cover-paris&tab=places');
    await openSamples(page);
    await page.getByRole('button', { name: '에펠탑 내 장소에 담기' }).click();
    const bar = page.locator('section[aria-labelledby="plan-just-added"]');
    await expect(bar).toContainText('담은 장소 1개 · 일정 0개');
    await bar.getByRole('button', { name: /11월 20일.*일정에 넣기/ }).click();
    await expect(bar).toContainText('담은 장소 1개 · 일정 1개');
    await expect(page.getByRole('tab', { name: '날짜별 일정 1' })).toBeVisible();
    await bar.getByRole('button', { name: '담은 장소 안내 닫기' }).click();
    await expect(bar).toHaveCount(0);
    await page.getByRole('button', { name: '에펠탑 이미 담은 장소' }).click();
    await expect(page.locator('section[aria-labelledby="plan-saved-title"]').getByText('에펠탑').first()).toBeInViewport();
    await expect(bar).toHaveCount(0);
  });
});

test.describe('도움말', () => {
  test('여행지 샘플 사진의 작가·라이선스·원본을 펼쳐 볼 수 있어요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=help');
    await page.getByText('여행지 샘플 사진 출처').click();
    const list = page.getByRole('list').filter({ hasText: '보홀 · 초콜릿 힐' });
    await expect(list.getByRole('listitem').first()).toContainText('P199');
    await expect(list.getByRole('link', { name: '보홀 · 초콜릿 힐 사진 원본' })).toHaveAttribute('href', /^https:\/\/commons\.wikimedia\.org\//);
    expect(await noSideScroll(page)).toBe(true);
  });
});
