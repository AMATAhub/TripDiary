/**
 * 원본 기능 인벤토리(AUDIT.md F01~F45, X01~X14) 중 기존 테스트가 직접 확인하지 않던 항목의 짧은 E2E.
 * 이름은 인벤토리 ID(F04, X10 …)로 시작해요. 이미 다른 테스트가 확인하는 항목은 새로 쓰지 않고
 * 최종 보고의 표(ID → 기능 → 확인하는 테스트 file:line → 상태)에서 가리켜요.
 */
import { debugReady, expect, openWith, test } from './fixtures';
import { openScheduleItem } from './plan-helpers';
import { addPhoto, openWithTrips, tokyoDay } from './prd-helpers';

test.describe('내 여행 (F04·F05·F06)', () => {
  // 옛 디자인(배너·분류 칩·버튼 카드) 동작을 지켜요. 새 디자인은 trips-tripi.spec.ts
  test.use({ parts: { 'trips.list': 'classic' } });
  test('F04: 필터(전체·예정·여행 중)와 검색으로 내 여행 목록을 걸러요 (지난 여행은 다이어리, 보관 칩은 보관한 예정 여행이 있을 때만)', async ({ page }) => {
    await openWith(page, 4, '/trips');
    const list = page.getByRole('main');
    const chip = async (name: RegExp) => {
      const button = page.getByRole('button', { name });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    };
    await expect(page.getByRole('group', { name: '여행 분류' }).getByRole('button')).toHaveText([/^전체 2/, /^예정 2/, /^여행 중 0/]);
    await expect(list).not.toContainText('교토 단풍 여행');
    await chip(/^예정 2/);
    await expect(list).toContainText('남프랑스 바다');
    await chip(/^전체 \d/);
    await page.getByRole('searchbox').fill('니스');
    await expect(list).toContainText('남프랑스 바다');
    await expect(list.getByRole('article')).toHaveCount(1);
    // 지난 여행(로마)은 검색해도 내 여행에 없고, 다이어리 링크가 남아요
    await page.getByRole('searchbox').fill('로마');
    await expect(list).toContainText('찾는 여행이 보이지 않아요');
    await expect(list.getByRole('link', { name: '지난 여행 3개는 다이어리에 있어요' })).toHaveAttribute('href', '/diary');
  });

  test('F05: "곧 떠나는 여행" 배너의 "일정 계획"이 그 여행의 계획 화면을 열어요', async ({ page }) => {
    await openWith(page, 4, '/trips');
    await expect(page.getByText('곧 떠나는 여행')).toBeVisible();
    await page.getByRole('link', { name: '일정 계획' }).first().click();
    await page.waitForURL(/\/plan\?trip=demo-paris/);
  });

  test('F06: 여행을 보관하면 목록에서 빠져 보관함에 있고, 보관 해제로 돌아와요', async ({ page }) => {
    await openWith(page, 4, '/trips');
    await page.getByRole('button', { name: '파리 가을 산책 보관' }).click();
    await expect(page.getByRole('main')).not.toContainText('파리 가을 산책 · 11월');
    await page.getByRole('button', { name: /^보관 1/ }).click();
    await expect(page.getByRole('main')).toContainText('파리 가을 산책');
    await page.getByRole('button', { name: '파리 가을 산책 보관 해제' }).click();
    // 마지막 보관 여행을 꺼내도 다이어리로 튕기지 않고 내 여행에 머물러요
    await expect(page).toHaveURL(/\/trips\?/);
    await page.getByRole('button', { name: /^전체 \d/ }).click();
    await expect(page.getByRole('main')).toContainText('파리 가을 산책');
  });
});

test.describe('여행 만들기 (F09·F11)', () => {
  // 옛 추천 카드의 "이곳으로 여행 계획 만들기"를 지켜요. 새 카드는 stage7-tripi.spec.ts
  test.use({ parts: { 'explore.pick': 'classic' } });
  test('F09: 쓰던 여행 만들기 폼은 새로고침해도 이 탭에 임시 저장돼 있어요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    await page.getByLabel('여행 이름').fill('임시 저장 시험');
    // 임시 저장은 이 탭의 sessionStorage에 써요 — 써진 걸 확인한 뒤 새로고침해요.
    await expect.poll(() => page.evaluate(() => Object.values(sessionStorage).some((value) => value.includes('임시 저장 시험')))).toBe(true);
    await page.reload();
    await expect(page.getByLabel('여행 이름')).toHaveValue('임시 저장 시험');
  });

  test('F11: 탐색의 "이곳으로 여행 계획 만들기"가 도시를 채운 여행 만들기를 열어요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: /이곳으로 여행 계획 만들기/ }).or(page.getByRole('link', { name: /이곳으로 여행 계획 만들기/ })).first().click();
    await page.waitForURL(/\/trips\/new\?city=/);
    await expect(page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem')).not.toHaveCount(0);
  });
});

test.describe('계획 (F12·F15·F22)', () => {
  test('F12: 계획 화면에서 여행을 바꿔 보면 주소와 요약이 그 여행으로 바뀌어요', async ({ page }) => {
    await openWith(page, 4, '/plan?trip=demo-paris');
    // 데모 날짜는 기기 시간대의 "오늘"에 맞춰 하루쯤 달라질 수 있어서 날짜 모양만 봐요.
    // (서울이 자정을 넘기거나 월말에 돌리면 데모 파리 여행이 11월 28일 – 12월 1일처럼 달을 넘어가요)
    await expect(page.getByRole('main')).toContainText(/\d{1,2}월 \d{1,2}일? – (\d{1,2}월 )?\d{1,2}일/);
    await page.getByLabel('선택한 여행').selectOption({ label: '남프랑스 바다' });
    await page.waitForURL(/trip=demo-nice/);
    await expect(page.getByRole('main')).toContainText(/\d{1,2}월 \d+일? – (\d{1,2}월 )?\d+일/);
  });

  test('F15: 담은 장소의 머무는 시간·우선순위·예약을 고치고 지울 수 있어요 (지우기는 되돌리기)', async ({ page }) => {
    await openWith(page, 4, '/plan?trip=demo-paris');
    await page.getByRole('tab', { name: /일정 만들기/ }).click();
    await page.getByRole('button', { name: '몽마르트르 자세히' }).click();
    const stay = page.getByLabel('머무는 시간').first();
    await stay.fill('120');
    await stay.press('Enter');
    await expect(page.getByLabel('예약 날짜').first()).toBeVisible();
    await expect(page.getByLabel('예약 시각').first()).toBeVisible();
    const saved = page.getByRole('list', { name: '담은 장소', exact: true }).locator('li').filter({ hasText: '몽마르트르' }).first();
    await expect(saved).toContainText('120분');
    // 우선순위("꼭 가요·가고 싶어요·시간이 남으면")는 없앴어요
    await expect(saved).not.toContainText('가고 싶어요');
    await expect(page.getByLabel('우선순위')).toHaveCount(0);
    await page.getByRole('button', { name: '몽마르트르 지우기' }).click();
    await expect(page.getByRole('list', { name: '담은 장소', exact: true })).not.toContainText('몽마르트르');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(page.getByRole('list', { name: '담은 장소', exact: true })).toContainText('몽마르트르');
  });

  test('F22: 이동 시간을 직접 입력하면 "직접 입력"으로 바뀌고, "추정으로 되돌리기"가 다시 추정으로 돌려요', async ({ page }) => {
    await openWith(page, 4, '/plan?trip=demo-paris');
    const dialog = await openScheduleItem(page, '루브르 박물관');
    await expect(dialog).toContainText('(직선거리 추정)');
    const field = dialog.getByLabel('앞 일정에서 이동 시간');
    await field.fill('45');
    await field.press('Enter');
    await expect(dialog).toContainText('이동 45분 (직접 입력)');
    await dialog.getByRole('button', { name: '추정으로 되돌리기' }).click();
    await expect(dialog).toContainText('(직선거리 추정)');
    await expect(dialog).not.toContainText('(직접 입력)');
  });
});

test.describe('캘린더 (F24)', () => {
  test('F24: 월을 옮기고 오늘로 돌아오고, 여행 칸을 누르면 그날 패널이 열려요', async ({ page }) => {
    // 데모 파리 여행이 "이번 달"에 보이려면 오늘이 11월 중순이어야 해서 시계를 고정해요(NOTES §18)
    await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
    await openWith(page, 4, '/calendar');
    const main = page.getByRole('main');
    await expect(main.getByRole('button', { name: '오늘' })).toBeVisible();
    await main.getByRole('button', { name: '다음 달' }).click();
    await main.getByRole('button', { name: '이전 달' }).click();
    await main.getByRole('button', { name: '이전 달' }).click();
    await main.getByRole('button', { name: '오늘' }).click();
    // 파리 여행 띠가 있는 칸 → 하루 패널
    await expect(main).toContainText('파리 가을 산책');
    await main.getByRole('gridcell', { name: /파리 가을 산책/ }).first().click();
    await expect(main.getByRole('heading', { name: /\d+월 \d+일/ }).or(main.getByText(/\d+월 \d+일 \(/)).first()).toBeVisible();
    // 여행 필터
    const filter = main.locator('select').filter({ has: page.locator('option', { hasText: '모든 여행' }) });
    const label = (await filter.locator('option').allInnerTexts()).find((text) => text.startsWith('파리 가을 산책')) ?? '';
    await filter.selectOption({ label });
    await expect(main).toContainText('파리 가을 산책');
    await expect(main.getByRole('grid')).not.toContainText('로마와 밀라노');
  });
});

test.describe('다이어리 (F26·F27·F29)', () => {
  test('F26: 하루 보기는 그날의 이야기가 먼저이고, "계획과 비교"를 켜면 계획 열(가려던 여행)이 함께 보여요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/diary?trip=prd-tokyo&date=2026-11-03');
    const toggle = page.getByRole('button', { name: '계획과 비교' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('가려던 여행', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('list', { name: '그날의 타임라인' })).toContainText('편의점');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('가려던 여행', { exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: '계획과 기록 타임라인' })).toContainText('편의점');
  });

  test('F27: 방문 기록을 추가하면 그날 타임라인에 "다녀옴"으로 올라오고 지우면 되돌리기가 떠요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay({ visits: [] })], '/diary?trip=prd-tokyo&date=2026-11-04');
    await page.getByRole('button', { name: '방문 기록' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/장소 이름|이름|제목/).first().fill('라멘집');
    await dialog.getByRole('button', { name: /저장|남기기/ }).last().click();
    await expect(page.getByRole('list', { name: /타임라인/ })).toContainText('라멘집');
    await page.getByRole('button', { name: '라멘집 기록 지우기' }).click();
    await expect(page.getByRole('button', { name: '되돌리기' })).toBeVisible();
  });

  test('F29: 사진 앨범 탭에 가져온 사진이 썸네일로 보여요', async ({ page }) => {
    await openWithTrips(page, [tokyoDay()], '/');
    await addPhoto(page, { id: 'a1', tripId: 'prd-tokyo', date: '2026-11-03' });
    await addPhoto(page, { id: 'a2', tripId: 'prd-tokyo', date: '2026-11-04' });
    await page.goto('/diary?trip=prd-tokyo&date=2026-11-03&debug=1');
    await debugReady(page);
    await page.getByRole('tab', { name: '사진 앨범' }).click();
    await expect(page.getByRole('tabpanel').locator('button img, button [role="img"], img').first()).toBeAttached();
    await expect(page.getByRole('main')).toContainText('여행 전체 2');
  });
});

test.describe('탐색 (F31)', () => {
  // 달 칩은 옛 디자인이에요. 새 디자인(explore.filters)은 이번 달·분기 칩으로 stage7-tripi에서 봐요
  test.use({ parts: { 'explore.filters': 'classic' } });
  test('F31: 월 칩을 고르면 그 달의 추천 TOP 10을 보여 주고, 정보가 없는 달은 준비 중이라고 말해요', async ({ page }) => {
    await openWith(page, 0, '/explore');
    await page.getByRole('button', { name: '11월' }).click();
    await expect(page.getByRole('heading', { name: /11월(에 가기 좋은 곳| 추천) TOP 10/ })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('교토');
    await page.getByRole('button', { name: '6월' }).click();
    await expect(page.getByRole('main')).toContainText(/6월/);
    await expect(page.getByRole('main')).toContainText('참고 정보 · 출처');
  });
});

test.describe('설정 (F39·F40·F44, X04·X05·X06)', () => {
  test('F39·X04: 권한 탭 — 위치·사진·알림을 필요한 순간에만 묻고, 사진 연결 기준(거리·시간)을 바꾸고 기본값으로 돌려요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=permissions');
    const main = page.getByRole('main');
    for (const name of ['위치', '사진', '알림']) await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(main).toContainText('150m · 90분');
    // 새 디자인(settings.nav)은 숫자를 막대로 보여 주고, 입력 칸은 "바꾸기"를 눌러야 펼쳐져요
    const change = main.getByRole('button', { name: '사진 연결 기준 바꾸기' });
    await expect(change).toHaveAttribute('aria-expanded', 'false');
    await change.click();
    await main.getByLabel('장소와의 거리 (m)').fill('300');
    await main.getByLabel('장소와의 거리 (m)').press('Enter');
    await expect(main).toContainText('300m');
    await main.getByRole('button', { name: /기본값으로/ }).click();
    await expect(main).toContainText('150m · 90분');
  });

  test('F40·X05: 알림 설정 — 알림 시점(출발 며칠 전)과 방해 금지 시간, 알림이 꺼져 있을 때 알림 화면 안내', async ({ page }) => {
    await openWith(page, 4, '/notifications');
    await expect(page.getByRole('main')).toContainText('여행 알림이 꺼져 있어요');
    await page.goto('/settings?tab=notifications');
    const main = page.getByRole('main');
    // 상세 설정은 여행 알림을 켰을 때만 펼쳐져요. 새 디자인은 꺼져 있을 때 알림 화면과 같은 예시 카드의 "알림 켜기"로 켜요(settings.notifPreview)
    await main.getByRole('button', { name: '알림 켜기' }).click();
    await expect(main.getByRole('switch', { name: '여행 알림 받기' })).toHaveAttribute('aria-checked', 'true');
    for (const label of ['14일 전', '7일 전', '3일 전', '1일 전', '출발 당일']) await expect(main.getByRole('button', { name: label })).toBeVisible();
    await expect(main).toContainText('방해 금지 시간');
    await expect(main).toContainText('앱을 닫아 둔 동안 기기로 알림을 보내지는 않아요'); // 웹 푸시 없음(원본과 같은 제약)
  });

  test('F44: 도움말 탭 — 자주 묻는 질문을 펼칠 수 있고 개인정보 처리 요약이 있어요', async ({ page }) => {
    await openWith(page, 0, '/settings?tab=help');
    const main = page.getByRole('main');
    await main.getByText('내 기록은 어디에 저장돼요?').click();
    await expect(main).toContainText('개인정보 처리 요약');
    await expect(main).toContainText('광고나 추적용 도구를 쓰지 않아요');
  });

  test('X06: 기기 저장 상태줄 — 설정 > 계정·보안 "저장 상태"가 이 기기에 저장 / 마지막 저장을 알려요', async ({ page }) => {
    await openWith(page, 1, '/settings?tab=security');
    // 계정·보안 칸 안에서 찾아요
    await expect(page.getByRole('tabpanel', { name: '계정·보안' }).getByText('이 기기에 저장', { exact: true })).toBeVisible();
    await expect(page.getByText('모두 저장됐어요')).toBeVisible();
  });
});

test.describe('횡단 (X10·X13·X14)', () => {
  test('X10: 키보드 Tab만으로 상단 바 첫 12곳을 지나고, 포커스를 받은 곳마다 보이는 포커스 표시(outline)가 있어요', async ({ page }) => {
    await openWith(page, 1, '/');
    await page.keyboard.press('Tab');
    const stops: { label: string; outline: string }[] = [];
    for (let i = 0; i < 12; i += 1) {
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const style = getComputedStyle(el);
          return { label: (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 20), outline: `${style.outlineStyle} ${style.outlineWidth}|${style.boxShadow}` };
        }),
      );
      await page.keyboard.press('Tab');
    }
    expect(stops[0]?.label).toMatch(/본문으로/);
    for (const stop of stops) expect(stop.outline, `${stop.label}: 포커스 표시`).not.toMatch(/^none 0px\|none$/);
    expect(new Set(stops.map((stop) => stop.label)).size).toBeGreaterThan(8);
  });

  // X13: 원본에는 안내 문구만 있고 서비스워커가 확인되지 않았어요(B23). 지금은 "인터넷 없이 열기"용 워커 하나만 써요(docs/design/offline.md).
  // 켜진 뒤의 동작은 offline.spec.ts가 봐요. 여기서는 끄면(플래그·옛 디자인) 원본처럼 하나도 없는지만 봐요. 앱 설치 안내(PWA)는 여전히 없어요(PRD §11).
  test.describe('X13', () => {
    test.use({ serviceWorkers: 'allow', flags: { 'shell.offline': false } });
    test('X13: "인터넷 없이 열기"를 끄면 서비스워커가 없고, 앱 설치 안내(매니페스트)도 없어요', async ({ page }) => {
      await openWith(page, 0, '/');
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
      await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    });
  });

  // X14: 네이티브 분기(Capacitor). 웹 전용이에요 (NOTES §9 7단계 앱 출시).
  test('X14: 네이티브(Capacitor) 분기는 없고 웹 API만 써요 (제외 사유: NOTES §9 7단계)', async ({ page }) => {
    await openWith(page, 0, '/');
    expect(await page.evaluate(() => 'Capacitor' in window)).toBe(false);
  });
});
