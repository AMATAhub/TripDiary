/**
 * 항공권 캡처로 왕복 항공편 채우기 (AC-FLTOCR): 실제 판독 엔진(tesseract.js)을 운영 CSP 아래에서 돌려요.
 * 캡처 두 장(assets/ticket-ko.png 한국어 예약 화면, ticket-en.png 영문 일정표)은 시험용으로 만든 화면이에요.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';
import { type TripSeed, openWithTrips, setFakeNow } from './prd-helpers';

const NOW = '2026-12-01T03:00:00Z';
const TRIPS: TripSeed[] = [{ id: 'bohol', name: '보홀 겨울', startDate: '2026-12-14', endDate: '2026-12-18', places: [{ id: 'b1', name: '초콜릿 힐' }] }];
const ASSET = (name: string) => path.join(process.cwd(), 'tests/e2e/assets', name);

const vercel = JSON.parse(readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const CSP = vercel.headers.find((entry) => entry.source === '/(.*)')?.headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? '';

/** vercel.json의 CSP를 문서 응답에 붙이고 위반을 모아요. 모든 요청 주소도 모아요. */
async function prepare(page: Page): Promise<string[]> {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.context().addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => w.__csp.push(`${event.violatedDirective} ← ${event.blockedURI || 'inline'}`));
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': CSP } });
  });
  await openWithTrips(page, TRIPS, '/');
  await setFakeNow(page, NOW);
  await page.goto('/diary?trip=bohol&debug=1');
  await debugReady(page);
  return requests;
}

const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);

async function openDialog(page: Page) {
  await page.getByRole('region', { name: '비행기 예약 일정' }).getByRole('button', { name: '왕복 항공편 설정' }).click();
  return page.getByRole('dialog', { name: '왕복 항공편 설정' });
}

test.describe('항공권 캡처로 채우기', () => {
  test.setTimeout(120_000);

  test('AC-FLTOCR-01·05·06·10 한국어 예약 캡처 한 장으로 가는 편·오는 편을 채우고, 저장을 눌러야 들어가요 (사진은 밖으로 안 나가요)', async ({ page }) => {
    const requests = await prepare(page);
    // 캡처를 고르기 전에는 판독 도구를 받지 않아요
    expect(requests.filter((url) => url.includes('/ocr/') || url.includes('tesseract'))).toEqual([]);

    const dialog = await openDialog(page);
    await dialog.getByLabel('항공권 캡처 고르기').setInputFiles(ASSET('ticket-ko.png'));
    await expect(dialog.getByRole('status').filter({ hasText: '가는 편과 오는 편을 함께 채웠어요' })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByRole('button', { name: '항공권 캡처로 채우기' })).toBeEnabled();

    await expect(dialog.getByLabel('가는 편 편명')).toHaveValue('7C2157');
    await expect(dialog.getByLabel('출발', { exact: true })).toHaveValue('부산 (PUS)');
    await expect(dialog.getByLabel('도착', { exact: true })).toHaveValue('보홀 (TAG)');
    await expect(dialog.getByLabel('출발 날짜')).toHaveValue('2026-12-14');
    await expect(dialog.getByLabel('출발 시각(현지)')).toHaveValue('21:05');
    await expect(dialog.getByLabel('도착 날짜')).toHaveValue('2026-12-15');
    await expect(dialog.getByLabel('도착 시각(현지)')).toHaveValue('00:50');

    await dialog.getByRole('button', { name: '다음: 오는 편' }).click();
    await expect(dialog.getByLabel('오는 편 편명')).toHaveValue('7C2158');
    await expect(dialog.getByLabel('출발', { exact: true })).toHaveValue('보홀 (TAG)');
    await expect(dialog.getByLabel('출발 시각(현지)')).toHaveValue('01:45');
    await expect(dialog.getByLabel('도착 시각(현지)')).toHaveValue('07:00');

    // 판독 파일은 우리 주소 /ocr/ 에서만 받고, 다른 곳으로 나간 요청이 없어요
    const origin = new URL(page.url()).origin;
    expect(requests.filter((url) => url.includes('/ocr/')).length).toBeGreaterThan(0);
    expect(requests.filter((url) => !url.startsWith(origin) && !url.startsWith('blob:') && !url.startsWith('data:'))).toEqual([]);
    expect(await violations(page)).toEqual([]);

    // 저장 전에는 여행에 없어요 → 일정에 넣기를 눌러야 들어가요
    const placeCount = () => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; places: unknown[] }[] } } } }).__ttotteona.store.getState().trips.find((trip) => trip.id === 'bohol')!.places.length);
    expect(await placeCount()).toBe(1);
    const flights = page.getByRole('region', { name: '비행기 예약 일정' });
    await dialog.getByRole('button', { name: '일정에 넣기' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(flights).toContainText('7C2157');
    await expect(flights).toContainText('7C2158');
  });

  test('AC-FLTOCR-01 영문 일정표 캡처도 읽어요 (KE 703 / KE 704)', async ({ page }) => {
    await prepare(page);
    const dialog = await openDialog(page);
    await dialog.getByLabel('항공권 캡처 고르기').setInputFiles(ASSET('ticket-en.png'));
    await expect(dialog.getByRole('status').filter({ hasText: '가는 편과 오는 편을 함께 채웠어요' })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel('가는 편 편명')).toHaveValue('KE703');
    await expect(dialog.getByLabel('출발', { exact: true })).toHaveValue('인천 (ICN)');
    await expect(dialog.getByLabel('도착', { exact: true })).toHaveValue('도쿄 나리타 (NRT)');
    await expect(dialog.getByLabel('출발 시각(현지)')).toHaveValue('09:10');
    await expect(dialog.getByLabel('도착 시각(현지)')).toHaveValue('11:30');
  });

  test('AC-FLTOCR-04·09 항공편이 없는 사진이면 칸은 그대로 두고 한 줄로 알려요', async ({ page }) => {
    await prepare(page);
    const dialog = await openDialog(page);
    await dialog.getByLabel('가는 편 편명').fill('LJ201');
    const blank = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 120;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 360, 120);
      context.fillStyle = '#000';
      context.font = '24px sans-serif';
      context.fillText('Hello beach day', 20, 60);
      return canvas.toDataURL('image/png').split(',')[1]!;
    });
    await dialog.getByLabel('항공권 캡처 고르기').setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: Buffer.from(blank, 'base64') });
    await expect(dialog.getByRole('status').filter({ hasText: /찾지 못했어요|읽지 못했어요/ })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel('가는 편 편명')).toHaveValue('LJ201');
    await expect(dialog.getByRole('button', { name: '항공권 캡처로 채우기' })).toBeEnabled();
  });
});
