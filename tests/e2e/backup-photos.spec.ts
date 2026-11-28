/**
 * 사진까지 담은 백업 (P27): 다이어리에 테스트 사진 3장 → 대표 사진 → 설정에서 "사진까지 함께 내려받기"(ZIP)
 * → 빈 여행장으로 초기화 → 같은 ZIP 가져오기 → 앨범에 같은 연결로 다시 보이고 대표 사진도 돌아와요.
 *
 * 이 환경의 Chromium은 한글이 든 경로의 업로드 파일을 읽지 못해서, 내려받은 ZIP은 ASCII 임시 경로에 저장해요.
 */
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { debugReady, expect, openWith, reset, test } from './fixtures';
import { setFakeNow } from './prd-helpers';

interface PhotoLite {
  id: string;
  tripId: string;
  date?: string;
  placeId?: string;
  visitId?: string;
  linkSource: string;
  hash: string;
  takenAt?: string;
}

interface Api {
  store: {
    getState: () => { photos: PhotoLite[]; trips: { id: string; cover?: string; startDate: string; places: { id: string; name: string; lat?: number; lng?: number }[] }[] };
    getTrip: (id: string) => { id: string; cover?: string; startDate: string; places: { id: string; name: string; lat?: number; lng?: number }[] } | undefined;
    updateTrip: (id: string, fn: (trip: Record<string, unknown>) => Record<string, unknown>) => unknown;
    getPhotoBlob: (id: string, variant: 'full' | 'thumb') => Promise<Blob | undefined>;
    flush: () => Promise<void>;
  };
  testPhotos: (options?: { startDate?: string; lat?: number; lng?: number }) => Promise<File[]>;
}

const photosOf = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __ttotteona: Api }).__ttotteona.store
      .getState()
      .photos.map(({ id, tripId, date, placeId, visitId, linkSource, hash, takenAt }) => ({ id, tripId, date, placeId, visitId, linkSource, hash, takenAt }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );

function asciiTemp(testInfo: TestInfo, name: string): string {
  return path.join(tmpdir(), `ttotteona-e2e-${process.pid}-${testInfo.workerIndex}-${testInfo.project.name}-${name}`);
}

/** 다이어리 "사진 가져오기"로 테스트 사진 앞 3장(GPS·시각 있음 / GPS 없음 / 시간대 없음)을 루브르 근처로 적용 */
async function importThreePhotos(page: Page, tripId: string): Promise<void> {
  const files = await page.evaluate(async (id) => {
    const ttotteona = (window as unknown as { __ttotteona: Api }).__ttotteona;
    const trip = ttotteona.store.getTrip(id)!;
    const louvre = trip.places.find((place) => place.name.includes('루브르')) ?? trip.places[0]!;
    const all = await ttotteona.testPhotos({ startDate: trip.startDate, lat: louvre.lat, lng: louvre.lng });
    return Promise.all(all.slice(0, 3).map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
  }, tripId);
  const startDate = await page.evaluate((id) => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getTrip(id)!.startDate, tripId);
  // 아직 시작하지 않은 여행은 다이어리에서 사진을 가져올 수 없어요(내 여행에서 준비) → 시계를 여행 첫날로 맞춰요
  await setFakeNow(page, `${startDate}T12:00:00+09:00`);
  await page.goto(`/diary?trip=${tripId}&date=${startDate}&debug=1`);
  await debugReady(page);
  await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
  // 새 브라우저라 사진 권한이 아직 없어요 → 안내가 꼭 떠요. 안내의 '사진 고르기'와 파일 선택 창을 함께 기다려요
  const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
  await expect(consent).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), consent.getByRole('button', { name: '사진 고르기' }).click()]);
  await chooser.setFiles(files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })));
  const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
  await dialog.getByRole('button', { name: '3장 적용' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(async () => (await photosOf(page)).length).toBe(3);
}

/** 다이어리 앨범의 "여행 전체" 사진 버튼 이름들 (날짜·시각·연결한 곳이 들어 있어요) */
async function albumLabels(page: Page, tripId: string): Promise<string[]> {
  await page.goto(`/diary?trip=${tripId}&debug=1`);
  await debugReady(page);
  await page.getByRole('tab', { name: /사진 앨범/ }).click();
  await page.getByRole('group', { name: '앨범 범위' }).getByRole('button', { name: /여행 전체/ }).click();
  const thumbs = page.getByRole('tabpanel').getByRole('button', { name: /크게 보기$/ });
  await expect(thumbs).toHaveCount(3);
  // 썸네일 그림이 실제로 그려져요(IndexedDB의 사진 파일)
  await expect.poll(() => thumbs.locator('img').evaluateAll((images) => images.filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0).length)).toBe(3);
  return (await thumbs.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent ?? ''))).sort();
}

test.describe('사진까지 함께 내려받기 (P27)', () => {
  test('사진 3장 → ZIP 내려받기 → 초기화 → ZIP 가져오기: 앨범·연결·대표 사진이 그대로 돌아와요', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openWith(page, 1);
    await importThreePhotos(page, 'demo-paris');
    const before = await photosOf(page);
    const coverId = before[1]!.id;
    await page.evaluate((id) => {
      const ttotteona = (window as unknown as { __ttotteona: Api }).__ttotteona;
      ttotteona.store.updateTrip('demo-paris', (trip) => ({ ...trip, cover: `photo:${id}` }));
      return ttotteona.store.flush();
    }, coverId);
    const labelsBefore = await albumLabels(page, 'demo-paris');
    expect(labelsBefore.some((label) => label.includes('루브르'))).toBe(true);

    // 내려받기 전에 예상 크기를 알려요
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const card = page.locator('section[aria-labelledby="set-backup"]');
    await expect(card).toContainText(/사진 3장 · 예상 크기 약 [\d.]+(KB|MB)/);
    await expect(card).toContainText('사진 파일은 들어가지 않아요');

    const downloading = page.waitForEvent('download');
    await card.getByRole('button', { name: '사진까지 함께 내려받기' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^ttotteona-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    const zipPath = asciiTemp(testInfo, 'photos.zip');
    await download.saveAs(zipPath);
    try {
      const bytes = readFileSync(zipPath);
      expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
      const text = bytes.toString('latin1');
      for (const photo of before) {
        expect(text).toContain(`photos/${photo.id}.jpg`);
        expect(text).toContain(`photos/${photo.id}.thumb.jpg`);
      }
      await expect(page.getByRole('status').filter({ hasText: '사진 3장까지 담은 백업(ZIP' })).toContainText('사진 3장까지 담은 백업(ZIP');

      await reset(page);
      expect(await photosOf(page)).toEqual([]);

      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      await page.getByLabel('기록 파일 선택').setInputFiles(zipPath);
      await expect(card).toContainText('사진 3장은 사진 파일까지 함께 되살려요');
      await expect(card.locator('div', { has: page.getByText('사진 파일', { exact: true }) }).first()).toContainText('3');
      await card.getByRole('button', { name: '가져오기', exact: true }).click();
      await expect(card).toContainText('1개 여행을 새로 추가했어요.');
      await expect(card).toContainText('사진 3장을 파일까지 되살렸어요.');
    } finally {
      rmSync(zipPath, { force: true });
    }

    expect(await photosOf(page)).toEqual(before);
    const restored = await page.evaluate(async () => {
      const ttotteona = (window as unknown as { __ttotteona: Api }).__ttotteona;
      const sizes = await Promise.all(ttotteona.store.getState().photos.map(async (photo) => [(await ttotteona.store.getPhotoBlob(photo.id, 'full'))?.size ?? 0, (await ttotteona.store.getPhotoBlob(photo.id, 'thumb'))?.size ?? 0]));
      return { cover: ttotteona.store.getTrip('demo-paris')?.cover, sizes };
    });
    expect(restored.cover).toBe(`photo:${coverId}`);
    expect(restored.sizes.every(([full, thumb]) => full! > 0 && thumb! > 0)).toBe(true);
    expect(await albumLabels(page, 'demo-paris')).toEqual(labelsBefore);
  });

  test('ZIP이 아닌데 .zip 이름이거나, 손상된 ZIP이면 지금 기록을 그대로 두고 알려요', async ({ page }) => {
    await openWith(page, 1);
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const card = page.locator('section[aria-labelledby="set-backup"]');
    await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5]) });
    await expect(card.getByRole('alert')).toContainText('ZIP 파일을 읽지 못했어요');
    await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from('hello') });
    await expect(card.getByRole('alert')).toContainText('JSON 기록 파일을 읽지 못했어요');
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.length)).toBe(1);
  });
});
