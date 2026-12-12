/**
 * 원본 앱(ttotteona-ux-review.html) 호환: 원본이 남긴 localStorage 기록(`ttotteona:v1:{scope}` 봉투 + 권한 기록)이 있는
 * 새 프로필에서 새 앱을 열면 여행·장소·일정(고정)·방문·감상·설정이 나타나고, 원본 기록은 그대로 남고, 두 번 들어오지 않아요.
 * 원본 백업 JSON(`ttotteona.travel-records`)은 설정에서 가져올 수 있고, 원본 해시 주소(`/#/plan?trip=x`)는 `/plan?trip=x`로 바뀌어요.
 *
 * 원본 저장 모양: docs/reference/legacy/LEGACY_SPEC.md §1.2~1.7, 샘플: docs/reference/legacy/sample-data.json.
 * 사진(원본 IndexedDB `keyval-store`)은 tests/unit/data/legacyMigration.test.ts가 다뤄요.
 * 이 환경의 Chromium은 한글 경로 업로드를 읽지 못해서 백업 파일은 ASCII 임시 경로에 써요.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';

// ───────────────────────── 원본 상태 만들기 ─────────────────────────

const STATE_KEY = 'ttotteona:v1:demo';
const PERMISSION_KEY = 'ttotteona:permission-history:v1';

const TRIP_A = 'a3f1c2d4-0000-4000-8000-00000000000a';
const TRIP_B = 'b7e2d3c5-0000-4000-8000-00000000000b';

const HOURS = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((day) => [day, [{ open: '09:00', close: '17:00' }]]));

function legacyPlace(id: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name,
    city: '교토',
    country: '일본',
    lat: 34.9949,
    lng: 135.785,
    category: '문화',
    address: '교토시 히가시야마구',
    duration: 90,
    priority: 3,
    timezone: 'Asia/Tokyo',
    provider: 'manual',
    hours: HOURS,
    ...extra,
  };
}

function legacyItem(id: string, placeId: string, date: string, time: string, extra: Record<string, unknown> = {}) {
  return { id, placeId, date, time, duration: 90, travelMinutes: 0, travelSource: 'none', locked: false, note: '', reason: '샘플 일정 · 실제 운영시간과 경로 재확인 필요', order: 0, ...extra };
}

/** 사용자가 직접 만든 여행 2개 (다녀온 교토, 예정 부산) — 원본이 저장하는 모양 그대로 */
function userState() {
  const kyoto = {
    id: TRIP_A,
    name: '가을 교토 산책',
    cities: ['교토'],
    startDate: '2025-03-10',
    endDate: '2025-03-12',
    timezone: 'Asia/Tokyo',
    status: 'completed',
    companion: '연인',
    mode: 'WALK',
    pace: 'relaxed',
    dayStart: '09:00',
    dayEnd: '18:00',
    accommodation: '기온 근처 료칸',
    places: [
      legacyPlace('p-kiyo', '기요미즈데라', { provider: 'sample', image: '/assets/img05_619a326a.jpg', website: 'https://www.kiyomizudera.or.jp/' }),
      legacyPlace('p-nene', '네네노미치', { category: '산책', duration: 60, priority: 2, lat: 35.0003, lng: 135.7807 }),
      legacyPlace('p-inn', '료칸 (숙소)', { category: '직접 등록', sensitive: true, lat: 35.0036, lng: 135.7756, duration: 30, priority: 1 }),
    ],
    items: [
      legacyItem('i-1', 'p-kiyo', '2025-03-10', '09:30', { locked: true, reason: '사용자가 직접 고정한 예약입니다. 운영시간과 이동 충돌을 확인해 주세요.', order: 0 }),
      legacyItem('i-2', 'p-nene', '2025-03-10', '13:30', { duration: 60, travelMinutes: 20, travelSource: 'estimate', order: 1 }),
      legacyItem('i-3', 'p-kiyo', '2025-03-11', '10:00', { order: 2 }),
    ],
    visits: [
      { id: 'v-1', name: '기요미즈데라 전망대', date: '2025-03-10', time: '10:10', note: '단풍이 한창이었다', source: 'manual', placeId: 'p-kiyo', itineraryItemId: 'i-1' },
      { id: 'v-2', name: '골목 찻집', date: '2025-03-10', time: '15:40', note: '', source: 'manual' },
    ],
    routes: [],
    dayNotes: { '2025-03-10': '첫날은 기요미즈데라에서 시작했다. 저녁 노을이 좋았다.', '2025-03-11': '비가 와서 천천히 걸었다.' },
  };
  const busan = {
    id: TRIP_B,
    name: '부산 바다 주말',
    cities: ['한국·부산'],
    startDate: '2030-05-03',
    endDate: '2030-05-05',
    timezone: 'Asia/Seoul',
    status: 'upcoming',
    companion: '친구',
    mode: 'TRANSIT',
    pace: 'balanced',
    dayStart: '10:00',
    dayEnd: '20:00',
    places: [legacyPlace('p-haeundae', '해운대 해수욕장', { city: '부산', country: '한국', category: '자연', timezone: 'Asia/Seoul', lat: 35.1587, lng: 129.1604, hours: undefined })],
    items: [legacyItem('i-b1', 'p-haeundae', '2030-05-03', '11:00', { locked: true, order: 0 })],
    visits: [],
    routes: [],
    dayNotes: {},
  };
  return {
    version: 1,
    selectedTripId: TRIP_A,
    bookmarks: [],
    photos: [],
    notifications: [],
    blockedAuthors: [],
    preferences: { nickname: '민지', style: '문화와 예술', cloudSync: false, notifications: true, quietStart: '23:00', quietEnd: '07:30', matchDistance: 200, matchMinutes: 60 },
    trips: [kyoto, busan],
  };
}

function envelope(state: unknown, revision = 12): string {
  return JSON.stringify({ state, pending: false, revision, writerId: '0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10', changeId: '7d0b9f64-8b88-4f6e-9d13-6b7c4d9a2c11' });
}

const todayInSeoul = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** sample-data.json으로 만든, 원본이 처음 실행할 때 저장하는 상태(교토 샘플 3개) */
function pristineSampleState() {
  const data = JSON.parse(readFileSync(path.join(process.cwd(), 'docs/reference/legacy/sample-data.json'), 'utf8')) as {
    places: Record<string, unknown>[];
    trips: { id: string; name: string; cities: string[]; startDateOffsetFromToday?: number; endDateOffsetFromStart?: number; items: { dayOffset: number; [k: string]: unknown }[]; [k: string]: unknown }[];
    initialSampleState: Record<string, unknown>;
  };
  const today = todayInSeoul();
  let start = shift(today, 8);
  const trips = data.trips.map((trip, index) => {
    if (typeof trip.startDateOffsetFromToday === 'number') start = shift(today, trip.startDateOffsetFromToday);
    else start = shift(today, -30 - index * 10);
    const end = shift(start, trip.endDateOffsetFromStart ?? 3);
    return {
      ...trip,
      startDate: start,
      endDate: end,
      places: data.places.slice(0, 4).map((place) => ({ ...place, image: '/assets/img05_619a326a.jpg' })),
      items: trip.items.map((item, i) => ({ ...item, date: shift(start, item.dayOffset), order: i })),
      cover: '/assets/img05_619a326a.jpg',
    };
  });
  return { ...data.initialSampleState, trips };
}

/** 첫 로드 전에 원본 저장값을 넣어요. 탭에서 한 번만 넣어서, 앱이 지우거나 바꾸면 그대로 드러나요. */
async function seedLegacy(page: Page, entries: Record<string, string>): Promise<void> {
  await page.context().addInitScript((values) => {
    try {
      if (sessionStorage.getItem('__legacy_seeded')) return;
      sessionStorage.setItem('__legacy_seeded', '1');
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    } catch {
      /* 저장소를 못 쓰는 환경 */
    }
  }, entries);
}

const legacySnapshot = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, string | null> = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('ttotteona:v1:') || key === 'ttotteona:permission-history:v1')) out[key] = localStorage.getItem(key);
    }
    return out;
  });

interface TripLite {
  id: string;
  name: string;
  isSample?: boolean;
  startDate: string;
  endDate: string;
  timezone: string;
  destinations: { city: string; country: string }[];
  places: { id: string; name: string; source?: string; shareExclude?: boolean; image?: string; url?: string }[];
  schedule: { id: string; placeId: string; date: string; start: string; fixed: boolean }[];
  visits: { id: string; title: string; date: string; memo?: string }[];
  notes: { date: string; text: string }[];
}

const tripsOf = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __ttotteona: { store: { getState: () => { trips: TripLite[] } } } }).__ttotteona.store.getState().trips,
  ) as Promise<TripLite[]>;

const prefsOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { name: string; notifications: { enabled: boolean; quietStart: string; quietEnd: string }; photoMatch: { distanceM: number; minutes: number }; permissions: Record<string, string> } } } } }).__ttotteona.store.getState().preferences,
  );

async function openApp(page: Page, url = '/?debug=1'): Promise<void> {
  await page.goto(url);
  await debugReady(page);
}

// ───────────────────────── 저장된 기록 옮기기 ─────────────────────────

test.describe('원본 저장값 → 새 앱', () => {
  test('여행·장소·일정(고정)·방문·감상·설정이 제대로 나타나고, 원본 키는 그대로예요', async ({ page }) => {
    const legacy = { [STATE_KEY]: envelope(userState()), [PERMISSION_KEY]: JSON.stringify({ photos: 'granted', location: 'revoked', notifications: 'prompt' }) };
    await seedLegacy(page, legacy);
    await openApp(page);

    // 여행 목록
    const trips = await tripsOf(page);
    expect(trips.map((trip) => trip.id).sort()).toEqual([TRIP_A, TRIP_B].sort());
    expect(trips.some((trip) => trip.isSample), '원본 사용자 여행만 있고 새 앱 샘플은 끼지 않아요').toBe(false);
    const kyoto = trips.find((trip) => trip.id === TRIP_A)!;
    const busan = trips.find((trip) => trip.id === TRIP_B)!;
    expect(kyoto).toMatchObject({ name: '가을 교토 산책', startDate: '2025-03-10', endDate: '2025-03-12', timezone: 'Asia/Tokyo' });
    expect(kyoto.destinations.map((item) => item.city)).toEqual(['교토']);
    expect(busan).toMatchObject({ name: '부산 바다 주말', startDate: '2030-05-03', timezone: 'Asia/Seoul' });
    expect(busan.destinations[0]?.city).toBe('부산');

    // 장소 (원본 샘플 사진은 앱 안의 사진으로, 민감 장소는 공유 제외로)
    expect(kyoto.places.map((place) => place.name)).toEqual(['기요미즈데라', '네네노미치', '료칸 (숙소)']);
    expect(kyoto.places.find((place) => place.name === '기요미즈데라')).toMatchObject({ image: 'asset:/img/kyoto-a.webp', url: 'https://www.kiyomizudera.or.jp/' });
    expect(kyoto.places.find((place) => place.name === '료칸 (숙소)')?.shareExclude).toBe(true);

    // 일정: 원본 locked=true → fixed
    const byId = (id: string) => kyoto.schedule.find((item) => item.id === id);
    expect(kyoto.schedule).toHaveLength(3);
    expect(byId('i-1')).toMatchObject({ date: '2025-03-10', start: '09:30', fixed: true });
    expect(byId('i-2')).toMatchObject({ date: '2025-03-10', start: '13:30', fixed: false });
    expect(busan.schedule[0]).toMatchObject({ start: '11:00', fixed: true });

    // 방문 · 감상
    expect(kyoto.visits.map((visit) => visit.title).sort()).toEqual(['골목 찻집', '기요미즈데라 전망대']);
    expect(kyoto.visits.find((visit) => visit.title === '기요미즈데라 전망대')?.memo).toBe('단풍이 한창이었다');
    expect(kyoto.notes.find((note) => note.date === '2025-03-10')?.text).toContain('기요미즈데라에서 시작했다');
    expect(kyoto.notes.find((note) => note.date === '2025-03-11')?.text).toBe('비가 와서 천천히 걸었다.');

    // 설정 · 권한 기록
    const prefs = await prefsOf(page);
    expect(prefs.name).toBe('민지');
    expect(prefs.notifications).toMatchObject({ enabled: true, quietStart: '23:00', quietEnd: '07:30' });
    expect(prefs.photoMatch).toEqual({ distanceM: 200, minutes: 60 });
    expect(prefs.permissions).toMatchObject({ photos: 'granted', location: 'denied', notifications: 'unknown' });

    // 원본 기록은 한 글자도 바뀌지 않았어요
    expect(await legacySnapshot(page)).toEqual(legacy);
  });

  test('화면에도 보여요: 내 여행 목록, 계획의 일정, 다이어리의 방문·감상, 홈의 이름', async ({ page }) => {
    await seedLegacy(page, { [STATE_KEY]: envelope(userState()), [PERMISSION_KEY]: JSON.stringify({}) });
    await openApp(page, '/trips?debug=1');
    const main = page.getByRole('main');
    // 내 여행은 예정 여행, 지난 여행(2025)은 다이어리 책장에 있어요
    await expect(main.getByText('부산 바다 주말').first()).toBeVisible();
    await expect(main.getByRole('link', { name: '지난 여행 1개는 다이어리에 있어요' })).toBeVisible();
    await page.goto('/diary?debug=1');
    await debugReady(page);
    await expect(page.getByRole('main').getByText('가을 교토 산책').first()).toBeVisible();

    await page.goto(`/plan?trip=${TRIP_A}&date=2025-03-10&debug=1`);
    await debugReady(page);
    // 일정 줄은 시각·이름이 든 버튼이에요(화면 낭독용 이름은 sr-only라 getByText가 숨은 글자를 먼저 찾아요)
    await expect(page.getByRole('main').getByRole('button', { name: /기요미즈데라 자세히 보기/ })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: /네네노미치 자세히 보기/ })).toBeVisible();
    // 고정된 일정은 "직접 정한 시각" 표시를 달고 있어요
    await expect(page.getByRole('main').getByText(/고정|직접 정한/).first()).toBeVisible();

    await page.goto(`/diary?trip=${TRIP_A}&date=2025-03-10&debug=1`);
    await debugReady(page);
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue(/기요미즈데라에서 시작했다/);
    await expect(page.getByRole('main').getByText('기요미즈데라 전망대').first()).toBeVisible();
    await expect(page.getByRole('main').getByText('골목 찻집').first()).toBeVisible();

    // 이름: 넓은 화면은 홈 프로필 띠, 폰은 프로필 화면(폰 홈에는 띠가 없어요, home.accountDesktopOnly)
    const narrow = test.info().project.name === 'mobile';
    await page.goto(narrow ? '/profile?debug=1' : '/?debug=1');
    await debugReady(page);
    await expect(narrow ? page.getByRole('main') : page.locator('section[aria-labelledby="home-account"]')).toContainText('민지');
  });

  test('두 번째 로드는 다시 가져오지 않아요: 새 앱에서 고치고 지운 것이 되돌아오지 않아요', async ({ page }) => {
    const legacy = { [STATE_KEY]: envelope(userState()), [PERMISSION_KEY]: JSON.stringify({}) };
    await seedLegacy(page, legacy);
    await openApp(page);
    expect(await tripsOf(page)).toHaveLength(2);

    // 새 앱에서 이름을 바꾸고, 다른 여행은 지우고, 이름 설정도 바꿔요
    await page.evaluate(async ({ a, b }) => {
      const api = (window as unknown as { __ttotteona: { store: { updateTrip: (id: string, fn: (trip: Record<string, unknown>) => Record<string, unknown>) => unknown; removeTrip: (id: string) => unknown; updatePreferences: (fn: (p: Record<string, unknown>) => Record<string, unknown>) => unknown; flush: () => Promise<void> } } }).__ttotteona;
      api.store.updateTrip(a, (trip) => ({ ...trip, name: '새 앱에서 바꾼 이름' }));
      api.store.removeTrip(b);
      api.store.updatePreferences((p) => ({ ...p, name: '바꾼 이름' }));
      await api.store.flush();
    }, { a: TRIP_A, b: TRIP_B });

    for (let load = 0; load < 2; load += 1) {
      await page.reload();
      await debugReady(page);
      const trips = await tripsOf(page);
      expect(trips.map((trip) => trip.id), `${load + 2}번째 로드`).toEqual([TRIP_A]);
      expect(trips[0]?.name).toBe('새 앱에서 바꾼 이름');
      expect(new Set(trips.map((trip) => trip.id)).size, '중복 없음').toBe(trips.length);
      expect((await prefsOf(page)).name).toBe('바꾼 이름');
    }
    expect(await legacySnapshot(page)).toEqual(legacy);
  });

  test('"빈 여행장으로 시작"을 골랐던 원본은 새 앱에서도 빈 여행장이고 샘플이 생기지 않아요', async ({ page }) => {
    const empty = { version: 1, trips: [], bookmarks: [], photos: [], notifications: [], preferences: { nickname: '여행자', style: '느긋한 산책', cloudSync: false, notifications: false, quietStart: '22:00', quietEnd: '08:00', matchDistance: 150, matchMinutes: 90 }, blockedAuthors: [] };
    const legacy = { [STATE_KEY]: envelope(empty, 3) };
    await seedLegacy(page, legacy);
    await openApp(page, '/trips?debug=1');
    expect(await tripsOf(page)).toEqual([]);
    await expect(page.getByRole('main')).not.toContainText('샘플 여행');
    // 빈 여행장에서도 다음 행동이 보여요
    await expect(page.getByRole('main').getByRole('link', { name: /여행.*(만들|추가|시작)/ }).first()).toBeVisible();
    await page.reload();
    await debugReady(page);
    expect(await tripsOf(page), '새로고침해도 샘플이 생기지 않아요').toEqual([]);
    await page.goto('/?debug=1');
    await debugReady(page);
    expect(await tripsOf(page)).toEqual([]);
    expect(await legacySnapshot(page)).toEqual(legacy);
  });

  test('원본이 처음 저장한 샘플 상태(교토 샘플 3개)는 가져오지 않고, 새 앱의 샘플만 있어요', async ({ page }) => {
    const legacy = { [STATE_KEY]: envelope(pristineSampleState(), 1) };
    await seedLegacy(page, legacy);
    await openApp(page);
    const trips = await tripsOf(page);
    expect(trips.some((trip) => trip.id.startsWith('demo-kyoto-memory') || trip.id === 'demo-spring-memory')).toBe(false);
    expect(trips.map((trip) => trip.name)).not.toContain('가을빛을 따라, 교토');
    expect(trips.map((trip) => trip.name)).not.toContain('골목마다 남겨둔 교토');
    expect(trips.every((trip) => trip.isSample), '남은 건 새 앱의 샘플(isSample)뿐').toBe(true);
    expect(await legacySnapshot(page)).toEqual(legacy);
  });

  test('읽을 수 없는 원본 값이 있어도 앱은 열리고 안내하며, 원본 값은 건드리지 않아요', async ({ page }) => {
    const legacy = { [STATE_KEY]: '{"state": {"version": 1, "trips": [oops' };
    await seedLegacy(page, legacy);
    await openApp(page);
    await expect(page.getByText('이전 기록을 옮기지 못했어요. 원래 기록은 그대로 남아 있어요.')).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    expect(await legacySnapshot(page)).toEqual(legacy);
  });

  test('여행 하나가 깨져 있어도 나머지는 옮겨요', async ({ page }) => {
    const state = userState();
    const broken = { id: 'broken-1', name: '날짜 없는 여행', cities: ['파리'], places: [], items: [], visits: [], routes: [], dayNotes: {} };
    await seedLegacy(page, { [STATE_KEY]: envelope({ ...state, trips: [broken, ...state.trips] }) });
    await openApp(page);
    expect((await tripsOf(page)).map((trip) => trip.id).sort()).toEqual([TRIP_A, TRIP_B].sort());
  });
});

// ───────────────────────── 원본 백업 파일 ─────────────────────────

function asciiTemp(testInfo: TestInfo, name: string): string {
  return path.join(tmpdir(), `ttotteona-e2e-${process.pid}-${testInfo.workerIndex}-${testInfo.project.name}-${name}`);
}

function legacyBackup(): string {
  const state = userState();
  return JSON.stringify(
    { format: 'ttotteona.travel-records', version: 1, createdAt: '2026-11-14T03:00:00.000Z', photosIncluded: false, trips: state.trips },
    null,
    2,
  );
}

test.describe('원본 백업 JSON 가져오기 (설정 > 계정·보안)', () => {
  test('미리보기 → 가져오기 → 여행·일정·방문·감상이 들어오고, 다시 가져오면 건너뛰어요', async ({ page }, testInfo) => {
    const file = asciiTemp(testInfo, 'legacy-backup.json');
    writeFileSync(file, legacyBackup(), 'utf8');
    try {
      // 빈 여행장에서 시작
      await openApp(page);
      await page.evaluate(async () => {
        const api = (window as unknown as { __ttotteona: { store: { clearAll: () => Promise<void>; repository: { setMeta: (k: string, v: unknown) => Promise<void> } } } }).__ttotteona;
        await api.store.clearAll();
        await api.store.repository.setMeta('first-run-done', true);
      });
      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      const card = page.locator('section[aria-labelledby="set-backup"]');
      await page.getByLabel('기록 파일 선택').setInputFiles(file);
      await expect(card).toContainText('이전 버전(또떠나)에서 만든 백업이에요.');
      await expect(card.locator('[class*="summaryCell"]').filter({ hasText: '여행' }).first()).toContainText('2');
      await card.getByRole('button', { name: '가져오기' }).click();
      await expect(card).toContainText('2개 여행을 새로 추가했어요.');

      const trips = await tripsOf(page);
      expect(trips.map((trip) => trip.id).sort()).toEqual([TRIP_A, TRIP_B].sort());
      const kyoto = trips.find((trip) => trip.id === TRIP_A)!;
      expect(kyoto.name).toBe('가을 교토 산책');
      expect(kyoto.schedule.find((item) => item.id === 'i-1')?.fixed).toBe(true);
      expect(kyoto.visits).toHaveLength(2);
      expect(kyoto.notes).toHaveLength(2);

    } finally {
      rmSync(file, { force: true });
    }
  });

  // 결함 D3: 같은 원본 백업 파일을 두 번 가져오면 여행이 전부 "(가져옴)" 이름의 새 id로 한 벌 더 생겨요.
  // 가져오기 카드는 "같은 여행이 이미 있으면 건너뛰어요"라고 말하는데, 원본 형식은 변환할 때 updatedAt을 "지금"으로 새로 찍어서
  // "같은 id·rev·updatedAt이면 건너뜀" 판정(backup.ts applyBackup)에 걸리지 않아요. localStorage에서 이미 옮겨 온 여행의
  // 원본 백업을 가져와도 같은 일이 생겨요.
  // 재현: 빈 여행장 → 설정 > 계정·보안 > 원본 백업 JSON 가져오기 → 다시 같은 파일 가져오기 → 내 여행에 4개.
  // 고칠 곳: 원본 형식 변환(src/domain/legacy.ts convertLegacyTrips)의 updatedAt/createdAt을 파일의 createdAt 등에서 정해진 값으로 만들거나,
  // applyBackup의 "이미 있음" 판정을 원본 형식은 id만으로 하게 해요.
  test('결함 D3: 같은 원본 백업을 다시 가져오면 건너뛰어요 (중복 "(가져옴)" 여행이 생기면 안 돼요)', async ({ page }, testInfo) => {
    const file = asciiTemp(testInfo, 'legacy-backup-twice.json');
    writeFileSync(file, legacyBackup(), 'utf8');
    try {
      await openApp(page);
      await page.evaluate(async () => {
        const api = (window as unknown as { __ttotteona: { store: { clearAll: () => Promise<void>; repository: { setMeta: (k: string, v: unknown) => Promise<void> } } } }).__ttotteona;
        await api.store.clearAll();
        await api.store.repository.setMeta('first-run-done', true);
      });
      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      const card = page.locator('section[aria-labelledby="set-backup"]');
      for (let round = 0; round < 2; round += 1) {
        await page.getByLabel('기록 파일 선택').setInputFiles(file);
        await card.getByRole('button', { name: '가져오기' }).click();
        await expect(card.getByRole('button', { name: '다른 파일 가져오기' })).toBeVisible();
        if (round === 0) await card.getByRole('button', { name: '다른 파일 가져오기' }).click();
      }
      expect(await tripsOf(page), '두 번 들어오지 않아요').toHaveLength(2);
    } finally {
      rmSync(file, { force: true });
    }
  });

  test('다른 버전의 원본 백업은 거절하고 지금 기록은 그대로예요', async ({ page }, testInfo) => {
    const file = asciiTemp(testInfo, 'legacy-v2.json');
    writeFileSync(file, JSON.stringify({ format: 'ttotteona.travel-records', version: 2, trips: [] }), 'utf8');
    try {
      await openApp(page);
      const before = (await tripsOf(page)).length;
      await page.goto('/settings?tab=security&debug=1');
      await debugReady(page);
      await page.getByLabel('기록 파일 선택').setInputFiles(file);
      await expect(page.locator('section[aria-labelledby="set-backup"]').getByRole('alert')).toBeVisible();
      expect((await tripsOf(page)).length).toBe(before);
    } finally {
      rmSync(file, { force: true });
    }
  });
});

// ───────────────────────── 원본 해시 주소 ─────────────────────────

test.describe('원본 해시 주소', () => {
  for (const [from, pathname, search] of [
    ['/#/plan?trip=x', '/plan', '?trip=x'],
    ['/#/diary?trip=x&date=2025-03-10', '/diary', '?trip=x&date=2025-03-10'],
    ['/#/settings?tab=security', '/settings', '?tab=security'],
    ['/#/trips', '/trips', ''],
  ] as const) {
    test(`${from} → ${pathname}${search}`, async ({ page }) => {
      await page.goto(from);
      await expect(page.getByRole('main')).toBeVisible();
      const url = new URL(page.url());
      expect(url.pathname).toBe(pathname);
      expect(url.search).toBe(search);
      expect(url.hash).toBe('');
      // 뒤로 가기로 해시 주소에 되돌아가 다시 튕기지 않아요(replace): 한 번 뒤로 가면 앱 밖(about:blank)이에요
      await page.goBack().catch(() => undefined);
      expect(page.url().includes('#/')).toBe(false);
    });
  }
});
