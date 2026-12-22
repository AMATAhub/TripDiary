/**
 * 다꾸 다이어리(플래그 diary.scrapbook): 펼친 책과 책장, 꾸미기 화면(끌기·분위기·되돌리기·저장), 몽글 숨김.
 * 시각은 2026-12-22 12:00(도쿄)로 고정해요.
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, settleLayout, test } from './fixtures';
import { type TripSeed, addPhoto, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-12-22T03:00:00Z';
const KYOTO = { city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 };
const TRIPS: TripSeed[] = [
  { id: 'bohol', name: '보홀 바다', startDate: '2026-12-01', endDate: '2026-12-03', destinations: [{ city: '보홀', country: '필리핀', countryCode: '608' }] },
  {
    id: 'kyoto',
    name: '가을 교토',
    startDate: '2026-11-19',
    endDate: '2026-11-22',
    destinations: [KYOTO],
    notes: [
      { date: '2026-11-19', text: '기요미즈데라에서 내려다본 단풍이 오래 기억에 남을 것 같아요.' },
      { date: '2026-11-20', text: '이른 아침 도리이 길은 우리 발소리만 들렸어요.' },
    ],
    visits: [{ id: 'v1', date: '2026-11-19', title: '산넨자카' }],
  },
  { id: 'paris', name: '파리 산책', startDate: '2026-05-01', endDate: '2026-05-07', destinations: [{ city: '파리', country: '프랑스', countryCode: '250' }], notes: [{ date: '2026-05-02', text: '에펠탑' }] },
  { id: 'soon', name: '겨울 삿포로', startDate: '2027-12-16', endDate: '2027-12-19' },
];

async function open(page: Page, path = '/diary'): Promise<void> {
  await openWithTrips(page, TRIPS, '/');
  await setFakeNow(page, NOW);
  await addPhoto(page, { id: 'k1', tripId: 'kyoto', date: '2026-11-19' });
  await go(page, path);
}
async function go(page: Page, path: string): Promise<void> {
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await debugReady(page);
}
const main = (page: Page) => page.getByRole('main');
const book = (page: Page) => main(page).getByRole('region', { name: /^펼친 다이어리/ });
const editor = (page: Page) => page.getByRole('dialog', { name: /다이어리 꾸미기/ });
interface Saved {
  mood: string;
  cover: string;
  auto?: boolean;
  items: { id: string; k: string; ref: string; p: number; x: number; y: number; w: number; r: number }[];
}
const saved = (page: Page, id = 'kyoto') =>
  page.evaluate((tripId) => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; decor?: unknown }[] } } } }).__ttotteona.store.getState().trips.find((trip) => trip.id === tripId)?.decor ?? null, id) as Promise<Saved | null>;

async function openEditor(page: Page): Promise<void> {
  await book(page).getByRole('link', { name: '꾸미기', exact: true }).click();
  await expect(editor(page)).toBeVisible();
  await settleLayout(page);
}

/** 스티커는 "알아서 꾸미기"를 눌러야 붙어요 */
async function shuffle(page: Page): Promise<void> {
  await expect(editor(page).locator('[data-kind="sticker"]')).toHaveCount(0);
  await editor(page).getByRole('button', { name: '알아서 꾸미기' }).click();
  await expect(editor(page).locator('button[data-item="s-0-a"]')).toBeVisible();
}

test.describe('첫 화면', () => {
  test('기록이 있는 가장 최근 여행이 펼쳐지고, 메모지를 누르면 그날 기록이 열려요', async ({ page }) => {
    await open(page);
    await expect(book(page)).toHaveAttribute('aria-label', '펼친 다이어리: 가을 교토');
    const memo = book(page).getByRole('link', { name: /1일 차.*단풍이 오래.*산넨자카/ });
    await expect(memo).toHaveAttribute('href', '/diary?trip=kyoto&date=2026-11-19');
    // 비어 있는 다이어리는 책장에서만 조용히 알려요
    await expect(main(page).getByRole('list', { name: '내 책장' })).toContainText('아직 비어 있어요');
    await expect(main(page).getByRole('link', { name: '떠나기 전 여행 1개는 내 여행에 있어요' })).toBeVisible();
    await memo.click();
    await expect(page).toHaveURL(/trip=kyoto&date=2026-11-19/);
  });

  test('책장에서 고르면 그 책이 펼쳐지고, 사진 앨범은 그 여행의 앨범으로 바로 가요', async ({ page }) => {
    await open(page);
    const shelf = main(page).getByRole('list', { name: '내 책장' });
    await expect(shelf.getByRole('link')).toHaveCount(3);
    await expect(shelf.getByRole('link', { name: /가을 교토/ })).toHaveAttribute('aria-current', 'true');
    await shelf.getByRole('link', { name: /파리 산책/ }).click();
    await expect(book(page)).toHaveAttribute('aria-label', '펼친 다이어리: 파리 산책');
    await expect(book(page)).toBeFocused();
    // 7일 여행: 장을 넘겨요
    await book(page).getByRole('button', { name: '뒷장' }).click();
    await expect(book(page).getByRole('status')).toContainText(/^(2|3–4) \/ 4장$/);
    await book(page).getByRole('link', { name: '사진 앨범' }).click();
    await expect(page.getByRole('tab', { name: '사진 앨범' })).toHaveAttribute('aria-selected', 'true');
  });

  test('책장이 책 옆에 있으면 골라도 화면이 움직이지 않고, 아래에 있으면 책이 보이게 올라가요', async ({ page }) => {
    await open(page);
    const shelf = main(page).getByRole('list', { name: '내 책장' });
    const wide = (page.viewportSize()?.width ?? 0) >= 1100;
    await settleLayout(page);
    for (const name of [/파리 산책/, /보홀 바다/, /가을 교토/]) {
      const link = shelf.getByRole('link', { name });
      await link.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      await link.click();
      await expect(book(page)).toHaveAttribute('aria-label', new RegExp(name.source));
      await expect(book(page)).toBeFocused();
      if (wide) {
        await settleLayout(page);
        expect(await page.evaluate(() => window.scrollY)).toBe(before);
      } else {
        await expect.poll(async () => Math.round((await book(page).boundingBox())?.y ?? -1)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('꾸미지 않은 다이어리와 책장 표지에는 스티커가 없어요. 깔끔하게 보기는 테이프도 빼고, 다시 와도 기억해요', async ({ page }) => {
    await open(page);
    await expect(book(page).locator('[data-kind="tape"]').first()).toBeVisible();
    await expect(main(page).locator('img[src*="/img/stickers/"]')).toHaveCount(0);
    await book(page).getByRole('switch', { name: '깔끔하게 보기' }).click();
    await expect(book(page).locator('[data-kind="sticker"], [data-kind="tape"]')).toHaveCount(0);
    await expect(book(page).locator('[data-kind="memo"]').first()).toBeVisible();
    await go(page, '/diary');
    await expect(book(page).getByRole('switch', { name: '깔끔하게 보기' })).toHaveAttribute('aria-checked', 'true');
  });

  test('검색 중에는 펼친 책 대신 찾은 표지가 나오고, 누르면 그 기록으로 가요', async ({ page }) => {
    await open(page);
    await main(page).getByRole('searchbox', { name: '다이어리 검색' }).fill('에펠탑');
    await expect(book(page)).toHaveCount(0);
    const found = main(page).getByRole('list', { name: '찾은 다이어리' });
    await expect(found.getByRole('listitem')).toHaveCount(1);
    // 찾은 줄도 눌러서 열 수 있어요
    await found.getByRole('link', { name: /에펠탑/ }).click();
    await expect(page).toHaveURL(/trip=paris&date=2026-05-02/);
  });

  test('펼친 책을 보관하면 다음 책이 펼쳐지고, 되돌리면 다시 책장에 있어요', async ({ page }) => {
    await open(page);
    const shelf = main(page).getByRole('list', { name: '내 책장' });
    await shelf.getByRole('button', { name: '가을 교토 더 보기' }).click();
    await page.getByRole('menuitem', { name: '보관' }).click();
    await expect(shelf.getByRole('link')).toHaveCount(2);
    await expect(book(page)).toHaveAttribute('aria-label', '펼친 다이어리: 파리 산책');
    await expect(main(page).getByRole('button', { name: /^보관한 여행 1/ })).toBeVisible();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(shelf.getByRole('link')).toHaveCount(3);
  });

  test('스위치를 끄면 원래 책장이에요', async ({ page, context }) => {
    await context.addInitScript(() => localStorage.setItem('tripi:parts', JSON.stringify({ flags: { 'diary.scrapbook': false } })));
    await open(page);
    await expect(main(page).getByRole('article', { name: /가을 교토/ }).or(main(page).getByRole('article', { name: /보홀/ })).first()).toBeVisible();
    await expect(book(page)).toHaveCount(0);
  });
});

test.describe('꾸미기', () => {
  test('스티커를 붙이고 끌어서 옮기면 저장되고, 첫 화면에 그대로 보여요. 되돌리기로 처음 모습으로', async ({ page }) => {
    await open(page);
    await openEditor(page);
    await editor(page).getByRole('tab', { name: '스티커' }).click();
    await editor(page).getByRole('button', { name: '고양이 스티커 붙이기' }).or(editor(page).getByRole('button', { name: '고양이 붙이기' })).click();
    const cat = editor(page).getByRole('button', { name: '고양이 스티커 고르기' });
    await expect(cat).toHaveAttribute('aria-pressed', 'true');
    const from = await cat.boundingBox();
    if (!from) throw new Error('no box');
    // 사진 오른쪽 위 빈 자리로 끌어요
    const paper = await editor(page).locator('[data-page="0"]').boundingBox();
    if (!paper) throw new Error('no page');
    const to = { x: paper.x + paper.width * 0.5, y: paper.y + paper.height * 0.4 };
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y + 30, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    const after = await cat.boundingBox();
    if (!after) throw new Error('no box');
    expect(Math.abs(after.x + after.width / 2 - to.x)).toBeLessThan(6);
    expect(Math.abs(after.y + after.height / 2 - to.y)).toBeLessThan(6);

    await editor(page).getByRole('button', { name: '다 했어요' }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(page).toHaveURL(/book=kyoto/);
    const decor = await saved(page);
    expect(decor?.items.filter((item) => item.ref === 'cat')).toHaveLength(1);
    await expect(book(page).locator('img[src$="/cat.webp"]')).toHaveCount(1);
    // 새로 열어도 남아 있어요
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await saved(page))?.auto).toBe(true);
    await expect(book(page).locator('img[src$="/cat.webp"]')).toHaveCount(0);
    await expect(book(page).locator('[data-kind="sticker"]')).toHaveCount(0);
    await expect(book(page).locator('[data-kind="tape"]').first()).toBeVisible();
  });

  test('옆 장으로 빠르게 끌어도 끊기지 않고 붙고, 이어서 다른 조각도 끌 수 있어요', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', '폰은 한 장씩 보여요: "2장으로" 버튼으로 옮겨요');
    await open(page);
    await openEditor(page);
    await shuffle(page);
    const right = await editor(page).locator('[data-page="1"]').boundingBox();
    if (!right) throw new Error('no page');
    const drag = async (id: string, x: number, y: number) => {
      const piece = editor(page).locator(`button[data-item="${id}"]`);
      const box = await piece.boundingBox();
      if (!box) throw new Error('no box');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // 한 번에 멀리: 포인터가 조각보다 먼저 가 있어요
      await page.mouse.move(x, y);
      await page.mouse.move(x + 2, y);
      await page.mouse.up();
      const after = await piece.boundingBox();
      if (!after) throw new Error('no box');
      expect(Math.abs(after.x + after.width / 2 - x)).toBeLessThan(8);
      expect(Math.abs(after.y + after.height / 2 - y)).toBeLessThan(8);
    };
    await drag('s-0-a', right.x + right.width * 0.8, right.y + right.height * 0.27);
    await expect(editor(page).locator('[data-page="1"] button[data-item="s-0-a"]')).toHaveCount(1);
    await drag('s-0-b', right.x + right.width * 0.13, right.y + right.height * 0.86);
    await editor(page).getByRole('button', { name: '다 했어요' }).click();
    // 저장은 창이 닫힐 때 해요
    await expect(editor(page)).toHaveCount(0);
    const items = (await saved(page))?.items ?? [];
    expect(items.filter((item) => item.id === 's-0-a' || item.id === 's-0-b').map((item) => item.p)).toEqual([1, 1]);
  });

  test('폰: 고른 스티커를 다음 장으로 옮겨요', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile');
    await open(page);
    await openEditor(page);
    await shuffle(page);
    await editor(page).locator('button[data-item="s-0-a"]').tap();
    await editor(page).getByRole('button', { name: '2장으로' }).tap();
    await expect(editor(page).locator('[data-page="1"] button[data-item="s-0-a"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('처음 분위기는 유리예요. 바다·빈티지·키치로 바꿀 수 있고, 몽글은 아직 보이지 않아요', async ({ page }) => {
    await open(page);
    await openEditor(page);
    const panel = editor(page).getByRole('tabpanel', { name: '분위기' });
    await expect(panel.getByRole('button', { pressed: true })).toHaveText(/유리/);
    await expect(editor(page).locator('[data-cover="glass"][style]')).toBeVisible();
    await expect(panel.getByRole('button')).toHaveText([/유리/, /바다/, /빈티지/, /키치/, /알아서 꾸미기/]);
    await expect(editor(page).getByText('몽글')).toHaveCount(0);
    await panel.getByRole('button', { name: /빈티지/ }).click();
    await expect(editor(page).locator('[data-cover="vint"][style]')).toBeVisible();
    await expect(editor(page).getByRole('status')).toContainText('사진과 글은 그대로예요');
    // 되돌리기·다시 하기 (단축키도)
    await editor(page).getByRole('button', { name: '되돌리기', exact: true }).click();
    await expect(editor(page).locator('[data-cover="vint"][style]')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+z');
    await expect(editor(page).locator('[data-cover="vint"][style]')).toBeVisible();
    for (const tab of ['스티커', '테이프', '사진', '메모지', '속지', '글씨']) {
      await editor(page).getByRole('tab', { name: tab }).click();
      await expect(editor(page).getByRole('tabpanel', { name: tab })).toBeVisible();
      await expect(editor(page).getByText(/몽글|분홍 체크/)).toHaveCount(0);
    }
  });

  test('키보드로 고르고 옮기고 떼요. 메모지는 뗄 수 없어요. Esc는 고르기를 풀고, 한 번 더 누르면 저장하고 닫아요', async ({ page }) => {
    await open(page);
    await openEditor(page);
    await shuffle(page);
    const memo = editor(page).getByRole('button', { name: '1일 차 메모지 고르기' });
    await memo.focus();
    await page.keyboard.press('Delete');
    await expect(memo).toBeVisible();
    const start = await memo.boundingBox();
    await page.keyboard.press('ArrowUp');
    await expect(memo).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await memo.boundingBox())?.y).toBeLessThan((start?.y ?? 0) - 3);
    await expect(memo).toBeFocused();
    const fox = editor(page).locator('button[data-item="s-0-c"]');
    await fox.focus();
    await page.keyboard.press('Delete');
    await expect(fox).toHaveCount(0);
    await memo.focus();
    await page.keyboard.press('Enter');
    await expect(editor(page).getByRole('toolbar', { name: '고른 조각' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor(page).getByRole('toolbar', { name: '고른 조각' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    expect((await saved(page))?.items.some((item) => item.id === 's-0-c')).toBe(false);
  });

  test('뒤로 가기로 나가도 저장하고, 바꾼 것이 없으면 저장하지 않아요', async ({ page }) => {
    await open(page);
    await openEditor(page);
    await editor(page).getByRole('button', { name: '저장하고 닫기' }).click();
    await expect(editor(page)).toHaveCount(0);
    expect(await saved(page)).toBeNull();
    await openEditor(page);
    await editor(page).getByRole('button', { name: /키치/ }).click();
    await page.goBack();
    await expect(editor(page)).toHaveCount(0);
    await expect.poll(async () => (await saved(page))?.mood).toBe('kit');
    await expect(page.getByText('꾸민 다이어리를 저장했어요.')).toBeVisible();
    // 되돌리면 표지·속지까지 처음 모습으로, 포커스는 열었던 버튼으로
    await expect(book(page).locator('[data-cover="kit"][style]')).toBeVisible();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(book(page).locator('[data-cover="kit"][style]')).toHaveCount(0);
    expect(await saved(page)).toMatchObject({ mood: 'glass', auto: true });
  });

  test('닫으면 포커스가 "꾸미기"로 돌아와요', async ({ page }) => {
    await open(page);
    const link = book(page).getByRole('link', { name: '꾸미기', exact: true });
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(link).toBeFocused();
  });

  test('사진이 없는 여행의 사진 서랍은 사진 넣기로 안내해요. 닫으면 그 책이 펼쳐져 있어요', async ({ page }) => {
    await open(page, '/diary?book=bohol');
    await openEditor(page);
    await expect(editor(page)).toContainText('보홀 바다');
    await editor(page).getByRole('tab', { name: '사진' }).click();
    await expect(editor(page).getByRole('link', { name: '사진 넣기' })).toHaveAttribute('href', '/diary?trip=bohol&import=1');
    await editor(page).getByRole('button', { name: '저장하고 닫기' }).click();
    await expect(book(page)).toHaveAttribute('aria-label', '펼친 다이어리: 보홀 바다');
  });
});

test.describe('하루 칸에 사진 넣기', () => {
  const photosOn = (page: Page, date: string) =>
    page.evaluate((day) => (window as unknown as { __ttotteona: { store: { getState: () => { photos: { tripId: string; date?: string }[] } } } }).__ttotteona.store.getState().photos.filter((photo) => photo.tripId === 'kyoto' && photo.date === day).length, date);
  const file = (name: string, path = 'public/img/kyoto-b-480.webp') => ({ name, mimeType: 'image/webp', buffer: readFileSync(path) });

  test('4일 차 칸에서 고른 사진이 그날에 담기고, 되돌릴 수 있어요. 같은 사진은 두 번 넣지 않아요', async ({ page }, info) => {
    await open(page);
    if (info.project.name === 'mobile') await book(page).getByRole('button', { name: '뒷장' }).click();
    // 처음 한 번만 사진을 읽어도 되는지 물어요
    await book(page).getByRole('button', { name: '4일 차 사진 넣기' }).click();
    const picking = page.waitForEvent('filechooser');
    await page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' }).getByRole('button', { name: '사진 고르기' }).click();
    await (await picking).setFiles([file('a.webp'), file('b.webp', 'public/img/kyoto-a-480.webp')]);
    await expect(page.getByText('4일 차에 사진 2장을 넣었어요.')).toBeVisible();
    expect(await photosOn(page, '2026-11-22')).toBe(2);
    const card = book(page).getByRole('link', { name: /4일 차.*사진 2장/ });
    await expect(card.locator('img')).toHaveCount(2);
    await expect(page).toHaveURL(/\/diary(\?debug=1)?$/);
    // 이미 허용했으니 바로 고르기 창이 떠요
    const again = page.waitForEvent('filechooser');
    await book(page).getByRole('button', { name: '4일 차 사진 넣기' }).click();
    await (await again).setFiles([file('a.webp')]);
    await expect(page.getByText('이미 다이어리에 있는 사진이에요.')).toBeVisible();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => photosOn(page, '2026-11-22')).toBe(0);
  });
});

for (const theme of ['light', 'dark'] as const) {
  test(`접근성과 가로 넘침: 첫 화면과 꾸미기 세 분위기 (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    const check = async (where: string) => {
      await settleLayout(page);
      const { violations } = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
      expect(violations.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), where).toBeLessThanOrEqual(0);
    };
    await check('첫 화면');
    await openEditor(page);
    for (const mood of ['유리', '바다', '빈티지', '키치']) {
      await editor(page).getByRole('tab', { name: '분위기' }).click();
      await editor(page).getByRole('button', { name: new RegExp(`^${mood}`) }).click();
      await check(mood);
    }
    for (const tab of ['스티커', '테이프', '사진', '메모지', '속지', '글씨']) {
      await editor(page).getByRole('tab', { name: tab }).click();
      await check(tab);
    }
  });
}
