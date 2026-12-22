/**
 * 같이 편집 (AC-CO) — 브라우저 컨텍스트 둘(소유자·편집자)이 가짜 서버 하나(createCloudServer)를 나눠 써요.
 * 클라우드 빌드가 필요해서 npm run e2e:cloud 로만 돌아요(playwright.cloud.config.ts). 서버·Realtime은 tests/e2e/cloud-mock.ts의 가짜예요.
 * 소유자는 test의 page(콘솔 감시 포함), 편집자는 browser.newContext로 따로 열고 같은 감시를 붙여요.
 * 고정 대기는 쓰지 않아요: 화면 문구·속성·서버 상태를 조건으로 기다려요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { BLANK_TILE, accountButton, accountMenuItem, expect, flushStore, isKnownWarning, openDebug, openWith, test } from './fixtures';
import { SECOND_USER, USER_EMAIL, USER_ID, createCloudServer, mockCloud, type CloudMock, type CloudServer, type MockUser } from './cloud-mock';

const TRIP_ID = 'demo-paris';
const TRIP_NAME = '파리 가을 산책';
const COPY_NAME = `${TRIP_NAME} (내 사본)`;
const OWNER_NAME = '여행자';
const MEMBER_NAME = '친구';
const isMobile = () => test.info().project.name === 'mobile';

interface Side {
  page: Page;
  context: BrowserContext;
  cloud: CloudMock;
  user: MockUser;
}

const owned: BrowserContext[] = [];
const memberProblems: string[] = [];
const memberAllowed: RegExp[] = [];

/** 편집자 쪽에서 일부러 생기는 콘솔 줄을 허용해요 (예: 접근을 잃은 여행의 멤버 목록 요청은 서버가 400으로 답해요) */
const allowMemberConsole = (pattern: RegExp) => memberAllowed.push(pattern);

test.afterEach(async () => {
  const allowed = memberAllowed.splice(0);
  const problems = memberProblems.splice(0).filter((text) => !allowed.some((pattern) => pattern.test(text)));
  for (const context of owned.splice(0)) await context.close();
  expect(problems, '편집자 쪽 콘솔 오류·경고·pageerror가 없어야 해요').toEqual([]);
});

/** 새 계정 한 명 (소유자·편집자 공통): 프로젝트와 같은 화면 크기·시간대, 클립보드 권한, 콘솔 감시 */
async function openSide(browser: Browser, server: CloudServer, user: MockUser, options: { signedIn?: boolean; firstRun?: boolean; oauthReturn?: boolean } = {}): Promise<Side> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport ?? undefined,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    deviceScaleFactor: use.deviceScaleFactor,
    timezoneId: use.timezoneId,
    locale: use.locale,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  owned.push(context);
  // fixtures.ts의 page처럼 첫 방문 튜토리얼을 이미 본 것으로 둬요(대화상자가 화면을 가리지 않게)
  await context.addInitScript(() => {
    try {
      if (localStorage.getItem('e2e:tutorial-seeded')) return;
      localStorage.setItem('e2e:tutorial-seeded', '1');
      localStorage.setItem('ttotteona:tutorial-done', '1');
    } catch {
      /* 저장소를 막은 경우 튜토리얼도 뜨지 않아요 */
    }
  });
  // fixtures.ts의 page처럼 지도 타일은 투명한 그림으로 답해요(남의 서버를 부르지 않고, 막힌 환경에서 콘솔 오류로 떨어지지 않게)
  await context.route(/^https:\/\/([a-c]\.)?tile\.openstreetmap\.org\//, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_TILE }));
  const cloud = await mockCloud(context, { signedIn: options.signedIn ?? true, server, user, firstRun: options.firstRun, oauthReturn: options.oauthReturn });
  const page = await context.newPage();
  page.on('console', (message) => {
    if ((message.type() === 'error' || message.type() === 'warning') && !isKnownWarning(message.text())) memberProblems.push(`[console.${message.type()}] ${message.text()} ${message.location().url}`);
  });
  page.on('pageerror', (error) => memberProblems.push(`[pageerror] ${error.message}`));
  return { page, context, cloud, user };
}

/** 소유자: test의 page를 쓰고, 파리 여행 하나를 올려 둬요 */
async function openOwner(page: Page, context: BrowserContext, server: CloudServer): Promise<Side> {
  const user: MockUser = { id: USER_ID, email: USER_EMAIL, name: OWNER_NAME };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const cloud = await mockCloud(context, { signedIn: true, server, user });
  await openWith(page, 1);
  await flushStore(page);
  await expect.poll(() => cloud.trips.has(TRIP_ID), { message: '파리 여행이 서버에 올라가야 해요' }).toBe(true);
  await openDebug(page, `/plan?trip=${TRIP_ID}&tab=places`); // 올라간 뒤에 열어야 멤버 목록 요청이 거절되지 않아요
  await expect(collabButton(page)).toBeVisible();
  return { page, context, cloud, user };
}

/** 편집자: 빈 기기로 열어 둬요(여행 없음) */
async function openMember(browser: Browser, server: CloudServer, name = MEMBER_NAME): Promise<Side> {
  const side = await openSide(browser, server, { ...SECOND_USER, name });
  await openWith(side.page, 0);
  return side;
}

const collabButton = (page: Page) => page.getByRole('button', { name: /^함께 편집/ }).first();
const sheet = (page: Page) => page.getByRole('dialog', { name: '함께 편집' });

async function openSheet(page: Page): Promise<Locator> {
  await collabButton(page).click();
  const dialog = sheet(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeSheet(page: Page): Promise<void> {
  await sheet(page).getByRole('button', { name: '닫기', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
}

/** 소유자가 편집 링크를 만들고 주소를 돌려줘요 (시트를 연 채로 둬요) */
async function createLink(owner: Side): Promise<string> {
  const dialog = await openSheet(owner.page);
  await dialog.getByRole('button', { name: '편집 링크 만들기' }).click();
  const field = dialog.getByRole('textbox', { name: '편집 링크' });
  await expect(field).toHaveValue(/\/join\/[0-9a-f]{64}$/);
  return field.inputValue();
}

/**
 * 앱이 이미 떠 있는 상태에서 주소를 옮겨요(같이 편집이 켜진 뒤 앱 안에서 여는 것과 같아요).
 * 새로 불러온 /join/<토큰>은 로그인한 직후 같이 편집이 켜지기 전에 미리보기를 불러 "다시 로그인해 주세요"가 뜰 수 있어서(보고한 결함),
 * 이 도우미는 같이 편집이 켜지는 것(내 공유 여행 목록 요청)을 기다린 뒤 주소만 바꿔요.
 */
async function gotoInApp(side: Side, path: string): Promise<void> {
  const before = side.cloud.find('/rest/v1/trip_members').length;
  await openDebug(side.page, '/');
  await expect.poll(() => side.cloud.find('/rest/v1/trip_members').length, { message: '같이 편집이 켜질 때까지' }).toBeGreaterThan(before);
  await side.page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

const joinPathOf = (url: string) => new URL(url).pathname;

/** 소유자가 링크를 만들고, 편집자가 열어 참여해요. 닉네임이 이미 있으면 바로 참여해요 */
async function joinByLink(owner: Side, member: Side): Promise<void> {
  const url = await createLink(owner);
  await closeSheet(owner.page);
  await gotoInApp(member, joinPathOf(url));
  await expect(member.page.getByRole('heading', { name: TRIP_NAME })).toBeVisible();
  await member.page.getByRole('button', { name: '참여하기' }).click();
  await expect(member.page).toHaveURL(new RegExp(`/plan\\?trip=${TRIP_ID}`));
  await expect(collabButton(member.page)).toContainText('함께 편집 · 2명');
  await expect(collabButton(owner.page)).toContainText('함께 편집 · 2명');
}

/** 둘 다 같이 쓰는 파리 여행의 "일정 만들기" 탭 */
async function joined(browser: Browser, page: Page, context: BrowserContext, memberName = MEMBER_NAME) {
  const server = createCloudServer();
  const owner = await openOwner(page, context, server);
  const member = await openMember(browser, server, memberName);
  await joinByLink(owner, member);
  return { server, owner, member };
}

async function openPlacesTab(page: Page): Promise<void> {
  await openDebug(page, `/plan?trip=${TRIP_ID}&tab=places`);
  await expect(page.getByRole('list', { name: '담은 장소', exact: true })).toBeVisible();
}

const placeCard = (page: Page, name: string) => page.getByRole('list', { name: '담은 장소', exact: true }).getByRole('listitem').filter({ has: page.getByRole('button', { name: `${name} 자세히` }).or(page.getByRole('button', { name: `${name} 접기` })) });

async function openPlace(page: Page, name: string): Promise<Locator> {
  const card = placeCard(page, name);
  const toggle = card.getByRole('button', { name: `${name} 자세히` });
  if (await toggle.count()) await toggle.click();
  await expect(card.getByRole('button', { name: `${name} 접기` })).toBeVisible();
  return card;
}

const noteOf = (card: Locator) => card.getByRole('textbox', { name: '메모' });

  // ───────────── 1. 편집 링크로 참여 ─────────────
  test('편집 링크: 만들기·복사 → 편집자가 /join 미리보기에서 닉네임을 적고 참여 → 양쪽에 함께 편집 2명과 칩', async ({ browser, page, context }) => {
    const server = createCloudServer();
    const owner = await openOwner(page, context, server);
    const member = await openMember(browser, server, ''); // 닉네임 없음 → 참여 화면에서 물어요

    const dialog = await openSheet(owner.page);
    await expect(dialog.getByRole('heading', { name: '편집 링크', level: 3 })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '멤버 1/10' })).toBeVisible();
    await expect(dialog.getByText('아직 함께하는 사람이 없어요.')).toBeVisible();
    await dialog.getByRole('button', { name: '편집 링크 만들기' }).click();
    const field = dialog.getByRole('textbox', { name: '편집 링크' });
    await expect(field).toHaveValue(/\/join\/[0-9a-f]{64}$/);
    const url = await field.inputValue();
    expect(url.startsWith(new URL(owner.page.url()).origin)).toBe(true);
    expect(owner.cloud.find('/rest/v1/rpc/create_trip_link_invite')).toHaveLength(1);

    await dialog.getByRole('button', { name: '링크 복사' }).click();
    await expect(dialog.getByRole('status')).toContainText('편집 링크를 복사했어요. 받은 사람이 로그인하면 편집자로 참여해요.');
    expect(await owner.page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await expect(dialog).toContainText('0/10번 사용');
    await closeSheet(owner.page);

    // 편집자: 로그인한 채 링크를 열어요
    await gotoInApp(member, joinPathOf(url));
    await expect(member.page.getByRole('heading', { name: '함께 편집 초대', level: 1 })).toBeVisible();
    await expect(member.page.getByRole('heading', { name: TRIP_NAME })).toBeVisible();
    await expect(member.page.getByText(`${OWNER_NAME}님이 함께 편집하자고 초대했어요.`)).toBeVisible();
    await expect(member.page.getByText('편집자로 참여', { exact: true })).toBeVisible();
    await expect(member.page.getByText('사진은 나누지 않아요. 넣은 사람만 볼 수 있어요.')).toBeVisible();
    expect(member.cloud.find('/rest/v1/rpc/accept_trip_invite')).toHaveLength(0); // 미리보기만으로는 참여하지 않아요

    // 닉네임이 비어 있으면 먼저 물어요
    await member.page.getByRole('button', { name: '참여하기' }).click();
    await expect(member.page.getByText('닉네임을 적어 주세요. 멤버에게는 닉네임만 보여요.')).toBeVisible();
    expect(member.cloud.find('/rest/v1/rpc/accept_trip_invite')).toHaveLength(0);
    await member.page.getByRole('textbox', { name: /멤버에게 보일 닉네임/ }).fill(MEMBER_NAME);
    await member.page.getByRole('button', { name: '참여하기' }).click();

    await expect(member.page).toHaveURL(new RegExp(`/plan\\?trip=${TRIP_ID}$`));
    await expect(member.page.getByText(`'${TRIP_NAME}'에 참여했어요.`)).toBeVisible();
    expect(server.users.get(SECOND_USER.id)?.name).toBe(MEMBER_NAME);
    await expect(collabButton(member.page)).toHaveAccessibleName(/^함께 편집, 멤버 2명/);
    await expect(collabButton(member.page)).toContainText('함께 편집 · 2명');
    // 참여한 화면으로 뒤로 가도 /join으로 돌아오지 않아요 (주소를 바꿔 이동)
    expect(member.page.url()).not.toContain('/join/');

    // 소유자: 새로고침 없이 멤버 2명
    await expect(collabButton(owner.page)).toContainText('함께 편집 · 2명');
    const again = await openSheet(owner.page);
    await expect(again.getByRole('heading', { name: '멤버 2/10' })).toBeVisible();
    const list = again.getByRole('list', { name: '멤버 2/10' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(list.getByRole('listitem').nth(0)).toContainText(OWNER_NAME);
    await expect(list.getByRole('listitem').nth(0)).toContainText('소유자');
    await expect(list.getByRole('listitem').nth(1)).toContainText(MEMBER_NAME);
    await expect(list.getByRole('listitem').nth(1)).toContainText('편집자');
    await expect(again.getByRole('button', { name: `${MEMBER_NAME} 빼기` })).toBeVisible();
    await expect(again).toContainText('1/10번 사용');
    await closeSheet(owner.page);

    // 내 여행 목록의 "함께 편집" 칩은 양쪽 모두에 보여요
    for (const side of [owner, member]) {
      await side.page.getByRole('link', { name: '내 여행', exact: true }).first().click();
      await expect(side.page).toHaveURL(/\/trips/);
      await expect(side.page.getByRole('main').getByText('함께 편집', { exact: true }).first()).toBeVisible();
    }
    // 이미 멤버인 사람이 같은 링크를 다시 열면 "이미 함께 편집하고 있는 여행이에요"
    await gotoInApp(member, joinPathOf(url));
    await expect(member.page.getByText('이미 함께 편집하고 있는 여행이에요.')).toBeVisible();
    await expect(member.page.getByRole('button', { name: '여행 열기' })).toBeVisible();
  });

  // ───────────── 2. 실시간 반영 ─────────────
  test('실시간: 편집자가 고친 장소 메모·경비가 소유자 화면에 새로고침 없이 나타나고, 서로 다른 항목을 동시에 고쳐도 둘 다 남아요', async ({ browser, page, context }) => {
    // 브라우저 둘로 장소 메모·경비·일정 시각을 차례로 맞춰서 혼자서도 25~28초가 걸려요 → 기본 30초 한도에 닿아 흔들렸어요(--repeat-each=3에서 데스크톱 1~2회 시간 초과, 기능 실패 아님)
    test.setTimeout(60_000);
    const { owner, member, server } = await joined(browser, page, context);
    await openPlacesTab(owner.page);
    await openPlacesTab(member.page);

    // 편집자가 에펠탑 메모를 적어요 → 소유자가 같은 장소를 펼쳐 둔 화면에서 바로 보여요
    const ownerEiffel = await openPlace(owner.page, '에펠탑');
    const memberEiffel = await openPlace(member.page, '에펠탑');
    await noteOf(memberEiffel).fill('저녁 노을 때 가요');
    await noteOf(memberEiffel).blur();
    await expect(noteOf(ownerEiffel)).toHaveValue('저녁 노을 때 가요');
    expect(owner.cloud.find('/rest/v1/rpc/list_trips_v2').length).toBeGreaterThan(0);

    // 서로 다른 항목을 동시에: 소유자는 몽마르트르 메모, 편집자는 루브르 메모
    const ownerMont = await openPlace(owner.page, '몽마르트르');
    const memberLouvre = await openPlace(member.page, '루브르 박물관');
    await Promise.all([
      (async () => {
        await noteOf(ownerMont).fill('소유자 메모');
        await noteOf(ownerMont).blur();
      })(),
      (async () => {
        await noteOf(memberLouvre).fill('편집자 메모');
        await noteOf(memberLouvre).blur();
      })(),
    ]);
    const memberMont = await openPlace(member.page, '몽마르트르');
    const ownerLouvre = await openPlace(owner.page, '루브르 박물관');
    await expect(noteOf(memberMont)).toHaveValue('소유자 메모');
    await expect(noteOf(ownerLouvre)).toHaveValue('편집자 메모');
    await expect(noteOf(ownerEiffel)).toHaveValue('저녁 노을 때 가요'); // 앞의 값도 그대로
    // 서버에도 셋 다 남아요
    await expect
      .poll(() => {
        const payload = server.tripsOf(USER_ID).get(TRIP_ID)?.payload as { places: { name: string; note?: string }[] };
        return payload.places.filter((place) => place.note).map((place) => `${place.name}:${place.note}`).sort();
      })
      .toEqual(['루브르 박물관:편집자 메모', '몽마르트르:소유자 메모', '에펠탑:저녁 노을 때 가요']);

    // 경비: 편집자가 적으면 소유자 탭 이름의 개수가 바뀌어요
    await member.page.getByRole('tab', { name: /^여행 경비/ }).click();
    await member.page.getByRole('button', { name: '첫 경비 적기' }).click();
    const expenseDialog = member.page.getByRole('dialog');
    await expenseDialog.getByRole('textbox', { name: '금액' }).fill('12000');
    await expenseDialog.getByRole('textbox', { name: /무엇에 썼나요/ }).fill('공동 점심');
    await expenseDialog.getByRole('button', { name: '저장' }).click();
    await expect(owner.page.getByRole('tab', { name: '여행 경비 1' })).toBeVisible();
    await owner.page.getByRole('tab', { name: '여행 경비 1' }).click();
    await expect(owner.page.getByRole('button', { name: /공동 점심.*고치기/ })).toBeVisible();

    // 마지막으로 편집자가 이어서 일정 시각을 고쳐도 소유자 화면이 따라와요 (일정 → 날짜별 일정 탭)
    await owner.page.getByRole('tab', { name: /^날짜별 일정/ }).click();
    await member.page.getByRole('tab', { name: /^날짜별 일정/ }).click();
    const firstEdit = member.page.getByRole('button', { name: /자세히 보기·고치기$/ }).first();
    // 이름은 aria-label이거나(옛 줄) 화면 낭독기용 글자예요(새 줄)
    const label = (await firstEdit.getAttribute('aria-label')) ?? (await firstEdit.innerText());
    const itemName = label.replace(/^\d\d:\d\d–\d\d:\d\d /, '').replace(/ 자세히 보기·고치기$/, '');
    await firstEdit.click();
    const start = member.page.getByRole('dialog').getByLabel('시작');
    await start.fill('21:10');
    await start.blur();
    await expect(owner.page.getByText('21:10').filter({ visible: true }).first()).toBeVisible();
    expect(itemName).not.toBe('');
  });

  // ───────────── 3. 편집 중 표시 ─────────────
  test('편집 중 표시: 편집자가 칸에 들어가면 소유자 화면의 그 칸에 닉네임 이름표 테두리가 붙고, 나가면 사라져요', async ({ browser, page, context }) => {
    const { owner, member } = await joined(browser, page, context);
    await openPlacesTab(owner.page);
    await openPlacesTab(member.page);
    const ownerCard = await openPlace(owner.page, '에펠탑');
    const memberCard = await openPlace(member.page, '에펠탑');
    const active = owner.page.locator('[data-presence-active][data-presence-path$=".note"]');
    await expect(active).toHaveCount(0);

    await noteOf(memberCard).focus();
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute('data-presence-path', /^places\..+\.note$/);
    await expect(active.locator('[data-presence-tag]')).toHaveText(MEMBER_NAME);
    await expect(ownerCard.locator('[data-presence-active]')).toHaveCount(1);
    // 소유자 화면의 "함께 편집" 버튼에 지금 보는 사람이 반영돼요
    await expect(collabButton(owner.page)).toHaveAccessibleName(/지금 1명이 보는 중/);
    // 시트의 멤버 줄은 어느 영역을 고치는지 말해요
    const dialog = await openSheet(owner.page);
    await expect(dialog.getByRole('listitem').filter({ hasText: MEMBER_NAME })).toContainText('지금 편집 중 · 장소');
    await closeSheet(owner.page);
    // 편집자 자신의 화면에는 내 표시가 없어요
    await expect(member.page.locator('[data-presence-active]')).toHaveCount(0);

    // 칸에서 나가면 표시가 없어져요
    await memberCard.getByRole('button', { name: '에펠탑 접기' }).focus();
    await expect(active).toHaveCount(0);
    await expect(owner.page.locator('[data-presence-active]')).toHaveCount(0);
    await expect(collabButton(owner.page)).toHaveAccessibleName(/지금 1명이 보는 중/); // 보고는 있으니 사람 수는 남아요

    // 다시 들어갔다가 blur로 나가도 마찬가지
    await noteOf(memberCard).focus();
    await expect(active).toHaveCount(1);
    await noteOf(memberCard).blur();
    await expect(active).toHaveCount(0);
  });

  // ───────────── 4. 이메일 초대 ─────────────
  test('이메일 초대: 소유자가 이메일로 추가하면 편집자의 알림에 받은 초대가 보이고, 참여하면 양쪽에 반영돼요', async ({ browser, page, context }) => {
    const server = createCloudServer();
    const owner = await openOwner(page, context, server);
    const member = await openMember(browser, server);

    const dialog = await openSheet(owner.page);
    const email = dialog.getByRole('textbox', { name: '이메일' });
    await email.fill('잘못된주소');
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    await expect(dialog.getByText('이메일 주소를 확인해 주세요.')).toBeVisible();
    expect(owner.cloud.find('/rest/v1/rpc/invite_trip_member_by_email')).toHaveLength(0);
    await email.fill(' Friend@Example.com ');
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('friend@example.com로 초대해 뒀어요. 그 계정으로 로그인하면 초대가 보여요.');
    await expect(dialog.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
    await expect(dialog.getByText('friend@example.com', { exact: true })).toBeVisible();
    await expect(email).toHaveValue('');
    await closeSheet(owner.page);

    // 편집자: 알림 화면을 열면 받은 초대 카드가 보여요 (새로 연 직후의 토스트는 아래 fixme 테스트)
    await gotoInApp(member, '/notifications');
    await expect(member.page.getByRole('heading', { name: '함께 편집 초대' })).toBeVisible();
    await expect(member.page.getByText(`${OWNER_NAME}님이 초대했어요`)).toBeVisible();
    await expect(member.page.getByRole('button', { name: `${TRIP_NAME} 참여하기` })).toBeVisible();
    await expect(member.page.getByRole('button', { name: `${TRIP_NAME} 초대 거절` })).toBeVisible();
    await expect(accountButton(member.page)).toHaveAccessibleName(/안 읽은 알림 [1-9]\d*개$/);
    // 설정 › 계정·보안에도 같은 초대
    await gotoInApp(member, '/settings?tab=security');
    await expect(member.page.getByRole('heading', { name: '받은 초대' })).toBeVisible();
    await expect(member.page.getByRole('button', { name: `${TRIP_NAME} 참여하기` })).toBeVisible();
    await (await accountMenuItem(member.page, /^알림/)).click();
    await member.page.getByRole('button', { name: `${TRIP_NAME} 참여하기` }).click();
    await expect(member.page).toHaveURL(new RegExp(`/plan\\?trip=${TRIP_ID}$`));
    await expect(member.page.getByText(`'${TRIP_NAME}'에 참여했어요.`)).toBeVisible();
    await expect(collabButton(member.page)).toContainText('함께 편집 · 2명');

    // 소유자: 멤버 2명, 대기 중은 사라져요
    await expect(collabButton(owner.page)).toContainText('함께 편집 · 2명');
    const again = await openSheet(owner.page);
    await expect(again.getByRole('heading', { name: '멤버 2/10' })).toBeVisible();
    await expect(again.getByRole('heading', { name: /^대기 중/ })).toHaveCount(0);
    await closeSheet(owner.page);

    // 받은 초대는 거절도 할 수 있어요 (다른 이메일로 다시 초대 → 거절)
    const third = await openSide(browser, server, { id: '77777777-6666-4555-8444-333333333333', email: 'third@example.com', name: '셋째' });
    await openWith(third.page, 0);
    const again2 = await openSheet(owner.page);
    await again2.getByRole('textbox', { name: '이메일' }).fill('third@example.com');
    await again2.getByRole('button', { name: '추가', exact: true }).click();
    await expect(again2.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
    await again2.getByRole('button', { name: 'third@example.com 초대 취소' }).click();
    await expect(again2.getByRole('status')).toContainText('third@example.com 초대를 취소했어요.');
    await expect(again2.getByRole('heading', { name: /^대기 중/ })).toHaveCount(0);
    await again2.getByRole('button', { name: '되돌리기' }).click();
    await expect(again2.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
    await closeSheet(owner.page);
    await gotoInApp(third, '/notifications');
    await third.page.getByRole('button', { name: `${TRIP_NAME} 초대 거절` }).click();
    await expect(third.page.getByText('초대를 거절했어요.')).toBeVisible();
    await expect(third.page.getByRole('button', { name: `${TRIP_NAME} 참여하기` })).toHaveCount(0);
  });

  // 같이 편집이 켜질 때 내 id를 세션이 만들어진 뒤에 알려요(sync.ts startCollabFor) — 새로 열자마자도 받은 초대·닉네임 요청이 빠지지 않아요.
  test('새로 열자마자 받은 초대 토스트("함께 편집 초대가 1개 있어요.")와 종의 안 읽음 숫자가 보여요', async ({ browser, page, context }) => {
    const server = createCloudServer();
    const owner = await openOwner(page, context, server);
    const member = await openMember(browser, server);
    const dialog = await openSheet(owner.page);
    await dialog.getByRole('textbox', { name: '이메일' }).fill('friend@example.com');
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
    await openDebug(member.page, '/');
    await expect(member.page.getByText('함께 편집 초대가 1개 있어요.')).toBeVisible();
    await expect(member.page.getByRole('button', { name: '보기' })).toBeVisible();
    await expect(accountButton(member.page)).toHaveAccessibleName(/안 읽은 알림 1개$/);
  });

  // ───────────── 5. 편집자 제한과 나가기 ─────────────
  test('편집자는 삭제 대신 나가기: 나가면 기기에 "(내 사본)"이 남고 안내가 보이며, 소유자는 멤버 수가 줄어요', async ({ browser, page, context }) => {
    allowMemberConsole(/list_trip_members/); // 나간 뒤 멤버 목록 요청은 서버가 접근 없음(400)으로 답해요
    const { owner, member, server } = await joined(browser, page, context);
    // 소유자에게는 삭제, 편집자에게는 나가기
    await expect(owner.page.getByRole('button', { name: `${TRIP_NAME} 여행 삭제` })).toBeVisible();
    await expect(member.page.getByRole('button', { name: `${TRIP_NAME} 여행 삭제` })).toHaveCount(0);
    await expect(member.page.getByRole('button', { name: '삭제', exact: true })).toHaveCount(0);
    const leave = member.page.getByRole('button', { name: `${TRIP_NAME}에서 나가기` });
    await expect(leave).toBeVisible();
    // 편집 링크·이메일·멤버 빼기는 시트에 없어요
    const dialog = await openSheet(member.page);
    await expect(dialog.getByRole('button', { name: '편집 링크 만들기' })).toHaveCount(0);
    await expect(dialog.getByRole('textbox', { name: '이메일' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /빼기$/ })).toHaveCount(0);
    await expect(dialog).toContainText(`초대와 멤버 관리는 소유자 ${OWNER_NAME}님이 해요.`);
    await closeSheet(member.page);

    await leave.click();
    const confirm = member.page.getByRole('dialog', { name: '이 여행에서 나갈까요?' });
    await expect(confirm).toContainText(`'${COPY_NAME}'으로 남아요`);
    await confirm.getByRole('button', { name: '취소' }).click();
    await expect(confirm).toHaveCount(0);
    expect(member.cloud.find('/rest/v1/rpc/leave_trip')).toHaveLength(0);
    await leave.click();
    await confirm.getByRole('button', { name: '나가기' }).click();

    // 화면은 사본으로 옮겨지고(주소의 trip이 바뀜) 안내가 보여요
    await expect(member.page).not.toHaveURL(new RegExp(`trip=${TRIP_ID}$`));
    await expect(member.page).toHaveURL(/\/plan\?trip=/);
    await expect(member.page.getByText(COPY_NAME).first()).toBeVisible();
    await expect(member.page.getByRole('button', { name: '내 계정에 올리기' })).toBeVisible();
    await expect(member.page.getByRole('button', { name: /확인$/ }).first()).toBeVisible();
    // 사본은 클라우드에 올리지 않아요
    expect([...member.cloud.trips.keys()]).toEqual([]);
    expect(server.members.get(`${USER_ID}/${TRIP_ID}`)?.has(SECOND_USER.id)).toBe(false);
    // 기기에는 사본이 남아 있고, 같이 쓰는 칩은 없어요 (화면을 옮겨도 알림이 남도록 링크로 이동해요)
    await member.page.getByRole('link', { name: '내 여행', exact: true }).first().click();
    await expect(member.page.getByRole('main').getByText(COPY_NAME).first()).toBeVisible();
    await expect(member.page.getByRole('main').getByText('함께 편집', { exact: true })).toHaveCount(0);
    // 알림 화면의 "함께 편집" 카드에도 남아요 (확인을 누를 때까지)
    await (await accountMenuItem(member.page, /^알림/)).click();
    await expect(member.page.locator('#collab-notices')).toHaveText('함께 편집');
    await expect(member.page.getByText(`'${TRIP_NAME}'에서 나왔어요`)).toBeVisible();
    await expect(member.page.getByRole('button', { name: '내 계정에 올리기' }).first()).toBeVisible();

    // 소유자: 멤버 1/10, 버튼 글자도 원래대로
    const ownerSheet = await openSheet(owner.page);
    await expect(ownerSheet.getByRole('heading', { name: '멤버 1/10' })).toBeVisible();
    await expect(ownerSheet.getByRole('listitem')).toHaveCount(1);
    await closeSheet(owner.page);
    await expect(collabButton(owner.page)).not.toContainText('2명');
  });

  test('편집자 화면: 계획 머리·여행 카드에 "여행자님의 여행"이 보이고, 공유 일정으로 올리는 진입점이 없어요', async ({ browser, page, context }) => {
    const { owner, member } = await joined(browser, page, context);
    const ownerLine = `${OWNER_NAME}님의 여행`;
    // 계획 머리: 편집자에게만
    await expect(member.page.getByRole('main').getByText(ownerLine)).toBeVisible();
    await expect(owner.page.getByRole('main').getByText(/님의 여행$/)).toHaveCount(0);

    // 내 여행 카드: 메타 줄 끝 "· 여행자님의 여행", ⋯ 메뉴에 "공유" 없음 (소유자 메뉴에는 "공유"가 있고 이름 줄은 없어요)
    for (const side of [owner, member]) await side.page.getByRole('link', { name: '내 여행', exact: true }).first().click();
    const memberCard = member.page.getByRole('article', { name: TRIP_NAME });
    await expect(memberCard.getByText(ownerLine)).toBeVisible();
    const menuOf = async (side: Side) => {
      await side.page.getByRole('button', { name: `${TRIP_NAME} 더 보기` }).click();
      return side.page.getByRole('menu', { name: `${TRIP_NAME} 관리` });
    };
    const memberMenu = await menuOf(member);
    await expect(memberMenu.getByRole('menuitem', { name: '나가기' })).toBeVisible();
    await expect(memberMenu.getByRole('menuitem', { name: '공유' })).toHaveCount(0);
    await member.page.keyboard.press('Escape');
    const ownerCard = owner.page.getByRole('article', { name: TRIP_NAME });
    await expect((await menuOf(owner)).getByRole('menuitem', { name: '공유' })).toBeVisible();
    await owner.page.keyboard.press('Escape');
    await expect(ownerCard.getByText(/님의 여행$/)).toHaveCount(0);

    // 공유 미리보기: 소유자는 "이 일정 공유하기", 편집자는 안내만
    await gotoInApp(owner, `/shared/preview:${TRIP_ID}`);
    await expect(owner.page.getByRole('link', { name: '이 일정 공유하기' })).toBeVisible();
    await gotoInApp(member, `/shared/preview:${TRIP_ID}`);
    await expect(member.page.getByText('소유자만 공개할 수 있어요.')).toBeVisible();
    await expect(member.page.getByRole('link', { name: '이 일정 공유하기' })).toHaveCount(0);

    // 탐색 › 공유 일정 ?share=: 편집자 여행은 고를 수 없고 안내를 보여요
    await gotoInApp(member, `/explore?tab=shared&share=${TRIP_ID}`);
    await expect(member.page.getByText('그 여행은 소유자만 공개할 수 있어요. 내 여행을 골라 주세요.')).toBeVisible();
    await expect(member.page.getByRole('dialog', { name: '이 내용을 공유할까요?' })).toHaveCount(0);
    await expect(member.page.getByRole('list', { name: '내 여행' }).getByText(TRIP_NAME)).toHaveCount(0);
    expect(member.cloud.find('/rest/v1/rpc/publish_shared')).toHaveLength(0);
  });

  // ───────────── 6. 소유자가 빼면 ─────────────
  test('소유자가 멤버를 빼면 편집자 기기에는 "(내 사본)"과 안내가 남아요', async ({ browser, page, context }) => {
    allowMemberConsole(/list_trip_members/); // 빠진 뒤 멤버 목록 요청은 서버가 접근 없음(400)으로 답해요
    const { owner, member, server } = await joined(browser, page, context);
    const dialog = await openSheet(owner.page);
    await dialog.getByRole('button', { name: `${MEMBER_NAME} 빼기` }).click();
    const confirm = owner.page.getByRole('dialog', { name: `${MEMBER_NAME}님을 뺄까요?` });
    await expect(confirm).toContainText('사본으로 남아요');
    await confirm.getByRole('button', { name: '취소' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(dialog.getByRole('heading', { name: '멤버 2/10' })).toBeVisible();
    await dialog.getByRole('button', { name: `${MEMBER_NAME} 빼기` }).click();
    // 살아 있는 편집 링크가 있으면 "편집 링크도 끄기"가 기본으로 켜져 있어요(다시 들어오지 못하게)
    await expect(confirm.getByRole('checkbox', { name: /편집 링크도 끄기/ })).toBeChecked();
    await confirm.getByRole('button', { name: '빼기' }).click();
    await expect(dialog.getByRole('status')).toContainText(`${MEMBER_NAME}님을 빼고 편집 링크도 껐어요.`);
    await expect(dialog.getByRole('heading', { name: '멤버 1/10' })).toBeVisible();
    expect(server.members.get(`${USER_ID}/${TRIP_ID}`)?.has(SECOND_USER.id)).toBe(false);
    await closeSheet(owner.page);

    // 편집자는 새로고침 없이 그 여행을 보던 화면이 사본으로 바뀌어요
    await expect(member.page).not.toHaveURL(new RegExp(`trip=${TRIP_ID}$`));
    await expect(member.page).toHaveURL(/\/plan\?trip=/);
    await expect(member.page.getByText(COPY_NAME).first()).toBeVisible();
    await expect(member.page.getByRole('button', { name: '내 계정에 올리기' })).toBeVisible();
    await expect(member.page.getByRole('button', { name: `${COPY_NAME}에서 나가기` })).toHaveCount(0);
    expect([...member.cloud.trips.keys()]).toEqual([]);
    // 뺀 사람이 고친 내용은 소유자 쪽에 그대로, 그 뒤 편집자 기기의 변경은 서버로 가지 않아요
    expect(server.tripsOf(USER_ID).get(TRIP_ID)?.deleted_at).toBeNull();
    // 다시 초대하면 돌아올 수 있어요 (새 링크 → 같은 id가 아닌 사본과 겹치지 않고 참여)
    await expect(collabButton(owner.page)).not.toContainText('2명');
  });

  // ───────────── 7. 참여 오류 ─────────────
  test('참여 오류: 모양이 틀린 주소·없는 토큰·끝난(껐거나 기한 지난) 링크는 안내하고, 로그아웃 상태의 /join은 로그인 안내를 보여요', async ({ browser, page, context }) => {
    const server = createCloudServer();
    const owner = await openOwner(page, context, server);
    const member = await openMember(browser, server);

    // 모양이 틀린 주소는 서버에 묻지 않아요
    await member.page.goto('/join/abc');
    await expect(member.page.getByText('열 수 없는 초대예요', { exact: true })).toBeVisible();
    await expect(member.page.getByRole('link', { name: '홈으로' })).toBeVisible();
    expect(member.cloud.find('/rest/v1/rpc/get_trip_invite')).toHaveLength(0);
    // 모양은 맞지만 없는 토큰
    await gotoInApp(member, `/join/${'a'.repeat(64)}`);
    await expect(member.page.getByText('열 수 없는 초대예요', { exact: true })).toBeVisible();
    await expect(member.page.getByText('이 기기의 기록은 그대로예요.')).toBeVisible();
    await expect.poll(() => member.cloud.find('/rest/v1/rpc/get_trip_invite').length).toBe(1);

    // 기한이 지난 링크
    const url = await createLink(owner);
    await closeSheet(owner.page);
    const invite = server.invites.find((item) => item.kind === 'link' && item.token === url.split('/').pop());
    expect(invite).toBeTruthy();
    invite!.expires_at = '2020-01-01T00:00:00.000Z';
    await gotoInApp(member, joinPathOf(url));
    await expect(member.page.getByText('끝난 초대예요', { exact: true })).toBeVisible();
    await expect(member.page.getByRole('button', { name: '참여하기' })).toHaveCount(0);
    // 새 링크를 만들었다가 소유자가 끄면 역시 끝난 초대예요
    invite!.expires_at = new Date(Date.now() + 86_400_000).toISOString();
    const dialog = await openSheet(owner.page);
    await dialog.getByRole('button', { name: '링크 끄기' }).click();
    await expect(dialog.getByRole('status')).toContainText('편집 링크를 껐어요. 이미 참여한 사람은 그대로예요.');
    await expect(dialog.getByRole('button', { name: '편집 링크 만들기' })).toBeVisible();
    await closeSheet(owner.page);
    await gotoInApp(member, joinPathOf(url));
    await expect(member.page.getByText('끝난 초대예요', { exact: true })).toBeVisible();
    expect(server.members.get(`${USER_ID}/${TRIP_ID}`)?.has(SECOND_USER.id) ?? false).toBe(false);

    // 로그아웃 상태(첫 실행 기기): 첫 실행 로그인 화면으로 보내지 않고, 로그인 안내를 보여요
    await openSheet(owner.page).then((open) => open.getByRole('button', { name: '편집 링크 만들기' }).click());
    const liveUrl = await sheet(owner.page).getByRole('textbox', { name: '편집 링크' }).inputValue();
    await closeSheet(owner.page);
    const guest = await openSide(browser, server, { ...SECOND_USER, name: MEMBER_NAME }, { signedIn: false, firstRun: true, oauthReturn: true });
    await guest.page.goto(joinPathOf(liveUrl));
    await expect(guest.page.getByText('함께 편집 초대를 받았어요', { exact: true })).toBeVisible();
    await expect(guest.page).toHaveURL(new RegExp(`/join/[0-9a-f]{64}$`));
    await expect(guest.page.getByText('초대를 열려면 로그인해 주세요. 로그인하면 이 화면으로 돌아와요.')).toBeVisible();
    const login = guest.page.getByRole('link', { name: '로그인하고 초대 보기' });
    await expect(login).toBeVisible();
    await expect(guest.page.getByRole('link', { name: '나중에 할게요' })).toBeVisible();
    expect(await guest.page.evaluate(() => localStorage.getItem('ttotteona:login-later'))).toBeNull();
    expect(guest.cloud.find('/rest/v1/rpc/get_trip_invite')).toHaveLength(0);
    // 로그인을 누르면 돌아올 주소를 기억하고 /auth로 가요. 로그인을 마치면 이 초대 화면으로 돌아와요
    await login.click();
    await expect(guest.page).toHaveURL(/\/auth/);
    expect(await guest.page.evaluate(() => localStorage.getItem('ttotteona:login-return'))).toContain(joinPathOf(liveUrl));
    await guest.page.getByRole('button', { name: '구글로 계속하기' }).click();
    await expect(guest.page).toHaveURL(new RegExp(`${joinPathOf(liveUrl)}$`));
    await expect(guest.page.getByRole('heading', { name: TRIP_NAME })).toBeVisible();
    await expect(guest.page.getByRole('button', { name: '참여하기' })).toBeVisible();
  });

  // ───────────── 알려진 결함 (test.fail: 고쳐지면 "예상과 달리 통과"로 알려 주니 그때 test.fail을 지워요) ─────────────

  // 스스로 나가면 알림은 "나왔어요" 하나예요: 실시간 신호로 판이 먼저 알아채도 나가는 중(beginLeave)이면 이유가 left로 같은 사본을 가리켜요.
  test('편집자가 나가면 알림은 "나왔어요" 하나만 남아요', async ({ browser, page, context }) => {
    allowMemberConsole(/list_trip_members/);
    const { member } = await joined(browser, page, context);
    await member.page.getByRole('button', { name: `${TRIP_NAME}에서 나가기` }).click();
    await member.page.getByRole('dialog', { name: '이 여행에서 나갈까요?' }).getByRole('button', { name: '나가기' }).click();
    await expect(member.page.getByText(COPY_NAME).first()).toBeVisible();
    await (await accountMenuItem(member.page, /^알림/)).click();
    await expect(member.page.locator('section[aria-labelledby="collab-notices"]').getByRole('listitem')).toHaveCount(1);
  });

  test('알려진 결함: 멤버 빼기 아이콘 버튼도 390px에서 44px 이상이에요', async ({ browser, page, context }) => {
    test.skip(!isMobile(), '390px 전용 점검이에요');
    const { owner } = await joined(browser, page, context);
    const dialog = await openSheet(owner.page);
    const box = await dialog.getByRole('button', { name: `${MEMBER_NAME} 빼기` }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  });

  // ───────────── 8. 접근성·좁은 화면 ─────────────
  for (const scheme of ['light', 'dark'] as const) {
    test(`a11y: 함께 편집 시트(소유자·편집자)와 /join 미리보기·오류·로그아웃 — axe 심각·치명 0 (${scheme})`, async ({ browser, page, context }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const server = createCloudServer();
      const owner = await openOwner(page, context, server);
      const member = await openMember(browser, server);
      await member.page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await expect(owner.page.locator('html')).toHaveAttribute('data-theme', scheme);

      // /join 미리보기 (참여 전, 닉네임 칸 포함)
      const dialog = await openSheet(owner.page);
      await dialog.getByRole('textbox', { name: '이메일' }).fill('later@example.com');
      await dialog.getByRole('button', { name: '추가', exact: true }).click();
      await expect(dialog.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
      await dialog.getByRole('button', { name: '편집 링크 만들기' }).click();
      const url = await dialog.getByRole('textbox', { name: '편집 링크' }).inputValue();
      await expect(dialog).toContainText('편집 링크');
      expect(await serious(owner.page)).toEqual([]); // 소유자 시트: 링크·이메일·대기 중·멤버 1명
      await closeSheet(owner.page);

      await gotoInApp(member, joinPathOf(url));
      await expect(member.page.getByRole('heading', { name: TRIP_NAME })).toBeVisible();
      await expect(member.page.getByRole('button', { name: '참여하기' })).toBeVisible();
      await settled(member.page);
      expect(await serious(member.page)).toEqual([]);
      await member.page.getByRole('button', { name: '참여하기' }).click();
      await expect(member.page).toHaveURL(/\/plan\?trip=/);
      await expect(collabButton(owner.page)).toContainText('함께 편집 · 2명');

      // 소유자 시트 (멤버 2명) · 편집자 시트
      const ownerSheet = await openSheet(owner.page);
      await expect(ownerSheet.getByRole('heading', { name: '멤버 2/10' })).toBeVisible();
      await settled(owner.page);
      expect(await serious(owner.page)).toEqual([]);
      await closeSheet(owner.page);
      const memberSheet = await openSheet(member.page);
      await expect(memberSheet.getByRole('heading', { name: '멤버 2/10' })).toBeVisible();
      await settled(member.page);
      expect(await serious(member.page)).toEqual([]);
      await closeSheet(member.page);

      // 오류 화면과 로그아웃 화면
      await gotoInApp(member, `/join/${'c'.repeat(64)}`);
      await expect(member.page.getByText('열 수 없는 초대예요', { exact: true })).toBeVisible();
      await settled(member.page);
      expect(await serious(member.page)).toEqual([]);
      const guest = await openSide(browser, server, SECOND_USER, { signedIn: false });
      await guest.page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await guest.page.goto(`/join/${'d'.repeat(64)}`);
      await expect(guest.page.getByText('함께 편집 초대를 받았어요', { exact: true })).toBeVisible();
      await settled(guest.page);
      expect(await serious(guest.page)).toEqual([]);
    });
  }

  test('좁은 화면(390px): 시트·/join에 가로 스크롤이 없고, 시트 안 버튼·입력은 44px 이상이에요', async ({ browser, page, context }) => {
    test.skip(!isMobile(), '390px 전용 점검이에요');
    const server = createCloudServer();
    const owner = await openOwner(page, context, server);
    const member = await openMember(browser, server);

    const dialog = await openSheet(owner.page);
    await dialog.getByRole('textbox', { name: '이메일' }).fill('a-very-long-address-for-wrapping@example-long-domain.com');
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: '대기 중 1' })).toBeVisible();
    await dialog.getByRole('button', { name: '편집 링크 만들기' }).click();
    const url = await dialog.getByRole('textbox', { name: '편집 링크' }).inputValue();
    await expect(dialog.getByRole('button', { name: '링크 복사' })).toBeVisible();
    await expectNoHorizontalScroll(owner.page, dialog);
    await expectTargets(dialog);

    await closeSheet(owner.page);
    await gotoInApp(member, joinPathOf(url));
    await expect(member.page.getByRole('button', { name: '참여하기' })).toBeVisible();
    await expectNoHorizontalScroll(member.page, member.page.locator('main'));
    await expectTargets(member.page.locator('main'));
    await member.page.getByRole('button', { name: '참여하기' }).click();
    await expect(collabButton(owner.page)).toContainText('함께 편집 · 2명');

    // 멤버가 있는 소유자 시트와 편집자 시트
    const withMember = await openSheet(owner.page);
    await expect(withMember.getByRole('button', { name: `${MEMBER_NAME} 빼기` })).toBeVisible();
    await expectNoHorizontalScroll(owner.page, withMember);
    await expectTargets(withMember, { skip: /빼기$/ }); // 빼기 아이콘 버튼은 아래 알려진 결함 테스트가 따로 봐요
    await closeSheet(owner.page);
    const editorSheet = await openSheet(member.page);
    await expect(editorSheet.getByRole('button', { name: '이 여행에서 나가기' })).toBeVisible();
    await expectNoHorizontalScroll(member.page, editorSheet);
    await expectTargets(editorSheet);
  });

async function settled(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function serious(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ rule: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.failureSummary?.split('\n').slice(0, 3).join(' | ') })) }));
}

async function expectNoHorizontalScroll(page: Page, scope: Locator): Promise<void> {
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
  expect(widths.doc, `문서 가로 스크롤 (scrollWidth ${widths.doc} > ${widths.view})`).toBeLessThanOrEqual(widths.view);
  const inner = await scope.evaluate((node) => {
    const own = { scroll: node.scrollWidth, client: node.clientWidth };
    const wide = [...node.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.clientWidth > 0).map((el) => `${el.tagName}.${el.className}`.slice(0, 80));
    return { own, wide: wide.slice(0, 5) };
  });
  expect(inner.own.scroll, `영역 가로 스크롤: ${JSON.stringify(inner)}`).toBeLessThanOrEqual(inner.own.client);
}

/** 보이는 버튼·입력·링크의 높이가 44px 이상인지 (본문 속 링크는 제외) */
async function expectTargets(scope: Locator, options: { skip?: RegExp } = {}): Promise<void> {
  const small = await scope.evaluate((node, skipSource) => {
    const skip = skipSource ? new RegExp(skipSource) : null;
    const out: string[] = [];
    for (const el of node.querySelectorAll<HTMLElement>('button, input:not([type="hidden"]), select, textarea, a.button, [role="button"]')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? el.getAttribute('name') ?? '').trim().slice(0, 30);
      if (skip && skip.test(name)) continue;
      if (rect.height < 43.5 || rect.width < 43.5) out.push(`${el.tagName} "${name}" ${Math.round(rect.width)}x${Math.round(rect.height)}`);
    }
    return out;
  }, options.skip?.source ?? null);
  expect(small, '44px 미만 누르는 영역').toEqual([]);
}
