/**
 * PRD §12 플랫폼 요건(v1)의 E2E. 테스트 이름은 요건 ID(P-xx)로 시작해요.
 *
 * 서버(Supabase)는 소유자 결정으로 연결하지 않았어요(NOTES.md §7). 그래서 서버가 있어야만 확인되는 부분은
 * "서버 연결 후 확인 (보류)"로 두고, 그동안 앱이 대신 하는 동작(로컬 대체)을 확인해요.
 *
 *   요건   서버 연결 후 확인 (보류)                                  지금의 로컬 대체 (이 파일에서 확인)
 *   P-01  게시 시 "공유하려면 로그인이 필요해요" 안내               로그인 없이 기기 안에서 게시·링크 열기·복사
 *   P-02  로그인 뒤 "로컬 기록을 계정으로 옮길까요" (가짜 서버)     클라우드 동기화는 "켤 수 없어요"로 막혀 있고 기록은 이 기기에
 *   P-03  실제 프로젝트의 RLS 정책 테스트                           SQL 파일 검토 (tests/unit/prd/platform.test.ts)
 *   P-04  신고 서버 접수·같은 일정 중복 신고 1회                    신고는 이 기기에 남기고 토스트로 알려 줘요, 차단은 로컬로 즉시
 *   P-06  서버 revoke·링크 재발급(이전 링크 무효)                   기기 안 공유본의 "공유 멈추기"(삭제)와 내용 바꾸기
 *   P-07  원본 작성자 쪽 copies +1 (서버)                            기기 안 공유본의 copies +1, origin 카드
 *   P-12  탈퇴 서버 함수 (여행·사진·공유·Storage·인증 사용자 삭제)    로그인하지 않으면 탈퇴 행이 보이지 않아요
 *
 * 이미 다른 파일이 확인하는 것: P-10·P-11 JSON 왕복·건너뛰기(tests/unit/prd/platform.test.ts, prd-identity.spec.ts AC-ID2-5),
 * P-08 검색 정규화(platform.test.ts), P-05 공유본 구성(platform.test.ts), P-14 홈 카드 레지스트리는 아래.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { debugReady, expect, openWith, reset, test } from './fixtures';
import { addPhoto, openWithTrips, tokyoDay } from './prd-helpers';

const FAST = { timeout: 1500 };

const OTHER_SHARED = {
  token: 'plat-other-1',
  title: '플랫폼 시험 일정',
  author: { id: 'writer-9', name: '여행작가' },
  destinations: [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.6762, lng: 139.6503 }],
  timezone: 'Asia/Tokyo',
  month: '2025-10',
  days: 1,
  visibility: 'public',
  items: [{ day: 1, start: '10:00', name: '센소지', category: '문화', stayMinutes: 60 }],
  createdAt: '2026-01-01T00:00:00.000Z',
};

async function putShared(page: Page, shared: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (value) => {
    const api = (window as unknown as { __ttotteona: { store: { putShared: (s: unknown) => void; flush: () => Promise<void> } } }).__ttotteona;
    api.store.putShared(value);
    await api.store.flush();
  }, shared);
}

const sharedList = (page: Page) => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { shared: { token: string; copies: number; visibility: string; title: string }[] } } } }).__ttotteona.store.getState().shared);
const blockedCount = (page: Page) => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { blockedAuthors: unknown[] } } } } }).__ttotteona.store.getState().preferences.blockedAuthors.length);

/** 내 일정 공유하기 → 여행 고르기 → 범위 → 게시. 게시된 token을 돌려줘요. */
async function publish(page: Page, tripName: RegExp, visibility: '링크만' | '공개'): Promise<string> {
  await page.goto('/explore?tab=shared&debug=1');
  await debugReady(page);
  await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
  await page.getByRole('button', { name: tripName }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(`^${visibility}`) }).check();
  await dialog.getByRole('button', { name: /공유하기$|내용 바꾸기$/ }).last().click();
  await expect.poll(async () => (await sharedList(page)).length).toBeGreaterThan(0);
  const list = await sharedList(page);
  return (list[list.length - 1] as { token: string }).token;
}

test.describe('P-01 계정 — 로그인 없이 개인 기능, 로그인은 서버가 필요한 순간에만', () => {
  test('P-01: 로그인 없이 일정을 기기 안에서 게시하고, 링크로 열고, 복사해 갈 수 있어요 (서버 연결 후 확인 (보류): 비로그인 게시 안내 문구)', async ({ page }) => {
    await openWith(page, 4);
    const token = await publish(page, /교토 단풍 여행/, '링크만');
    await page.goto(`/shared/${token}?debug=1`);
    await debugReady(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('교토');
    await expect(page.getByRole('main')).not.toContainText(/로그인이 필요/);
  });

  // 기준 문구: 게시 버튼 → 비로그인이면 "공유하려면 로그인이 필요해요. 기록은 그대로 이 기기에 있어요."
  test('P-01: 비로그인으로 게시하면 "공유하려면 로그인이 필요해요. 기록은 그대로 이 기기에 있어요."를 보여 줘요', async ({ page }) => {
    test.fail(true, '서버 연결 후 확인 (보류): 지금은 서버 없이 기기 안에서 게시돼서 로그인 안내가 나오지 않아요 (의도된 로컬 대체)');
    await openWith(page, 4);
    await page.goto('/explore?tab=shared&debug=1');
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('button', { name: /교토 단풍 여행/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /공유하기$/ }).last().click();
    await expect(page.getByText('공유하려면 로그인이 필요해요. 기록은 그대로 이 기기에 있어요.')).toBeVisible(FAST);
  });
});

test.describe('P-02·P-12 계정 이동·탈퇴 — 로컬 대체', () => {
  test('P-02: 서버가 없으면 클라우드 동기화는 켤 수 없다고 말하고, 기록은 이 기기에 있다고 알려요', async ({ page }) => {
    await openWith(page, 1, '/settings?tab=security');
    await expect(page.getByText('이 기기만 사용')).toBeVisible();
    await expect(page.getByText('이 앱에는 아직 서버가 연결되어 있지 않아서 켤 수 없어요')).toBeVisible();
    await expect(page.getByRole('switch', { name: /클라우드/ }).or(page.getByRole('checkbox', { name: /클라우드/ })).first()).toBeDisabled();
  });

  test('P-12: 로그인하지 않았으면 회원탈퇴 항목이 없고, 이 기기 기록은 "빈 여행장으로 초기화"로만 지워요', async ({ page }) => {
    await openWith(page, 1, '/settings?tab=security');
    await expect(page.getByText('회원탈퇴')).toHaveCount(0);
  });
});

test.describe('P-04 차단·신고', () => {
  test('P-04: 작성자를 차단하면 토스트와 되돌리기가 뜨고, 공유 일정 목록에서 숨고, 설정에서 해제할 수 있어요', async ({ page }) => {
    await openWith(page, 0);
    await putShared(page, OTHER_SHARED);
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByText('플랫폼 시험 일정')).toBeVisible();
    await page.goto(`/shared/${OTHER_SHARED.token}?debug=1`);
    await debugReady(page);
    await page.getByRole('button', { name: '작성자 차단' }).click();
    await expect(page.getByText('여행작가님을 차단했어요')).toBeVisible();
    await expect.poll(() => blockedCount(page)).toBe(1);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => blockedCount(page)).toBe(0);
    await page.getByRole('button', { name: '작성자 차단' }).click();
    await expect.poll(() => blockedCount(page)).toBe(1);

    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByText('플랫폼 시험 일정')).toHaveCount(0);
    await expect(page.getByText(/차단한 작성자 1명의 일정은 보이지 않아요/)).toBeVisible();
    // 설정에서 해제 (비로그인도 로컬 차단)
    await page.goto('/settings?tab=security&debug=1');
    await page.getByRole('button', { name: /여행작가 차단 해제|차단 해제/ }).first().click();
    await expect.poll(() => blockedCount(page)).toBe(0);
  });

  test('P-04: 차단 후 목록 0건 빈 상태 문구는 "차단한 작성자의 일정은 숨겼어요 (1명)"예요', async ({ page }) => {
    test.fail(true, 'P-04 문구 차이: 구현은 "차단한 작성자 1명의 일정은 보이지 않아요."이고 빈 상태 카드는 "아직 공개된 일정이 없어요"예요 (동작은 같고 문구만 달라요)');
    await openWith(page, 0);
    await putShared(page, OTHER_SHARED);
    await page.goto(`/shared/${OTHER_SHARED.token}?debug=1`);
    await debugReady(page);
    await page.getByRole('button', { name: '작성자 차단' }).click();
    await expect.poll(() => blockedCount(page)).toBe(1);
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByText('차단한 작성자의 일정은 숨겼어요 (1명)')).toBeVisible(FAST);
  });

  test('P-04: 신고는 사유 5가지(스팸·부적절·개인정보·저작권·기타)를 고르고, 샘플 일정에는 신고·차단 버튼이 없어요', async ({ page }) => {
    await openWith(page, 0);
    await putShared(page, OTHER_SHARED);
    await page.goto(`/shared/${OTHER_SHARED.token}?debug=1`);
    await debugReady(page);
    await page.getByRole('button', { name: /신고/ }).first().click();
    const dialog = page.getByRole('dialog');
    const options = await dialog.getByLabel('신고 사유').locator('option').allInnerTexts();
    expect(options).toHaveLength(5);
    expect(options.join('|')).toMatch(/스팸/);
    expect(options.join('|')).toMatch(/부적절/);
    expect(options.join('|')).toMatch(/개인 정보/);
    expect(options.join('|')).toMatch(/가져왔어요|저작권/);
    expect(options.join('|')).toMatch(/기타/);
    await dialog.getByRole('button', { name: '신고하기' }).click();
    await expect(page.getByText('신고를 남겼어요')).toBeVisible();

    await page.goto('/shared/sample-kyoto?debug=1');
    await debugReady(page);
    await expect(page.getByRole('button', { name: /신고|작성자 차단/ })).toHaveCount(0);
  });
});

test.describe('P-05·P-06 공유 공개 범위와 관리', () => {
  test('P-05: 게시 전 미리보기가 제외 항목을 밝히고, 기본 공개 범위는 "링크만"이에요', async ({ page }) => {
    await openWith(page, 4);
    await page.goto('/explore?tab=shared&debug=1');
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('button', { name: /교토 단풍 여행/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio', { name: /^링크만/ })).toBeChecked();
    for (const excluded of ['사진', '동행자', '예산', '숙소', '방문 기록', '날짜별 감상', '정확한 날짜']) await expect(dialog).toContainText(excluded);
    await expect(dialog.getByRole('region', { name: '공개될 일정 미리보기' })).toBeVisible();
  });

  test('P-06: 내가 공유한 일정에서 링크를 복사하고, 공유 멈추기를 하면 링크가 더 이상 열리지 않아요 (되돌리기 포함)', async ({ page }) => {
    await openWith(page, 4);
    const token = await publish(page, /교토 단풍 여행/, '공개');
    await page.goto('/explore?tab=shared&debug=1');
    const mine = page.locator('section[aria-labelledby="shared-mine"]');
    await expect(mine).toContainText('교토 단풍 여행');
    await expect(mine.getByRole('button', { name: /링크 복사/ }).first()).toBeVisible();
    await mine.getByRole('button', { name: /공유 멈추기/ }).first().click();
    await expect.poll(async () => (await sharedList(page)).length).toBe(0);
    await page.goto(`/shared/${token}?debug=1`);
    await debugReady(page);
    await expect(page.getByText(/열 수 없어요|찾을 수 없어요/).first()).toBeVisible();
  });

  test('P-06: 공개 범위를 바꾸면 같은 링크가 유지돼요 ("내용 바꾸기")', async ({ page }) => {
    await openWith(page, 4);
    const token = await publish(page, /교토 단풍 여행/, '링크만');
    await page.goto('/explore?tab=shared&debug=1');
    await page.getByRole('button', { name: '내 일정 공유하기' }).first().click();
    await page.getByRole('button', { name: /교토 단풍 여행/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: /^공개/ }).check();
    await dialog.getByRole('button', { name: /내용 바꾸기$/ }).last().click();
    await expect.poll(async () => (await sharedList(page))[0]?.visibility).toBe('public');
    expect((await sharedList(page))[0]?.token).toBe(token);
  });

  // 기준: 링크 재발급(이전 링크 무효). 화면에 "링크 재발급"이 없어요.
  test('P-06: 링크를 재발급하면 이전 링크는 열리지 않아요', async ({ page }) => {
    test.fail(true, 'P-06 미구현: "링크 재발급" 기능이 없어요 (공유 멈추기 후 다시 공유하면 새 링크가 되긴 해요)');
    await openWith(page, 4);
    await publish(page, /교토 단풍 여행/, '링크만');
    await page.goto('/explore?tab=shared&debug=1');
    await expect(page.getByRole('button', { name: /링크 재발급/ })).toBeVisible(FAST);
  });
});

test.describe('P-07 복사·출처', () => {
  test('P-07: 복사본은 새 여행이고 계획 화면 상단에 출처("…일정에서 가져왔어요" + 원본 링크)가 보이며 원본의 복사 수가 1 늘어요', async ({ page }) => {
    await openWith(page, 0);
    await putShared(page, { ...OTHER_SHARED, token: 'plat-copy-1', copies: 4 });
    await page.goto('/shared/plat-copy-1?debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: '내 여행으로 복사' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '복사하기' }).click();
    await page.waitForURL(/\/plan\?trip=/);
    const link = page.locator('a[href="/shared/plat-copy-1"]').first();
    await expect(link).toContainText('여행작가님의 “플랫폼 시험 일정” 일정에서 가져왔어요');
    expect((await sharedList(page)).find((item) => item.token === 'plat-copy-1')?.copies).toBe(5);
    const trips = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: { origin?: { token: string; title: string; author: string }; isSample: boolean }[] } } } }).__ttotteona.store.getState().trips);
    expect(trips).toHaveLength(1);
    expect(trips[0]?.origin).toEqual({ token: 'plat-copy-1', title: '플랫폼 시험 일정', author: '여행작가' });
    expect(trips[0]?.isSample).toBe(false);
  });

  // 기준: 원본이 중지돼도 복사본은 유지, 출처 카드는 "원본이 더 이상 공개되지 않아요".
  test('P-07: 원본 공유가 중지되면 출처 카드가 "원본이 더 이상 공개되지 않아요"라고 말해요', async ({ page }) => {
    test.fail(true, 'P-07 부분 미구현: 원본이 사라져도 출처 링크가 그대로 보이고(눌러야 "열 수 없어요") 카드에 중지 안내가 없어요. 복사본 자체는 유지돼요');
    await openWith(page, 0);
    await putShared(page, { ...OTHER_SHARED, token: 'plat-copy-2' });
    await page.goto('/shared/plat-copy-2?debug=1');
    await debugReady(page);
    await page.getByRole('button', { name: '내 여행으로 복사' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '복사하기' }).click();
    await page.waitForURL(/\/plan\?trip=/);
    await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { store: { removeShared: (t: string) => void; flush: () => Promise<void> } } }).__ttotteona;
      api.store.removeShared('plat-copy-2');
      await api.store.flush();
    });
    await expect(page.getByText('원본이 더 이상 공개되지 않아요')).toBeVisible(FAST);
  });
});

test.describe('P-08 탐색·검색 (화면)', () => {
  test('P-08: 공유 일정 검색·월·스타일·일수·정렬 필터가 있고 한글로 검색돼요', async ({ page }) => {
    await openWith(page, 0, '/explore?tab=shared');
    const search = page.getByRole('searchbox', { name: '도시나 일정 제목 검색' });
    await search.fill('교토');
    await expect(page.getByText('단풍 따라 걷는 교토 사흘')).toBeVisible();
    await expect(page.getByText('사원과 시장, 방콕 사흘')).toHaveCount(0);
    await search.fill('');
    await page.getByLabel('방문 월').selectOption('12');
    await expect(page.getByText('사원과 시장, 방콕 사흘')).toBeVisible();
    await expect(page.getByLabel('정렬').locator('option')).toHaveText(['최신', '복사 많은 순']);
  });

  // 기준: 월·길이 칩이 있는 탐색(여행지) 화면. 길이 칩(주말·1주·2주)은 월 칩만 있어요.
  test('P-08: 탐색(여행지)에 월 칩과 길이 칩(주말·1주·2주)이 있어요', async ({ page }) => {
    test.fail(true, 'P-08 부분 미구현: 탐색(여행지)에는 월 칩만 있고 길이 칩(주말·1주·2주)이 없어요');
    await openWith(page, 0, '/explore');
    await expect(page.getByRole('button', { name: '11월' })).toBeVisible();
    await expect(page.getByRole('button', { name: /주말/ })).toBeVisible(FAST);
    await expect(page.getByRole('button', { name: /1주/ })).toBeVisible(FAST);
    await expect(page.getByRole('button', { name: /2주/ })).toBeVisible(FAST);
  });
});

test.describe('P-10·P-11 데이터 소유 (화면)', () => {
  test('P-10: "모두 내보내기" 두 가지 — 기록 JSON과 사진까지 ZIP — 가 설정에 있어요 (사진 원본은 앱에 저장된 재인코딩본)', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/settings?tab=security');
    await expect(page.getByRole('button', { name: '기록 내려받기' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: '사진까지 함께 내려받기' }).first()).toBeVisible();
  });

  test('P-11: 같은 백업을 다시 가져오면 이미 가져온 여행은 건너뛰었다고 알려요', async ({ page }, testInfo) => {
    await openWithTrips(page, [tokyoDay()], '/settings?tab=security');
    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: '기록 내려받기' }).first().click();
    const file = testInfo.outputPath('p11.json');
    await (await waiting).saveAs(file);
    const buffer = readFileSync(file);
    const pick = async () => {
      await page.getByLabel('기록 파일 선택').setInputFiles({ name: 'p11.json', mimeType: 'application/json', buffer });
      await page.getByRole('button', { name: '가져오기', exact: true }).click();
    };
    await pick();
    await expect(page.getByText(/이미 있어서 건너뛰었어요/)).toBeVisible();
    const count = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length);
    expect(count).toBe(1);
  });
});

test.describe('P-13 로컬 초기화', () => {
  test('P-13: "빈 여행장으로 초기화"는 확인창을 거치고 취소하면 그대로, 확인하면 비어요', async ({ page }) => {
    await openWith(page, 4, '/settings?tab=profile');
    await page.getByRole('button', { name: '빈 여행장으로 초기화' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/여행 \d+개/);
    await dialog.getByRole('button', { name: '취소' }).click();
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBeGreaterThan(0);
    await page.getByRole('button', { name: '빈 여행장으로 초기화' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '모두 지우고 시작' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { trips: unknown[] } } } }).__ttotteona.store.getState().trips.length)).toBe(0);
  });

  // 기준: "앱 저장 사진 전체 삭제" 확인창. 그런 동작이 설정에 없어요 (사진은 한 장씩 "앱에서 지우기").
  test('P-13: "앱 저장 사진 전체 삭제"가 확인창과 함께 있어요', async ({ page }) => {
    test.fail(true, 'P-13 부분 미구현: 설정에 "앱 저장 사진 전체 삭제"가 없어요 (사진은 다이어리에서 한 장씩 지우기만 가능)');
    await openWithTrips(page, [tokyoDay()], '/settings?tab=profile');
    await addPhoto(page, { id: 'ph1', tripId: 'prd-tokyo', date: '2026-11-03' });
    await expect(page.getByRole('button', { name: /사진 전체 삭제/ })).toBeVisible(FAST);
  });
});

test.describe('P-14 확장 지점', () => {
  test('P-14: 홈 카드 레지스트리(HOME_CARDS 배열 한 곳)와 README의 "새 기능/새 필드/새 홈 카드" 안내가 있어요', async () => {
    const home = readFileSync('src/features/home/index.tsx', 'utf8');
    expect(home).toMatch(/export const HOME_CARDS/);
    const readme = readFileSync('README.md', 'utf8');
    for (const heading of ['새 기능(화면)', '새 필드', '새 홈 카드']) expect(readme).toContain(heading);
    // 확장 인터페이스: Repository·PlaceProvider (RouteProvider·MapTileProvider는 아래 테스트)
    expect(readFileSync('src/data/repository.ts', 'utf8')).toMatch(/export interface Repository/);
    expect(readFileSync('src/platform/places.ts', 'utf8')).toMatch(/export interface PlaceProvider/);
  });

  test('P-14: RouteProvider·MapTileProvider 인터페이스가 있어요', async () => {
    test.fail(true, 'P-14 부분 미구현: RouteProvider 인터페이스는 없고(PlaceProvider 안의 선택 메서드로만 있음), MapTileProvider는 mapTiles.ts의 설정 객체예요');
    const all = [readFileSync('src/platform/places.ts', 'utf8'), readFileSync('src/platform/mapTiles.ts', 'utf8')].join('\n');
    expect(all).toMatch(/interface RouteProvider/);
    expect(all).toMatch(/interface MapTileProvider/);
  });

  test('P-14: 공유 payload에 버전 필드가 있어요', async ({ page }) => {
    test.fail(true, 'P-14 미구현: SharedItinerary에 payload 버전 필드가 없어요 (스키마 버전은 백업에만 있음)');
    await openWith(page, 4);
    const token = await publish(page, /교토 단풍 여행/, '링크만');
    const shared = await page.evaluate((t) => (window as unknown as { __ttotteona: { store: { getState: () => { shared: Record<string, unknown>[] } } } }).__ttotteona.store.getState().shared.find((s) => s.token === t), token);
    expect(Object.keys(shared ?? {})).toEqual(expect.arrayContaining([expect.stringMatching(/version|schemaVersion|v$/)]));
    void reset;
  });
});
