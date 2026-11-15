import { expect, flushStore, openWith, test } from './fixtures';
import { addReelPhotos, freezeClock, photoCard, reelHost, reelPosition, setTabHidden } from './home-helpers';

/** 사진 5장(교토 3 · 로마 2)을 넣고 홈을 다시 열어요. 마우스는 카드 밖(0,0)에 있어요. */
async function openWithPhotos(page: import('@playwright/test').Page): Promise<void> {
  await freezeClock(page);
  await openWith(page, 4);
  await addReelPhotos(page);
  await page.reload();
  await expect(reelPosition(page)).toContainText('1 / 5');
  await page.mouse.move(0, 0);
}

/** 사진 한 장 시간(보통 7초) + 넘어가는 움직임 보다 조금 더 */
const ONE_SLIDE_MS = 8_200;

test.describe('홈 사진 카드 — 사진이 없을 때', () => {
  test('예시 사진(교토)에 "예시" 칩, 사진 가져오기·다이어리 열기, 첫 화면 사진으로 바로 받아요', async ({ page }) => {
    await freezeClock(page);
    await openWith(page, 0);
    const card = photoCard(page);
    await expect(card.getByRole('heading', { name: '함께한 사진' })).toBeVisible();
    await expect(card.getByText('예시', { exact: true })).toBeVisible();
    const image = card.locator('img');
    await expect(image).toHaveAttribute('src', /\/img\/kyoto-b\.webp$/);
    await expect(image).toHaveAttribute('fetchpriority', 'high');
    // 다녀온 여행이 없으면 사진으로 여행을 시작해요
    await expect(card.getByRole('link', { name: '사진 가져오기' })).toHaveAttribute('href', '/trips/new?intent=photos');
    await expect(card.getByRole('link', { name: '다이어리 열기' })).toHaveAttribute('href', '/diary');
    // 사진이 없으면 넘기기 단추가 없어요
    await expect(card.getByRole('button', { name: /슬라이드쇼|다음 사진/ })).toHaveCount(0);
    // 첫 화면 우선순위 사진은 두 장까지(사진 카드 예시 + 다음 여행 카드)
    expect(await page.locator('img[fetchpriority="high"]').count()).toBeLessThanOrEqual(2);
  });

  test('다녀온 여행이 있으면 "사진 가져오기"는 가장 최근 여행 다이어리의 사진 가져오기로 가요', async ({ page }) => {
    await freezeClock(page);
    await openWith(page, 4);
    await expect(photoCard(page).getByRole('link', { name: '사진 가져오기' })).toHaveAttribute('href', '/diary?trip=demo-kyoto&import=1');
  });
});

test.describe('홈 사진 카드 — 슬라이드쇼', () => {
  test('최근 여행부터 보여 주고 ‹ ›로 넘기며(끝에서 처음으로), 장소 칩은 그날 다이어리로 가요', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    const kyoto = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; startDate: string; places: { name: string }[] }[] } } } }).__ttotteona.store.getState().trips.find((trip) => trip.id === 'demo-kyoto'));
    await expect(reelPosition(page)).toHaveText(/1 \/ 5.*사진 5장 중 1번째, 교토 단풍 여행/);
    await expect(card.getByText('교토 단풍 여행', { exact: true })).toBeVisible();
    const place = card.getByRole('link', { name: new RegExp(`^${kyoto!.places[0]!.name} — 교토 단풍 여행`) });
    await expect(place).toHaveAttribute('href', `/diary?trip=demo-kyoto&date=${kyoto!.startDate}`);
    // 그려 두는 사진은 앞·지금·뒤 3장 + 지금 사진의 큰 파일 1장까지
    expect(await card.locator('img').count()).toBeLessThanOrEqual(4);

    await card.getByRole('button', { name: '다음 사진' }).click();
    await expect(reelPosition(page)).toContainText('2 / 5');
    // 장소가 연결되지 않은 사진은 "그날 기록"
    await expect(card.getByRole('link', { name: /^그날 기록 — 교토 단풍 여행/ })).toBeVisible();
    await card.getByRole('button', { name: '이전 사진' }).click();
    await expect(reelPosition(page)).toContainText('1 / 5');
    await card.getByRole('button', { name: '이전 사진' }).click();
    await expect(reelPosition(page)).toContainText('5 / 5');
    await expect(card.getByText('로마와 밀라노', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: '다음 사진' }).click();
    await expect(reelPosition(page)).toContainText('1 / 5');

    await place.click();
    await expect(page).toHaveURL(new RegExp(`/diary\\?trip=demo-kyoto&date=${kyoto!.startDate}`));
  });

  test('저절로 넘어가고, 일시정지하면 멈추고 재생하면 다시 넘어가요 (WCAG 2.2.2)', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'true');
    await page.clock.runFor(ONE_SLIDE_MS);
    await expect(reelPosition(page)).toContainText('2 / 5');

    await card.getByRole('button', { name: '슬라이드쇼 일시정지' }).click();
    await expect(card.getByRole('button', { name: '슬라이드쇼 재생' })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.locator('body').focus();
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await page.clock.runFor(ONE_SLIDE_MS * 3);
    await expect(reelPosition(page)).toContainText('2 / 5');

    // 재생을 누르면 마우스·포커스가 카드 안에 있어도 바로 다시 넘어가요
    await card.getByRole('button', { name: '슬라이드쇼 재생' }).click();
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'true');
    await page.clock.runFor(ONE_SLIDE_MS);
    await expect(reelPosition(page)).toContainText('3 / 5');
  });

  test('마우스를 올리거나 포커스가 들어오면 멈추고, 방향키로 넘겨요', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    const stage = card.getByRole('group', { name: '여행 사진' });
    await stage.hover();
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await page.clock.runFor(ONE_SLIDE_MS * 2);
    await expect(reelPosition(page)).toContainText('1 / 5');
    await page.mouse.move(0, 0);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'true');

    await stage.focus();
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(reelPosition(page)).toContainText('2 / 5');
    await page.keyboard.press('End');
    await expect(reelPosition(page)).toContainText('5 / 5');
    await page.keyboard.press('Home');
    await expect(reelPosition(page)).toContainText('1 / 5');
    await page.keyboard.press('ArrowLeft');
    await expect(reelPosition(page)).toContainText('5 / 5');
    // 멈춘 동안에는 위치를 읽어 줘요(자동으로 넘어갈 때는 조용히)
    await expect(reelPosition(page)).toHaveAttribute('aria-live', 'polite');
  });

  test('탭이 숨겨지면(visibilitychange) 멈추고 다시 보이면 이어 가요', async ({ page }) => {
    await openWithPhotos(page);
    await setTabHidden(page, true);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await page.clock.runFor(ONE_SLIDE_MS * 3);
    await expect(reelPosition(page)).toContainText('1 / 5');
    await setTabHidden(page, false);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'true');
    await page.clock.runFor(ONE_SLIDE_MS);
    await expect(reelPosition(page)).toContainText('2 / 5');
  });

  test('카드가 화면 밖으로 나가면 멈춰요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithPhotos(page);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'true');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await page.clock.runFor(ONE_SLIDE_MS * 2);
    await expect(reelPosition(page)).toContainText('1 / 5');
  });

  test('움직임 줄이기: 저절로 넘어가지 않고 재생 단추도 없어요, 손으로는 바로 넘어가요', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWithPhotos(page);
    const card = photoCard(page);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    await expect(card.getByRole('button', { name: /슬라이드쇼/ })).toHaveCount(0);
    await page.clock.runFor(ONE_SLIDE_MS * 3);
    await expect(reelPosition(page)).toContainText('1 / 5');
    await card.getByRole('button', { name: '다음 사진' }).click();
    await expect(reelPosition(page)).toContainText('2 / 5');
    // 옆으로 미끄러지는 움직임 없이 바로
    expect(await card.locator('[class*="reelTrack"]').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.01);
    await card.getByRole('button', { name: '사진 보기 설정' }).click();
    await expect(card.getByRole('checkbox', { name: '홈을 열면 자동으로 넘기기' })).toBeDisabled();
    await expect(card.getByText('기기의 움직임 줄이기 설정이 켜져 있어 손으로만 넘겨요.')).toBeVisible();
  });

  test('옆으로 밀어(스와이프) 넘기고, 조금만 밀면 제자리로 돌아와요', async ({ page }) => {
    await openWithPhotos(page);
    const stage = photoCard(page).getByRole('group', { name: '여행 사진' });
    const box = (await stage.boundingBox())!;
    const y = box.y + box.height * 0.3;
    const x = box.x + box.width * 0.6;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 4 });
    await page.mouse.move(x - 140, y, { steps: 6 });
    await page.mouse.up();
    await expect(reelPosition(page)).toContainText('2 / 5');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 140, y, { steps: 8 });
    await page.mouse.up();
    await expect(reelPosition(page)).toContainText('1 / 5');
    // 조금만 밀면 넘기지 않아요
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 20, y, { steps: 4 });
    await page.mouse.up();
    await expect(reelPosition(page)).toContainText('1 / 5');
  });

  test('보기 설정(여행·속도·맞춤·자동 재생)은 이 기기에 기억해요', async ({ page }) => {
    await openWithPhotos(page);
    const card = photoCard(page);
    const settings = card.getByRole('button', { name: '사진 보기 설정' });
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    const panel = card.getByRole('group', { name: '사진 보기 설정' });
    await panel.getByRole('combobox', { name: '보여 줄 여행' }).selectOption({ label: '로마와 밀라노 · 2장' });
    await expect(reelPosition(page)).toContainText('1 / 2');
    await panel.getByRole('tab', { name: '빠르게' }).click();
    await panel.getByRole('tab', { name: '원본 비율' }).click();
    await panel.getByRole('checkbox', { name: '홈을 열면 자동으로 넘기기' }).uncheck();
    await expect(card.getByRole('button', { name: '슬라이드쇼 재생' })).toBeVisible();
    await panel.getByRole('button', { name: '설정 닫기' }).click();
    await expect(panel).toHaveCount(0);
    await expect(card.getByRole('group', { name: '여행 사진' })).toHaveAttribute('data-fit', 'contain');

    await flushStore(page);
    await page.reload();
    await expect(reelPosition(page)).toContainText('1 / 2');
    await expect(card.getByRole('group', { name: '여행 사진' })).toHaveAttribute('data-fit', 'contain');
    await expect(card.getByRole('button', { name: '슬라이드쇼 재생' })).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(reelHost(page)).toHaveAttribute('data-playing', 'false');
    // 빠르게(5초)로 재생
    await card.getByRole('button', { name: '슬라이드쇼 재생' }).click();
    await page.clock.runFor(6_200);
    await expect(reelPosition(page)).toContainText('2 / 2');
    // 고른 여행에 사진이 없어지면 모든 여행으로 돌아가요
    await page.evaluate(() => localStorage.setItem('ttotteona:home-photos:v1', JSON.stringify({ trip: 'gone-trip' })));
    await page.reload();
    await expect(reelPosition(page)).toContainText('1 / 5');
  });
});
