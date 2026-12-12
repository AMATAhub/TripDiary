import fs from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import { test as base, debugReady, expect, flushStore, openWith, reset, showCalendar } from './fixtures';
import { closeScheduleItem, openScheduleItem, scheduleRow } from './plan-helpers';

/**
 * 핵심 흐름 한 바퀴 (PROMPT_FINAL "검증 (반드시)"의 자동 시나리오).
 * 빈 여행장 → 여행 만들기(한글 이름·달력 드래그·Asia/Tokyo) → 장소 4곳 → 추천 일정 적용 → 고정·끌어서 순서 바꾸기 → 충돌 안내
 * → 삭제·되돌리기 → 홈 캘린더 칩·다음 여행 → 가짜 시각으로 첫날 → 홈 오늘 일정 → 다이어리 사진 5장 → 감상
 * → 여행 끝난 뒤 홈 지도(일본 분홍)·통계 → 새로고침 → 공유 미리보기 → 백업 → 초기화 → 가져오기 → 브라우저 재시작.
 *
 * 기기 시간대는 America/New_York(desktop 프로젝트)이고 여행지는 Asia/Tokyo예요. 날짜는 모두 여행지 날짜로 맞아야 해요.
 * 브라우저 재시작을 확인하려고 이 파일의 테스트는 임시 프로필(launchPersistentContext)에서 돌아요.
 * 공용 fixtures의 콘솔 감시(page)는 그대로 이 컨텍스트에 걸려요.
 */
const test = base.extend<{ profileDir: string }>({
  // eslint-disable-next-line no-empty-pattern
  profileDir: async ({}, provide, testInfo) => {
    // 프로필 경로에 한글(테스트 제목)이 들어가면 Chromium이 IndexedDB를 열지 못해요. 그래서 ASCII 경로를 따로 만들어요.
    const dir = path.dirname(asciiPath(testInfo, 'profile/x'));
    await provide(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  },
  context: async ({ playwright, profileDir, viewport, timezoneId, locale, baseURL, isMobile, hasTouch, deviceScaleFactor, userAgent }, provide) => {
    const context = await playwright.chromium.launchPersistentContext(profileDir, {
      viewport,
      timezoneId,
      locale,
      baseURL,
      isMobile,
      hasTouch,
      deviceScaleFactor,
      userAgent,
      acceptDownloads: true,
    });
    await provide(context);
    await context.close();
  },
});

// 하루 일정은 옛 디자인(줄 목록·손잡이 끌기)을 봐요. 새 디자인(블록)은 plan-blocks.spec.ts
test.use({ parts: { 'plan.day': 'classic' } });

const TRIP_NAME = '도쿄 단풍 여행';
const NOTE = '아사쿠사 골목은 아침이라 조용했어요. 다음엔 단풍철 저녁에도 와 보고 싶어요.';
/** 도쿄 장소 검색은 아직 준비 중이라(앱 안내 그대로) "직접 입력"으로 담아요. 좌표는 지도·이동 시간·사진 연결에 써요. */
const PLACES = [
  { name: '센소지', category: '문화', lat: '35.7148', lng: '139.7967' },
  { name: '메이지 신궁', category: '자연', lat: '35.6764', lng: '139.6993' },
  { name: '시부야 스카이', category: '기타', lat: '35.6585', lng: '139.7022' },
  { name: '쓰키지 장외시장', category: '맛집', lat: '35.6654', lng: '139.7707' },
] as const;
const SENSOJI = { lat: 35.7148, lng: 139.7967 };

// ───────────────────────── 도우미 ─────────────────────────

const SHOT_DIR = path.join('test-results', 'core-flow');

/** 한글이 없는 임시 경로. 이 환경의 Chromium은 한글 경로의 프로필(IndexedDB)·업로드 파일을 열지 못해요. */
function asciiPath(testInfo: TestInfo, name: string): string {
  const dir = path.join(testInfo.project.outputDir, 'core-flow-files', `${testInfo.workerIndex}-${testInfo.testId}`);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

function shooter(page: Page, testInfo: TestInfo) {
  let count = 0;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  return async (name: string, target: Page = page) => {
    count += 1;
    await target.screenshot({ path: path.join(SHOT_DIR, `${testInfo.project.name}-${String(count).padStart(2, '0')}-${name}.png`) });
  };
}

interface TripDates {
  year: number;
  month: number;
  /** 시작·끝 YYYY-MM-DD (여행지 날짜) */
  start: string;
  end: string;
  /** 달력 버튼 이름 앞부분 (예: 2026년 12월 3일) */
  startLabel: string;
  endLabel: string;
}

/** 기기의 오늘(앱이 쓰는 기준)을 읽고, 다음 달 3일~6일을 여행 기간으로 정해요. 달력은 "오늘+8일"이 든 달부터 보여서 월말에는 오늘 칸이 안 보일 수 있어요(createTrip이 "다음 달"로 찾아가요). */
async function pickDates(page: Page): Promise<TripDates> {
  const todayName = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
  });
  const match = /(\d{4})년 (\d{1,2})월/.exec(todayName);
  expect(match, `기기의 오늘: ${todayName}`).not.toBeNull();
  let year = Number(match?.[1]);
  let month = Number(match?.[2]) + 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  const mm = String(month).padStart(2, '0');
  return { year, month, start: `${year}-${mm}-03`, end: `${year}-${mm}-06`, startLabel: `${year}년 ${month}월 3일`, endLabel: `${year}년 ${month}월 6일` };
}

/** 마우스를 눌러 끌기: down → move(steps 10) → up */
async function mouseDrag(page: Page, from: Locator, to: Locator, toOffset: { x?: number; y?: number } = {}): Promise<void> {
  // 새 여행의 아래 고정 줄에 가리지 않게 끌 곳을 화면 가운데로 옮겨요
  await from.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('끌 대상의 위치를 찾지 못했어요');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(toOffset.x ?? b.x + b.width / 2, toOffset.y ?? b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

/**
 * 사람처럼 첫 화면을 잠깐 봐요. 페이지를 연 직후(약 1초 안)에 다른 화면으로 옮기면 배경 사진이 바뀌면서
 * 미리 받은 배경(preload)이 쓰이지 않아 콘솔 경고가 나요 — 결함 P29(AUDIT.md 재진단 1회차). 그 결함은 거기서 따로 다뤄요.
 */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  // 셸이 첫 화면 사진(LCP)을 칠하고 배경 사진을 달기 시작하면(data-ready) 화면을 옮겨도 preload가 버려지지 않아요.
  await expect(page.locator('[data-bg][data-ready]')).toBeAttached();
  await page.waitForLoadState('networkidle');
}

const toast = (page: Page, text: string | RegExp) => page.locator('[role="status"] > div').filter({ hasText: text });
const homeCard = (page: Page, id: 'home-calendar' | 'home-next' | 'home-region' | 'home-map' | 'home-account') => page.locator(`section[aria-labelledby="${id}"]`);
/** 홈 달력의 이 여행 칩 (좁은 화면에서는 접힌 달력 안에 있어도 돼요). 지난 여행이면 다이어리로 가요. */
const pastChip = (page: Page) => homeCard(page, 'home-calendar').locator(`a[title^="${TRIP_NAME} · "]`);
const mapStat = (page: Page, label: string) => homeCard(page, 'home-map').locator('dl > div').filter({ has: page.locator('dt', { hasText: label }) }).locator('dd');

async function goHome(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '홈', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '홈' })).toBeAttached();
}

async function debugJump(page: Page, button: '다음 여행 첫날로' | '다음 여행 끝난 다음 날로'): Promise<void> {
  const toggle = page.getByRole('button', { name: '디버그' });
  await toggle.click();
  const panel = page.getByRole('region', { name: '디버그 패널' });
  await panel.getByRole('button', { name: button }).click();
  await expect(panel.getByText(/가짜 시각:/)).toBeVisible();
  await toggle.click();
  await expect(panel).toHaveCount(0);
}

type FileBytes = { name: string; mimeType: string; buffer: Buffer };
/** 디버그 테스트 사진 5장(촬영 정보+GPS / GPS 없음 / 시간대 없음 / 기간 밖 / 중복)을 센소지 좌표로 받아요. */
async function testPhotos(page: Page, options: { lat: number; lng: number }): Promise<FileBytes[]> {
  const raw = await page.evaluate(async (opts) => {
    const api = (window as unknown as { __ttotteona: { testPhotos: (o: { lat: number; lng: number }) => Promise<File[]> } }).__ttotteona;
    const files = await api.testPhotos(opts);
    return Promise.all(files.map(async (file) => ({ name: file.name, mimeType: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })));
  }, options);
  return raw.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.bytes) }));
}

/** 다이어리 "사진 가져오기" → (처음이면 안내) "사진 고르기" → 파일 선택 창에 파일 넣기 */
async function pickPhotos(page: Page, files: FileBytes[]): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: '사진 가져오기' }).first().click();
  // 새 브라우저라 사진 권한이 아직 없어요 → 안내가 꼭 떠요. 안내의 '사진 고르기'와 파일 선택 창을 함께 기다려요
  const consent = page.getByRole('dialog').filter({ hasText: '여행 사진을 골라 볼까요?' });
  await expect(consent).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), consent.getByRole('button', { name: '사진 고르기' }).click()]);
  await chooser.setFiles(files);
  const dialog = page.getByRole('dialog', { name: '사진 가져오기' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** 재시작한 브라우저의 콘솔 감시(fixtures.ts와 같은 규칙) */
function watchConsole(context: BrowserContext): string[] {
  const problems: string[] = [];
  const watch = (target: Page) => {
    target.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') problems.push(`[console.${message.type()}] ${message.text()}`);
    });
    target.on('pageerror', (error) => problems.push(`[pageerror] ${error.message}`));
  };
  context.pages().forEach(watch);
  context.on('page', watch);
  return problems;
}

/** 여행 만들기 화면에서 이름·도시·기간(드래그)·시간대를 정하고 만들어요. */
async function createTrip(page: Page): Promise<TripDates> {
  await page.getByRole('link', { name: '새 여행 계획' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '여행 만들기' })).toBeVisible();
  await page.getByLabel('여행 이름').pressSequentially(TRIP_NAME);
  const destination = page.getByRole('combobox', { name: '나라·도시' });
  await destination.pressSequentially('도쿄');
  await page.getByRole('listbox', { name: '도시 추천' }).getByRole('option', { name: /도쿄 · 일본/ }).click();
  await expect(page.getByRole('list', { name: '고른 여행지' })).toContainText('도쿄');

  const dates = await pickDates(page);
  const startCell = page.getByRole('button', { name: new RegExp(`^3 [월화수목금토일]요일, ${dates.startLabel}`) });
  const endCell = page.getByRole('button', { name: new RegExp(`^6 [월화수목금토일]요일, ${dates.endLabel}`) });
  for (let i = 0; i < 3 && (await startCell.count()) === 0; i += 1) await page.getByRole('button', { name: '다음 달' }).click();
  await mouseDrag(page, startCell, endCell);
  const summary = page.locator('#tf-dates');
  await expect(summary).toContainText(`${dates.startLabel}`);
  await expect(summary).toContainText(`${dates.endLabel}`);
  await expect(summary).toContainText('3박 4일');

  // 시간대: 도시를 고르면 자동으로 정해져요. 사람처럼 펼쳐서 확인하고 Asia/Tokyo로 둬요.
  await page.getByText('스타일·세부 설정').click();
  const zone = page.getByLabel('여행지 시간대');
  await expect(zone).toHaveValue('Asia/Tokyo');
  await zone.selectOption('Asia/Tokyo');
  await page.getByRole('button', { name: '여행 만들기' }).click();
  await page.waitForURL(/\/plan\?trip=/);
  return dates;
}

/** 지도 검색(Nominatim)을 가짜 응답으로 바꿔요: 찾는 이름에 맞는 좌표 한 곳을 돌려줘요. */
async function mockGeocode(page: Page, places: readonly { name: string; lat: string | number; lng: string | number }[]): Promise<void> {
  await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
    const query = new URL(route.request().url()).searchParams.get('q') ?? '';
    const hit = places.find((place) => place.name === query);
    await route.fulfill({ json: hit ? [{ place_id: 1, name: hit.name, display_name: `${hit.name}, 도쿄`, lat: String(hit.lat), lon: String(hit.lng) }] : [] });
  });
}

/** 검색창에 이름을 적고 "‘이름’ 지도에서 찾기"를 눌러 지도 검색 칸을 열어요. 열리자마자 그 이름으로 찾아요. */
async function openMapSearch(page: Page, name: string): Promise<ReturnType<Page['getByRole']>> {
  await page.getByRole('searchbox', { name: '장소 검색' }).fill(name);
  await page.getByRole('button', { name: `‘${name}’ 지도에서 찾기` }).click();
  const form = page.getByRole('form', { name: '지도 검색' });
  await expect(form.getByLabel('장소 이름')).toHaveValue(name);
  return form;
}

/** 지도 검색(가짜 응답)에서 한 곳이 나오면 바로 골라져요 */
async function findOnMap(form: ReturnType<Page['getByRole']>): Promise<void> {
  await expect(form.getByText('지도에 표시했어요')).toBeVisible();
  // 고른 곳은 구글 지도(휴대폰은 앱)로 바로 열거나 링크를 복사할 수 있어요 (OpenStreetMap 결과는 좌표로)
  await expect(form.getByRole('link', { name: /구글 지도 앱에서 열기/ })).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=-?\d+\.\d{6}%2C-?\d+\.\d{6}$/);
  await expect(form.getByRole('button', { name: '구글 지도 링크 링크 복사' })).toBeEnabled();
}

async function addPlacesByHand(page: Page): Promise<void> {
  // 계획은 날짜별 일정이 기본이에요. 장소는 "일정 만들기" 탭에서 담아요 (도쿄는 이제 도시 샘플이 있어요)
  await page.getByRole('tab', { name: /^일정 만들기/ }).click();
  await mockGeocode(page, PLACES);
  for (const place of PLACES) {
    const form = await openMapSearch(page, place.name);
    await form.getByLabel('분류').selectOption(place.category);
    await findOnMap(form);
    await form.getByRole('button', { name: '일정 추가', exact: true }).click();
    await expect(form).toHaveCount(0);
  }
  await expect(page.getByRole('tab', { name: '일정 만들기 4' })).toBeVisible();
}

const row = scheduleRow;

// ───────────────────────── 핵심 흐름 ─────────────────────────

test.describe('핵심 흐름 한 바퀴', () => {
  // 지난 여행이 홈 달력에서 다이어리로 이어지는지(옛 디자인 기간 타임라인 칩) 봐요
  test.use({ parts: { 'home.calendar': 'classic', 'plan.day': 'classic' } });
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '달력 두 달 보기·마우스 드래그 기준 시나리오는 데스크톱에서 돌려요');
  });

  test('빈 여행장에서 여행을 만들고 다녀와서 기록·백업·복구·재시작까지 이어져요', async ({ page, context, playwright, profileDir, viewport, timezoneId, locale, baseURL }, testInfo) => {
    test.setTimeout(300_000);
    const shot = shooter(page, testInfo);

    // ① 첫 실행: 빈 여행장
    await openWith(page, 0);
    await page.reload();
    await debugReady(page);
    await settle(page);
    await showCalendar(page);
    await expect(homeCard(page, 'home-calendar').getByRole('link', { name: '첫 여행 놓기' })).toBeVisible();
    await expect(mapStat(page, '여행한 날')).toHaveText('0');
    await expect(mapStat(page, '다녀온 나라')).toHaveText('0');
    await shot('empty-home');

    // ② 여행 만들기 (한글 이름 한 글자씩, 달력 드래그, Asia/Tokyo)
    const dates = await createTrip(page);
    await expect(page.getByRole('heading', { level: 1, name: '여행 계획' })).toBeVisible();
    const info = page.getByRole('list', { name: '여행 정보' });
    await expect(info).toContainText(`${dates.month}월 3 – 6일 · 3박 4일`);
    await expect(info).toContainText('Asia/Tokyo');
    await shot('trip-created');

    // ③ 장소 4곳 담기
    await addPlacesByHand(page);
    await shot('places-added');

    // ④ 추천 일정 적용
    await page.getByRole('button', { name: '추천 일정 적용' }).click();
    const recommend = page.getByRole('dialog', { name: '추천 일정 만들기' });
    await expect(recommend.getByRole('list', { name: '바뀌는 점 요약' })).toContainText('새로 넣음 4');
    await shot('recommend-preview');
    await recommend.getByRole('button', { name: '일정에 적용' }).click();
    await expect(recommend).toHaveCount(0);
    await expect(page.getByRole('tab', { name: '날짜별 일정 4' })).toHaveAttribute('aria-selected', 'true');
    for (const place of PLACES) await expect(row(page, place.name)).toHaveCount(1);
    await expect(row(page, '센소지')).toContainText('09:00');

    // ⑤ 하나 고정하고, 다른 하나는 끌어서 순서 바꾸기
    // 쓰키지 장외시장을 메이지 신궁·시부야 스카이가 있는 날로 옮겨 세 곳으로 만든 뒤
    const moveDialog = await openScheduleItem(page, '쓰키지 장외시장');
    const secondDay = `${dates.year}-${String(dates.month).padStart(2, '0')}-04`;
    await moveDialog.getByRole('combobox', { name: '날짜', exact: true }).selectOption(secondDay);
    // 다른 날로 옮겨도 팝업은 그대로예요(팝업은 일정 목록이 들고 있어요). 닫기로 닫아요
    await expect(moveDialog).toBeVisible();
    await moveDialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);
    const day2 = page.getByRole('region', { name: /^2일 차/ });
    await expect(day2.locator('li[data-item-id]')).toHaveCount(3);
    const pinDialog = await openScheduleItem(page, '메이지 신궁');
    await pinDialog.getByRole('button', { name: '고정', exact: true }).click();
    await expect(pinDialog.getByRole('button', { name: '고정 풀기', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await closeScheduleItem(pinDialog);
    await expect(row(page, '메이지 신궁')).toContainText('고정');
    const before = await day2.locator('li[data-item-id]').allInnerTexts();
    expect(before[before.length - 1]).toContain('쓰키지 장외시장');
    // 맨 아래 쓰키지 장외시장의 손잡이를 맨 위 시부야 스카이 위로 끌어요
    const firstRow = day2.locator('li[data-item-id]').first();
    const firstBox = await firstRow.boundingBox();
    await mouseDrag(page, page.getByRole('button', { name: /^쓰키지 장외시장 순서 바꾸기/ }), firstRow, { y: (firstBox?.y ?? 0) + 4 });
    // 고정한 메이지 신궁(10:30)은 그대로이고, 쓰키지 장외시장이 시부야 스카이보다 앞으로 와요
    await expect(row(page, '메이지 신궁')).toContainText('10:30');
    await expect
      .poll(async () => {
        const texts = await day2.locator('li[data-item-id]').allInnerTexts();
        return texts.findIndex((text) => text.includes('쓰키지 장외시장')) < texts.findIndex((text) => text.includes('시부야 스카이'));
      })
      .toBe(true);
    await shot('pinned-and-reordered');

    // ⑥ 충돌 안내: 고정한 일정 시간에 다른 일정을 끼워 넣으면 겹친다고 알려요(저장은 막지 않아요)
    const timeDialog = await openScheduleItem(page, '쓰키지 장외시장');
    const start = timeDialog.getByLabel('시작', { exact: true });
    await start.fill('10:00');
    await start.press('Enter');
    await closeScheduleItem(timeDialog);
    const checks = page.getByRole('region', { name: '확인할 점' });
    await expect(checks).toContainText('충돌 1');
    await expect(checks).toContainText('쓰키지 장외시장과 메이지 신궁 시간이 겹쳐요.');
    // 일정 줄에는 겹침 문구를 달지 않아요(위 "확인할 점" 칸에서만 모아 봐요)
    await expect(row(page, '쓰키지 장외시장')).not.toContainText('겹쳐요');
    await shot('conflict');

    // ⑦ 일정 삭제 → 되돌리기
    const deleteDialog = await openScheduleItem(page, '센소지');
    await deleteDialog.getByRole('button', { name: '일정 지우기', exact: true }).click();
    await expect(row(page, '센소지')).toHaveCount(0);
    const removed = toast(page, '센소지 일정을 지웠어요. 담은 장소는 그대로예요.');
    await expect(removed).toBeVisible();
    await shot('deleted');
    await removed.getByRole('button', { name: '되돌리기' }).click();
    await expect(row(page, '센소지')).toHaveCount(1);
    await expect(row(page, '센소지')).toContainText('09:00');
    await expect(page.getByRole('region', { name: /^1일 차/ })).toContainText('센소지');

    // ⑧ 홈: 캘린더 칩과 다음 여행 카드 (여행지 날짜 기준 D-day)
    await goHome(page);
    await showCalendar(page);
    const chip = homeCard(page, 'home-calendar').getByRole('link', { name: new RegExp(`${TRIP_NAME}.*${dates.month}\\.3 – 6`) });
    await expect(chip).toBeVisible();
    const next = homeCard(page, 'home-next');
    await expect(next.getByRole('heading', { name: '도쿄, 일본' })).toBeVisible();
    await expect(next).toContainText(/D-\d+/);
    await expect(next).toContainText(`${dates.month}월 3 – 6일`);
    // 새 UI: 장소 칩 대신 사진 표지 위 숫자 요약(기간·일정·장소…)과 여행 계획으로 가는 제목 링크
    await expect(next.getByRole('link', { name: '도쿄, 일본' })).toBeVisible();
    await expect(next.locator('dt').filter({ hasText: '장소' })).toHaveCount(1);
    await expect(mapStat(page, '계획한 여행')).toHaveText('1');
    await expect(homeCard(page, 'home-map').getByRole('listitem').filter({ hasText: '일본 · 계획' })).toHaveCount(1);
    await shot('home-planned');

    // ⑨ 가짜 시각: 여행 첫날 현지 09:00 (뉴욕 기기에서는 전날 저녁이에요) → 홈 "오늘 일정"
    await debugJump(page, '다음 여행 첫날로');
    await expect(next).toContainText('여행 1일 차');
    const today = next.getByRole('list', { name: '오늘 일정' });
    await expect(today).toContainText('09:00');
    await expect(today).toContainText('센소지');
    await expect(today).toContainText('지금');
    await expect(next).toContainText('현지 오전 9:00');
    await shot('home-today');

    // ⑩ 다이어리: 오늘(DAY 1)로 열리고, 사진 5장을 가져와 연결을 확인해요
    await next.getByRole('link', { name: '오늘 기록하기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '여행 다이어리' })).toBeVisible();
    const dayNav = page.getByRole('navigation', { name: '여행 날짜 이동' });
    await expect(dayNav).toContainText('1일 차');
    await expect(dayNav).toContainText(`${dates.month}월 3일`);
    await expect(dayNav).toContainText('오늘');
    const files = await testPhotos(page, SENSOJI);
    expect(files).toHaveLength(5);
    const importDialog = await pickPhotos(page, files);
    // 자동 연결은 UTC 확정 + GPS + 단일 후보만 (PRD AC-ID3-5): 시간대 정보가 없는 test-3은 "고를 곳이 있어요"에서 확인을 받아요
    await expect(importDialog.getByRole('region', { name: '연결됨 2' })).toBeVisible();
    await expect(importDialog.getByRole('region', { name: '고를 곳이 있어요 1' })).toContainText('test-3-no-offset.jpg');
    await expect(importDialog.getByRole('region', { name: '여행 기간 밖 1' })).toBeVisible();
    await expect(importDialog.getByRole('region', { name: '중복 1' })).toBeVisible();
    const linked = importDialog.getByRole('region', { name: '연결됨 2' }).getByRole('listitem').filter({ hasText: 'test-1-exif-gps.jpg' });
    await expect(linked).toContainText(`${dates.month}월 3일`);
    await expect(linked).toContainText('10:30');
    await expect(linked).toContainText('센소지에서 150m 안이에요');
    await expect(linked.getByLabel('연결한 곳')).toHaveValue(/.+/);
    await expect(linked.getByLabel('연결한 곳').locator('option:checked')).toHaveText(/09:00 센소지/);
    await shot('photo-review');
    await importDialog.getByRole('button', { name: '3장 적용' }).click();
    await expect(importDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(toast(page, '사진 3장을 정리했어요. 예정 시간은 바꾸지 않았어요.')).toBeVisible();
    // 하루 보기는 "그날의 이야기"(감상 → 사진 → 시간순 기록)가 먼저예요. 사진은 그날의 사진 칸에 모여요.
    await expect(page.getByRole('region', { name: /^그날의 사진/ }).getByRole('button', { name: '10:30 사진 · 센소지 · 크게 보기' })).toBeVisible();
    await expect(page.getByRole('list', { name: '그날의 타임라인' }).getByRole('listitem').filter({ hasText: '센소지' }).first()).toContainText('사진으로 남겼어요 · 센소지');
    // 계획과 비교는 한 번 눌러서 켜요 → 예전 두 칸 비교(가려던 여행 / 다녀온 여행)
    await page.getByRole('button', { name: '계획과 비교' }).click();
    const timeline = page.getByRole('list', { name: '계획과 기록 타임라인' });
    const sensojiRow = timeline.getByRole('listitem').filter({ hasText: '센소지' }).first();
    await expect(sensojiRow).toContainText('계획: 09:00–10:00');
    await expect(sensojiRow).toContainText('사진으로 남겼어요 · 센소지');
    await expect(sensojiRow.getByRole('button', { name: '10:30 사진 크게 보기' })).toBeVisible();
    await expect(page.getByRole('region', { name: '따로 남긴 사진 1장' })).toBeVisible();
    await expect(page.getByRole('region', { name: TRIP_NAME })).toContainText(/3\s*사진/);
    await shot('photos-linked');

    // ⑪ 감상 쓰기
    const note = page.getByRole('textbox', { name: `${dates.month}월 3일의 감상` });
    await note.click();
    await note.pressSequentially(NOTE);
    await expect(note).toHaveValue(NOTE);
    await shot('note');

    // ⑫ 여행이 끝난 다음 날: 홈 지도에서 일본이 분홍(다녀옴), 통계가 늘어요
    await goHome(page);
    await debugJump(page, '다음 여행 끝난 다음 날로');
    const japan = homeCard(page, 'home-map').locator('path[aria-label^="일본 · 다녀옴"]');
    await expect(japan).toHaveCount(1);
    // 지도는 가벼운 데이터(1:110m)로 먼저 그리고 나중에 자세한 데이터로 바꿔 그려서, 잡아 둔 path가 그 사이 바뀔 수 있어요 → 다시 잡아 가며 확인해요.
    await expect
      .poll(
        () =>
          japan.evaluate((element) => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--pink)';
            document.body.append(probe);
            const pink = getComputedStyle(probe).color;
            probe.remove();
            return element.isConnected && getComputedStyle(element).fill === pink;
          }),
        { timeout: 10_000 },
      )
      .toBe(true);
    await expect(mapStat(page, '여행한 날')).toHaveText('4');
    await expect(mapStat(page, '다녀온 나라')).toHaveText('1');
    await expect(pastChip(page)).toHaveAttribute('href', /^\/diary\?trip=/);
    await shot('home-after-trip');

    // ⑬ 새로고침해도 그대로(가짜 시각도 이 탭에서는 유지돼요)
    await page.reload();
    await debugReady(page);
    await settle(page);
    await expect(homeCard(page, 'home-map').locator('path[aria-label^="일본 · 다녀옴"]')).toHaveCount(1);
    await expect(mapStat(page, '여행한 날')).toHaveText('4');
    await expect(pastChip(page)).toHaveAttribute('href', /^\/diary\?trip=/);

    // ⑭ 공유 미리보기 (공유하지는 않아요)
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '탐색' }).click();
    await page.getByRole('tab', { name: '공유 일정' }).click();
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    const publish = page.getByRole('dialog', { name: '내 일정 공유하기' });
    await publish.getByRole('list', { name: '내 여행' }).getByRole('button', { name: new RegExp(TRIP_NAME) }).click();
    const preview = page.getByRole('dialog', { name: '이 내용을 공유할까요?' });
    await expect(preview).toContainText('4일 · 4곳');
    const previewBody = preview.getByRole('region', { name: '공개될 일정 미리보기' });
    for (const place of PLACES) await expect(previewBody).toContainText(place.name);
    await expect(preview).toContainText(/공개되지 않아요\s*사진/);
    await shot('share-preview');
    await preview.getByRole('button', { name: '뒤로' }).click();
    await page.getByRole('dialog', { name: '내 일정 공유하기' }).getByRole('button', { name: '닫기' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // ⑮ 기록 백업 내려받기
    await page.getByRole('link', { name: '설정', exact: true }).click();
    await page.getByRole('tab', { name: '계정·보안' }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: '기록 내려받기' }).click();
    const download = await downloading;
    // 테스트 제목(한글)이 든 outputPath는 Chromium 파일 선택 창이 읽지 못해서(LANG 미설정 환경) ASCII 경로에 둬요.
    const backupPath = asciiPath(testInfo, 'backup.json');
    await download.saveAs(backupPath);
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as { trips: { name: string; places: unknown[]; schedule: unknown[]; notes: { text?: string }[] }[]; photos: unknown[] };
    expect(backup.trips).toHaveLength(1);
    expect(backup.trips[0]?.name).toBe(TRIP_NAME);
    expect(backup.trips[0]?.places).toHaveLength(4);
    expect(backup.trips[0]?.schedule).toHaveLength(4);
    expect(JSON.stringify(backup.trips[0]?.notes)).toContain('아사쿠사 골목');
    expect(backup.photos).toHaveLength(3);
    await shot('backup');

    // ⑯ 빈 여행장으로 초기화
    await reset(page);
    await goHome(page);
    await showCalendar(page);
    await expect(homeCard(page, 'home-calendar').getByRole('link', { name: '첫 여행 놓기' })).toBeVisible();
    await expect(mapStat(page, '여행한 날')).toHaveText('0');
    await shot('reset-empty');

    // ⑰ 가져오기로 복구
    await page.getByRole('link', { name: '설정', exact: true }).click();
    await page.getByRole('tab', { name: '계정·보안' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /기록 파일을 끌어다 놓거나 눌러서 고르기/ }).click();
    await (await chooser).setFiles(backupPath);
    const backupCard = page.locator('section[aria-labelledby="set-backup"]');
    await expect(backupCard.getByText('기존 여행은 덮어쓰지 않아요.')).toBeVisible();
    await backupCard.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(backupCard).toContainText('1개 여행을 새로 추가했어요.');
    // 사진 파일은 JSON 백업에 들어 있지 않아요. 그 사실을 숨기지 않고 알려야 해요. (사진까지 돌아오는지는 아래 test.fail에서 따로 봐요)
    await expect(backupCard).toContainText('사진 3장은 파일 없이 정보만 가져왔어요.');
    await shot('restored');
    await goHome(page);
    await expect(pastChip(page)).toHaveAttribute('href', /^\/diary\?trip=/);
    await expect(mapStat(page, '여행한 날')).toHaveText('4');
    await expect(homeCard(page, 'home-map').locator('path[aria-label^="일본 · 다녀옴"]')).toHaveCount(1);
    await page.goto(`/diary?date=${dates.start}`);
    await expect(page.getByRole('textbox', { name: `${dates.month}월 3일의 감상` })).toHaveValue(NOTE);

    // ⑱ 브라우저 재시작(같은 프로필) 뒤에도 그대로예요. 가짜 시각은 탭 세션과 함께 사라져서 실제 오늘 기준으로 보여요.
    await flushStore(page);
    await context.close();
    const reopened = await playwright.chromium.launchPersistentContext(profileDir, { viewport, timezoneId, locale, baseURL });
    const problems = watchConsole(reopened);
    try {
      const again = reopened.pages()[0] ?? (await reopened.newPage());
      await again.goto('/');
      await settle(again);
      await showCalendar(again);
      await expect(homeCard(again, 'home-calendar').getByRole('link', { name: new RegExp(`${TRIP_NAME}.*${dates.month}\\.3 – 6`) })).toBeVisible();
      await again.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '내 여행' }).click();
      await expect(again.getByRole('main')).toContainText(TRIP_NAME);
      await again.goto(`/plan?date=${dates.start}`);
      await expect(again.getByRole('tab', { name: '날짜별 일정 4' })).toBeVisible();
      await again.goto(`/diary?date=${dates.start}`);
      await expect(again.getByRole('textbox', { name: `${dates.month}월 3일의 감상` })).toHaveValue(NOTE);
      await shot('after-restart', again);
    } finally {
      await reopened.close();
    }
    expect(problems, '재시작한 브라우저에서도 콘솔 오류·경고가 없어야 해요').toEqual([]);
  });
});

// ───────────────────────── 흐름에서 드러난 결함 (test.fail) ─────────────────────────

/** 빠른 준비: 도쿄 여행 + 센소지 하나를 첫날 일정에 넣고, 첫날로 시각을 옮긴 뒤 사진 5장 적용 */
async function tripWithPhotos(page: Page): Promise<TripDates> {
  await openWith(page, 0);
  const dates = await createTrip(page);
  await mockGeocode(page, [{ name: '센소지', lat: SENSOJI.lat, lng: SENSOJI.lng }]);
  await page.getByRole('tab', { name: /^일정 만들기/ }).click();
  const form = await openMapSearch(page, '센소지');
  await findOnMap(form);
  await form.getByRole('button', { name: '일정 추가', exact: true }).click();
  await page.getByRole('button', { name: '일정에 넣기' }).first().click();
  await expect(page.getByRole('tab', { name: '날짜별 일정 1' })).toBeVisible();
  await goHome(page);
  await debugJump(page, '다음 여행 첫날로');
  await homeCard(page, 'home-next').getByRole('link', { name: '오늘 기록하기' }).click();
  const dialog = await pickPhotos(page, await testPhotos(page, SENSOJI));
  await dialog.getByRole('button', { name: '3장 적용' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  return dates;
}

test.describe('핵심 흐름에서 드러난 결함', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '핵심 흐름과 같은 조건(데스크톱)에서 확인해요');
  });

  // (P28 "이 날 한눈에" 숫자·문장 검사는 그 카드가 다이어리 경비 카드로 바뀌어 없어졌어요.)

  // P27 / PRD P-10 (고침): 기록 백업(JSON)에는 여전히 사진 파일이 없지만, "사진까지 함께 내려받기"(ZIP)는
  // 사진 파일까지 담아요. 핵심 흐름의 "기록 백업 → 초기화 → 가져오기로 복구"에서 ZIP으로 사진까지 돌아와요.
  test('백업 → 초기화 → 가져오기 뒤에 다이어리 사진도 돌아와요', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const dates = await tripWithPhotos(page);
    await expect(page.getByRole('region', { name: TRIP_NAME })).toContainText(/3\s*사진/);
    await page.goto('/settings?tab=security');
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: '사진까지 함께 내려받기' }).click();
    const backupPath = asciiPath(testInfo, 'backup.zip');
    await (await downloading).saveAs(backupPath);
    await reset(page);
    await page.goto('/settings?tab=security');
    await page.locator('input[aria-label="기록 파일 선택"]').setInputFiles(backupPath);
    const card = page.locator('section[aria-labelledby="set-backup"]');
    await card.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(card).toContainText('1개 여행을 새로 추가했어요.');
    await expect(card).toContainText('사진 3장을 파일까지 되살렸어요.');
    await page.goto(`/diary?date=${dates.start}`);
    await expect(page.getByRole('region', { name: TRIP_NAME })).toContainText(/3\s*사진/);
  });
});
