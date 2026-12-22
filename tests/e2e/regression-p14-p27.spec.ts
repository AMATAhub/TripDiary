/**
 * 회귀 테스트 P14~P27 (AUDIT.md 문제 표). 각 테스트는 문제의 재현 절차를 새 앱에서 그대로 따라가
 * "그 문제가 일어나지 않는다"를 단정해요. 이름은 `P<번호>: …`.
 * 아직 남아 있는 문제는 단정을 약하게 하지 않고 test.fail(...)로 표시했어요.
 */
import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, flushStore, openWith, pickDecemberRange, reset, seed, test } from './fixtures';
import { openButton, openScheduleItem } from './plan-helpers';
import { setFakeNow } from './prd-helpers';

// ───────────────────────── 공통 도우미 ─────────────────────────

interface TripLite {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  timezone: string;
  isSample: boolean;
  schedule: { id: string; date: string; placeId: string }[];
  places: { id: string; name: string; image?: string }[];
  notes: { date: string; text: string }[];
  origin?: { token: string; title: string; author: string };
  destinations: { city: string; country: string; countryCode?: string; lat?: number; lng?: number }[];
}

interface Api {
  store: {
    getState: () => { status: string; trips: TripLite[]; photos: { id: string; tripId: string }[]; failedWrites: number; save: string; shared: { token: string }[]; preferences: { blockedAuthors: { id: string; name: string }[] } };
    getTrip: (id: string) => TripLite | undefined;
    putTrip: (trip: unknown) => unknown;
    updateTrip: (id: string, fn: (t: TripLite) => TripLite) => unknown;
    updatePreferences: (fn: (p: Record<string, unknown>) => Record<string, unknown>) => unknown;
    putShared: (shared: unknown) => unknown;
    addPhoto: (meta: unknown, blobs: { full: Blob; thumb: Blob }) => Promise<void>;
    getPhotoBlob: (id: string, variant: 'full' | 'thumb') => Promise<Blob | undefined>;
    flush: () => Promise<void>;
    clearAll: () => Promise<void>;
    reloadAll: () => Promise<void>;
  };
  setFaults: (patch: Record<string, unknown>) => void;
  setFakeNow: (target: Date | null) => void;
  demoTrips: (count: 1 | 4 | 50) => TripLite[];
  testPhotos: () => Promise<File[]>;
}

const tripsOf = (page: Page) => page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips);
const tripById = (page: Page, id: string) => page.evaluate((tripId) => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getTrip(tripId), id);

/** 새로 만든 여행의 id 하나를 URL(?trip=)에서 읽어요 */
const tripIdFromUrl = (page: Page) => new URL(page.url()).searchParams.get('trip') ?? '';

/** 여행 만들기 화면에서 이름·도시·날짜를 넣고 만들어요. 계획 화면(/plan?trip=…)으로 넘어가요. */
async function createTripViaForm(page: Page, name: string, destination: string): Promise<string> {
  await page.goto('/trips/new?debug=1');
  await debugReady(page);
  await page.getByLabel('여행 이름').fill(name);
  await page.getByLabel('나라·도시').fill(destination);
  await page.keyboard.press('Enter');
  await pickDecemberRange(page);
  await page.getByRole('button', { name: '여행 만들기' }).click();
  await page.waitForURL(/\/plan\?trip=/);
  // 계획은 날짜별 일정이 기본이라, 장소를 다루는 테스트를 위해 "일정 만들기" 탭을 열어 둬요
  await page.getByRole('tab', { name: /^일정 만들기/ }).click();
  return tripIdFromUrl(page);
}

/** 기록 파일을 내려받아 JSON으로 읽어요 (설정 > 보안 탭의 "기록 내려받기") */
async function downloadBackup(page: Page): Promise<{ json: Record<string, unknown>; path: string; name: string }> {
  await page.goto('/settings?tab=security&debug=1');
  await debugReady(page);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: '기록 내려받기' }).click();
  const download = await waiting;
  const path = await download.path();
  const json = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  return { json, path, name: download.suggestedFilename() };
}

/** 설정 > 보안 탭에서 기록 파일을 가져와요 */
async function importBackupFile(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<Locator> {
  await page.goto('/settings?tab=security&debug=1');
  await debugReady(page);
  await page.getByLabel('기록 파일 선택').setInputFiles(file);
  const apply = page.getByRole('button', { name: '가져오기', exact: true });
  await expect(apply).toBeEnabled();
  return apply;
}

/** 감상이 이 탭의 저장소 상태(자동 저장 600ms 뒤)에 들어갈 때까지 기다려요 */
const waitNoteSaved = (page: Page, tripId: string, date: string, text: string) =>
  expect
    .poll(async () => (await tripById(page, tripId))?.notes.find((n) => n.date === date)?.text, { message: `${date} 감상이 저장돼야 해요` })
    .toBe(text);

const noteBox = (page: Page) => page.getByRole('textbox', { name: /의 감상$/ });

// ───────────────────────── P14 다른 탭 ─────────────────────────

test.describe('P14 다른 탭 변경', () => {
  test('P14: 두 탭에서 번갈아 감상을 써도 어느 쪽 입력도 사라지지 않아요 (같은 날·다른 날)', async ({ page, context }) => {
    await openWith(page, 1);
    const parisStart = (await tripById(page, 'demo-paris'))!.startDate;
    const day2 = await page.evaluate((start) => {
      const d = new Date(`${start}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    }, parisStart);
    const urlFor = (date: string) => `/diary?trip=demo-paris&date=${date}&debug=1`;

    // 같은 프로필의 탭 A·B가 같은 다이어리를 열어 둬요
    // 다이어리는 여행이 시작된 뒤에 쓰므로 시각을 여행 첫날로 맞춰요
    await page.goto(urlFor(parisStart));
    await debugReady(page);
    await setFakeNow(page, `${parisStart}T12:00:00Z`);
    const tabB = await context.newPage();
    await tabB.goto(urlFor(parisStart));
    await debugReady(tabB);
    // B의 가짜 시계를 A의 지금 가짜 시각에 맞춰요. 따로 12:00으로 맞추면 B 시계가 (A를 맞춘 뒤 B가 열리기까지만큼) 늦어서,
    // 나중에 쓴 B의 글이 더 이른 시각으로 저장돼 "늦게 쓴 쪽이 이기는" 병합에서 A에게 져요 (같은 기기의 실제 시계에서는 생기지 않아요).
    const aNow = await page.evaluate(() => Date.now() + Number(sessionStorage.getItem('ttotteona:debug:now-offset') ?? 0));
    await setFakeNow(tabB, new Date(aNow).toISOString());

    // A에서 감상 입력 → 저장
    await noteBox(page).fill('A 탭에서 쓴 첫째 날 감상');
    await waitNoteSaved(page, 'demo-paris', parisStart, 'A 탭에서 쓴 첫째 날 감상');
    await flushStore(page);

    // B에는 A의 글이 들어와요 (쓰는 중이 아니므로)
    await expect(noteBox(tabB)).toHaveValue('A 탭에서 쓴 첫째 날 감상');

    // B에서 이어 쓰기 + 다른 날 쓰기
    await noteBox(tabB).fill('A 탭에서 쓴 첫째 날 감상 / B 탭에서 이어 쓴 말');
    await waitNoteSaved(tabB, 'demo-paris', parisStart, 'A 탭에서 쓴 첫째 날 감상 / B 탭에서 이어 쓴 말');
    await flushStore(tabB);
    const day1Name = await noteBox(tabB).evaluate((el) => (el as HTMLTextAreaElement).labels?.[0]?.textContent ?? '');
    await tabB.getByRole('button', { name: '다음 날', exact: true }).click();
    // 날짜가 실제로 넘어간 뒤(둘째 날 입력칸이 새로 그려진 뒤)에 써요 — 넘어가기 전에 쓰면 첫째 날에 들어가요
    await expect(noteBox(tabB)).not.toHaveAccessibleName(day1Name);
    await noteBox(tabB).fill('B 탭에서 쓴 둘째 날 감상');
    await waitNoteSaved(tabB, 'demo-paris', day2, 'B 탭에서 쓴 둘째 날 감상');
    await flushStore(tabB);

    // B 새로고침 → B가 쓴 내용이 남아 있어야 해요
    await tabB.reload();
    await debugReady(tabB);
    const saved = (await tripById(tabB, 'demo-paris'))!.notes;
    expect(saved.find((n) => n.date === parisStart)?.text, '같은 날: B의 이어 쓴 글').toBe('A 탭에서 쓴 첫째 날 감상 / B 탭에서 이어 쓴 말');
    expect(saved.find((n) => n.date === day2)?.text, '다른 날: B의 글').toBe('B 탭에서 쓴 둘째 날 감상');
    await expect(page.locator('body')).not.toContainText('저장을 멈췄');

    // A 탭 새로고침 뒤에도 같은 내용 (두 탭의 기록이 하나로 모여요)
    await page.reload();
    await debugReady(page);
    const inA = (await tripById(page, 'demo-paris'))!.notes;
    expect(inA.map((n) => n.text).sort()).toEqual(saved.map((n) => n.text).sort());
  });

  test('P14: 두 탭이 동시에 다른 날 감상을 쓰면(서로 모른 채) 합쳐져요', async ({ page, context }) => {
    await openWith(page, 1);
    const start = (await tripById(page, 'demo-paris'))!.startDate;
    const day2 = await page.evaluate((s) => {
      const d = new Date(`${s}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    }, start);
    await page.goto(`/diary?trip=demo-paris&date=${start}&debug=1`);
    await debugReady(page);
    await setFakeNow(page, `${start}T12:00:00Z`);
    const tabB = await context.newPage();
    await tabB.goto(`/diary?trip=demo-paris&date=${day2}&debug=1`);
    await debugReady(tabB);
    await setFakeNow(tabB, `${start}T12:00:00Z`);

    // 저장 지연으로 두 쓰기가 겹치게 해요
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ delayMs: 400 }));
    await tabB.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ delayMs: 400 }));
    await noteBox(page).fill('A: 첫째 날');
    await noteBox(tabB).fill('B: 둘째 날');
    await waitNoteSaved(page, 'demo-paris', start, 'A: 첫째 날');
    await waitNoteSaved(tabB, 'demo-paris', day2, 'B: 둘째 날');
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ delayMs: 0 }));
    await tabB.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ delayMs: 0 }));
    await flushStore(page);
    await flushStore(tabB);

    await tabB.reload();
    await debugReady(tabB);
    const notes = (await tripById(tabB, 'demo-paris'))!.notes;
    expect(notes.find((n) => n.date === start)?.text).toBe('A: 첫째 날');
    expect(notes.find((n) => n.date === day2)?.text).toBe('B: 둘째 날');
  });
});

// ───────────────────────── P15 저장 한도 ─────────────────────────

test.describe('P15 저장 용량', () => {
  test('P15: 여행 만들기 + 샘플 장소 6곳 담기를 5번 반복해도 저장이 실패하지 않고 사진이 기록에 복사되지 않아요', async ({ page }) => {
    test.setTimeout(90_000);
    await openWith(page, 0);
    const SAMPLE_PLACES = ['기요미즈데라', '산넨자카', '기온 거리', '니시키 시장', '후시미 이나리 신사', '아라시야마 대나무숲'];
    for (let round = 1; round <= 5; round += 1) {
      await createTripViaForm(page, `교토 ${round}번째`, '교토');
      // 샘플 정보는 기본으로 접혀 있어요
      await page.getByRole('button', { name: /^샘플 정보/ }).click();
      for (const name of SAMPLE_PLACES) {
        await page.getByRole('button', { name: `${name} 내 장소에 담기` }).click();
      }
      await expect(page.getByRole('tab', { name: new RegExp(`일정 만들기 ${SAMPLE_PLACES.length}`) })).toBeVisible();
      // 다음 바퀴는 page.goto(새로고침)로 시작해요. 화면은 낙관적으로 먼저 바뀌니, 저장이 끝나기 전에
      // 새로고침하면 마지막 IndexedDB 쓰기가 끊길 수 있어요(이 테스트가 보려는 용량 문제가 아니에요).
      await flushStore(page);
    }
    await flushStore(page);

    const trips = await tripsOf(page);
    const mine = trips.filter((t) => !t.isSample);
    expect(mine).toHaveLength(5);
    for (const trip of mine) {
      expect(trip.places).toHaveLength(6);
      const json = JSON.stringify(trip);
      expect(json, '장소 사진은 data URL이 아니라 asset: 참조로만 남아요').not.toContain('data:');
      expect(json.length, `여행 하나의 기록 크기(${trip.name})`).toBeLessThan(40_000);
      for (const place of trip.places) expect(place.image ?? '').toMatch(/^(asset:|art:|photo:|$)/);
    }
    const state = await page.evaluate(() => {
      const s = (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState();
      return { failedWrites: s.failedWrites, save: s.save };
    });
    expect(state.failedWrites).toBe(0);
    expect(state.save).not.toBe('error');
    await expect(page.getByText(/저장하지 못했어요|저장 공간이 부족/)).toHaveCount(0);

    // 새로고침해도 다섯 번째 여행의 장소까지 그대로
    await page.reload();
    await debugReady(page);
    const after = (await tripsOf(page)).filter((t) => !t.isSample);
    expect(after.map((t) => t.places.length)).toEqual([6, 6, 6, 6, 6]);
  });

  test('P15: 저장 공간이 부족해지면 이유를 알리고 이전 기록을 지키며, 설정에서 백업을 권해요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 4);
    await page.goto('/plan?trip=demo-paris&debug=1');
    await debugReady(page);
    const before = (await tripById(page, 'demo-paris'))!.places.length;
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ quotaExceeded: true }));
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    await page.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({ json: [] }));
    await page.getByRole('searchbox', { name: '장소 검색' }).fill('용량 부족 때 담는 곳');
    await page.getByRole('button', { name: '‘용량 부족 때 담는 곳’ 지도에서 찾기' }).click();
    const form = page.getByRole('form', { name: '지도 검색' });
    await form.locator('button[type="submit"]').click();

    await expect(page.getByText(/기기 저장 공간이 부족해서 저장하지 못했어요.*이전 기록은 그대로예요/)).toBeVisible();
    // 화면도 저장소도 이전 상태 그대로
    await expect.poll(async () => (await tripById(page, 'demo-paris'))!.places.length).toBe(before);

    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ quotaExceeded: false }));
    // 앱 안에서 설정 > 보안으로 옮기면 "저장하지 못한 변경"과 백업 권유가 보여요
    await page.evaluate(() => {
      window.history.pushState({}, '', '/settings?tab=security&debug=1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByText(/저장하지 못한 변경이 1건 있어요\. 기록 내려받기로 먼저 보관해 두세요/)).toBeVisible();
    await page.reload();
    await debugReady(page);
    expect((await tripsOf(page)).length).toBe(5);
    expect((await tripById(page, 'demo-paris'))!.places.length).toBe(before);
  });
});

// ───────────────────────── P16 샘플과 실제 데이터 ─────────────────────────

const accountLine = (page: Page) => page.locator('section[aria-labelledby="home-account"]').innerText();

test.describe('P16 샘플·실제 기록 분리', () => {
  // 홈 프로필 띠(여행 수 줄)는 넓은 화면에만 있어요(home.accountDesktopOnly)
  test.use({ viewport: { width: 1280, height: 800 } });
  test('P16: 샘플 모드 → 백업 → 빈 여행장 → 가져오기 왕복에서 샘플이 섞이거나 내 기록으로 둔갑하지 않아요', async ({ page }) => {
    // 처음 실행한 상태 (체험용 샘플 여행이 들어 있어요) + 내 여행
    await page.goto('/?debug=1');
    await debugReady(page);
    expect((await tripsOf(page)).some((t) => t.isSample), '처음 실행에는 샘플이 있어요').toBe(true);
    await seed(page, 4);
    await expect(page.locator('section[aria-labelledby="home-account"]')).toBeVisible();
    const lineBefore = await accountLine(page);

    // ③ 백업에는 샘플 여행이 들어가지 않아요
    const { json } = await downloadBackup(page);
    const exported = json.trips as { id: string; isSample?: boolean }[];
    expect(exported.length).toBe(5);
    expect(exported.some((t) => t.isSample || t.id.startsWith('sample-'))).toBe(false);

    // 빈 여행장 → 가져오기
    const path = (await downloadBackup(page)).path;
    await reset(page);
    // ② 빈 여행장 뒤에는 샘플 안내/라벨이 없어요
    await page.goto('/?debug=1');
    await debugReady(page);
    expect((await tripsOf(page)).length).toBe(0);
    await expect(page.getByText('샘플 여행', { exact: true })).toHaveCount(0);

    const apply = await importBackupFile(page, path);
    await apply.click();
    await expect(page.getByText(/5개 여행을 새로 추가했어요/)).toBeVisible();
    await flushStore(page);

    // ④ 가져온 여행은 내 기록으로 정확히 세어져요 (샘플 표시도, 부풀려진 숫자도 없어요)
    const after = await tripsOf(page);
    expect(after.length).toBe(5);
    expect(after.some((t) => t.isSample)).toBe(false);
    await page.goto('/?debug=1');
    await debugReady(page);
    expect(await accountLine(page)).toBe(lineBefore);
    await page.goto('/settings?tab=general&debug=1');
    await expect(page.getByText('체험용 샘플 여행이 없어요. 내가 만든 여행만 남아 있어요.')).toBeVisible();
  });

  test('P16: 샘플 표시(isSample)가 붙은 여행은 백업 파일로 들어와도 샘플로 남고 통계에 들어가지 않아요', async ({ page }) => {
    await page.goto('/?debug=1');
    await debugReady(page);
    const sampleTrip = (await tripsOf(page)).find((t) => t.isSample)!;
    const accountBefore = await accountLine(page);
    await reset(page);
    const backup = {
      app: 'ttotteona',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      // 이미 다녀온 샘플로 바꿔 둬요: 샘플로 취급되지 않으면 "4일 여행"으로 세어질 거예요.
      trips: [{ ...sampleTrip, startDate: '2026-01-10', endDate: '2026-01-13', schedule: [], visits: [], notes: [] }],
    };
    const apply = await importBackupFile(page, { name: 'with-sample.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await apply.click();
    await expect(page.getByText(/새로 추가했어요/)).toBeVisible();
    await flushStore(page);
    const trips = await tripsOf(page);
    expect(trips.length).toBe(1);
    expect(trips[0]!.isSample, '샘플 표시가 사라지지 않아요').toBe(true);
    await page.goto('/?debug=1');
    await debugReady(page);
    expect(await accountLine(page), '샘플은 내 여행 일수에 세지 않아요').toBe(accountBefore);
    // 다녀온 샘플은 다이어리 책장에 "샘플 여행" 표시와 함께 있어요 (내 여행은 예정·여행 중만)
    await page.goto('/diary?debug=1');
    await expect(page.getByText('샘플', { exact: false }).first()).toBeVisible();
  });
});

// ───────────────────────── P17~P22 여행 만들기·계획·다이어리 ─────────────────────────

const SAMPLE_KYOTO_PLACES = ['기요미즈데라', '산넨자카', '기온 거리', '니시키 시장'];

/** 데모 여행을 바탕으로 장소·일정이 없는 일반 여행을 넣어요 */
async function putPlainTrip(page: Page, over: Record<string, unknown>): Promise<void> {
  await page.evaluate((patch) => {
    const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
    const base = api.demoTrips(1)[0]!;
    api.store.putTrip({ ...base, schedule: [], places: [], visits: [], notes: [], isSample: false, ...patch });
  }, over);
  await flushStore(page);
}

test.describe('P17 다른 도시의 샘플 장소', () => {
  // 도쿄·파리 등은 이제 도시 샘플이 있어서, 샘플이 없는 베를린으로 확인해요.
  test('P17: 샘플이 없는 도시(베를린) 여행의 장소 찾기는 "준비 중"을 먼저 알리고, 다른 도시 샘플 장소를 기본으로 보여 주지 않아요', async ({ page }) => {
    await openWith(page, 0);
    await createTripViaForm(page, '베를린 테스트', '독일 베를린');
    await expect(page.getByText(/베를린 장소 정보는 아직 준비 중이에요/)).toBeVisible();
    await expect(page.getByRole('list', { name: '검색 결과' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /기요미즈데라 내 장소에 담기/ })).toHaveCount(0);
    // 별도 "맵 검색" 버튼 없이, 검색창에 이름을 적으면 지도에서 찾을 수 있어요
    await expect(page.getByRole('button', { name: '맵 검색' })).toHaveCount(0);
    await page.getByRole('searchbox', { name: '장소 검색' }).fill('Brandenburger Tor');
    await expect(page.getByRole('button', { name: '‘Brandenburger Tor’ 지도에서 찾기' })).toBeVisible();
  });

  test('P17: 다른 도시의 샘플 장소를 담으면 도시가 다르다는 경고가 나와요', async ({ page }) => {
    await openWith(page, 0);
    await createTripViaForm(page, '베를린 테스트', '독일 베를린');
    // 다른 도시 샘플이 많아서 교토로 걸러서 봐요
    // 한 곳을 담으면 검색창이 비워져요 → 담을 때마다 다시 찾아요
    for (const name of SAMPLE_KYOTO_PLACES) {
      await page.getByLabel('장소 검색').fill('교토');
      const others = page.getByRole('button', { name: /다른 도시 샘플 장소 보기/ });
      const add = page.getByRole('button', { name: `${name} 내 장소에 담기` });
      await expect(others.or(add).first()).toBeVisible();
      if (await others.isVisible()) await others.click();
      await add.click();
      await expect(page.getByLabel('장소 검색')).toHaveValue('');
    }
    await page.getByRole('button', { name: '추천 일정 적용' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('기요미즈데라 · ', { exact: false })).toBeVisible();
    const warning = /다른 도시|도시가 (달라|맞지)|여행지(와|가) (달라|맞지)|여행지 밖|베를린이 아닌/;
    await expect(page.getByText(warning).first(), '담은 장소·추천 미리보기 어디에든 도시 불일치 경고가 있어야 해요').toBeVisible();
  });
});

test.describe('P18 시간대 추론', () => {
  for (const [typed, zone, label] of [
    ['일본 도쿄', 'Asia/Tokyo', '도쿄'],
    ['프랑스 파리', 'Europe/Paris', '파리'],
    ['미국 뉴욕', 'America/New_York', '뉴욕'],
  ] as const) {
    test(`P18: "${typed}"을 입력하면 세부 설정을 열지 않아도 ${zone} 시간대로 저장돼요`, async ({ page }) => {
      await openWith(page, 0);
      await page.goto('/trips/new?debug=1');
      await debugReady(page);
      await page.getByLabel('여행 이름').fill(`${label} 시간대`);
      await page.getByLabel('나라·도시').fill(typed);
      await page.keyboard.press('Enter');
      // 세부 설정을 열어 보면 이미 추론된 값이에요
      await page.getByText('스타일·세부 설정').click();
      await expect(page.getByLabel('여행지 시간대')).toHaveValue(zone);
      await pickDecemberRange(page);
      await page.getByRole('button', { name: '여행 만들기' }).click();
      await page.waitForURL(/\/plan\?trip=/);
      const trip = (await tripsOf(page)).find((t) => !t.isSample)!;
      expect(trip.timezone).toBe(zone);
      await expect(page.getByText(new RegExp(`^현지 시간 오[전후] \\d{1,2}:\\d{2} · ${zone.replace('/', '\\/')} · `))).toBeVisible();
    });
  }
});

test.describe('P19 일정에 적용 연타', () => {
  test('P19: "일정에 적용"을 더블클릭해도 적용은 한 번이고 새 초안 창이 다시 뜨지 않아요', async ({ page }) => {
    await openWith(page, 1);
    await page.evaluate(() => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.updateTrip('demo-paris', (t) => ({ ...t, schedule: [] }));
    });
    await flushStore(page);
    const placeCount = (await tripById(page, 'demo-paris'))!.places.length;
    await page.goto('/plan?trip=demo-paris&debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: '추천 일정 적용' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '일정에 적용' }).dblclick();
    await expect(page.getByRole('region', { name: '추천 결과' }), '적용이 끝나면 결과 배너가 떠요').toBeVisible();
    await expect(page.getByRole('dialog'), '적용 뒤 같은 자리에서 새 초안 창이 다시 열리면 안 돼요').toHaveCount(0);
    await flushStore(page);
    const schedule = (await tripById(page, 'demo-paris'))!.schedule;
    expect(schedule.length).toBeGreaterThan(0);
    expect(schedule.length).toBeLessThanOrEqual(placeCount);
    expect(new Set(schedule.map((s) => s.placeId)).size, '같은 장소가 두 번 들어가지 않아요').toBe(schedule.length);
  });
});

test.describe('P20 목적지 데이터', () => {
  test('P20: 국가·도시가 자유 글이 아니라 국가 코드·좌표가 있는 목적지로 저장돼요', async ({ page }) => {
    await openWith(page, 0);
    await createTripViaForm(page, '도쿄 데이터', '일본 도쿄');
    await flushStore(page);
    const trip = (await tripsOf(page)).find((t) => !t.isSample)!;
    const dest = trip.destinations[0]!;
    expect(dest.city).toBe('도쿄');
    expect(dest.country).toBe('일본');
    expect(dest.countryCode).toBe('392');
    expect(typeof dest.lat).toBe('number');
    expect(typeof dest.lng).toBe('number');
    expect(JSON.stringify(trip.destinations)).not.toContain('일본 도쿄');
  });
});

test.describe('P21 여행 중 다이어리', () => {
  test('P21: 여행 중(도쿄 시각 11월 25일)에 다이어리를 열면 DAY 1이 아니라 오늘 날짜가 열려요', async ({ page }) => {
    await openWith(page, 0);
    await putPlainTrip(page, {
      id: 'p21-tokyo',
      name: '도쿄 여행 중',
      startDate: '2026-11-22',
      endDate: '2026-11-25',
      timezone: 'Asia/Tokyo',
      destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.6762, lng: 139.6503 }],
    });
    // 11-25 01:00 JST = 11-24 11:00 (뉴욕) — 기기 시간대가 아니라 여행지 시간대로 오늘을 정해야 해요
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFakeNow(new Date('2026-11-24T16:00:00Z')));
    // /diary는 내 다이어리(책장)로 열리고, 여행 중 칸의 "오늘 기록하기"가 여행지 기준 오늘로 열어요
    await page.goto('/diary?debug=1');
    await debugReady(page);
    await page.getByRole('link', { name: '오늘 기록하기' }).click();
    await expect(page.getByText('4일 차', { exact: true })).toBeVisible();
    await expect(page.getByText(/^11월 25일/).first()).toBeVisible();
    await expect(page.getByText('1일 차', { exact: true })).toHaveCount(0);
  });
});

test.describe('P22 여행 기간 줄이기', () => {
  test('P22: 기간 밖에 기록이 남는 기간으로 줄여도 저장되고, 기록은 지워지지 않으며 계획 화면에서 다시 볼 수 있어요', async ({ page }) => {
    await openWith(page, 1);
    const before = (await tripById(page, 'demo-paris'))!;
    expect(before.schedule.length).toBeGreaterThan(1);
    await page.goto('/trips/demo-paris/edit?debug=1');
    await debugReady(page);
    const cell = page.locator(`[data-date="${before.startDate}"]`);
    await cell.click();
    await cell.click(); // 같은 날을 두 번 → 당일 여행
    await expect(page.getByText(/새 기간 밖에 있어요\. 지우지는 않고 그대로 둬요/)).toBeVisible();
    // 여행 수정은 "다음" → 저장하고 2단계(여행 계획)로 가요
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.waitForURL(/\/plan\?trip=demo-paris&flow=edit/);
    await flushStore(page);
    const after = (await tripById(page, 'demo-paris'))!;
    expect(after.startDate).toBe(before.startDate);
    expect(after.endDate).toBe(before.startDate);
    expect(after.schedule.length, '기간 밖 일정도 그대로').toBe(before.schedule.length);
    expect(after.places.length).toBe(before.places.length);

    // 계획 화면에는 기간 밖 일정이 따로 묶여 보이고 날짜를 옮길 수 있어요
    await page.goto('/plan?trip=demo-paris&debug=1');
    await debugReady(page);
    await expect(page.getByRole('button', { name: /자세히 보기·고치기$/ })).toHaveCount(before.schedule.length);
  });
});

// ───────────────────────── P23~P26 공유·플랫폼·되돌리기 ─────────────────────────

/** 공유 일정 샘플을 내 여행으로 복사하고 새 여행 id를 돌려줘요 */
async function copySharedSample(page: Page, token: string): Promise<string> {
  await page.goto(`/shared/${token}?debug=1`);
  await debugReady(page);
  await page.getByRole('button', { name: '내 여행으로 복사' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '복사하기' }).click();
  await page.waitForURL(/\/plan\?trip=/);
  return tripIdFromUrl(page);
}

test.describe('P23 공유 일정 출처', () => {
  test('P23: 공유 일정을 복사한 여행에 작성자·원본 제목이 보이고, 백업 왕복 뒤에도 출처(token)가 남아요', async ({ page }) => {
    await openWith(page, 0);
    const id = await copySharedSample(page, 'sample-kyoto');
    await flushStore(page);
    const copied = (await tripsOf(page)).find((t) => t.id === id)!;
    expect(copied.origin?.token).toBe('sample-kyoto');

    await page.goto('/trips?debug=1');
    await debugReady(page);
    await expect(page.getByText('TripDiary 샘플님의 “단풍 따라 걷는 교토 사흘” 일정에서 가져왔어요')).toBeVisible();

    // 백업에 출처가 들어가고, 지운 뒤 가져와도 남아요
    const { json, path } = await downloadBackup(page);
    const exported = (json.trips as { id: string; origin?: { token: string; author: string } }[]).find((t) => t.id === id)!;
    expect(exported.origin?.token).toBe('sample-kyoto');
    await reset(page);
    const apply = await importBackupFile(page, path);
    await apply.click();
    await expect(page.getByText(/새로 추가했어요/)).toBeVisible();
    await flushStore(page);
    const restored = (await tripsOf(page)).find((t) => t.id === id)!;
    expect(restored.origin).toEqual(copied.origin);
  });

  test('P23: 복사한 여행에서 원본 공유 일정으로 가는 링크가 보여요', async ({ page }) => {
    await openWith(page, 0);
    await copySharedSample(page, 'sample-kyoto');
    // 새로고침 전에 저장이 끝나기를 기다려요(낙관적 저장 — P15와 같은 이유).
    await flushStore(page);
    await page.goto('/trips?debug=1');
    await debugReady(page);
    await expect(page.locator('a[href="/shared/sample-kyoto"]').first()).toBeVisible();
  });
});

test.describe('P24 작성자 차단', () => {
  test('P24: 차단하면 안내와 되돌리기가 있고, 탐색에는 차단했다는 사실과 해제 버튼이 남아요', async ({ page }) => {
    await openWith(page, 0);
    await page.evaluate(() => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.putShared({
        token: 'p24-shared-1',
        title: '차단 실험 일정',
        author: { id: 'writer-1', name: '여행작가' },
        destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.6762, lng: 139.6503 }],
        timezone: 'Asia/Tokyo',
        month: '2025-10',
        days: 1,
        visibility: 'public',
        items: [{ day: 1, start: '10:00', name: '센소지', category: '문화', stayMinutes: 60 }],
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    });
    await flushStore(page);
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByText('차단 실험 일정')).toBeVisible();
    await page.goto('/shared/p24-shared-1?debug=1');
    await debugReady(page);

    const blocked = () => page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().preferences.blockedAuthors.length);
    await page.getByRole('button', { name: '작성자 차단' }).click();
    // 무엇이 일어났는지 말하고, 되돌릴 수 있어요
    await expect(page.getByText('여행작가님을 차단했어요. 이 작성자의 일정이 보이지 않아요.')).toBeVisible();
    expect(await blocked()).toBe(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(blocked).toBe(0);

    // 다시 차단하면 탐색에서 사라지고, 차단했다는 안내와 해제 버튼이 보여요
    await page.getByRole('button', { name: '작성자 차단' }).click();
    await expect.poll(blocked).toBe(1);
    await flushStore(page);
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByText('차단 실험 일정')).toHaveCount(0);
    await expect(page.getByText('차단한 작성자의 일정은 숨겼어요 (1명)')).toBeVisible();
    await page.getByRole('button', { name: '여행작가 차단 해제' }).click();
    await expect(page.getByText('차단 실험 일정')).toBeVisible();
    expect(await blocked()).toBe(0);
  });
});

test.describe('P25 플랫폼 순환', () => {
  test('P25: 내 일정을 공유하면 링크로 열리고 다른 사람이 내 여행으로 복사해 갈 수 있어요 (기기 안에서 한 바퀴)', async ({ page }) => {
    await openWith(page, 4);
    await page.goto('/explore?tab=shared&debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('button', { name: /교토 단풍 여행/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: /^공개/ }).check();
    await dialog.getByRole('button', { name: /공유하기$/ }).last().click();
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().shared.length)).toBe(1);
    await flushStore(page);
    const token = await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().shared[0]!.token);

    // 내가 공유한 일정에 나타나고, 링크로 열려요
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByRole('region', { name: '내가 공유한 일정' }).or(page.locator('section[aria-labelledby="shared-mine"]')).getByText('교토 단풍 여행')).toBeVisible();
    await page.goto(`/shared/${token}?debug=1`);
    await debugReady(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('교토');
    await expect(page.getByRole('button', { name: '공유 멈추기' })).toBeVisible();

    // 샘플 일정을 복사해 가는 순환도 막히지 않아요
    const id = await copySharedSample(page, 'sample-osaka');
    expect((await tripsOf(page)).some((t) => t.id === id && t.origin?.token === 'sample-osaka')).toBe(true);
  });

  test('P25: 로그인 화면은 연결되지 않은 기능을 되는 척하지 않고 이 기기 저장만으로 쓸 수 있다고 알려요', async ({ page }) => {
    await page.goto('/auth?debug=1');
    await expect(page.getByText(/이 기기에서 로그인 없이 여행을 계획하고 기록할 수 있어요\. 동기화와 함께 편집은 이 버전에서 제공하지 않아요\./)).toBeVisible();
    await expect(page.getByText(/Supabase 연결이 필요합니다|아직 연결되지 않았습니다/)).toHaveCount(0);
    await page.goto('/shared/abc?debug=1');
    await expect(page.getByText(/더 이상 볼 수 없|찾을 수 없|열 수 없/).first()).toBeVisible();
  });
});

// P25 수동 확인 (자동화 불가): 실제 이메일 로그인·클라우드 동기화·공유 게시(서버 링크)·신고 접수·회원탈퇴는
// Supabase 프로젝트 키(VITE_SUPABASE_URL/ANON_KEY)가 필요해요. 이 저장소의 E2E 빌드에는 키가 없어서
// 기기 안에서 도는 부분(위 두 테스트)만 자동으로 확인해요.
// 수동 확인: 키가 있는 빌드에서 (1) 가입 메일 링크로 /auth 복귀 (2) 설정 > 보안에서 동기화 켜기 → 다른 브라우저에서 같은 여행 보이기
// (3) 공유 게시 후 시크릿 창에서 /shared/<token> 열기 (4) 회원탈퇴 후 로컬 기록이 남는지.

test.describe('P26 일정 삭제 되돌리기', () => {
  test('P26: 일정을 지우면 토스트에 "되돌리기"가 있고 누르면 그 일정이 돌아와요', async ({ page }) => {
    await openWith(page, 1);
    const before = (await tripById(page, 'demo-paris'))!;
    const first = before.schedule[0]!;
    const placeName = before.places.find((p) => p.id === first.placeId)!.name;
    await page.goto(`/plan?trip=demo-paris&date=${first.date}&debug=1`);
    await debugReady(page);
    const deleteDialog = await openScheduleItem(page, placeName);
    await deleteDialog.getByRole('button', { name: '일정 지우기', exact: true }).click();
    await expect(page.getByText(`${placeName} 일정을 지웠어요. 담은 장소는 그대로예요.`)).toBeVisible();
    await expect.poll(async () => (await tripById(page, 'demo-paris'))!.schedule.length).toBe(before.schedule.length - 1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await tripById(page, 'demo-paris'))!.schedule.length).toBe(before.schedule.length);
    expect((await tripById(page, 'demo-paris'))!.schedule.some((s) => s.id === first.id)).toBe(true);
    await expect(openButton(page, placeName)).toBeVisible();
  });

  test('P26: 담은 장소를 지워도 되돌리기로 일정까지 함께 돌아와요', async ({ page }) => {
    await openWith(page, 1);
    const before = (await tripById(page, 'demo-paris'))!;
    const withItem = before.places.find((p) => before.schedule.some((s) => s.placeId === p.id))!;
    await page.goto('/plan?trip=demo-paris&debug=1');
    await debugReady(page);
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    await page.getByRole('button', { name: new RegExp(`${withItem.name}.*(지우기|빼기|삭제)`) }).first().click();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeVisible();
    await expect.poll(async () => (await tripById(page, 'demo-paris'))!.places.length).toBe(before.places.length - 1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await tripById(page, 'demo-paris'))!.places.length).toBe(before.places.length);
    expect((await tripById(page, 'demo-paris'))!.schedule.length).toBe(before.schedule.length);
  });
});

// ───────────────────────── P27 사진 백업 ─────────────────────────

/** 다이어리 "사진 가져오기"로 테스트 사진 1장(첫 번째, GPS·촬영 시각 있음)을 적용해요 */
async function importOnePhotoViaDiary(page: Page, tripId: string): Promise<void> {
  const bytes = await page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
    const [file] = await api.testPhotos();
    return [...new Uint8Array(await file!.arrayBuffer())];
  });
  // 다이어리는 여행이 시작된 뒤에 쓰므로 시각을 여행 첫날로 맞춰요
  const startDate = await page.evaluate((id) => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getTrip(id)!.startDate, tripId);
  await page.goto(`/diary?trip=${tripId}&debug=1`);
  await debugReady(page);
  await setFakeNow(page, `${startDate}T12:00:00Z`);
  await page.getByRole('button', { name: '사진 가져오기' }).first().click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: '사진 고르기' }).click()]);
  await chooser.setFiles([{ name: 'test-1-exif-gps.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) }]);
  await page.getByRole('button', { name: /^1장 적용$/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().photos.length)).toBe(1);
  // 창이 닫히며 기록 칸을 거두는 중(history.back)에 주소를 옮기면 이동이 취소돼요 → 다 거둔 뒤에 넘어가요
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Object.keys((window.history.state as object | null) ?? {}).some((key) => key.startsWith('tripiBackGuard')))).toBe(false);
  await flushStore(page);
}

/** 설정 > 보안 탭의 "사진까지 함께 내려받기"(ZIP). 내려받은 파일 경로는 Playwright 임시 폴더(ASCII)예요. */
async function downloadPhotoBackup(page: Page): Promise<string> {
  await page.goto('/settings?tab=security&debug=1');
  await debugReady(page);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: '사진까지 함께 내려받기' }).click();
  return (await waiting).path();
}

test.describe('P27 사진은 백업에 들어가요', () => {
  // 고침: ‘사진까지 함께 내려받기’는 backup.json + photos/<id>.jpg·.thumb.jpg를 ZIP 하나로 담아요.
  // ‘기록 내려받기’(JSON)는 여전히 사진 정보만 담고, 그렇다고 화면·토스트에서 말해요.
  test('P27: 사진 1장 적용 → 사진까지 함께 내려받기 → 빈 여행장 → 가져오기 하면 사진 파일까지 돌아와요', async ({ page }) => {
    await openWith(page, 1);
    await importOnePhotoViaDiary(page, 'demo-paris');
    const photoId = await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().photos[0]!.id);

    // JSON에는 사진 정보만 있고 사진 파일은 없어요 (정직한 기대)
    const { json } = await downloadBackup(page);
    expect((json.photos as unknown[] | undefined)?.length ?? 0, '사진 정보는 JSON 백업에 있어요').toBe(1);
    expect(json.photosIncluded, 'JSON 백업은 사진 파일을 담지 않아요').not.toBe(true);

    const zipPath = await downloadPhotoBackup(page);
    const zip = await readFile(zipPath);
    expect([...zip.subarray(0, 4)], 'ZIP 파일이에요').toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(zip.toString('latin1')).toContain(`photos/${photoId}.jpg`);

    await reset(page);
    const apply = await importBackupFile(page, zipPath);
    await apply.click();
    await expect(page.getByText(/새로 추가했어요/)).toBeVisible();
    await expect(page.getByText(/사진 1장을 파일까지 되살렸어요/)).toBeVisible();
    await flushStore(page);

    const restored = await page.evaluate(async (id) => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      const blob = await api.store.getPhotoBlob(id, 'full');
      return { photos: api.store.getState().photos.length, blobSize: blob?.size ?? 0 };
    }, photoId);
    expect(restored.photos, '사진 정보가 돌아와야 해요').toBe(1);
    expect(restored.blobSize, '사진 파일(사본)이 돌아와야 해요').toBeGreaterThan(0);
  });

  test('P27: 기록 내려받기를 하면 사진 파일은 들어가지 않는다는 안내가 보여요', async ({ page }) => {
    await openWith(page, 1);
    await importOnePhotoViaDiary(page, 'demo-paris');
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const card = page.locator('section[aria-labelledby="set-backup"]');
    await expect(card).toContainText('사진 파일은 들어가지 않아요');
    // ZIP 쪽은 시작 전에 예상 크기를 알려요
    await expect(card).toContainText(/사진 1장 · 예상 크기 약/);
    await page.getByRole('button', { name: '기록 내려받기' }).click();
    const toast = page.getByRole('status').filter({ hasText: '기록 파일(JSON)을 내려받았어요' });
    await expect(toast).toContainText('사진 파일은 들어 있지 않아요');
    await expect(toast).toContainText('사진까지 함께 내려받기');
  });

  test('P27: 이 브라우저에 사진을 오래 보관해 달라고 요청하고, 설정에서 상태와 요청 버튼을 보여요', async ({ page, context }) => {
    await context.addInitScript(() => {
      const w = window as unknown as { __persistCalls: number };
      w.__persistCalls = 0;
      const storage = navigator.storage;
      if (storage && typeof storage.persist === 'function') {
        const original = storage.persist.bind(storage);
        storage.persist = () => {
          w.__persistCalls += 1;
          return original();
        };
      }
    });
    await page.goto('/settings?tab=security&debug=1');
    await debugReady(page);
    const persistCalls = () => page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls);
    // 영구 저장 요청은 첫 실제 저장 직후에 한 번 (PRD AC-ID2-4) — 설정을 열기만 해서는 요청하지 않아요
    expect(await persistCalls()).toBe(0);
    await page.evaluate(() => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.updatePreferences((p) => ({ ...p, theme: 'dark' }));
    });
    await expect.poll(persistCalls).toBeGreaterThan(0);
    await expect(page.getByText('오래 보관', { exact: true })).toBeVisible();
    await expect(page.getByText(/브라우저가 이 기록을 오래 보관|저장 공간이 부족하면 브라우저가 이 기록을 정리할 수 있어요/)).toBeVisible();
  });
});
