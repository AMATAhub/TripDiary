/**
 * 다이어리 4회차 개편: 내 다이어리(책장) · 그날의 이야기 먼저 · 계획과 비교 토글 · 떠나기 전 안내.
 * 시각은 2026-11-15 12:00(도쿄)로 고정해요. 여행은 모두 도쿄 시간대예요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, pickDecemberRange, settleLayout, test } from './fixtures';
import { type TripSeed, addPhoto, openWithTrips, setFakeNow, timelineRows, tokyoDay } from './prd-helpers';

const NOW = '2026-11-15T03:00:00Z';

const SHELF: TripSeed[] = [
  { id: 'live', name: '지금 오사카', startDate: '2026-11-14', endDate: '2026-11-17', notes: [{ date: '2026-11-14', text: '도착!' }] },
  { id: 'tidy', name: '가을 삿포로', startDate: '2026-10-01', endDate: '2026-10-04', notes: [{ date: '2026-10-01', text: '첫날 감상' }], visits: [{ id: 'tv', date: '2026-10-02', title: '시계탑' }] },
  { id: 'done', name: '여름 오키나와', startDate: '2026-08-01', endDate: '2026-08-02', isSample: true, notes: [{ date: '2026-08-01', text: '바다' }, { date: '2026-08-02', text: '돌아오는 날' }] },
  {
    id: 'soon',
    name: '겨울 교토',
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    places: [
      { id: 'k1', name: '기요미즈데라' },
      { id: 'k2', name: '기온 거리' },
    ],
    schedule: [
      { id: 'ks1', placeId: 'k1', date: '2026-12-20', start: '10:00', end: '11:00' },
      { id: 'ks2', placeId: 'k2', date: '2026-12-20', start: '13:00', end: '14:00' },
    ],
  },
  { id: 'arch', name: '보관한 부산', startDate: '2025-03-01', endDate: '2025-03-02', archived: true },
];

async function openShelf(page: Page, trips: TripSeed[] = SHELF, path = '/diary'): Promise<void> {
  await openWithTrips(page, trips, '/');
  await setFakeNow(page, NOW);
  if (trips.some((trip) => trip.id === 'tidy')) await addPhoto(page, { id: 'tidy-photo', tripId: 'tidy', date: '2026-10-03' });
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
  await debugReady(page);
}

const dayNav = (page: Page) => page.getByRole('navigation', { name: '여행 날짜 이동' });

test.describe('내 다이어리 (책장)', () => {
  // 다꾸 다이어리(diary.scrapbook)를 끈 첫 화면. 켠 화면은 diary-scrapbook.spec.ts가 봐요
  test.describe('큰 표지와 카드 (다꾸 다이어리 끔)', () => {
    test.use({ flags: { 'diary.scrapbook': false } });
    test('칸 순서(새 UI): 여행 중 → 다녀온 여행 → 보관한 여행(접힘). 떠나기 전 여행은 내 여행 링크 하나(diary.pastOnly). 기록한 날 수 없이 사진·감상 수만(0이면 숨김)', async ({ page }) => {
      await openShelf(page);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
      // 머리말: 검색창과 분홍 "지난 여행 기록하기" 하나. 숫자 요약 칸은 없어요
      await expect(main.getByRole('searchbox', { name: '다이어리 검색' })).toBeVisible();
      await expect(main.getByRole('button', { name: '지난 여행 기록하기' })).toBeVisible();
      await expect(main.getByRole('button', { name: '사진으로 여행 만들기' })).toHaveCount(0);
      await expect(main.getByRole('definition')).toHaveCount(0);
      // 다이어리는 다녀온 여행만: 떠나기 전 칸·전환 버튼·"곧 기록할 여행"이 없어요
      await expect(main.getByRole('tablist', { name: '다이어리 칸' })).toHaveCount(0);
      await expect.poll(() => main.getByRole('heading', { level: 2 }).allTextContents()).toEqual([
        expect.stringMatching(/^여행 중/),
        expect.stringMatching(/^다녀온 여행\s*2/),
        expect.stringMatching(/^보관한 여행\s*1/),
      ]);
      await expect(main.getByRole('link', { name: /^겨울 교토/ })).toHaveCount(0);
      await expect(main.getByRole('link', { name: '떠나기 전 여행 1개는 내 여행에 있어요' })).toHaveAttribute('href', '/trips?filter=upcoming');

      // 가장 최근 다녀온 여행은 큰 사진 표지: 기록한 날 수("4일 중 3일 기록")·진행 막대 없이 사진·감상 수, 표지를 누르면 열려요
      const tidy = main.getByRole('link', { name: /^가을 삿포로 다이어리/ });
      await expect(tidy).not.toContainText('일 기록');
      await expect(tidy).toContainText('사진 1');
      await expect(tidy).toContainText('감상 1');
      await expect(tidy).toHaveAttribute('href', '/diary?trip=tidy');
      // 표지 아래에 마지막 감상 글·사진 줄·"이어 쓰기"(플래그 diary.memories)
      const feature = main.getByRole('article', { name: /^가을 삿포로/ });
      await expect(feature).toContainText('첫날 감상');
      await expect(feature.locator('img')).toHaveCount(2);
      await expect(feature.getByRole('link', { name: /^이어 쓰기/ })).toHaveAttribute('href', '/diary?trip=tidy');
      // 나머지 다녀온 여행은 "지난 여행" 작은 카드: 모든 날을 기록했어도 같은 칸("완성" 표시 없음), 샘플 표시는 그대로, 0인 사진 수는 숨겨요
      await expect(main.getByRole('heading', { level: 3, name: '지난 여행' })).toBeVisible();
      const done = main.getByRole('link', { name: /^여름 오키나와 다이어리/ });
      await expect(done).not.toContainText('완성');
      await expect(done).toContainText('샘플 여행');
      await expect(done).toContainText('감상 2');
      await expect(done).not.toContainText('사진 0');
      // 여행 중: 기록한 날 수 없이 큰 "오늘 기록하기"
      const live = main.getByRole('region', { name: /^여행 중/ });
      await expect(live).not.toContainText('일 기록');
      await expect(live.getByRole('link', { name: '오늘 기록하기' })).toHaveAttribute('href', '/diary?trip=live&date=2026-11-15');
      // 보관은 접혀 있다가 펼쳐요
      const archived = main.getByRole('button', { name: /^보관한 여행/ });
      await expect(archived).toHaveAttribute('aria-expanded', 'false');
      await archived.click();
      await expect(main.getByRole('link', { name: /^보관한 부산 다이어리/ })).toBeVisible();
    });
  });

  test('"지난 여행 기록하기"를 누르면 사진으로 만들지 직접 적을지 골라요. 취소하면 포커스가 버튼으로 돌아와요', async ({ page }) => {
    await openShelf(page);
    const record = page.getByRole('main').getByRole('button', { name: '지난 여행 기록하기' });
    await record.click();
    const dialog = page.getByRole('dialog', { name: '지난 여행을 어떻게 남길까요?' });
    await expect(dialog.getByRole('link', { name: /^직접 적기/ })).toHaveAttribute('href', '/trips/new?intent=memory');
    await dialog.getByRole('button', { name: '취소' }).click();
    await expect(dialog).toBeHidden();
    await expect(record).toBeFocused();
    await record.click();
    await dialog.getByRole('button', { name: /^사진으로 여행 만들기/ }).click();
    await expect(page).toHaveURL(/flow=photos/);
    await expect(page.getByRole('heading', { level: 2, name: '사진으로 여행 만들기' })).toBeVisible();
  });

  // 다꾸 다이어리(diary.scrapbook)를 끈 첫 화면. 켠 화면은 diary-scrapbook.spec.ts가 봐요
  test.describe('큰 표지와 카드 (다꾸 다이어리 끔) 2', () => {
    test.use({ flags: { 'diary.scrapbook': false } });
    test('검색: 감상 글로 찾으면 찾은 줄을 보여 주고, 누르면 그날로 열어요', async ({ page }) => {
      await openShelf(page);
      const main = page.getByRole('main');
      const search = main.getByRole('searchbox', { name: '다이어리 검색' });
      await search.fill('돌아오는');
      await expect(main.getByRole('status')).toHaveText('“돌아오는” 검색 결과 1개');
      const found = main.getByRole('link', { name: /^여름 오키나와 다이어리/ });
      await expect(found).toContainText('감상 · 8월 2일');
      await expect(found).toContainText('돌아오는 날');
      await expect(main.getByRole('link', { name: /^가을 삿포로/ })).toHaveCount(0);
      await search.fill('시계탑');
      await expect(main.getByRole('link', { name: /^가을 삿포로 다이어리/ })).toContainText('방문 · 10월 2일');
      await search.fill('돌아오는');
      await found.click();
      await expect(page).toHaveURL(/\/diary\?trip=done&date=2026-08-02/);
      await expect(dayNav(page)).toContainText('2일 차');
    });
  });

  test('다녀온 여행이 없고 떠나기 전 여행만 있으면 시작 안내: 분홍 "내 여행에서 준비하기" 하나', async ({ page }) => {
    await openShelf(page, SHELF.filter((trip) => trip.id === 'soon'));
    const main = page.getByRole('main');
    await expect(main.getByText('여행이 시작되면 다이어리가 열려요')).toBeVisible();
    await expect(main.getByRole('heading', { level: 2, name: /^떠나기 전/ })).toHaveCount(0);
    await expect(main.getByRole('link', { name: '내 여행에서 준비하기' })).toHaveAttribute('href', '/trips?filter=upcoming');
    await expect(main.getByRole('link', { name: /^겨울 교토/ })).toHaveCount(0);
  });

  test('"오늘 기록하기"는 그 여행의 오늘로 열고, "내 다이어리"로 책장에 돌아와요 (포커스는 본문으로)', async ({ page }) => {
    await openShelf(page);
    await page.getByRole('link', { name: '오늘 기록하기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(page).toHaveURL(/\/diary\?trip=live&date=2026-11-15/);
    await expect(dayNav(page)).toContainText('2일 차');
    await expect(dayNav(page)).toContainText('오늘');
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
    await page.getByRole('link', { name: '내 다이어리' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
    await expect(page).toHaveURL(/\/diary(\?debug=1)?$/);
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
  });

  // 다꾸 다이어리(diary.scrapbook)를 끈 첫 화면. 켠 화면은 diary-scrapbook.spec.ts가 봐요
  test.describe('큰 표지와 카드 (다꾸 다이어리 끔) 3', () => {
    test.use({ flags: { 'diary.scrapbook': false } });
    test('표지를 누르면 그 여행 다이어리가 열리고(날짜는 지금처럼 정해요), 안에서 여행 고르기도 그대로예요', async ({ page }) => {
      await openShelf(page);
      await page.getByRole('link', { name: /^가을 삿포로 다이어리/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
      await expect(page.getByRole('region', { name: '가을 삿포로' })).toBeVisible();
      await expect(dayNav(page)).toContainText('1일 차');
      await expect(page.getByRole('combobox', { name: '다이어리 여행 선택' })).toHaveValue('tidy');
    });
  });

  test('여행이 없으면 빈 다이어리: "지난 여행 기록하기" 하나, 검색창은 없어요', async ({ page }) => {
    await openShelf(page, []);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
    await expect(main).toContainText('아직 다이어리가 비어 있어요');
    await expect(main.getByRole('button', { name: '지난 여행 기록하기' })).toHaveCount(1);
    await expect(main.getByRole('link', { name: '사진으로 시작하기' })).toHaveCount(0);
    await expect(main.getByRole('searchbox', { name: '다이어리 검색' })).toHaveCount(0);
  });

  test('빈 다이어리에서 "지난 여행 기록하기"로 여행을 만들면 계획이 아니라 그 여행 다이어리로 돌아와요', async ({ page }) => {
    await openShelf(page, []);
    await page.getByRole('main').getByRole('button', { name: '지난 여행 기록하기' }).click();
    await page.getByRole('dialog', { name: '지난 여행을 어떻게 남길까요?' }).getByRole('link', { name: /^직접 적기/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: '여행 만들기' })).toBeVisible();
    await page.getByLabel('여행 이름').fill('기록 여행');
    const destination = page.getByRole('combobox', { name: '나라·도시' });
    await destination.pressSequentially('도쿄');
    await page.getByRole('listbox', { name: '도시 추천' }).getByRole('option', { name: /도쿄 · 일본/ }).click();
    await pickDecemberRange(page);
    await page.getByRole('button', { name: '여행 만들기' }).click();
    await page.waitForURL(/\/diary\?trip=/);
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '다이어리 여행 선택' }).or(page.getByRole('region', { name: '기록 여행' })).first()).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 내 다이어리 심각·치명 위반 0 (${scheme}, 칸 모두 펼침)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openShelf(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await page.getByRole('button', { name: /^보관한 여행/ }).click();
      await expect(page.getByRole('link', { name: /^보관한 부산 다이어리/ })).toBeVisible();
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('main').exclude('[data-debug-root]').analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect(serious).toEqual([]);
    });
  }
});

test.describe('딥링크는 그대로', () => {
  test('/diary?trip=&date= 는 그 여행의 그날로 열려요', async ({ page }) => {
    await openShelf(page, SHELF, '/diary?trip=tidy&date=2026-10-03');
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(dayNav(page)).toContainText('3일 차');
    await expect(page.getByRole('region', { name: /^그날의 사진/ }).getByRole('button', { name: /크게 보기$/ })).toHaveCount(1);
  });

  test('예전 형식 /diary?date= 는 책장이 아니라 여행 중인 여행의 그날로 열려요', async ({ page }) => {
    await openShelf(page, SHELF, '/diary?date=2026-11-16');
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(page.getByRole('region', { name: '지금 오사카' })).toBeVisible();
    await expect(dayNav(page)).toContainText('3일 차');
  });

  test('?import=1 (사진으로 시작하기) 은 사진 고르기 안내를 열고 주소에서 지워요', async ({ page }) => {
    await openShelf(page, SHELF, '/diary?trip=tidy&import=1');
    await expect(page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' })).toBeVisible();
    await expect(page).not.toHaveURL(/import=1/);
  });
});

test.describe('그날의 이야기', () => {
  test('감상 → 그날의 사진 → 시간순 기록 순서이고, 계획·다녀옴·계획 밖 칩은 그대로예요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/');
    await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p1', linkSource: 'user' });
    await page.goto('/diary?trip=prd-tokyo&date=2026-11-03&debug=1');
    await debugReady(page);
    const story = page.getByRole('tabpanel', { name: '하루 기록' });
    await expect(story.getByRole('heading', { level: 2, name: '그날의 이야기' })).toBeVisible();
    await expect.poll(() => story.getByRole('heading', { level: 3 }).allInnerTexts()).toEqual(['감상 노트', expect.stringMatching(/^그날의 사진\s*1$/), '시간순 기록']);
    const rows = timelineRows(page);
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0).getByText('다녀옴', { exact: true })).toBeVisible();
    await expect(rows.nth(1).getByText('계획', { exact: true })).toBeVisible();
    await expect(rows.nth(4).getByText('계획 밖', { exact: true })).toBeVisible();
    await expect(page.getByText('가려던 여행', { exact: true })).toHaveCount(0);
    // 계획만 있는 줄도 지어내지 않아요: 사용자가 "다녀왔어요"를 눌러야 다녀옴
    await expect(rows.nth(1).getByRole('button', { name: '메이지 신궁 다녀왔어요' })).toBeVisible();
  });

  test('"계획과 비교"를 켜면 예전 두 칸 비교(가려던 여행 / 다녀온 여행)가 그대로 나오고, 이 기기에 기억돼요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/diary?trip=prd-tokyo&date=2026-11-03');
    const toggle = page.getByRole('button', { name: '계획과 비교' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const compare = page.getByRole('region', { name: '계획과 비교' });
    await expect(compare.getByText('가려던 여행', { exact: true })).toBeVisible();
    await expect(compare.getByText('다녀온 여행', { exact: true })).toBeVisible();
    const grid = page.getByRole('list', { name: '계획과 기록 타임라인' });
    await expect(grid.getByRole('listitem')).toHaveCount(5);
    await expect(grid.getByRole('listitem').first()).toContainText('09:00–10:00 · 1시간');
    await page.reload();
    await debugReady(page);
    await expect(page.getByRole('button', { name: '계획과 비교' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('가려던 여행', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '계획과 비교' }).click();
    await expect(page.getByRole('list', { name: '그날의 타임라인' })).toBeVisible();
  });

  test('시작 전 여행 딥링크: 다이어리가 열리고 배너에 D-day, 비행기 예약 일정·준비물 체크리스트, 여행 고르기에는 예정 여행도', async ({ page }) => {
    await openShelf(page, SHELF, '/diary?trip=soon&date=2026-12-20');
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    await expect(page.getByRole('region', { name: '겨울 교토' })).toContainText(/출발까지 \d+일 남았어요/);
    await expect(page.getByRole('heading', { name: '비행기 예약 일정' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '준비물 체크리스트' })).toBeVisible();
    await expect(page.getByRole('button', { name: '감상 쓰기' })).toBeVisible();
    const picker = page.getByRole('combobox', { name: '다이어리 여행 선택' });
    await expect(picker).toHaveValue('soon');
    await picker.selectOption('tidy');
    await expect(page.getByRole('combobox', { name: '다이어리 여행 선택' }).locator('option', { hasText: '겨울 교토' })).toHaveCount(1);
  });
});
