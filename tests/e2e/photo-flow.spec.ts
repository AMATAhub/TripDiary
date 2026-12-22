/**
 * 사진으로 여행 흐름 복원 (웹 1차): 세 입구(여행 다이어리 · 책장 맨 위 · 여행 중 오늘 카드) → 분석 → "이렇게 다니셨어요" 미리보기
 * → 그림 여행 지도(키보드) → 애매한 것만 확인 → 저장 + 되돌리기, axe(라이트·다크).
 * 사진은 디버그 API(testPhotosFrom)로 EXIF(촬영 시각·시간대·GPS)를 넣은 작은 JPEG를 만들어 파일 선택 창에 넣어요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { lowContrastText } from './contrast';
import { debugReady, expect, flushStore, openWith, settleLayout, test } from './fixtures';
import { setFakeNow } from './prd-helpers';

type FileBytes = { name: string; mimeType: string; buffer: Buffer };
type Spec = [name: string, takenAt: string, offset: string | undefined, lat?: number, lng?: number];

/** 교토 사진 10장: 1일 차 기요미즈데라·산넨자카·니시키 시장·위치 없음·밤 숙소, 2일 차 새벽(00:30)·아침·후시미 이나리(시간대 없음)·아라시야마 */
function kyotoSpecs(start: string, next: string): Spec[] {
  const o = '+09:00';
  return [
    ['k01.jpg', `${start}T09:10:00`, o, 34.9949, 135.785],
    ['k02.jpg', `${start}T09:40:00`, o, 34.995, 135.7851],
    ['k03.jpg', `${start}T10:30:00`, o, 34.9959, 135.7809],
    ['k04.jpg', `${start}T12:30:00`, o, 35.005, 135.7649],
    ['k05.jpg', `${start}T14:00:00`, o],
    ['k06.jpg', `${start}T21:40:00`, o, 35.004, 135.76],
    ['k07.jpg', `${next}T00:30:00`, o, 35.0041, 135.7601],
    ['k08.jpg', `${next}T08:40:00`, o, 35.004, 135.76],
    ['k09.jpg', `${next}T10:30:00`, undefined, 34.9671, 135.7727],
    ['k10.jpg', `${next}T15:00:00`, o, 35.017, 135.6715],
  ];
}

async function makePhotos(page: Page, specs: Spec[]): Promise<FileBytes[]> {
  const raw = await page.evaluate(async (list) => {
    const api = (window as unknown as { __ttotteona: { testPhotosFrom: (s: unknown[]) => Promise<File[]> } }).__ttotteona;
    const files = await api.testPhotosFrom(list.map(([fileName, takenAt, offset, lat, lng]) => ({ fileName, label: fileName, takenAt, offset, gps: lat !== undefined ? { lat, lng } : undefined })));
    return Promise.all(files.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
  }, specs);
  return raw.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) }));
}

/** demo-kyoto(다녀온 여행, 4일)의 첫날·둘째 날 */
async function kyotoDays(page: Page): Promise<{ start: string; next: string }> {
  return page.evaluate(() => {
    const api = (window as unknown as { __ttotteona: { store: { getTrip: (id: string) => { startDate: string } | undefined } } }).__ttotteona;
    const start = api.store.getTrip('demo-kyoto')?.startDate ?? '';
    const next = new Date(`${start}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    return { start, next: next.toISOString().slice(0, 10) };
  });
}

/** 전체 화면 흐름 (단계 목록이 있는 대화상자) */
const flowScreen = (page: Page): Locator => page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });

/** 책장의 "지난 여행 기록하기" → "사진으로 여행 만들기" */
async function startFromPhotos(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: '지난 여행 기록하기' }).click();
  await page.getByRole('dialog', { name: '지난 여행을 어떻게 남길까요?' }).getByRole('button', { name: /^사진으로 여행 만들기/ }).click();
}

/** 흐름의 "사진 고르기" → (처음이면 안내) "사진 고르기" → 파일 선택 창 */
async function pickInFlow(page: Page, files: FileBytes[]): Promise<void> {
  const flow = flowScreen(page);
  await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
  const consent = page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' });
  await expect(consent).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), consent.getByRole('button', { name: '사진 고르기' }).click()]);
  await chooser.setFiles(files);
  await expect(flow.getByRole('heading', { level: 2, name: '이렇게 다니셨어요' })).toBeVisible({ timeout: 20_000 });
}

async function tripPhotos(page: Page, tripId: string): Promise<{ id: string; date?: string; placeId?: string; visitId?: string; linkSource: string; stopId?: string; timeSource?: string; instant?: number }[]> {
  return page.evaluate((id) => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { photos: { tripId: string }[] } } } }).__ttotteona;
    return api.store.getState().photos.filter((photo) => photo.tripId === id) as never;
  }, tripId);
}

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }));
}

async function openKyotoFlow(page: Page): Promise<FileBytes[]> {
  await openWith(page, 4);
  const { start, next } = await kyotoDays(page);
  const files = await makePhotos(page, kyotoSpecs(start, next));
  await page.goto('/diary?trip=demo-kyoto&debug=1');
  await debugReady(page);
  await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
  await expect(flowScreen(page).getByRole('heading', { level: 2, name: '사진으로 흐름 채우기' })).toBeFocused();
  return files;
}

test.describe('사진으로 흐름 채우기', () => {
  test('여행 다이어리 → 미리보기 → 흐름 지도 키보드 → 확인 → 저장 → 되돌리기', async ({ page }) => {
    const files = await openKyotoFlow(page);
    await pickInFlow(page, files);
    const flow = flowScreen(page);

    // 하루씩: 머문 곳·이동(추정)·숙소(추정)·위치 없는 사진
    const day1 = flow.getByRole('region', { name: /^1일 차/ });
    await expect(day1.getByRole('heading', { level: 4, name: /기요미즈데라/ })).toBeVisible();
    await expect(day1).toContainText(/약 [\d.]+ km · .+분 · 걸어서\(추정\)/);
    await expect(day1).toContainText('숙소(추정)');
    await expect(day1).toContainText('위치 없는 사진 1장');
    // 10장 중 1장만 위치가 없으면 막지 않는 안내는 나오지 않고 기존 칩만 보여요 (AC-PL-16)
    await expect(flow.getByText('위치 없음 1', { exact: true })).toBeVisible();
    await expect(flow.getByRole('region', { name: /위치 정보가 없어요/ })).toHaveCount(0);
    await expect(day1.getByText('계획대로').first()).toBeVisible();
    // 신뢰도 칩을 누르면 근거
    const badge = day1.getByRole('button', { name: /^신뢰도: 위치·시각 확실/ }).first();
    await badge.click();
    await expect(badge).toHaveAttribute('aria-pressed', 'true');
    await expect(day1.getByText(/담은 장소 ‘기요미즈데라’에서 \d+m 떨어져 있어요/)).toBeVisible();

    // 흐름 지도: 시간순 번호 목록 · 화살표로 옮겨 가고 Enter로 아래 기록의 그곳에 포커스
    const map = flow.getByRole('group', { name: '여행 전체 흐름 지도' });
    const thumbs = map.getByRole('list', { name: '머문 곳 순서' }).getByRole('button');
    await expect(thumbs.first()).toHaveAccessibleName(/^1\. 기요미즈데라, .+, 사진 2장$/);
    expect(await thumbs.count()).toBeGreaterThanOrEqual(6);
    // 그림 지도: 날 도장, 탭 자리는 하나(Home·End로 처음·끝)
    await expect(map).toContainText('1일 차');
    await expect(map).toContainText('2일 차');
    await thumbs.first().focus();
    await page.keyboard.press('End');
    await expect(thumbs.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(thumbs.first()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(thumbs.nth(1)).toBeFocused();
    await expect(thumbs.nth(1)).toHaveAccessibleName(/^2\. 산넨자카, /);
    await page.keyboard.press('Enter');
    await expect(thumbs.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(flow.locator('li[id^="flow-stop-"]:focus')).toContainText('산넨자카');

    // 애매한 것만: 새벽 사진 → 전날로, 시간대 없는 사진의 장소 → 맞아요
    await flow.getByRole('button', { name: /^확인할 것 \d+개 보기$/ }).click();
    await expect(flow.getByRole('heading', { level: 2, name: '애매한 것만 확인해요' })).toBeFocused();
    const review = flow.getByRole('list', { name: '확인할 것' });
    await expect(review).toContainText('후시미 이나리 신사');
    if (await review.getByRole('button', { name: '전날로' }).count()) await review.getByRole('button', { name: '전날로' }).click();
    await review.getByRole('button', { name: '맞아요' }).click();
    await expect(flow.getByText(/확인할 것을 모두 마쳤어요/)).toBeVisible();

    await flow.getByRole('button', { name: '사진 10장 저장' }).click();
    await expect(flowScreen(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    const toast = page.getByRole('status').filter({ hasText: '사진 10장으로 흐름을 채웠어요.' });
    await expect(toast).toBeVisible();

    // 확실한 곳만 자동(gps), 확인한 곳은 user, 위치 없는 사진은 날짜에만. 새 칸(순간·근거·머문 곳)도 남아요
    await expect.poll(async () => (await tripPhotos(page, 'demo-kyoto')).length).toBe(10);
    const saved = await tripPhotos(page, 'demo-kyoto');
    expect(saved.filter((photo) => photo.linkSource === 'gps').length).toBeGreaterThanOrEqual(3);
    expect(saved.filter((photo) => photo.linkSource === 'user' && photo.placeId).length).toBe(1);
    expect(saved.filter((photo) => !photo.stopId)).toHaveLength(1);
    expect(saved.every((photo) => photo.timeSource && typeof photo.instant === 'number')).toBe(true);
    // 다이어리 사진 동선 = 미리보기와 같은 흐름: 1일 차 끝에 새벽 사진이 "다음 날 00:30"으로 이어진 숙소(추정), 썸네일은 실제 사진
    // 폰에서는 "사진 동선"이 다이어리 탭이고(플래그 diary.routeTab), 넓은 화면은 오른쪽 칸 그대로예요
    const routeTab = page.getByRole('tablist', { name: '다이어리 보기' }).getByRole('tab', { name: '사진 동선' });
    if (test.info().project.name === 'mobile') {
      await expect(page.getByRole('region', { name: '사진 동선' })).toHaveCount(0);
      await routeTab.click();
    } else {
      await expect(routeTab).toHaveCount(0);
    }
    const route = page.getByRole('region', { name: '사진 동선' });
    const routeThumbs = route.getByRole('list', { name: '머문 곳 순서' }).getByRole('button');
    await expect(routeThumbs.first()).toHaveAccessibleName(/^1\. 기요미즈데라, 09:10–09:40, 사진 2장, 방문 기록 열기$/);
    await expect(routeThumbs.last()).toHaveAccessibleName(/이름 없는 곳 · 숙소\(추정\), 21:40 – 다음 날 00:30, 사진 2장, 방문 기록 열기$/);
    await expect(route).toContainText(/약 [\d.]+ km · .+ · 걸어서\(추정\)/);
    // 머문 곳마다 맨 위 사진 한 장 + 사진이 여러 장인 곳은 뒤에 비스듬히 깔린 사진(사진 더미)
    const stops = route.getByRole('list', { name: '머문 곳 순서' });
    await expect(stops.locator('li > div img')).toHaveCount(await routeThumbs.count());
    await expect(stops.locator('li > span img')).not.toHaveCount(0);
    await expect(route.getByRole('group', { name: /사진 동선 지도$/ })).toContainText('1일 차');

    // 되돌리기: 이번에 넣은 사진과 방문 기록만 빠져요
    await toast.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await tripPhotos(page, 'demo-kyoto')).length).toBe(0);
    await flushStore(page);
  });

  test('위치 없는 사진이 대부분이면 요약 아래에 안내가 나오고, 닫기로 숨겨도 흐름은 그대로 저장돼요', async ({ page }) => {
    await openWith(page, 4);
    const { start, next } = await kyotoDays(page);
    const files = await makePhotos(
      page,
      kyotoSpecs(start, next).map(([name, takenAt, offset]): Spec => [name, takenAt, offset]),
    );
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
    await expect(flowScreen(page).getByRole('heading', { level: 2, name: '사진으로 흐름 채우기' })).toBeFocused();
    await pickInFlow(page, files);
    const flow = flowScreen(page);
    const notice = flow.getByRole('region', { name: '고른 사진 10장 모두 위치 정보가 없어요.' });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('시각만 있고 위치가 없는 사진 10장');
    await expect(notice).toContainText('흐름은 있는 정보로 계속 만들어요.');
    await expect(notice).toContainText('다음 여행부터 위치를 남기려면');
    // 요약 칩 아래에 있어요
    const chip = flow.getByText('위치 없음 10', { exact: true });
    await expect(chip).toBeVisible();
    expect((await chip.boundingBox())!.y).toBeLessThan((await notice.boundingBox())!.y);
    // 안내가 있어도 다음 단계 버튼은 막히지 않아요. 닫기는 이 화면에서만 숨겨요
    const reviewButton = flow.getByRole('button', { name: /^확인할 것 \d+개 보기$/ });
    await expect(reviewButton).toBeEnabled();
    await notice.getByRole('button', { name: '위치 안내 닫기' }).click();
    await expect(notice).toHaveCount(0);
    await expect(chip).toBeVisible();
    await expect(reviewButton).toBeEnabled();
    await reviewButton.click();
    await expect(flow.getByRole('heading', { level: 2, name: '애매한 것만 확인해요' })).toBeFocused();
    const review = flow.getByRole('list', { name: '확인할 것' });
    for (const label of ['전날로', '맞아요']) if (await review.getByRole('button', { name: label }).count()) await review.getByRole('button', { name: label }).first().click();
    await flow.getByRole('button', { name: '사진 10장 저장' }).click();
    await expect(flowScreen(page)).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(async () => (await tripPhotos(page, 'demo-kyoto')).length).toBe(10);
    await flushStore(page);
  });

  test('기존 사진 가져오기 검토 단계에서도 위치 없는 사진이 대부분이면 같은 안내가 나오고 닫을 수 있어요', async ({ page }) => {
    await openWith(page, 4);
    const { start, next } = await kyotoDays(page);
    const files = await makePhotos(
      page,
      kyotoSpecs(start, next)
        .slice(0, 4)
        .map(([name, takenAt, offset]): Spec => [name, takenAt, offset]),
    );
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
    const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
    await expect(consent).toBeVisible();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), consent.getByRole('button', { name: '사진 고르기' }).click()]);
    await chooser.setFiles(files);
    const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
    const notice = dialog.getByRole('region', { name: '고른 사진 4장 모두 위치 정보가 없어요.' });
    await expect(notice).toBeVisible({ timeout: 20_000 });
    await expect(notice).toContainText('사진은 그대로 가져올 수 있어요.');
    await notice.getByRole('button', { name: '위치 안내 닫기' }).click();
    await expect(notice).toHaveCount(0);
    await expect(dialog.getByRole('group', { name: '결과 요약' }).or(dialog.getByLabel('결과 요약'))).toBeVisible();
  });

  test('Esc는 정리한 흐름을 버릴지 묻고, 닫으면 다이어리로 돌아가요', async ({ page }) => {
    const files = await openKyotoFlow(page);
    await pickInFlow(page, files);
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog', { name: /저장하지 않고 닫을까요/ });
    await expect(confirm.getByRole('button', { name: '계속 정리하기' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    // 계속 정리하면 포커스가 뒤로 버튼으로 돌아와요 (사라진 버튼에 남지 않아요)
    await expect(flowScreen(page).getByRole('button', { name: '저장하지 않고 돌아가기' })).toBeFocused();
    await page.keyboard.press('Escape');
    await confirm.getByRole('button', { name: '저장하지 않고 닫기' }).click();
    await expect(flowScreen(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/flow=photos/);
    await expect(page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' })).toBeVisible();
    expect(await tripPhotos(page, 'demo-kyoto')).toHaveLength(0);
  });

  test('책장 "지난 여행 기록하기" › "사진으로 여행 만들기": 사진에서 기간·여행지를 제안받아 여행을 만들고, 되돌리면 지워요', async ({ page }) => {
    await openWith(page, 0, '/diary');
    const files = await makePhotos(page, kyotoSpecs('2026-10-03', '2026-10-04').filter(([, , offset]) => offset).filter(([name]) => name !== 'k07.jpg'));
    await startFromPhotos(page);
    await expect(flowScreen(page).getByRole('heading', { level: 2, name: '사진으로 여행 만들기' })).toBeFocused();
    await pickInFlow(page, files);
    const flow = flowScreen(page);
    const found = flow.getByRole('region', { name: '사진으로 찾은 여행' });
    await expect(found).toContainText('교토');
    await expect(found).toContainText('10월 3');
    await expect(found.getByRole('textbox', { name: '여행 이름' })).toHaveValue('교토 여행');
    await found.getByRole('textbox', { name: '여행 이름' }).fill('사진으로 만든 교토');
    await expect(flow.getByRole('region', { name: /^1일 차 · 10월 3일/ })).toBeVisible();
    await expect(flow.getByRole('region', { name: /^2일 차 · 10월 4일/ })).toBeVisible();

    await flow.getByRole('button', { name: '이 여행 만들기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('region', { name: '사진으로 만든 교토' })).toBeVisible();
    await expect(page).toHaveURL(/date=2026-10-03/);
    const toast = page.getByRole('status').filter({ hasText: '여행을 만들고 사진 8장으로 흐름을 채웠어요.' });
    await toast.getByRole('button', { name: '되돌리기' }).click();
    await expect(page).toHaveURL(/\/diary$/);
    await expect(page.getByRole('heading', { level: 1, name: '내 다이어리' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(0);
  });

  test('책장 "사진으로 여행 만들기": 사진을 허용한 기기에서는 같은 누름으로 파일 선택 창이 열리고, 주소로 바로 열 때는 열리지 않아요', async ({ page }) => {
    await openWith(page, 0, '/diary');
    const flow = flowScreen(page);
    // 처음: 안내 → 허용 (파일은 고르지 않고 닫아요)
    await startFromPhotos(page);
    const first = page.waitForEvent('filechooser', { timeout: 5_000 });
    await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
    await page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' }).getByRole('button', { name: '사진 고르기' }).click();
    await (await first).setFiles([]);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { permissions: { photos: string } } } } } }).__ttotteona.store.getState().preferences.permissions.photos)).toBe('granted');
    await page.keyboard.press('Escape');
    await expect(flow).toHaveCount(0);
    // 두 번째: 버튼 한 번으로 흐름 + 파일 선택 창 (창을 기다리는 시간은 짧게 묶어서, 안 열리면 바로 실패해요)
    const second = page.waitForEvent('filechooser', { timeout: 5_000 });
    await startFromPhotos(page);
    const chooser = await second;
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles([]);
    await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
    // 주소로 바로 열면(누름 없음) 창을 열지 않아요
    let opened = false;
    page.on('filechooser', () => {
      opened = true;
    });
    await page.goto('/diary?flow=photos&debug=1');
    await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(opened).toBe(false);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`고르기 화면: 점선 상자 안 지도 견본은 꾸밈(숨김·포커스 없음)이고 글자 대비 4.5:1 이상 (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openWith(page, 0, '/diary');
      await startFromPhotos(page);
      const flow = flowScreen(page);
      await expect(flow.getByRole('button', { name: '사진 고르기', exact: true }).first()).toBeVisible();
      const bg = flow.locator('[aria-hidden="true"][inert]').filter({ has: page.locator('svg') });
      await expect(bg).toHaveCount(1);
      await expect(bg.locator('button')).toHaveCount(6);
      // 화면 읽기에서 빠지고(이름 붙은 지도 그룹이 접근성 트리에 없음), 눌리지 않고, 프로그램으로 포커스를 줘도 받지 않아요(inert)
      await expect(flow.getByRole('group', { name: '견본 지도' })).toHaveCount(0);
      await expect(bg).toHaveCSS('pointer-events', 'none');
      expect(await bg.evaluate((el) => (el.querySelectorAll('button').forEach((b) => b.focus()), el.contains(document.activeElement)))).toBe(false);
      await settleLayout(page);
      expect(await lowContrastText(page)).toEqual([]);
      const axe = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).withRules(['color-contrast']).analyze();
      expect(axe.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
    });
  }

  test('여행 중 오늘 카드 "오늘 사진 정리": 오늘 사진만 보여 주고, 다른 날 사진은 고르면 함께 담아요', async ({ page }) => {
    await openWith(page, 4);
    const { start, next } = await kyotoDays(page);
    const files = await makePhotos(page, kyotoSpecs(start, next));
    await setFakeNow(page, `${next}T18:00:00+09:00`);
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    await page.getByRole('region', { name: '오늘 일정' }).getByRole('button', { name: '오늘 사진 정리' }).click();
    await expect(flowScreen(page).getByRole('heading', { level: 2, name: '오늘 사진 정리' })).toBeFocused();
    await pickInFlow(page, files);
    const flow = flowScreen(page);
    await expect(flow.getByRole('region', { name: /^2일 차/ })).toBeVisible();
    await expect(flow.getByRole('region', { name: /^1일 차/ })).toHaveCount(0);
    await expect(flow.getByText(/오늘이 아닌 날 사진이 \d+장 있어요/)).toBeVisible();
    await flow.getByRole('checkbox', { name: '다른 날 사진도 함께 담기' }).check();
    await expect(flow.getByRole('region', { name: /^1일 차/ })).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 미리보기·확인 (${scheme}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const files = await openKyotoFlow(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      expect(await seriousViolations(page)).toEqual([]);
      await pickInFlow(page, files);
      await settleLayout(page);
      expect(await seriousViolations(page)).toEqual([]);
      await flowScreen(page).getByRole('button', { name: /^확인할 것 \d+개 보기$/ }).click();
      await expect(flowScreen(page).getByRole('list', { name: '확인할 것' })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});
