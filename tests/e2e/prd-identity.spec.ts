/**
 * PRD §3 아이덴티티 수용 기준(AC-ID1-x, AC-ID2-x, AC-ID3-x)을 기준 문장 그대로 따라가는 E2E.
 * 테스트 이름은 기준 ID로 시작해요.
 *
 * 구현이 기준과 다른 곳은 단정을 약하게 하지 않고 test.fail(...)로 두고, 왜 실패하는지(재현 방법)를 바로 위 주석에 적었어요.
 * 구현이 고쳐지면 "예상과 달리 통과"로 실패하니 그때 test.fail을 지우면 돼요.
 * 단위 수준 기준(planVsActual, matchPhoto 표, 200개 속성 테스트 등)은 tests/unit/prd/identity.test.ts에 있어요.
 */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { debugReady, expect, openWith, reset, test } from './fixtures';
import { PARIS, type TripSeed, addPhoto, openWithTrips, putTrips, setFakeNow, timelineRows, tokyoDay, watchExternal } from './prd-helpers';

const FAST = { timeout: 1500 };

const apiOf = (page: Page) => ({
  trip: (id: string) => page.evaluate((tripId) => (window as unknown as { __ttotteona: { store: { getTrip: (i: string) => unknown } } }).__ttotteona.store.getTrip(tripId), id),
  flush: () => page.evaluate(() => (window as unknown as { __ttotteona: { store: { flush: () => Promise<void> } } }).__ttotteona.store.flush()),
  state: <T,>(pick: string) => page.evaluate((code) => new Function('s', `return ${code}`)((window as unknown as { __ttotteona: { store: { getState: () => unknown } } }).__ttotteona.store.getState()) as T, pick),
});

// ═════════════════════════ ID-1. 계획과 기록이 한 타임라인 ═════════════════════════

test.describe('ID-1 계획과 기록이 한 타임라인', () => {
  async function openDiaryDay(page: Page, withPhotos: boolean): Promise<void> {
    await openWithTrips(page, [tokyoDay()], '/');
    if (withPhotos) {
      await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p1', linkSource: 'user' });
      await addPhoto(page, { id: 'ph2', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p3', linkSource: 'user' });
    }
    await page.goto('/diary?trip=prd-tokyo&date=2026-11-03&debug=1');
    await debugReady(page);
    await expect(timelineRows(page)).toHaveCount(5);
  }

  test('AC-ID1-1: 다이어리 하루 보기는 계획·방문·사진을 시각순 목록 하나로 보여 줘요 (일정 4 + 사진 연결 2 + 계획 밖 방문 1)', async ({ page }) => {
    await openDiaryDay(page, true);
    const rows = timelineRows(page);
    const times = await rows.locator('xpath=./span[1]').allInnerTexts();
    expect(times).toEqual(['09:00', '11:00', '13:00', '15:00', '17:00']);
    // 줄별 상태: 사진이 붙은 계획 2줄 = 기록됨, 사진 없는 계획 2줄 = 아직 기록 없음("다녀왔어요" 버튼), 계획에 없던 방문 1줄
    await expect(rows.nth(0)).toContainText('사진으로 남겼어요');
    await expect(rows.nth(1).getByRole('button', { name: /다녀왔어요로 표시/ })).toBeVisible();
    await expect(rows.nth(2)).toContainText('사진으로 남겼어요');
    await expect(rows.nth(3).getByRole('button', { name: /다녀왔어요로 표시/ })).toBeVisible();
    await expect(rows.nth(4)).toContainText('계획에 없던 곳');
    await expect(rows.nth(4)).toContainText('편의점');
  });

  // 기준: 줄마다 칩 — 계획만 = "계획", 방문/사진 연결 = "다녀옴", 계획에 없던 방문 = "계획 밖".
  // 재현: 위 시나리오로 /diary를 열면 줄에 칩이 없고 "가려던 여행 / 다녀온 여행" 두 열의 글만 있어요.
  //       "계획 밖" 문구는 앱 어디에도 없고(계획에 없던 곳), 계획·다녀옴은 칩이 아니라 열 머리/숨은 글(sr-only)이에요.
  test('AC-ID1-1: 줄마다 칩 5개 — 계획 2 · 다녀옴 2 · 계획 밖 1', async ({ page }) => {
    test.fail(true, 'AC-ID1-1 칩 규칙 미구현: 줄에 "계획"/"다녀옴"/"계획 밖" 칩이 없어요 (열 머리 "가려던 여행/다녀온 여행"으로만 구분)');
    await openDiaryDay(page, true);
    const rows = timelineRows(page);
    const chipOf = (index: number, text: string) => rows.nth(index).getByText(text, { exact: true });
    await expect(chipOf(0, '다녀옴')).toBeVisible(FAST);
    await expect(chipOf(1, '계획')).toBeVisible(FAST);
    await expect(chipOf(2, '다녀옴')).toBeVisible(FAST);
    await expect(chipOf(3, '계획')).toBeVisible(FAST);
    await expect(chipOf(4, '계획 밖')).toBeVisible(FAST);
  });

  test('AC-ID1-2: 사진을 계획 항목에 연결하면 100ms 안에 그 줄이 "다녀옴"(기록됨)으로 바뀌고 예정 시각은 그대로예요', async ({ page }) => {
    await openDiaryDay(page, false);
    await addPhoto(page, { id: 'loose', tripId: 'prd-tokyo', date: '2026-11-03' });
    await page.goto('/diary?trip=prd-tokyo&date=2026-11-03&debug=1');
    await debugReady(page);
    const before = (await apiOf(page).trip('prd-tokyo')) as { schedule: { id: string; date: string; start: string; end: string }[] };
    await expect(timelineRows(page).nth(0)).toContainText('다녀왔어요');

    await page.locator('section[aria-label^="따로 남긴 사진"] button').first().click();
    const dialog = page.getByRole('dialog');
    const select = dialog.getByLabel('연결한 곳');
    // 변경 이벤트(capture) 시각 → 줄 안에 "사진으로 남겼어요"가 처음 나타난 시각을 같은 페이지 시계로 재요.
    await select.evaluate((element) => {
      const w = window as unknown as { __flip: { t0?: number; t1?: number } };
      w.__flip = {};
      element.addEventListener('change', () => (w.__flip.t0 = performance.now()), { capture: true, once: true });
      const watch = () => {
        if (w.__flip.t0 !== undefined && w.__flip.t1 === undefined && /사진으로 남겼어요 · 센소지/.test(document.body.innerText)) w.__flip.t1 = performance.now();
      };
      new MutationObserver(watch).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await select.selectOption({ label: '09:00 센소지 · 계획' });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __flip: { t1?: number } }).__flip.t1), { message: '줄이 "사진으로 남겼어요"로 바뀌어야 해요' }).toBeDefined();
    const flip = await page.evaluate(() => (window as unknown as { __flip: { t0: number; t1: number } }).__flip);
    expect(flip.t1 - flip.t0, `연결 → 표시 변경까지 ${Math.round(flip.t1 - flip.t0)}ms`).toBeLessThan(100);

    await dialog.getByRole('button', { name: '닫기' }).click();
    const first = timelineRows(page).nth(0);
    await expect(first).toContainText('사진으로 남겼어요');
    await expect(first).toContainText('09:00–10:00'); // 예정 시각 표시 그대로
    const after = (await apiOf(page).trip('prd-tokyo')) as typeof before;
    expect(after.schedule.map(({ id, date, start, end }) => ({ id, date, start, end }))).toEqual(before.schedule.map(({ id, date, start, end }) => ({ id, date, start, end })));
  });

  // 기준의 칩 문구("계획" → "다녀옴")가 화면에 없어요. 위 테스트는 줄의 기록 상태(문장)가 100ms 안에 바뀌는지를 봐요.
  test('AC-ID1-2: 연결한 줄의 칩이 "계획" → "다녀옴"으로 바뀌어요 (칩 문구)', async ({ page }) => {
    test.fail(true, 'AC-ID1-2 칩 문구 미구현: 다이어리 줄에 "계획"/"다녀옴" 칩이 없어요 (AC-ID1-1과 같은 원인)');
    await openDiaryDay(page, true);
    await expect(timelineRows(page).nth(0).getByText('다녀옴', { exact: true })).toBeVisible(FAST);
    await expect(timelineRows(page).nth(1).getByText('계획', { exact: true })).toBeVisible(FAST);
  });

  // 기준: 지난 여행 카드와 내 여행 카드에 "계획 N곳 · 다녀옴 M곳".
  // 재현: 지난 여행(계획 4곳 중 사진 2곳)을 만들고 /trips, 홈 지난 여행 카드를 보면 그 문구가 없어요 (planVsActual 함수도 없음).
  test('AC-ID1-3: 내 여행 카드·홈 지난 여행 카드에 "계획 4곳 · 다녀옴 2곳"이 보여요', async ({ page }) => {
    test.fail(true, 'AC-ID1-3 미구현: "계획 N곳 · 다녀옴 M곳" 표시와 planVsActual()이 없어요');
    await openDiaryDay(page, true);
    await page.goto('/trips?debug=1');
    await expect(page.getByText('계획 4곳 · 다녀옴 2곳')).toBeVisible(FAST);
    await page.goto('/?debug=1');
    await expect(page.getByText('계획 4곳 · 다녀옴 2곳')).toBeVisible(FAST);
  });

  test('AC-ID1-4: 여행 중이면 홈 "다음 여행" 카드가 "오늘 일정" 카드로 바뀌어요 (디버그 시각 이동)', async ({ page }) => {
    await openWithTrips(page, [tokyoDay({ name: '도쿄 나들이' }), { id: 'prd-next', name: '다음 파리', startDate: '2027-01-10', endDate: '2027-01-12', timezone: 'Europe/Paris', destinations: [PARIS] }]);
    const card = page.locator('section[aria-labelledby="home-next"]');
    await setFakeNow(page, '2026-11-02T03:00:00Z'); // 여행 전날(도쿄 12:00)
    await expect(card).toContainText('D-1');
    await expect(page.getByRole('list', { name: '오늘 일정' })).toHaveCount(0);
    await setFakeNow(page, '2026-11-03T03:00:00Z'); // 첫날 도쿄 12:00 (기기는 뉴욕·서울)
    await expect(page.getByRole('list', { name: '오늘 일정' })).toBeVisible();
    await expect(card).toContainText('여행 1일 차');
    const items = page.getByRole('list', { name: '오늘 일정' }).locator('li');
    await expect(items).toHaveCount(4);
    await expect(items.nth(0)).toContainText('센소지');
    await setFakeNow(page, '2026-11-06T03:00:00Z'); // 끝난 다음 날
    await expect(page.getByRole('list', { name: '오늘 일정' })).toHaveCount(0);
  });

  // 기준: "오늘 계획 항목마다 다녀옴 여부가 같은 칩 규칙으로 보인다".
  // 재현: 여행 중(디버그 시각 11-03 12:00 JST), 센소지에 사진 연결 → 홈 "오늘 일정"의 센소지 줄에 "다녀옴" 표시가 없어요.
  test('AC-ID1-4: "오늘 일정" 카드의 항목마다 다녀옴/계획 칩이 같은 규칙으로 보여요', async ({ page }) => {
    test.fail(true, 'AC-ID1-4 칩 미구현: 홈 "오늘 일정" 항목에는 시각·이름·"지금" 칩뿐이고 다녀옴 여부가 없어요');
    await openWithTrips(page, [tokyoDay()]);
    await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p1', linkSource: 'user' });
    await setFakeNow(page, '2026-11-03T03:00:00Z');
    const items = page.getByRole('list', { name: '오늘 일정' }).locator('li');
    await expect(items.nth(0).getByText('다녀옴', { exact: true })).toBeVisible(FAST);
    await expect(items.nth(1).getByText('계획', { exact: true })).toBeVisible(FAST);
  });

  test('AC-ID1-5: 통계 지도 — 다녀온 나라 분홍 채움, 계획만 있는 나라 연두 45° 해칭, 범례·툴팁·목록으로도 구분돼요', async ({ page }) => {
    await openWith(page, 4, '/stats');
    const svg = page.locator('svg[role="group"]').first();
    await expect(svg).toBeVisible();
    await expect(svg.locator('path[class*="mapVisited"]').first()).toBeAttached(); // 세계지도는 늦게 불러와요
    // 같은 함수(countryStatuses)의 결과가 지도 경로 class로: 다녀옴 3(일본·이탈리아·스페인), 계획 1(프랑스)
    expect(await svg.locator('path[class*="mapVisited"]').count()).toBeGreaterThanOrEqual(3);
    expect(await svg.locator('path[class*="mapPlanned"]').count()).toBeGreaterThanOrEqual(1);
    const fills = await svg.evaluate((element) => {
      const visited = element.querySelector('path[class*="mapVisited"]');
      const planned = element.querySelector('path[class*="mapPlanned"]');
      const root = getComputedStyle(document.documentElement);
      const resolve = (name: string) => {
        const probe = document.createElement('i');
        probe.style.color = root.getPropertyValue(name);
        document.body.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };
      const pattern = element.querySelector('pattern');
      return {
        visited: visited ? getComputedStyle(visited).fill : null,
        pink: resolve('--pink'),
        planned: planned ? getComputedStyle(planned).fill : null,
        patternRotate: pattern?.getAttribute('patternTransform') ?? null,
        patternColors: [...(pattern?.querySelectorAll('rect') ?? [])].map((rect) => rect.getAttribute('fill')),
      };
    });
    expect(fills.visited).toBe(fills.pink);
    expect(fills.planned).toMatch(/url\(["']?#ttn-hatch["']?\)/);
    expect(fills.patternRotate).toContain('rotate(45)');
    expect(fills.patternColors.join(' ')).toMatch(/--lime-soft/);
    expect(fills.patternColors.join(' ')).toMatch(/--lime\)/);
    // 색 외의 구분: 범례, 목록, 툴팁
    const legend = page.locator('div[class*="mapLegend_"]').first();
    await expect(legend).toContainText('다녀옴');
    await expect(legend).toContainText('계획');
    const list = page.locator('ul.sr-only[aria-label="나라별 여행 상태"]');
    await expect(list).toContainText(/스페인 · 다녀옴 · \d{4}년 \d{1,2}월/);
    await expect(list).toContainText(/프랑스 · 계획 · \d{4}년 \d{1,2}월/);
    await svg.locator('path[class*="mapPlanned"]').first().focus(); // 포커스로도 같은 툴팁이 떠요 (키보드 사용자)
    await expect(page.getByRole('tooltip')).toContainText(/프랑스 · 계획 · \d{4}년 \d{1,2}월/);
  });
});

// ═════════════════════════ ID-2. 내 기기가 먼저 ═════════════════════════

test.describe('ID-2 내 기기가 먼저', () => {
  test('AC-ID2-1: Supabase 환경변수 없이 빌드한 앱을 처음 열면 로그인 화면·가입 유도 팝업이 없고 Supabase 코드도 내려받지 않아요', async ({ page }) => {
    const { requests } = watchExternal(page);
    const chunks: string[] = [];
    page.on('request', (request) => chunks.push(request.url()));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: '홈' })).toBeAttached();
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(/로그인|가입|회원/);
    expect(chunks.filter((url) => /supabase/i.test(url)), 'Supabase 청크를 내려받으면 안 돼요').toEqual([]);
    expect(requests).toEqual([]);
    // 로그인 없이 v1 기능 한 가지: 여행 만들기 화면이 로그인 요구 없이 열려요
    await page.getByRole('link', { name: '새 여행 계획' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '여행 만들기' })).toBeVisible();
    // 공유 게시·로그인만 서버가 필요: 로그인 화면은 "서버 없음"을 솔직하게 말해요
    await page.goto('/auth');
    await expect(page.getByText(/지금 기기 저장으로만 동작해요|로그인 없이/).first()).toBeVisible();
  });

  test('AC-ID2-2: 홈·내 여행·캘린더·다이어리·탐색·통계·설정에서 외부 요청이 0건이에요', async ({ page }) => {
    const seen = watchExternal(page);
    await openWith(page, 4);
    await putTrips(page, [tokyoDay()]);
    const paths = [
      '/',
      '/trips',
      '/calendar',
      '/diary?trip=prd-tokyo&date=2026-11-03',
      '/explore',
      '/explore?tab=shared',
      '/stats',
      '/settings?tab=profile',
      '/settings?tab=permissions',
      '/settings?tab=notifications',
      '/settings?tab=security',
      '/settings?tab=help',
    ];
    for (const path of paths) {
      await page.goto(`${path}${path.includes('?') ? '&' : '?'}debug=1`);
      await debugReady(page);
      await page.waitForLoadState('load');
      await page.waitForTimeout(400);
    }
    expect(seen.requests, '외부 호스트로 나간 요청').toEqual([]);
  });

  test('AC-ID2-3: 사진은 고른 파일만 읽고, 클라우드가 꺼져 있으면 사진 바이트를 담은 요청이 0건이며, 파일 수정일·기기 위치로 촬영 정보를 만들지 않아요', async ({ page, context }) => {
    await context.addInitScript(() => {
      const w = window as unknown as { __geo: number };
      w.__geo = 0;
      if (navigator.geolocation) {
        const count = () => {
          w.__geo += 1;
        };
        navigator.geolocation.getCurrentPosition = () => count();
        navigator.geolocation.watchPosition = () => {
          count();
          return 0;
        };
      }
    });
    const seen = watchExternal(page);
    await openWithTrips(page, [tokyoDay({ places: [{ id: 'p1', name: '센소지', lat: 35.7148, lng: 139.7967 }], schedule: [{ id: 's1', placeId: 'p1', date: '2026-11-03', start: '10:00', end: '11:00' }], visits: [] })], '/diary?trip=prd-tokyo&date=2026-11-03');
    const files = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { testPhotos: (o: { lat: number; lng: number; startDate: string }) => Promise<File[]> } }).__ttotteona;
      const list = await api.testPhotos({ lat: 35.7148, lng: 139.7967, startDate: '2026-11-03' } as never);
      return Promise.all(list.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
    });
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
    const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
    if (await consent.isVisible().catch(() => false)) await consent.getByRole('button', { name: '사진 고르기' }).click();
    // 파일 수정일을 일부러 여행 기간 안으로 맞춘 "EXIF 없는" 사진: 수정일로 촬영 시각을 추측하면 안 돼요
    const noExif = { name: 'no-exif-modified-in-trip.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
    await (await chooser).setFiles([...files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })), noExif]);
    const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
    await expect(dialog.getByRole('button', { name: /장 적용$/ })).toBeVisible();
    // 촬영 정보가 없는 사진은 "고를 곳이 있어요"(직접 지정) 묶음이고 자동 선택되지 않아요
    await expect(dialog.getByRole('heading', { name: /고를 곳이 있어요/ })).toBeVisible();
    await expect(dialog).toContainText('파일 수정일');
    await dialog.getByRole('button', { name: /장 적용$/ }).click();
    await expect(dialog).toHaveCount(0, { timeout: 10_000 });
    await page.waitForTimeout(500);
    const noExifPhoto = await page.evaluate(() => {
      const state = (window as unknown as { __ttotteona: { store: { getState: () => { photos: { fileName: string; takenAt?: string; date?: string }[] } } } }).__ttotteona.store.getState();
      return state.photos.find((photo) => photo.fileName === 'no-exif-modified-in-trip.png') ?? null;
    });
    expect(noExifPhoto?.takenAt, '수정일·현재 시각을 촬영 시각으로 쓰면 안 돼요').toBeUndefined();
    expect(await page.evaluate(() => (window as unknown as { __geo: number }).__geo), '기기 위치를 읽으면 안 돼요').toBe(0);
    expect(seen.requests).toEqual([]);
    expect(seen.withBody, '본문을 실어 보내는 요청(POST/PUT/PATCH)은 없어야 해요').toEqual([]);
  });

  test('AC-ID2-4: 영구 저장 요청은 한 번이고, 결과가 설정에 표시돼요 (허용 / 거절 문구)', async ({ browser }) => {
    for (const granted of [true, false]) {
      const context = await browser.newContext({ locale: 'ko-KR' });
      await context.addInitScript((value) => {
        const w = window as unknown as { __persistCalls: number };
        w.__persistCalls = 0;
        const storage = navigator.storage;
        storage.persisted = () => Promise.resolve(false);
        storage.persist = () => {
          w.__persistCalls += 1;
          return Promise.resolve(value);
        };
      }, granted);
      const page = await context.newPage();
      await openWithTrips(page, [tokyoDay()]);
      await putTrips(page, [tokyoDay({ id: 'second', name: '두 번째 저장' })]);
      const calls = () => page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls);
      expect(await calls(), '여행을 두 번 저장해도 요청은 한 번').toBe(1);
      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      const row = page.getByText('오래 보관', { exact: true }).locator('xpath=ancestor::*[self::div or self::li][1]');
      if (granted) await expect(page.getByText(/브라우저가 이 기록을 .*보관하도록 설정됐어요/)).toBeVisible();
      else await expect(page.getByText(/브라우저가 이 기록을 정리할 수 있어요/)).toBeVisible();
      void row;
      await context.close();
    }
  });

  // 기준: "첫 실제 저장 직후" 1회. 구현은 저장과 상관없이 앱이 열릴 때(store.init) 요청해요.
  // 재현: 빈 여행장에서 앱을 열기만 해도(저장 0건) navigator.storage.persist()가 불려요.
  test('AC-ID2-4: 영구 저장 요청은 사용자의 첫 실제 저장 뒤에 해요 (저장 전에는 요청하지 않아요)', async ({ page, context }) => {
    test.fail(true, 'AC-ID2-4: persist()를 앱을 열 때 곧바로 불러요 (store.init → requestPersistence). 첫 저장 직후가 아니에요');
    await context.addInitScript(() => {
      const w = window as unknown as { __persistCalls: number };
      w.__persistCalls = 0;
      const storage = navigator.storage;
      storage.persisted = () => Promise.resolve(false);
      storage.persist = () => {
        w.__persistCalls += 1;
        return Promise.resolve(false);
      };
    });
    await page.goto('/?debug=1');
    await debugReady(page);
    await reset(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls)).toBe(0);
  });

  test('AC-ID2-5: 설정에서 내보낸 JSON을 빈 여행장에 가져오면 여행·장소·일정·방문·감상이 같아져요 (사진 연결·설정은 아래 두 테스트)', async ({ page }, testInfo) => {
    const trip = tokyoDay({ notes: [{ date: '2026-11-03', text: '아침 센소지는 조용했어요' }] });
    await openWithTrips(page, [trip]);
    await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p1', linkSource: 'user' });
    const snapshot = () =>
      page.evaluate(() => {
        const s = (window as unknown as { __ttotteona: { store: { getState: () => { trips: { id: string; name: string; places: unknown[]; schedule: { start: string; end: string }[]; visits: unknown[]; notes: { text: string }[] }[]; photos: { id: string; placeId?: string }[]; preferences: { name: string } } } } }).__ttotteona.store.getState();
        return { trips: s.trips.map((t) => ({ id: t.id, name: t.name, places: t.places.length, schedule: t.schedule.map((i) => `${i.start}-${i.end}`), visits: t.visits.length, notes: t.notes.map((n) => n.text) })).sort((a, b) => a.id.localeCompare(b.id)) };
      });
    const before = await snapshot();

    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: '기록 내려받기' }).first().click();
    const download = await waiting;
    const file = testInfo.outputPath('export.json');
    await download.saveAs(file);
    const json = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(json)).toEqual(expect.arrayContaining(['app', 'schemaVersion', 'trips', 'photos', 'preferences']));

    await reset(page);
    expect((await snapshot()).trips).toEqual([]);
    // 이 환경의 Chromium은 한글이 든 경로의 파일을 업로드하지 못해서(core-flow.spec 참고) 내용을 버퍼로 넘겨요.
    await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: await readFile(file) });
    const apply = page.getByRole('button', { name: '가져오기', exact: true });
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect.poll(async () => (await snapshot()).trips.length).toBe(1);
    const after = await snapshot();
    expect(after.trips).toEqual(before.trips);
  });

  // 기준: 내보낸 JSON에 "설정"이 담기고 가져오면 화면이 같아진다. 재현: 프로필 이름을 바꾸고 내려받기 → 초기화 → 가져오기 → 이름이 기본값("")으로 돌아와 있어요.
  //       (JSON에는 preferences가 들어 있어요. 가져오기 "추가" 모드가 설정을 되돌리지 않아요.)
  test('AC-ID2-5: JSON 왕복 뒤에 설정(프로필 이름)도 돌아와요', async ({ page }, testInfo) => {
    test.fail(true, 'AC-ID2-5: 가져오기(append)가 백업의 설정(preferences)을 복원하지 않아요 — 프로필 이름이 사라져요');
    await openWithTrips(page, [tokyoDay()]);
    await page.evaluate(() => (window as unknown as { __ttotteona: { store: { updatePreferences: (f: (p: Record<string, unknown>) => Record<string, unknown>) => void } } }).__ttotteona.store.updatePreferences((p) => ({ ...p, name: '왕복 시험자' })));
    await apiOf(page).flush();
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: '기록 내려받기' }).first().click();
    const file = testInfo.outputPath('export-prefs.json');
    await (await waiting).saveAs(file);
    expect(((JSON.parse(await readFile(file, 'utf8')) as { preferences: { name: string } }).preferences.name)).toBe('왕복 시험자');
    await reset(page);
    await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: await readFile(file) });
    await page.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(1);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { name: string } } } } }).__ttotteona.store.getState().preferences.name)).toBe('왕복 시험자');
  });

  // 기준: 내보낸 파일에 사진 메타데이터가 있고, 같은 파일을 빈 여행장에 가져오면 화면이 같아진다.
  // 재현: 사진 1장을 계획 장소에 연결 → 기록 내려받기(JSON에는 photos 1건) → 초기화 → 가져오기 → 사진 메타가 0건이 돼서
  //       다이어리의 "사진으로 남겼어요" 줄이 "다녀왔어요" 버튼으로 돌아가 버려요 (사진 파일 없는 메타는 건너뜀).
  test('AC-ID2-5: JSON 왕복 뒤에도 사진 연결(어느 일정에 붙었는지)이 그대로예요', async ({ page }, testInfo) => {
    test.fail(true, 'AC-ID2-5: JSON 백업을 가져올 때 사진 파일이 없는 사진 메타를 버려서 사진-일정 연결이 사라져요 (ZIP 백업이면 유지)');
    await openWithTrips(page, [tokyoDay()]);
    await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03', placeId: 'p1', linkSource: 'user' });
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: '기록 내려받기' }).first().click();
    const file = testInfo.outputPath('export-photos.json');
    await (await waiting).saveAs(file);
    const json = JSON.parse(await readFile(file, 'utf8')) as { photos: unknown[] };
    expect(json.photos).toHaveLength(1);
    await reset(page);
    await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: await readFile(file) });
    await page.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(1);
    await page.waitForTimeout(500);
    const photos = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { photos: { id: string; placeId?: string }[] } } } }).__ttotteona.store.getState().photos);
    expect(photos.map((photo) => `${photo.id}:${photo.placeId ?? ''}`)).toEqual(['ph1:p1']);
  });

  // 기준: 상단 바에 저장 상태("이 기기에 저장됨"/"저장 중"/"저장하지 못했어요")가 항상 보이고, 변화가 300ms 안에 반영.
  // 재현: 아무 화면에서 상단 바(header)를 보면 저장 상태 점/문구가 없어요. 저장 상태는 설정 > 계정·보안에서만 보여요.
  test('AC-ID2-6: 상단 바에 저장 상태가 항상 보이고 상태 변화가 300ms 안에 반영돼요', async ({ page }) => {
    test.fail(true, 'AC-ID2-6 미구현: 상단 바에 저장 상태 표시가 없어요 (설정 > 계정·보안 "저장 상태"에만 있음)');
    await openWithTrips(page, [tokyoDay()]);
    const header = page.locator('header').first();
    await expect(header.getByText(/이 기기에 저장됨/)).toBeAttached(FAST);
  });

  test('AC-ID2-6 (현재 위치): 저장 상태는 설정 > 계정·보안에서 "저장하고 있어요…" → "모두 저장됐어요"로 바뀌고, 실패하면 알려요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/settings?tab=security');
    await expect(page.getByText('모두 저장됐어요')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (p: Record<string, unknown>) => void } }).__ttotteona.setFaults({ delayMs: 1500 }));
    await page.evaluate(() => (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, f: (t: Record<string, unknown>) => Record<string, unknown>) => void } } }).__ttotteona.store.updateTrip('prd-tokyo', (t) => ({ ...t, name: '이름 바뀜' })));
    await expect(page.getByText('저장하고 있어요…')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __ttotteona: { setFaults: (p: Record<string, unknown>) => void } }).__ttotteona.setFaults({ delayMs: 0 }));
    await expect(page.getByText('모두 저장됐어요')).toBeVisible({ timeout: 6000 });
  });
});

// ═════════════════════════ ID-3. 모르는 건 모른다고 말하는 일정 ═════════════════════════

test.describe('ID-3 모르는 건 모른다고 말하는 일정', () => {
  const twoStops = (over: Partial<TripSeed> = {}): TripSeed => ({
    id: 'prd-honest',
    name: '정직한 일정',
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    timezone: 'Asia/Tokyo',
    destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 }],
    places: [
      { id: 'a', name: '센소지', lat: 35.7148, lng: 139.7967 },
      { id: 'b', name: '메이지 신궁', lat: 35.6764, lng: 139.6993, openTime: '09:00', closeTime: '18:00', hoursVerified: false },
      { id: 'c', name: '시부야 스카이', lat: 35.6585, lng: 139.7022, openTime: '10:00', closeTime: '20:00', hoursVerified: true },
    ],
    schedule: [
      { id: 's1', placeId: 'a', date: '2026-12-10', start: '09:00', end: '10:00' },
      { id: 's2', placeId: 'b', date: '2026-12-10', start: '11:00', end: '12:00' },
      { id: 's3', placeId: 'c', date: '2026-12-10', start: '14:00', end: '15:00', travelMinutes: 40, travelSource: 'user' },
    ],
    ...over,
  });
  const row = (page: Page, name: string) => page.locator('li[data-item-id]').filter({ has: page.getByRole('button', { name, exact: true }) });

  test('AC-ID3-1: 추정 이동은 "추정" 칩, 직접 입력한 이동은 "직접 입력" 칩(추정 없음)이에요', async ({ page }) => {
    await openWithTrips(page, [twoStops()], '/plan?trip=prd-honest');
    const estimated = row(page, '메이지 신궁');
    await expect(estimated).toContainText(/이동 \d+분/);
    await expect(estimated.getByText('추정', { exact: true })).toBeVisible();
    const user = row(page, '시부야 스카이');
    await expect(user).toContainText('이동 40분');
    await expect(user.getByText('직접 입력', { exact: true })).toBeVisible();
    await expect(user.getByText('추정', { exact: true })).toHaveCount(0);
  });

  // 기준: 대중교통·도보 15km 초과 등 추정할 수 없으면 시간을 만들지 않고 "이동시간 확인 필요".
  // 재현: 좌표 없는 장소 둘을 같은 날 잇는 일정 → 계획 화면에 "이동 20분 · 추정"이 나와요 (domain 단위 테스트에도 같은 사례).
  test('AC-ID3-1: 좌표가 없어 경로를 추정할 수 없으면 "이동시간 확인 필요"를 보여 줘요', async ({ page }) => {
    test.fail(true, 'AC-ID3-1 미구현: 좌표가 없으면 시간을 만들지 않고 "이동시간 확인 필요"여야 하는데 "이동 20분 · 추정"이 나와요');
    const trip = twoStops({
      places: [
        { id: 'a', name: '좌표 없는 곳 A' },
        { id: 'b', name: '좌표 없는 곳 B' },
      ],
      schedule: [
        { id: 's1', placeId: 'a', date: '2026-12-10', start: '09:00', end: '10:00' },
        { id: 's2', placeId: 'b', date: '2026-12-10', start: '11:00', end: '12:00' },
      ],
    });
    await openWithTrips(page, [trip], '/plan?trip=prd-honest');
    await expect(page.getByText('이동시간 확인 필요').first()).toBeVisible(FAST);
  });

  // 기준: hoursVerified=false이거나 영업시간이 없는 장소는 장소 카드·일정 행·공유 보기에서 "영업시간 확인 안 됨" 칩.
  // 현재: 영업시간이 있는데 확인 안 된 경우만 일정 행에 칩이 달리고, 영업시간이 없는 장소는 일정 행에 칩이 없어요(장소 카드는 "영업시간 모름").
  test('AC-ID3-2: 영업시간이 있으나 확인 안 된 장소의 일정 행에는 "영업시간 확인 안 됨" 칩이, 확인된 장소에는 없어요', async ({ page }) => {
    await openWithTrips(page, [twoStops()], '/plan?trip=prd-honest');
    await expect(row(page, '메이지 신궁').getByText('영업시간 확인 안 됨')).toBeVisible();
    await expect(row(page, '시부야 스카이').getByText('영업시간 확인 안 됨')).toHaveCount(0);
  });

  test('AC-ID3-2: 영업시간이 없는 장소의 일정 행에도 "영업시간 확인 안 됨" 칩이 달려요', async ({ page }) => {
    test.fail(true, 'AC-ID3-2 부분 미구현: 영업시간이 없는 장소(센소지)의 일정 행에는 칩이 없어요 (ScheduleRow는 hasHours일 때만 칩)');
    await openWithTrips(page, [twoStops()], '/plan?trip=prd-honest');
    await expect(row(page, '센소지').getByText('영업시간 확인 안 됨')).toBeVisible(FAST);
  });

  test('AC-ID3-2: 장소 카드(가고 싶은 곳)는 영업시간이 없거나 확인 안 됨이면 그렇게 말해요', async ({ page }) => {
    await openWithTrips(page, [twoStops()], '/plan?trip=prd-honest');
    await page.getByRole('tab', { name: /가고 싶은 곳/ }).click();
    const list = page.getByRole('main');
    await expect(list).toContainText('영업시간 모름'); // 센소지
    await expect(list).toContainText('09:00–18:00 · 확인 안 됨'); // 메이지 신궁
    // PRD 문구는 "영업시간 확인 안 됨" 칩이에요. 장소 카드는 "영업시간 모름" / "…· 확인 안 됨"으로 달라요(문구 차이).
  });

  test('AC-ID3-3: 샘플 여행은 내 여행·계획·다이어리·캘린더·홈에서 "샘플" 표시를 달고, 통계·지도·공유에서 빠져요', async ({ page }) => {
    const sample = twoStops({ id: 'prd-sample', name: '교토 샘플', isSample: true, startDate: '2026-12-20', endDate: '2026-12-22' });
    await openWithTrips(page, [sample]);
    // 홈 (다음 여행)
    await expect(page.locator('section[aria-labelledby="home-next"]')).toContainText('샘플 여행');
    // 내 여행
    await page.goto('/trips?debug=1');
    await expect(page.getByRole('main')).toContainText('샘플 여행');
    // 계획
    await page.goto('/plan?trip=prd-sample&debug=1');
    await expect(page.getByRole('main')).toContainText('샘플 여행');
    // 다이어리
    await page.goto('/diary?trip=prd-sample&debug=1');
    await expect(page.getByRole('main')).toContainText('샘플 여행');
    // 캘린더 (2026-12로 이동)
    await page.goto('/calendar?debug=1&month=2026-12');
    await expect(page.getByRole('main')).toContainText('샘플');
    // 통계: 샘플만 있으면 빈 통계 + 안내
    await page.goto('/stats?debug=1');
    await expect(page.getByRole('main')).toContainText(/샘플 여행은 통계에서 빠져요|첫 여행을 다녀오면/);
    // 공유: 샘플은 공유할 수 없어요 (내 여행 카드에 공유 버튼 없음, 게시 대화상자의 선택 목록에 없음)
    await page.goto('/trips?debug=1');
    await expect(page.getByRole('link', { name: /교토 샘플 공유/ })).toHaveCount(0);
    await page.goto('/explore?tab=shared&debug=1');
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await expect(page.getByRole('dialog')).toContainText('공유할 여행이 아직 없어요');
  });

  test('AC-ID3-3: 공유 일정 목록의 샘플 카드에는 "샘플" 칩이 모두 달려요', async ({ page }) => {
    await openWith(page, 0, '/explore?tab=shared');
    const cards = page.locator('main article, main li').filter({ hasText: '또떠나 샘플' });
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < count; i += 1) await expect(cards.nth(i).getByText('샘플', { exact: true }).first()).toBeVisible();
  });

  // 기준: 샘플은 "다음 여행"에서 제외 — 홈 다음 여행 카드에 샘플이 나오면 안 돼요.
  // 재현: 첫 실행 샘플 교토 여행이 홈 "다음 여행"으로 뜨는지, 또는 샘플 하나만 있을 때 추천 도시 카드가 아니라 샘플이 떠요.
  test('AC-ID3-3: 샘플 여행만 있을 때 홈 "다음 여행" 카드는 샘플이 아니라 추천 카드(이곳으로 계획)가 돼요', async ({ page }) => {
    test.fail(true, 'AC-ID3-3: selectHome()이 isSample을 거르지 않아 샘플이 "다음 여행"이 돼요 (단위 테스트 identity.test.ts의 같은 항목 참고)');
    await openWithTrips(page, [twoStops({ id: 'prd-sample', name: '교토 샘플', isSample: true, startDate: '2026-12-20', endDate: '2026-12-22' })]);
    await expect(page.locator('section[aria-labelledby="home-next"]')).toContainText('이곳으로 계획', FAST);
  });

  test('AC-ID3-5: 사진 가져오기 검토 단계에서 "적용"을 누르기 전에는 사진도 일정도 바뀌지 않아요', async ({ page }) => {
    const trip = tokyoDay({ startDate: '2026-11-03', endDate: '2026-11-05' });
    await openWithTrips(page, [trip], '/diary?trip=prd-tokyo&date=2026-11-03');
    const before = JSON.stringify(await apiOf(page).trip('prd-tokyo'));
    const files = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { testPhotos: (o: { lat: number; lng: number; startDate: string }) => Promise<File[]> } }).__ttotteona;
      const list = await api.testPhotos({ lat: 35.7148, lng: 139.7967, startDate: '2026-11-03' } as never);
      return Promise.all(list.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
    });
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
    const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
    if (await consent.isVisible().catch(() => false)) await consent.getByRole('button', { name: '사진 고르기' }).click();
    await (await chooser).setFiles(files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })));
    const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
    await expect(dialog.getByRole('button', { name: /장 적용$/ })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { photos: unknown[] } } } }).__ttotteona.store.getState().photos.length)).toBe(0);
    expect(JSON.stringify(await apiOf(page).trip('prd-tokyo'))).toBe(before);
    await dialog.getByRole('button', { name: '가져오지 않기' }).click();
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { photos: unknown[] } } } }).__ttotteona.store.getState().photos.length)).toBe(0);
  });

  // 기준: 자동은 UTC 확정 + GPS + 단일 후보일 때만. 구현은 오프셋 없는 사진(test-3)도 GPS만으로 "연결됨" 묶음에 넣어요.
  // 재현: 디버그 테스트 사진 5장을 센소지 좌표로 가져오기 → "UTC offset 없음" 사진이 "연결됨"에 들어가요.
  test('AC-ID3-5: 촬영 시간대(오프셋)가 없는 사진은 GPS가 맞아도 자동 연결되지 않고 확인 묶음에 들어가요', async ({ page }) => {
    test.fail(true, 'AC-ID3-5: 오프셋 없는 사진이 GPS만으로 자동 연결돼요 (matchPhoto: matched by gps, assumedLocal)');
    const trip = tokyoDay({ startDate: '2026-11-03', endDate: '2026-11-05', schedule: [{ id: 's1', placeId: 'p1', date: '2026-11-04', start: '11:00', end: '12:00' }] });
    await openWithTrips(page, [trip], '/diary?trip=prd-tokyo&date=2026-11-04');
    const files = await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { testPhotos: (o: { lat: number; lng: number; startDate: string }) => Promise<File[]> } }).__ttotteona;
      const list = await api.testPhotos({ lat: 35.7148, lng: 139.7967, startDate: '2026-11-03' } as never);
      return Promise.all(list.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
    });
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
    const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
    if (await consent.isVisible().catch(() => false)) await consent.getByRole('button', { name: '사진 고르기' }).click();
    await (await chooser).setFiles(files.filter((file) => file.name.includes('no-offset')).map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) })));
    const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
    await expect(dialog.getByRole('button', { name: /장 적용$/ })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: /연결됨/ })).toHaveCount(0, FAST);
  });

  // 기준: 추천 결과 배너 "n개 일정을 배치했어요 · 추정 이동 m곳 · 영업시간 확인 안 됨 k곳 · 배치 못 한 곳 j곳" + 같은 배너의 "되돌리기".
  // 현재: 추천은 미리보기 대화상자(RecommendDialog)에서 "적용"하고, 배너 문구·되돌리기 위치가 달라요.
  test('AC-ID3-6: 추천 결과 배너가 "n개 일정을 배치했어요 · 추정 이동 m곳 · 영업시간 확인 안 됨 k곳 · 배치 못 한 곳 j곳"와 "되돌리기"를 보여 줘요', async ({ page }) => {
    test.fail(true, 'AC-ID3-6 미구현: 추천 결과가 배너가 아니라 미리보기 대화상자이고 위 요약 문장이 없어요');
    const trip = twoStops({ schedule: [] });
    await openWithTrips(page, [trip], '/plan?trip=prd-honest');
    await page.getByRole('button', { name: /추천 일정 적용|다시 추천/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /적용/ }).last().click();
    const banner = page.getByRole('status').or(page.getByRole('region', { name: /추천/ }));
    await expect(banner).toContainText(/\d+개 일정을 배치했어요 · 추정 이동 \d+곳 · 영업시간 확인 안 됨 \d+곳 · 배치 못 한 곳 \d+곳/, FAST);
    await expect(banner.getByRole('button', { name: '되돌리기' })).toBeVisible(FAST);
  });

  test('AC-ID3-4 (UI): 직접 정한 시각 칩이 있고, 고정 일정은 "재추천" 뒤에도 같은 자리예요', async ({ page }) => {
    const trip = twoStops({
      schedule: [
        { id: 's1', placeId: 'a', date: '2026-12-10', start: '16:30', end: '17:30', fixed: true },
        { id: 's2', placeId: 'b', date: '2026-12-11', start: '13:15', end: '14:15', timeSource: 'user' },
        { id: 's3', placeId: 'c', date: '2026-12-10', start: '09:00', end: '10:00' },
      ],
    });
    await openWithTrips(page, [trip], '/plan?trip=prd-honest');
    await expect(row(page, '메이지 신궁').getByText('직접 정한 시각')).toBeVisible();
    await expect(row(page, '센소지').getByText('고정', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '고정하지 않은 일정 다시 추천' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const apply = dialog.getByRole('button', { name: /적용/ }).last();
    if (await apply.isEnabled().catch(() => false)) await apply.click();
    else await dialog.getByRole('button', { name: /닫기|취소/ }).first().click();
    await page.waitForTimeout(500);
    const after = (await apiOf(page).trip('prd-honest')) as { schedule: { id: string; date: string; start: string; end: string }[] };
    const get = (id: string) => after.schedule.find((item) => item.id === id);
    expect(get('s1')).toMatchObject({ date: '2026-12-10', start: '16:30', end: '17:30' });
    expect(get('s2')).toMatchObject({ date: '2026-12-11', start: '13:15', end: '14:15' });
  });
});
