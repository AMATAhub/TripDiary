/**
 * 여행 카드(이미지로 저장): 다녀온 여행 다이어리에서 모양과 보일 것을 고르고 세로 이미지 한 장을 이 기기 안에서 만들어요.
 * 무엇을 넣고 빼는지는 단위 테스트(tests/unit/features/tripCard.test.ts)가 자세히 봐요. 여기서는 화면 흐름과 "밖으로 나가지 않는 것"을 봐요.
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';
import { addPhoto, openWithTrips, setFakeNow, tokyoDay, watchExternal } from './prd-helpers';

const AFTER = '2026-11-15T03:00:00Z';
const SPOTS = [
  { id: 'c1', lat: 35.7148, lng: 139.7967, takenAt: '2026-11-03T09:20:00', placeId: 'p1' },
  { id: 'c2', lat: 35.6764, lng: 139.6993, takenAt: '2026-11-03T11:20:00', placeId: 'p2' },
  { id: 'c3', lat: 35.6585, lng: 139.7022, takenAt: '2026-11-03T13:20:00', placeId: 'p3' },
];

async function openDiary(page: Page, options: { photos?: boolean; now?: string } = {}): Promise<void> {
  await openWithTrips(page, [tokyoDay()], '/');
  await setFakeNow(page, options.now ?? AFTER);
  if (options.photos !== false) for (const spot of SPOTS) await addPhoto(page, { ...spot, tripId: 'prd-tokyo', date: '2026-11-03', offset: '+09:00', linkSource: 'gps' });
  await page.goto('/diary?trip=prd-tokyo&debug=1');
  await debugReady(page);
}

const openButton = (page: Page) => page.getByRole('button', { name: '이미지로 저장' });
const dialog = (page: Page) => page.getByRole('dialog');

test('동선 카드: 만들고, 다시 골라 다른 모양으로 만들고, 내려받아요. 밖으로 보내는 요청은 없어요', async ({ page }) => {
  await openDiary(page);
  const outside = watchExternal(page);
  await openButton(page).click();
  const box = dialog(page);
  await expect(box.getByRole('heading', { name: '여행 카드 만들기' })).toBeVisible();
  await expect(box.getByRole('radio', { name: '동선' })).toBeChecked();
  await expect(box.getByRole('switch', { name: '장소 이름 보이기' })).toBeChecked();
  await expect(box.getByRole('switch', { name: '날짜 보이기' })).not.toBeChecked();
  const axe = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((item) => item.id)).toEqual([]);

  await box.getByRole('button', { name: '카드 만들기' }).click();
  const card = box.getByRole('img', { name: /^도쿄 나들이 카드\(동선 모양\): 2박 3일/ });
  await expect(card).toBeVisible();
  expect(await card.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1080, 1920]);

  await box.getByRole('button', { name: '다시 고르기' }).click();
  await box.getByText('숫자', { exact: true }).click();
  await box.getByRole('button', { name: '카드 만들기' }).click();
  await expect(box.getByRole('img', { name: /카드\(숫자 모양\)/ })).toBeVisible();
  const download = page.waitForEvent('download');
  await box.getByRole('button', { name: '저장' }).click();
  // 내려받은 것은 JPEG 파일이에요. 파일 이름은 단위 테스트가 봐요(이 브라우저는 언어 설정이 없으면 한글 이름을 바꿔요)
  const file = readFileSync(await (await download).path());
  expect([...file.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(outside.requests).toEqual([]);
  expect(outside.withBody).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(openButton(page)).toBeFocused();
});

test('이름을 끄면 카드가 달라지고, 사진 파일이 없으면 사진 모양을 고를 수 없는 이유를 알려요', async ({ page }) => {
  await openDiary(page, { photos: false });
  await openButton(page).click();
  const box = dialog(page);
  await expect(box.getByRole('radio', { name: '사진' })).toBeDisabled();
  await expect(box.getByText('이 기기에 사진 파일이 있으면 고를 수 있어요.')).toBeVisible();
  await box.getByText('숫자', { exact: true }).click();
  const bytes = async () => {
    await box.getByRole('button', { name: '카드 만들기' }).click();
    const image = box.getByRole('img', { name: /도쿄 나들이 카드/ });
    await expect(image).toBeVisible();
    const size = await image.evaluate(async (img: HTMLImageElement) => (await (await fetch(img.src)).arrayBuffer()).byteLength);
    await box.getByRole('button', { name: '다시 고르기' }).click();
    return size;
  };
  const named = await bytes();
  await box.getByRole('switch', { name: '장소 이름 보이기' }).click();
  expect(await bytes()).not.toBe(named);
});

test.describe('버튼이 없는 때', () => {
  test('아직 다녀오지 않은 여행', async ({ page }) => {
    await openDiary(page, { photos: false, now: '2026-10-20T03:00:00Z' });
    await expect(page.getByRole('button', { name: '사진 가져오기' }).first()).toBeVisible();
    await expect(openButton(page)).toHaveCount(0);
  });

  test.describe('기능을 끔', () => {
    test.use({ flags: { 'diary.tripCard': false } });
    test('다녀온 여행이어도 없어요', async ({ page }) => {
      await openDiary(page);
      await expect(page.getByRole('button', { name: '사진 가져오기' }).first()).toBeVisible();
      await expect(openButton(page)).toHaveCount(0);
    });
  });

  test('옛 디자인(?ui=classic)', async ({ page }) => {
    await openDiary(page);
    await page.goto('/diary?trip=prd-tokyo&debug=1&ui=classic');
    await debugReady(page);
    await expect(page.getByRole('button', { name: '사진 가져오기' }).first()).toBeVisible();
    await expect(openButton(page)).toHaveCount(0);
  });
});
