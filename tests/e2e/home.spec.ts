import { calendarTripChip, expect, openWith, showCalendar, test, waitPastLoad } from './fixtures';
import { openWithTrips } from './prd-helpers';

// 홈 카드 5장 (사진 카드는 없앴어요)
const CARDS = ['home-account', 'home-calendar', 'home-next', 'home-region', 'home-map'] as const;
const card = (page: import('@playwright/test').Page, id: (typeof CARDS)[number]) => page.locator(`section[aria-labelledby="${id}"]`);
// 폰 홈에는 프로필 띠가 없어요(플래그 home.accountDesktopOnly): 프로필은 머리 막대 버튼·설정에서
const NARROW_CARDS = CARDS.filter((id) => id !== 'home-account');

/** 세계지도는 지도 칸이 화면 가까이 와야 불러와요(모바일은 아래쪽이라 스크롤해야 해요). 카드 머리 아이콘(svg)이 아니라 지도 svg를 기다려요. */
async function waitForMap(page: import('@playwright/test').Page): Promise<void> {
  const map = page.locator('section[aria-labelledby="home-map"]');
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator('svg[aria-label^="내 여행 지도"] path').first()).toBeAttached();
}

test.describe('홈 (여행 4개)', () => {
  test('카드 5장이 모두 보이고 1280×800·1440×900에서 스크롤이 0이에요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    for (const size of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await openWith(page, 4);
      for (const id of CARDS) await expect(card(page, id), `${id} @${size.width}`).toBeVisible();
      await expect(page.locator('section[aria-labelledby="home-photos"]')).toHaveCount(0);
      // 캘린더는 두 줄 높이로 가운데를 차지해요 (한 줄 카드보다 두 배 넘게 높아요)
      const calendarBox = (await card(page, 'home-calendar').boundingBox())!;
      const nextBox = (await card(page, 'home-next').boundingBox())!;
      expect(calendarBox.height, `캘린더 높이 @${size.width}`).toBeGreaterThan(nextBox.height * 2);
      await expect(card(page, 'home-region').getByRole('list', { name: '파리의 명소와 축제' }).getByRole('listitem')).toHaveCount(7);
      await waitForMap(page);
      const metrics = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(metrics.scrollHeight, `세로 스크롤 @${size.width}×${size.height}`).toBeLessThanOrEqual(metrics.innerHeight);
      expect(metrics.scrollWidth, `가로 스크롤 @${size.width}`).toBeLessThanOrEqual(metrics.innerWidth);
      // 카드가 화면 밖으로 밀려나지 않아요
      for (const id of CARDS) {
        const box = await card(page, id).boundingBox();
        expect(box && box.y + box.height <= size.height + 1, `${id} 하단 @${size.height}`).toBe(true);
      }
    }
  });

  test('390×844에서 가로 스크롤이 없어요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWith(page, 4);
    for (const id of NARROW_CARDS) await expect(card(page, id)).toBeVisible();
    await expect(card(page, 'home-account')).toHaveCount(0);
    await waitForMap(page);
    const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, bodyWidth: document.body.scrollWidth }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(metrics.bodyWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test('다음 여행 카드는 가장 가까운 예정 여행(파리)을 보여줘요', async ({ page }) => {
    await openWith(page, 4);
    await expect(card(page, 'home-next').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
    await expect(card(page, 'home-next').getByText(/D-/).first()).toBeVisible();
  });

  test('다음 여행에 사진이 없으면(장소 없음·항공편만) 여행지 일정 샘플 사진을 넣고 "샘플 사진"이라고 알려요', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-27T03:00:00Z') });
    await openWithTrips(page, [
      { id: 'bohol-next', name: '보홀 여행', startDate: '2026-12-14', endDate: '2026-12-17', timezone: 'Asia/Manila', destinations: [{ city: '보홀', country: '필리핀', countryCode: '608', lat: 9.85, lng: 124.14 }], places: [], schedule: [] },
    ]);
    const next = card(page, 'home-next');
    await expect(next.locator('img').first()).toHaveAttribute('src', /\/img\/places\/bohol-chocolate-hills\.jpg$/);
    await expect(next).toContainText('샘플 사진: 초콜릿 힐');
    // 사진 출처(위키미디어 공용)를 제목 링크의 툴팁으로 함께 알려요
    await expect(next.locator('a[title^="보홀 여행 여행 계획 열기"]')).toHaveAttribute('title', /샘플 사진: .+위키미디어 공용/);
  });

  test('캘린더 카드에 여행이 올라와요', async ({ page }) => {
    await openWith(page, 4);
    await showCalendar(page);
    await expect(await calendarTripChip(page, /파리 가을 산책/)).toBeVisible();
  });

  test('캘린더 카드(새 디자인): 접지 않는 작은 달력과 다가오는 여행 줄 목록', async ({ page }) => {
    await openWith(page, 4);
    const calendar = card(page, 'home-calendar');
    // 좁은 화면에서도 접기 버튼 없이 늘 펼쳐져 있어요
    await expect(calendar.getByRole('button', { name: /달력 (펼치기|접기)/ })).toHaveCount(0);
    await expect(calendar.getByRole('group', { name: /^\d{4}년 \d{1,2}월 날짜$/ })).toBeVisible();
    const rows = calendar.getByRole('list', { name: '다가오는 여행' }).getByRole('link');
    await expect(rows.first()).toContainText('파리 가을 산책');
    await expect(rows.first()).toHaveAttribute('href', '/plan?trip=demo-paris');
    await expect(rows.first()).toContainText(/D-\d+|D-DAY|여행 중/);
    await expect(calendar.getByRole('link', { name: '모두' })).toHaveAttribute('href', '/trips?filter=upcoming');
    await expect(calendar.getByRole('link', { name: '크게 보기' })).toHaveAttribute('href', '/calendar');
    // 다음 달로 넘기면 머리글의 달이 바뀌어요
    const label = calendar.locator('p[aria-live="polite"]').first();
    const before = await label.textContent();
    await calendar.getByRole('button', { name: '다음 달' }).click();
    await expect(label).not.toHaveText(before ?? '');
  });

  test('캘린더 카드(새 디자인): 기간 보기로 바꾸면 여행 칩에 사진이 붙고, 고른 보기는 다시 열어도 남아요', async ({ page }) => {
    await openWith(page, 4);
    const calendar = card(page, 'home-calendar');
    await expect(calendar.getByRole('tab', { name: '날짜별 보기' })).toHaveAttribute('aria-selected', 'true');
    await calendar.getByRole('tab', { name: '기간 보기' }).click();
    await expect(calendar.getByRole('tab', { name: '기간 보기' })).toHaveAttribute('aria-selected', 'true');
    const chip = calendar.getByRole('list', { name: '이 기간의 여행' }).getByRole('link', { name: /파리 가을 산책/ });
    await expect(chip).toHaveAttribute('href', '/plan?trip=demo-paris');
    await expect(chip.locator('img, [class*="cover" i]').first()).toBeVisible();
    await expect(calendar.getByRole('combobox', { name: '연도 선택' })).toBeVisible();
    await expect(calendar.getByRole('link', { name: '크게 보기' })).toHaveAttribute('href', '/calendar');
    await page.reload();
    await expect(card(page, 'home-calendar').getByRole('tab', { name: '기간 보기' })).toHaveAttribute('aria-selected', 'true');
  });

  test('지난 여행 카드는 홈에 없어요 (지난 여행은 다이어리 책장에서)', async ({ page }) => {
    await openWith(page, 4);
    await expect(card(page, 'home-region')).toBeVisible();
    await expect(page.locator('section[aria-labelledby="home-past"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '지난 여행', exact: true })).toHaveCount(0);
  });

  test('지역 둘러보기: 다음 여행(파리)이 기본이고 ‹ ›·방향키·Home/End로 넘겨요', async ({ page }) => {
    await openWith(page, 4);
    const region = card(page, 'home-region');
    await expect(region.getByRole('heading', { level: 2, name: '다른 지역 둘러보기' })).toBeVisible();
    await expect(region.getByRole('combobox', { name: '나라 선택' })).toHaveValue('250');
    await expect(region.getByRole('combobox', { name: '지역 선택' })).toHaveValue('paris');
    const list = region.getByRole('list', { name: '파리의 명소와 축제' });
    const position = region.locator('p[aria-live="polite"]');
    await expect(position).toContainText('1 / 7');
    await expect(position).toHaveText(/1 \/ 7.*파리 7곳 중 1번째, 루브르 박물관/);
    const prev = region.getByRole('button', { name: '이전 장소' });
    const next = region.getByRole('button', { name: '다음 장소' });
    await expect(prev).toHaveAttribute('aria-disabled', 'true');
    await expect(next).toHaveAttribute('aria-disabled', 'false');

    await next.click();
    await expect(position).toContainText('2 / 7');
    await expect(prev).toHaveAttribute('aria-disabled', 'false');
    await list.focus();
    await page.keyboard.press('ArrowRight');
    await expect(position).toContainText('3 / 7');
    await page.keyboard.press('ArrowLeft');
    await expect(position).toContainText('2 / 7');
    await page.keyboard.press('End');
    await expect(position).toContainText('7 / 7');
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    // 마지막 카드가 실제로 보이는 자리까지 넘어가요
    const last = list.getByRole('listitem').last();
    await expect.poll(async () => { const a = (await last.boundingBox())!; const b = (await list.boundingBox())!; return a.x + a.width <= b.x + b.width + 1; }).toBe(true);
    // 끝에서는 더 넘어가지 않아요(되돌아 감기 없음)
    await page.keyboard.press('ArrowRight');
    await expect(position).toContainText('7 / 7');
    await page.keyboard.press('Home');
    await expect(position).toContainText('1 / 7');
  });

  test('지역 둘러보기: 손으로 밀어 넘겨도(스크롤) 위치 표시가 따라와요', async ({ page }) => {
    await openWith(page, 4);
    const region = card(page, 'home-region');
    const list = region.getByRole('list', { name: '파리의 명소와 축제' });
    await expect(list).toBeVisible();
    await list.evaluate((el) => el.scrollTo({ left: (el.children[3] as HTMLElement).offsetLeft, behavior: 'instant' }));
    await expect(region.locator('p[aria-live="polite"]')).toContainText('4 / 7');
    // 스크롤 스냅: 카드가 줄 왼쪽 끝에 맞춰 멈춰요
    expect(await list.evaluate((el) => getComputedStyle(el).scrollSnapType)).toContain('mandatory');
  });

  test('지역 둘러보기: 폰에서는 카드가 한 장만 보이고, 손가락으로 밀면 한 장씩 넘어가요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', '폰 화면 전용');
    await openWith(page, 4);
    const region = card(page, 'home-region');
    const list = region.getByRole('list', { name: '파리의 명소와 축제' });
    await list.scrollIntoViewIfNeeded();
    const listBox = (await list.boundingBox())!;
    const first = (await list.getByRole('listitem').first().boundingBox())!;
    // 첫 카드가 줄 폭을 꽉 채워서 옆 카드가 보이지 않아요
    expect(Math.abs(first.width - listBox.width)).toBeLessThan(2);
    // 실제 터치로 왼쪽으로 밀기
    const cdp = await page.context().newCDPSession(page);
    const y = listBox.y + listBox.height / 2;
    const swipe = async (fromX: number, toX: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
      for (let step = 1; step <= 8; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fromX + ((toX - fromX) * step) / 8, y }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const position = region.locator('p[aria-live="polite"]');
    await swipe(listBox.x + listBox.width * 0.8, listBox.x + listBox.width * 0.2);
    await expect(position).toContainText('2 / 7');
    await swipe(listBox.x + listBox.width * 0.2, listBox.x + listBox.width * 0.8);
    await expect(position).toContainText('1 / 7');
  });

  test('지역 둘러보기: 나라·지역을 바꾸면 그 지역의 명소·축제를 처음부터 보여 줘요', async ({ page }) => {
    await openWith(page, 4);
    const region = card(page, 'home-region');
    const position = region.locator('p[aria-live="polite"]');
    await region.getByRole('button', { name: '다음 장소' }).click();
    await expect(position).toContainText('2 / 7');
    await region.getByRole('combobox', { name: '나라 선택' }).selectOption({ label: '일본' });
    await expect(region.getByRole('combobox', { name: '지역 선택' })).toHaveValue('kyoto');
    await expect(position).toContainText('1 / 8');
    await region.getByRole('combobox', { name: '지역 선택' }).selectOption({ label: '삿포로' });
    const list = region.getByRole('list', { name: '삿포로의 명소와 축제' });
    await expect(position).toContainText('1 / 7');
    const festival = list.getByRole('listitem').filter({ hasText: '삿포로 눈 축제' });
    await expect(festival).toContainText('축제·행사');
    await expect(festival).toContainText('매년 2월');
    const official = festival.getByRole('link', { name: '삿포로 눈 축제 공식 사이트 (새 창)' });
    await expect(official).toHaveAttribute('href', /^https:\/\//);
    await expect(official).toHaveAttribute('target', '_blank');
    await expect(official).toHaveAttribute('rel', /noopener/);
    // 공식 주소를 모르는 곳은 링크를 두지 않아요
    await expect(list.getByRole('listitem').filter({ hasText: '모이와산 전망대' }).getByRole('link')).toHaveCount(0);
    await expect(region.getByText('참고 정보 · 일정은 공식 사이트에서 확인하세요 · 확인 2026-11')).toBeVisible();
  });

  test('지역 둘러보기: 움직임 줄이기에서는 바로 넘어가고, 저절로 넘어가지 않아요', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWith(page, 4);
    const region = card(page, 'home-region');
    const list = region.getByRole('list', { name: '파리의 명소와 축제' });
    await expect(list).toBeVisible();
    await waitPastLoad(page, 3000);
    await expect(region.locator('p[aria-live="polite"]')).toContainText('1 / 7');
    expect(await list.evaluate((el) => el.scrollLeft)).toBe(0);
    await region.getByRole('button', { name: '다음 장소' }).click();
    // 부드러운 스크롤 없이 바로 그 카드 자리
    expect(await list.evaluate((el) => Math.abs(el.scrollLeft - (el.children[1] as HTMLElement).offsetLeft) <= 1)).toBe(true);
    await expect(region.locator('p[aria-live="polite"]')).toContainText('2 / 7');
  });

  test('지도 카드: 다녀온/계획 나라 경로와 범례가 있어요', async ({ page }) => {
    await openWith(page, 4);
    const map = card(page, 'home-map');
    await waitForMap(page);
    await expect(map.locator('path[class*="mapVisited"]').first()).toBeAttached();
    await expect.poll(() => map.locator('path[class*="mapVisited"]').count()).toBeGreaterThanOrEqual(3); // 일본·이탈리아·스페인
    await expect.poll(() => map.locator('path[class*="mapPlanned"]').count()).toBeGreaterThanOrEqual(1); // 프랑스
    const legend = map.locator('div[class*="mapLegend_"]');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('다녀옴');
    await expect(legend).toContainText('계획');
    await expect(legend).toContainText('안 가봄');
    // 통계: 다녀온 나라 3, 계획한 여행 2
    await expect(map.locator('dl dd')).toHaveText([/^\d+$/, '3', '2']);
  });

  test('글자는 어디서도 12px 미만이 아니에요', async ({ page }) => {
    await openWith(page, 4);
    await waitForMap(page);
    expect(await smallTextSweep(page)).toEqual([]);
  });
});

test.describe('홈 (4회차: 도식·달력 접기)', () => {
  // 달력 접기는 옛 디자인 캘린더(조각 home.calendar classic)의 동작이에요
  test.use({ parts: { 'home.calendar': 'classic' } });
  test('다음 여행 카드(새 UI): 사진 표지 위에 숫자 요약, 좁은 화면에서는 첫날 일정까지 보여요', async ({ page }, testInfo) => {
    await openWith(page, 4);
    const next = card(page, 'home-next');
    await expect(next.locator('dt')).toHaveText(['기간', '일정', '장소', '예산']);
    // 숫자 칸 글자가 잘리지 않아요
    const clipped = await next.locator('dd').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length);
    expect(clipped).toBe(0);
    const firstDay = next.getByRole('list', { name: '첫날 일정' });
    if (testInfo.project.name === 'mobile') {
      await expect(firstDay).toBeVisible();
      await expect(firstDay.getByRole('listitem')).toHaveCount(3);
    }
  });

  test('좁은 화면에서 달력은 요약으로 접혀 있고 펼치기·접기 버튼으로 바뀌어요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', '좁은 화면 전용');
    await openWith(page, 4);
    const calendar = card(page, 'home-calendar');
    const toggle = calendar.getByRole('button', { name: '달력 펼치기' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(calendar.getByText(/^다가오는 여행 \d+개 · 다음: /)).toBeVisible();
    await expect(calendar.getByRole('list', { name: '이 기간의 여행' })).toBeHidden();
    // 다음 여행 카드가 달력보다 위에 있어요
    const nextBox = await card(page, 'home-next').boundingBox();
    const calBox = await calendar.boundingBox();
    expect(nextBox && calBox && nextBox.y < calBox.y).toBe(true);
    await toggle.click();
    const opened = calendar.getByRole('button', { name: '달력 접기' });
    await expect(opened).toHaveAttribute('aria-expanded', 'true');
    await expect(calendar.getByRole('list', { name: '이 기간의 여행' })).toBeVisible();
    await opened.click();
    await expect(calendar.getByRole('button', { name: '달력 펼치기' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('넓은 화면에서는 달력 접기 버튼이 없어요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    await openWith(page, 4);
    await expect(card(page, 'home-calendar').getByRole('button', { name: /달력 (펼치기|접기)/ })).toHaveCount(0);
    await expect(card(page, 'home-calendar').getByRole('list', { name: '이 기간의 여행' })).toBeVisible();
  });

  test('저장 표시는 "이 기기에 저장됨"을 보여 줘요 (넓은 화면)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', '데스크톱 전용');
    await openWith(page, 4);
    await expect(page.getByRole('status').getByText('이 기기에 저장됨')).toBeVisible();
  });
});

test.describe('홈 (여행 0개)', () => {
  test('디자인된 빈 상태: 점선 칩, 이곳으로 계획, 첫 지역 둘러보기, 0 통계', async ({ page }, testInfo) => {
    const narrow = testInfo.project.name === 'mobile';
    await openWith(page, 0);
    for (const id of narrow ? NARROW_CARDS : CARDS) await expect(card(page, id)).toBeVisible();

    const calendar = card(page, 'home-calendar');
    await showCalendar(page);
    const dashed = calendar.getByRole('link', { name: '첫 여행 놓기' });
    await expect(dashed).toBeVisible();
    await expect(dashed).toHaveAttribute('href', '/trips/new');
    expect(await dashed.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');

    await expect(card(page, 'home-next').getByRole('button', { name: /^.+ 여행 만들기$/ })).toBeVisible();

    // 여행이 없으면 지역 둘러보기는 사전의 첫 나라(일본·교토)이고, 교토는 보유 사진을 써요
    const region = card(page, 'home-region');
    await expect(region.getByRole('combobox', { name: '지역 선택' })).toHaveValue('kyoto');
    await expect(region.locator('p[aria-live="polite"]')).toContainText('1 / 8');
    await expect(region.getByRole('listitem').first().locator('img')).toHaveAttribute('src', /\/img\/kyoto-a\.webp$/);

    const map = card(page, 'home-map');
    await map.scrollIntoViewIfNeeded();
    await expect(map.locator('dl dd')).toHaveText(['0', '0', '0']);
    await expect(map.getByText('아직 다녀오거나 계획한 나라가 없어요')).toBeAttached();
    if (narrow) await expect(card(page, 'home-account')).toHaveCount(0);
    else await expect(card(page, 'home-account').getByText('첫 여행을 기다리는 중')).toBeVisible();
  });

  test('빈 상태도 1280×800에서 스크롤 없이 한 화면이고, 390에서 가로로 넘치지 않아요', async ({ page }, testInfo) => {
    await openWith(page, 0);
    await waitForMap(page);
    if (testInfo.project.name === 'desktop') {
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollHeight, h: window.innerHeight }));
      expect(m.s).toBeLessThanOrEqual(m.h);
    }
    const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: window.innerWidth }));
    expect(w.s).toBeLessThanOrEqual(w.w);
  });

  test('빈 상태에서도 12px 미만 글자가 없어요', async ({ page }) => {
    await openWith(page, 0);
    await waitForMap(page);
    expect(await smallTextSweep(page)).toEqual([]);
  });
});

/** 화면에 보이는 글자 중 계산된 크기가 12px 미만인 요소 목록 (디버그 패널 제외) */
async function smallTextSweep(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('[data-debug-root]')) continue;
      const hasText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '');
      if (!hasText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size < 12) found.add(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').slice(0, 40)} ${size}px "${(el.textContent ?? '').trim().slice(0, 20)}"`);
    }
    return [...found];
  });
}
