/**
 * 카메라 확인하기 (AC-PL-9~14): 설정 › 권한 › 사진 카드와 다이어리 '떠나기 전' 행에서 같은 대화상자를 열고,
 * 사진 1장을 이 기기 안에서만 읽어요. 저장·업로드·위치 묻기가 없어야 해요.
 * 사진은 디버그 API(testPhotosFrom)로 EXIF(촬영 시각·GPS)를 넣거나 뺀 작은 JPEG를 만들어요.
 */
import type { Page } from '@playwright/test';
import { expect, openWith, test } from './fixtures';
import { openWithTrips, setFakeNow, tokyoDay } from './prd-helpers';

type FileBytes = { name: string; mimeType: string; buffer: Buffer };

async function makePhoto(page: Page, name: string, withGps: boolean): Promise<FileBytes> {
  const raw = await page.evaluate(
    async ([fileName, gps]) => {
      const api = (window as unknown as { __ttotteona: { testPhotosFrom: (s: unknown[]) => Promise<File[]> } }).__ttotteona;
      const [file] = await api.testPhotosFrom([{ fileName, label: fileName, takenAt: '2026-11-28T15:12:00', offset: '+09:00', gps: gps ? { lat: 35.0116, lng: 135.7681 } : undefined }]);
      return { name: file!.name, mimeType: file!.type, bytes: [...new Uint8Array(await file!.arrayBuffer())] };
    },
    [name, withGps] as const,
  );
  return { name: raw.name, mimeType: raw.mimeType, buffer: Buffer.from(raw.bytes) };
}

/** 저장 상태 중 이 기능이 건드리면 안 되는 부분 */
async function storeSnapshot(page: Page): Promise<string> {
  return page.evaluate(() => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown; photos: unknown; preferences: unknown } } } }).__ttotteona;
    const { trips, photos, preferences } = api.store.getState();
    return JSON.stringify({ trips, photos, preferences });
  });
}

const checkDialog = (page: Page) => page.getByRole('dialog', { name: '카메라가 시간과 위치를 남기는지 확인해요' });

async function openFromSettings(page: Page) {
  // 새 디자인(settings.nav)은 사진 줄을 눌러 펼쳐야 "카메라 확인하기"가 보여요(옛 디자인은 ⓘ 짧은 줄만 펼쳐져요)
  const more = page.getByRole('main').getByRole('button', { name: '사진 자세히' });
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
  await page.getByRole('main').getByRole('button', { name: '카메라 확인하기' }).click();
  const dialog = checkDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function pickIn(page: Page, file: FileBytes) {
  const dialog = checkDialog(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name: '방금 찍은 사진 고르기' }).click()]);
  await chooser.setFiles([file]);
}

test.describe('카메라 확인하기', () => {
  test('설정 › 권한: 거절하면 파일 선택 창 없이 닫혀요(버튼·Esc)', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=permissions');
    let chooserOpened = false;
    page.on('filechooser', () => {
      chooserOpened = true;
    });
    const before = await storeSnapshot(page);
    const dialog = await openFromSettings(page);
    await expect(dialog).toContainText('사진은 저장하지 않고 서버로 보내지 않아요');
    await dialog.getByRole('button', { name: '지금은 안 할래요' }).click();
    await expect(dialog).toHaveCount(0);
    await openFromSettings(page);
    await page.keyboard.press('Escape');
    await expect(checkDialog(page)).toHaveCount(0);
    expect(chooserOpened).toBe(false);
    expect(await storeSnapshot(page)).toBe(before);
  });

  test('GPS와 시각이 있는 사진: 두 줄 모두 기록돼요 + 저장·업로드·위치 요청이 없어요(AC-PL-13·14)', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __geoCalls: number };
      w.__geoCalls = 0;
      const geo = navigator.geolocation;
      for (const method of ['getCurrentPosition', 'watchPosition'] as const) {
        const original = geo[method].bind(geo) as (...args: unknown[]) => unknown;
        (geo as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
          w.__geoCalls += 1;
          return original(...args);
        };
      }
    });
    await openWith(page, 4, '/settings?tab=permissions');
    const photo = await makePhoto(page, 'cc-gps.jpg', true);
    const origin = new URL(page.url()).origin;
    const sent: string[] = [];
    const outside: string[] = [];
    let recording = false;
    page.on('request', (request) => {
      if (!recording) return;
      const url = request.url();
      if (url.startsWith('data:') || url.startsWith('blob:')) return;
      if (new URL(url).origin !== origin) outside.push(`${request.method()} ${url}`);
      const body = request.postDataBuffer();
      if (['POST', 'PUT', 'PATCH'].includes(request.method()) || (body && body.length > 0)) sent.push(`${request.method()} ${url} ${body?.length ?? 0}`);
    });
    const before = await storeSnapshot(page);
    const dialog = await openFromSettings(page);
    recording = true;
    await pickIn(page, photo);
    await expect(dialog).toContainText('시간과 위치가 모두 기록돼요');
    const lines = dialog.getByRole('list', { name: '이 사진에 남은 정보' });
    await expect(lines).toContainText('촬영 시각: 기록돼요 (11월 28일 오후 3:12)');
    await expect(lines).toContainText('위치: 기록돼요');
    await expect(dialog).toContainText('확인한 사진은 저장하지 않았어요.');
    await expect(dialog.getByRole('button', { name: '다른 사진으로 다시 해 보기' })).toBeEnabled();
    await dialog.getByRole('button', { name: '닫기' }).click();
    await expect(dialog).toHaveCount(0);
    recording = false;
    expect(sent, '사진 바이트가 나가는 요청이 없어야 해요').toEqual([]);
    expect(outside, '다른 출처로 나가는 요청이 없어야 해요').toEqual([]);
    expect(await storeSnapshot(page)).toBe(before);
    expect(await page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls)).toBe(0);
  });

  test('GPS 없는 사진: 시간만 기록되고 위치 방법 안내가 나와요, 다시 해 보기로 다른 사진을 볼 수 있어요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=permissions');
    const noGps = await makePhoto(page, 'cc-nogps.jpg', false);
    const withGps = await makePhoto(page, 'cc-gps.jpg', true);
    const dialog = await openFromSettings(page);
    await pickIn(page, noGps);
    await expect(dialog).toContainText('시간은 기록되지만 이 사진에는 위치가 없어요.');
    const lines = dialog.getByRole('list', { name: '이 사진에 남은 정보' });
    await expect(lines).toContainText('촬영 시각: 기록돼요');
    await expect(lines).toContainText('위치: 이 사진에는 없어요');
    await expect(dialog).toContainText('다음 여행부터 위치를 남기려면');
    await expect(dialog).toContainText('사진 고르는 창이 위치를 빼고 넘겼을 수 있어요');
    // 다시 해 보기 → 위치 있는 사진으로 결과가 바뀌어요
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name: '다른 사진으로 다시 해 보기' }).click()]);
    await chooser.setFiles([withGps]);
    await expect(lines).toContainText('위치: 기록돼요');
    await expect(dialog).toContainText('시간과 위치가 모두 기록돼요');
  });

  test('여러 장을 고르면 첫 장만 보고 알려요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=permissions');
    const first = await makePhoto(page, 'cc-a.jpg', true);
    const second = await makePhoto(page, 'cc-b.jpg', false);
    const dialog = await openFromSettings(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name: '방금 찍은 사진 고르기' }).click()]);
    await chooser.setFiles([first, second]);
    await expect(dialog).toContainText('여러 장을 고르셔서 첫 번째 사진만 확인했어요.');
    await expect(dialog).toContainText('시간과 위치가 모두 기록돼요');
  });

  test('다이어리: 떠나기 전 여행에는 한 줄 행이 있고 같은 대화상자를 열어요, 여행 중·다녀온 후에는 없어요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/');
    const open = async (now: string) => {
      await setFakeNow(page, now);
      await page.goto('/diary?trip=prd-tokyo&debug=1');
      await expect(page.getByRole('main')).toBeVisible();
    };
    await open('2026-10-20T03:00:00Z');
    const row = page.getByText('여행 사진에 시간과 위치가 남는지 떠나기 전에 확인해 보세요.');
    await expect(row).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: '카메라 확인하기' }).click();
    const dialog = checkDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeVisible();
    await dialog.getByRole('button', { name: '지금은 안 할래요' }).click();
    await expect(dialog).toHaveCount(0);
    for (const now of ['2026-11-04T03:00:00Z', '2026-11-10T03:00:00Z']) {
      await open(now);
      await expect(page.getByRole('heading', { name: '일차별 기록' }).or(page.getByRole('region', { name: '일차별 기록' }))).toBeVisible();
      await expect(row).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('button', { name: '카메라 확인하기' })).toHaveCount(0);
    }
  });
});
