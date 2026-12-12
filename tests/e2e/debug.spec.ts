import exifr from 'exifr';

const parse = exifr.parse.bind(exifr);
import type { Page } from '@playwright/test';
import { calendarTripChip, expect, openWith, showCalendar, test } from './fixtures';

const panel = (page: Page) => page.getByRole('region', { name: '디버그 패널' });
const open = async (page: Page) => {
  await page.getByRole('button', { name: '디버그' }).click();
  await expect(panel(page)).toBeVisible();
};

type PhotoBytes = { name: string; type: string; bytes: number[] };
async function testPhotoBytes(page: Page): Promise<PhotoBytes[]> {
  return page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: { testPhotos: () => Promise<File[]> } }).__ttotteona;
    const files = await api.testPhotos();
    return Promise.all(files.map(async (file) => ({ name: file.name, type: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
  });
}

test.describe('디버그 패널', () => {
  // 가짜 시각 테스트가 지난 여행 칩(옛 디자인 기간 타임라인)의 주소가 바뀌는지 봐요
  test.use({ parts: { 'home.calendar': 'classic' } });
  test('?debug=1이 아니면 나타나지 않고, 열면 키보드로 열고 닫을 수 있어요', async ({ page }) => {
    await openWith(page, 0);
    const toggle = page.getByRole('button', { name: '디버그' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('키보드 Tab만으로 패널 안의 모든 버튼에 닿고 포커스가 보여요', async ({ page }) => {
    await openWith(page, 4);
    await open(page);
    const buttons = panel(page).getByRole('button');
    const count = await buttons.count();
    expect(count).toBeGreaterThanOrEqual(9);
    await page.getByRole('button', { name: '디버그' }).focus();
    const reached = new Set<string>();
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press('Tab');
      const label = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest('[data-debug-root]')) return null;
        return el.tagName === 'BUTTON' ? (el.textContent ?? '').trim() : null;
      });
      if (label) reached.add(label);
    }
    for (const name of ['여행 1개', '여행 5개(시안 대조용)', '여행 50개', '샘플 여행 넣기', '전체 초기화', '다음 여행 첫날로', '다음 여행 끝난 다음 날로', '실제 시각으로', '테스트 사진 세트 넣기']) {
      expect(reached, name).toContain(name);
    }
    // 보이는 포커스 링 (box-shadow)
    await panel(page).getByRole('button', { name: '여행 1개' }).focus();
    const shadow = await panel(page).getByRole('button', { name: '여행 1개' }).evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).not.toBe('none');
  });

  test('모바일에서는 하단 메뉴 위에 떠 있어요', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', '모바일 전용');
    await openWith(page, 0);
    const toggle = await page.getByRole('button', { name: '디버그' }).boundingBox();
    const nav = await page.getByRole('navigation', { name: '주 메뉴' }).boundingBox();
    expect(toggle && nav && toggle.y + toggle.height <= nav.y).toBe(true);
    expect(toggle?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('상태: 개수·저장소·스키마 버전·선택한 여행 JSON(글자로만)', async ({ page }) => {
    await openWith(page, 4);
    await open(page);
    await expect(page.getByTestId('dbg-trips')).toHaveText('5');
    await expect(page.getByTestId('dbg-photos')).toHaveText('0');
    await expect(page.getByTestId('dbg-shared')).toHaveText('0');
    await expect(panel(page).getByText('indexeddb')).toBeVisible();
    await expect(panel(page).getByText('스키마 버전')).toBeVisible();
    await expect(panel(page).locator('dt:has-text("스키마 버전") + dd')).toHaveText('2');
    await expect(page.getByTestId('dbg-save')).toHaveText(/idle/);

    await panel(page).getByLabel('여행 고르기').selectOption('demo-kyoto');
    await panel(page).getByText('선택한 여행 JSON').click();
    const json = panel(page).getByLabel('선택한 여행 JSON');
    await expect(json).toContainText('"id": "demo-kyoto"');
    await expect(json).toContainText('교토 단풍 여행');
    expect(await json.evaluate((el) => el.children.length)).toBe(0); // innerHTML이 아니라 글자 노드뿐
  });

  test('데모 시드: 1개 / 4개 / 50개 / 샘플 / 전체 초기화', async ({ page }) => {
    await openWith(page, 0);
    await open(page);
    const trips = page.getByTestId('dbg-trips');
    await expect(trips).toHaveText('0');

    await panel(page).getByRole('button', { name: '여행 1개' }).click();
    await expect(trips).toHaveText('1');
    await expect(page.locator('section[aria-labelledby="home-next"]').getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();

    await panel(page).getByRole('button', { name: '여행 5개(시안 대조용)' }).click();
    await expect(trips).toHaveText('5');

    await panel(page).getByRole('button', { name: '샘플 여행 넣기' }).click();
    await expect(trips).toHaveText('6');

    await panel(page).getByRole('button', { name: '여행 50개' }).click();
    await expect(trips).toHaveText('51', { timeout: 20_000 });

    // 전체 초기화는 한 번 더 눌러야 해요
    await panel(page).getByRole('button', { name: '전체 초기화' }).click();
    await expect(trips).toHaveText('51');
    await panel(page).getByRole('button', { name: /정말 초기화할까요/ }).click();
    await expect(trips).toHaveText('0');
    await page.reload();
    await expect(page.getByRole('button', { name: '디버그' })).toBeVisible();
    await open(page);
    await expect(trips).toHaveText('0'); // 새로고침해도 샘플이 되살아나지 않아요
  });

  test('장애 주입: 저장 실패 스위치를 켜면 저장이 실패하고 끄면 돌아와요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 4);
    await open(page);
    await panel(page).getByLabel('저장 실패').check();
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('ttotteona:debug:faults') ?? '{}').saveFail)).toBe(true);
    await page.evaluate(() => {
      (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, f: (t: { name: string }) => unknown) => void } } }).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '안 저장돼요' }));
    });
    await expect(page.getByText(/저장하지 못했어요\. 방금 변경은 되돌렸고/)).toBeVisible();
    await expect(page.getByTestId('dbg-save')).toHaveText(/error \(실패 1\)/);
    await panel(page).getByLabel('저장 실패').uncheck();
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('ttotteona:debug:faults') ?? '{}').saveFail)).toBe(false);
  });

  test('장애 주입: 나머지 스위치와 저장 지연 값이 faults에 반영돼요', async ({ page }) => {
    await openWith(page, 0);
    await open(page);
    for (const [label, key] of [
      ['용량 초과', 'quotaExceeded'],
      ['오프라인', 'offline'],
      ['지도 타일 실패', 'tileFail'],
      ['유리 효과 끄기', 'noGlass'],
    ] as const) {
      await panel(page).getByLabel(label).check();
      expect(await page.evaluate((k) => JSON.parse(sessionStorage.getItem('ttotteona:debug:faults') ?? '{}')[k], key), label).toBe(true);
    }
    await expect(page.locator('html')).toHaveAttribute('data-glass', 'off');
    await panel(page).getByLabel('유리 효과 끄기').uncheck();
    await expect(page.locator('html')).not.toHaveAttribute('data-glass', 'off');

    await panel(page).getByLabel('저장 지연 (ms)').fill('250');
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('ttotteona:debug:faults') ?? '{}').delayMs)).toBe(250);
    await panel(page).getByLabel('용량 초과').uncheck();
    await panel(page).getByLabel('오프라인').uncheck();
    await panel(page).getByLabel('지도 타일 실패').uncheck();
    await panel(page).getByLabel('저장 지연 (ms)').fill('0');
  });

  test('저장 지연: 지연 동안 저장 상태가 saving으로 보여요', async ({ page }) => {
    await openWith(page, 1);
    await open(page);
    await panel(page).getByLabel('저장 지연 (ms)').fill('1500');
    await page.evaluate(() => {
      (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, f: (t: { name: string }) => unknown) => void } } }).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '느리게 저장' }));
    });
    await expect(page.getByTestId('dbg-save')).toHaveText('saving');
    await expect(page.getByTestId('dbg-save')).toHaveText('idle', { timeout: 6000 });
    await panel(page).getByLabel('저장 지연 (ms)').fill('0');
  });

  test('가짜 현재 시각: 다음 여행 첫날 → 끝난 다음 날 → 실제 시각', async ({ page }) => {
    await openWith(page, 4);
    await open(page);
    const next = page.locator('section[aria-labelledby="home-next"]');
    await expect(next.getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
    await expect(page.getByTestId('dbg-now')).toContainText('실제 시각');

    await panel(page).getByRole('button', { name: '다음 여행 첫날로' }).click();
    await expect(page.getByTestId('dbg-now')).toContainText('가짜 시각');
    await expect(next.getByRole('list', { name: '오늘 일정' })).toBeVisible(); // 여행 중 화면

    await panel(page).getByRole('button', { name: '다음 여행 끝난 다음 날로' }).click();
    // 파리가 지난 여행으로 → 다음 여행은 니스, 달력의 파리 칩은 다이어리로 가요
    await expect(next.getByRole('heading', { name: '니스, 프랑스' })).toBeVisible();
    await showCalendar(page);
    await expect(await calendarTripChip(page, /파리 가을 산책/)).toHaveAttribute('href', '/diary?trip=demo-paris');

    await panel(page).getByRole('button', { name: '실제 시각으로' }).click();
    await expect(page.getByTestId('dbg-now')).toContainText('실제 시각');
    await expect(await calendarTripChip(page, /파리 가을 산책/)).toHaveAttribute('href', '/plan?trip=demo-paris');
    await expect(next.getByRole('heading', { name: '파리, 프랑스' })).toBeVisible();
  });

  test('가짜 시각 입력창: datetime-local로 직접 옮길 수 있어요', async ({ page }) => {
    await openWith(page, 4);
    await open(page);
    await panel(page).getByLabel(/날짜와 시각/).fill('2030-05-06T07:08');
    await expect(page.getByTestId('dbg-now')).toContainText('2030년 5월 6일');
    await expect(page.getByTestId('dbg-now')).toContainText('가짜 시각');
    await panel(page).getByRole('button', { name: '실제 시각으로' }).click();
  });

  test('기기 시간대 안내: 현재 시간대를 보여주고 timezoneId로 옮긴다고 알려줘요', async ({ page }, testInfo) => {
    await openWith(page, 0);
    await open(page);
    const zone = String(testInfo.project.use.timezoneId);
    await expect(page.getByTestId('dbg-zone')).toContainText(zone);
    await expect(page.getByTestId('dbg-zone')).toContainText('timezoneId');
  });
});

test.describe('테스트 사진 세트', () => {
  test('5장의 JPEG: 촬영 시각·offset·GPS가 케이스대로 들어 있어요', async ({ page }) => {
    await openWith(page, 4);
    const photos = await testPhotoBytes(page);
    expect(photos.map((p) => p.name)).toEqual(['test-1-exif-gps.jpg', 'test-2-no-gps.jpg', 'test-3-no-offset.jpg', 'test-4-outside-period.jpg', 'test-5-duplicate.jpg']);
    for (const photo of photos) {
      expect(photo.type).toBe('image/jpeg');
      expect(photo.bytes.slice(0, 2)).toEqual([0xff, 0xd8]);
      expect(photo.bytes.length).toBeGreaterThan(500);
      expect(photo.bytes.length).toBeLessThan(40_000);
    }
    const tags = await Promise.all(photos.map((photo) => parse(Buffer.from(photo.bytes), { gps: true, exif: true, tiff: true, translateValues: false, reviveValues: false })));
    const [withGps, noGps, noOffset, outside, duplicate] = tags;

    // 다음 여행(파리)의 첫날 기준
    const startDate = await page.evaluate(() => {
      const s = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; startDate: string }[] } } } }).__ttotteona.store.getState();
      return s.trips.find((t) => t.id === 'demo-paris')?.startDate ?? '';
    });
    const exifDate = (iso: string) => iso.replaceAll('-', ':');

    expect(withGps?.DateTimeOriginal).toBe(`${exifDate(startDate)} 10:30:00`);
    expect(withGps?.OffsetTimeOriginal).toBe('+09:00');
    expect(withGps?.latitude).toBeCloseTo(48.8567, 2); // 파리 좌표를 따라가요
    expect(withGps?.longitude).toBeCloseTo(2.3508, 2);

    expect(noGps?.DateTimeOriginal).toBe(`${exifDate(startDate)} 14:00:00`);
    expect(noGps?.OffsetTimeOriginal).toBe('+09:00');
    expect(noGps?.latitude).toBeUndefined();
    expect(noGps?.longitude).toBeUndefined();

    expect(noOffset?.DateTimeOriginal).toMatch(/^\d{4}:\d{2}:\d{2} 11:15:00$/);
    expect(noOffset?.DateTimeOriginal?.slice(0, 10)).not.toBe(exifDate(startDate)); // 둘째 날
    expect(noOffset?.OffsetTimeOriginal).toBeUndefined();
    expect(noOffset?.latitude).toBeDefined();

    expect(outside?.DateTimeOriginal?.slice(0, 10) < exifDate(startDate)).toBe(true); // 여행 기간 앞
    expect(outside?.latitude).toBeDefined();

    expect(duplicate?.DateTimeOriginal).toBe(withGps?.DateTimeOriginal);
    expect(photos[4]?.bytes).toEqual(photos[0]?.bytes); // 바이트까지 같은 사진
    expect(photos[4]?.name).not.toBe(photos[0]?.name);
  });

  test('남반구·서반구 좌표도 부호가 맞아요', async ({ page }) => {
    await openWith(page, 0);
    const photos = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { testPhotos: (o: object) => Promise<File[]> } }).__ttotteona;
      const files = await api.testPhotos({ startDate: '2026-02-28', lat: -33.8688, lng: -70.6693, offset: '-03:00' });
      return [...new Uint8Array(await files[0]!.arrayBuffer())];
    });
    const tags = await parse(Buffer.from(photos), { gps: true, exif: true, translateValues: false, reviveValues: false });
    expect(tags?.latitude).toBeCloseTo(-33.8688, 3);
    expect(tags?.longitude).toBeCloseTo(-70.6693, 3);
    expect(tags?.OffsetTimeOriginal).toBe('-03:00');
    expect(tags?.DateTimeOriginal).toBe('2026:02:28 10:30:00');
  });

  test('File 객체를 파일 입력에 그대로 넣을 수 있어요', async ({ page }) => {
    await openWith(page, 4);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { testPhotos: () => Promise<File[]> } }).__ttotteona;
      const files = await api.testPhotos();
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      const transfer = new DataTransfer();
      files.forEach((file) => transfer.items.add(file));
      input.files = transfer.files;
      return { count: input.files.length, names: [...input.files].map((f) => f.name), types: [...input.files].map((f) => f.type) };
    });
    expect(result.count).toBe(5);
    expect(result.types.every((type) => type === 'image/jpeg')).toBe(true);
  });

  test('패널의 버튼은 내려받을 파일 링크 5개를 만들어요', async ({ page }) => {
    await openWith(page, 4);
    await open(page);
    await panel(page).getByRole('button', { name: '테스트 사진 세트 넣기' }).click();
    const links = panel(page).getByRole('list', { name: '내려받을 테스트 사진' }).getByRole('link');
    await expect(links).toHaveCount(5);
    const downloadPromise = page.waitForEvent('download');
    await links.first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('test-1-exif-gps.jpg');
  });
});
