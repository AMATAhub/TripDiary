/**
 * 로그인 개편(외부 계정 로그인) — 클라우드 빌드가 필요해서 npm run e2e:cloud 로만 돌아요(playwright.cloud.config.ts, 이름이 *.cloud.spec.ts인 이유).
 * 서버는 tests/e2e/cloud-mock.ts의 가짜예요. 앱 연결은 addInitScript로 흉내 내요(window.TripDiaryApp + ReactNativeWebView.postMessage 감시).
 * 클라우드 없는 빌드에서 /가 바뀌지 않는 것은 prd-identity.spec.ts(AC-ID2-1)가 봐요.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { lowContrastTextScrolled } from './contrast';
import { expect, settleLayout, test } from './fixtures';
import { CLOUD_ORIGIN, USER_EMAIL, mockCloud } from './cloud-mock';

const CANCEL_TEXT = '로그인을 취소했어요. 기기에 저장된 기록은 그대로예요.';
const accountCard = (page: Page) => page.locator('[aria-labelledby="set-account"]');
const isMobile = () => test.info().project.name === 'mobile';

interface Posted {
  type: string;
  id: string;
  url?: string;
}

/** 앱 안 WebView 흉내: 앱이 넣어 주는 window.TripDiaryApp와, 웹이 보낸 메시지를 모으는 ReactNativeWebView.postMessage */
async function fakeApp(page: Page, platform: 'ios' | 'android'): Promise<void> {
  await page.addInitScript((value) => {
    const w = window as unknown as Record<string, unknown>;
    w.TripDiaryApp = { bridge: 1, platform: value, capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };
    const posted: unknown[] = [];
    w.__posted = posted;
    w.ReactNativeWebView = { postMessage: (text: string) => posted.push(JSON.parse(text)) };
  }, platform);
}

const posted = (page: Page) => page.evaluate(() => (window as unknown as { __posted: Posted[] }).__posted);

test.describe('첫 실행 로그인 화면', () => {
  test('로그아웃 상태로 /를 열면 한 번만 /auth?welcome=1로 바뀌고, 나중에 할게요는 새로고침해도 유지돼요', async ({ page, context }) => {
    await mockCloud(context, { firstRun: true });
    await page.goto('/');
    await expect(page).toHaveURL(/\/auth\?welcome=1$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('어느 기기에서든 여행을 이어 써요');

    // 한 번 보여 준 순간 본 것으로 쳐요: 다시 /를 열어도 바뀌지 않아요
    await page.goto('/');
    await expect(page.locator('#main')).toBeVisible();
    await settleLayout(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ttotteona:login-later'))).toBe('1');
    await expect(page).toHaveURL(/\/$/);
  });

  test('나중에 할게요: 돌아갈 곳(/)으로 가고 기기에 남아 새로고침해도 다시 안 나와요', async ({ page, context }) => {
    await mockCloud(context, { firstRun: true });
    await page.goto('/');
    await expect(page).toHaveURL(/\/auth\?welcome=1$/);
    await page.evaluate(() => localStorage.removeItem('ttotteona:login-later')); // 화면이 이미 본 것으로 쳤어도, 버튼이 다시 남기는지 보려고 지워요
    await page.getByRole('button', { name: '나중에 할게요' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ttotteona:login-later'))).toBe('1');
    await page.reload();
    await expect(page.locator('#main')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1, name: '어느 기기에서든 여행을 이어 써요' })).toHaveCount(0);
  });

  for (const path of ['/shared/abcdefghijklmnop', '/join/abcdefghijklmnop', '/terms', '/privacy', '/account-deletion', '/support', '/trips']) {
    test(`${path}로 들어오면 첫 실행 로그인 화면으로 바꾸지 않고, 본 것으로도 치지 않아요`, async ({ page, context }) => {
      await mockCloud(context, { firstRun: true });
      await page.goto(path);
      await expect(page.locator('#main')).toBeVisible();
      await settleLayout(page);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      expect(await page.evaluate(() => localStorage.getItem('ttotteona:login-later'))).toBeNull();
      // 그래도 /로 들어오면 그때는 보여 줘요
      await page.goto('/');
      await expect(page).toHaveURL(/\/auth\?welcome=1$/);
    });
  }
});

test.describe('로그인 화면 /auth', () => {
  test('버튼 순서는 카카오 · 구글 · Apple, 이메일 칸은 없어요', async ({ page, context }) => {
    await mockCloud(context);
    await page.goto('/auth');
    const group = page.getByRole('group', { name: '로그인 방법' });
    await expect(group.getByRole('button')).toHaveText(['카카오로 계속하기', '구글로 계속하기', 'Apple로 계속하기']);
    await expect(page.getByLabel('이메일')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '나중에 할게요' })).toBeVisible();
    await expect(page.getByText('로그인하면 이용약관과 개인정보 처리방침에 동의하게 돼요.')).toBeVisible();
  });

  test('브라우저에서 카카오로 계속하기: Supabase 인증 주소(provider=kakao)로 가고 redirect_to는 /auth예요', async ({ page, context }) => {
    const cloud = await mockCloud(context);
    await page.goto('/auth');
    const origin = new URL(page.url()).origin;
    await page.getByRole('button', { name: '카카오로 계속하기' }).click();
    await page.waitForURL(`${CLOUD_ORIGIN}/auth/v1/authorize**`);
    const authorize = new URL(page.url());
    expect(authorize.searchParams.get('provider')).toBe('kakao');
    const redirect = authorize.searchParams.get('redirect_to') ?? '';
    expect(redirect.endsWith('/auth')).toBe(true);
    expect(redirect).toBe(`${origin}/auth`);
    expect(authorize.searchParams.get('code_challenge')).toBeTruthy();
    expect(cloud.find('/auth/v1/authorize')).toHaveLength(1); // 가짜 서버가 받았을 뿐, 실제 네트워크로는 나가지 않아요
  });

  test('앱 안(가짜 연결): 구글을 누르면 auth.openExternal_v1 한 건만 보내고 페이지는 옮기지 않아요, 취소하면 안내하고 버튼을 다시 켜요', async ({ page, context }) => {
    const cloud = await mockCloud(context);
    await fakeApp(page, 'ios');
    await page.goto('/auth');
    const buttons = page.getByRole('group', { name: '로그인 방법' }).getByRole('button');
    await expect(buttons).toHaveText(['카카오로 계속하기', '구글로 계속하기', 'Apple로 계속하기']);
    await page.getByRole('button', { name: '구글로 계속하기' }).click();
    await expect(page.locator('#auth-message')).toContainText('구글 로그인 화면을 여는 중이에요');
    await expect(page.getByRole('button', { name: '카카오로 계속하기' })).toBeDisabled();

    await expect.poll(async () => (await posted(page)).length).toBe(1);
    const [message] = await posted(page);
    expect(message?.type).toBe('auth.openExternal_v1');
    expect(message?.id).toMatch(/^[0-9a-f]{32}$/);
    const url = new URL(message?.url ?? '');
    expect(url.origin).toBe(CLOUD_ORIGIN);
    expect(url.pathname).toBe('/auth/v1/authorize');
    expect(url.searchParams.get('provider')).toBe('google');
    expect(url.searchParams.get('redirect_to')).toBe('tripdiary://auth');
    expect(new URL(page.url()).pathname).toBe('/auth'); // 앱 안에서는 페이지를 옮기지 않아요(시스템 인증 창이 열려요)
    expect(cloud.find('/auth/v1/authorize')).toHaveLength(0);

    await page.evaluate((id) => (window as unknown as { TripDiaryBridge: { receive: (value: unknown) => void } }).TripDiaryBridge.receive({ type: 'auth.result_v1', id, ok: false, reason: 'cancel' }), message?.id);
    await expect(page.locator('#auth-message')).toHaveText(CANCEL_TEXT);
    await expect(page.getByRole('alert')).toHaveCount(0); // 취소는 오류 색 없이 안내로만
    for (const name of ['카카오로 계속하기', '구글로 계속하기', 'Apple로 계속하기']) await expect(page.getByRole('button', { name })).toBeEnabled();
    await expect(page.getByRole('button', { name: '구글로 계속하기' })).toBeFocused();
    expect(await posted(page)).toHaveLength(1);
    expect(cloud.find('/auth/v1/authorize')).toHaveLength(0);
  });

  test('안드로이드 앱 안에서는 Apple 버튼을 그리지 않아요(카카오·구글 둘)', async ({ page, context }) => {
    await mockCloud(context);
    await fakeApp(page, 'android');
    await page.goto('/auth');
    await expect(page.getByRole('group', { name: '로그인 방법' }).getByRole('button')).toHaveText(['카카오로 계속하기', '구글로 계속하기']);
    await expect(page.getByRole('button', { name: /Apple/ })).toHaveCount(0);
  });

  test('구글로 로그인을 마치면(가짜 서버가 /auth?code=로 돌려보냄) 돌아갈 화면으로 가고 헤더·설정에 계정이 보여요', async ({ page, context }) => {
    const cloud = await mockCloud(context, { oauthReturn: true });
    if (isMobile()) {
      await page.goto('/profile');
      await page.locator('[aria-labelledby="profile-account"]').getByRole('link', { name: '로그인', exact: true }).click();
    } else {
      await page.goto('/stats');
      await page.getByRole('banner').getByRole('link', { name: '로그인', exact: true }).click();
    }
    await expect(page).toHaveURL(/\/auth$/);
    await page.getByRole('button', { name: '구글로 계속하기' }).click();
    await expect(page).toHaveURL(isMobile() ? /\/profile$/ : /\/stats$/); // 로그인을 시작한 화면으로 돌아와요
    await expect(page.getByText('구글로 로그인했어요.')).toBeVisible();
    expect(cloud.oauthProvider).toBe('google');
  });
});

test.describe('계정 입구', () => {
  test('데스크톱: 로그아웃이면 로고 오른쪽에 로그인 버튼, 로그인하면 계정 알약(누르면 설정 › 계정·보안)', async ({ page, context }) => {
    test.skip(isMobile(), '768px 이상에서만 헤더에 계정 자리가 있어요(휴대폰은 프로필 입구)');
    await mockCloud(context);
    await page.goto('/trips');
    const header = page.getByRole('banner');
    const login = header.getByRole('link', { name: '로그인', exact: true });
    await expect(login).toBeVisible();
    await expect(login).toContainText('로그인');
    const logo = await header.getByRole('link', { name: 'TripDiary 홈' }).boundingBox();
    const box = await login.boundingBox();
    expect(logo && box && box.x >= logo.x + logo.width - 1 && box.x - (logo.x + logo.width) < 40).toBe(true);
    expect(logo && box && Math.abs(box.y + box.height / 2 - (logo.y + logo.height / 2)) < 12).toBe(true);
    await login.click();
    await expect(page).toHaveURL(/\/auth$/);
    await expect(page.getByRole('banner').getByRole('link', { name: '로그인', exact: true })).toHaveCount(0); // /auth에서는 숨겨요
  });

  test('데스크톱: 로그인 뒤 계정 알약 옆 "로그아웃"을 누르면 로그아웃되고 그 자리가 "로그인"으로 바뀌어요', async ({ page, context }) => {
    test.skip(isMobile(), '768px 이상에서만 헤더에 계정 자리가 있어요(휴대폰은 프로필 계정 카드)');
    await mockCloud(context, { signedIn: true, provider: 'google' });
    await page.goto('/trips');
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: /^계정: .+, 구글로 로그인됨$/ })).toBeVisible();
    await header.getByRole('button', { name: '로그아웃' }).click();
    await expect(header.getByRole('link', { name: '로그인', exact: true })).toBeVisible();
    await expect(header.getByRole('button', { name: '로그아웃' })).toHaveCount(0);
  });

  test('데스크톱: 로그인한 상태에서는 계정 알약이 보이고 누르면 설정 › 계정·보안으로 가요', async ({ page, context }) => {
    test.skip(isMobile(), '768px 이상에서만 헤더에 계정 자리가 있어요');
    await mockCloud(context, { signedIn: true, provider: 'kakao' });
    await page.goto('/trips');
    const pill = page.getByRole('banner').getByRole('link', { name: /^계정: .+, 카카오로 로그인됨$/ });
    await expect(pill).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: '로그인', exact: true })).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('link', { name: '프로필' })).toBeVisible(); // 오른쪽 프로필은 그대로 "프로필"
    await pill.click();
    await expect(page).toHaveURL(/\/settings\?tab=security$/);
  });

  test('휴대폰(390px): 헤더에 로그인 자리가 없고, 프로필 아이콘 → 프로필의 계정 카드에서 로그인해요', async ({ page, context }) => {
    test.skip(!isMobile(), '390px 전용');
    await mockCloud(context);
    await page.goto('/trips');
    await expect(page.getByRole('banner').getByRole('link', { name: '로그인', exact: true })).toBeHidden();
    await page.getByRole('banner').getByRole('link', { name: '프로필', exact: true }).click();
    await expect(page).toHaveURL(/\/profile$/);
    const card = page.locator('[aria-labelledby="profile-account"]');
    await expect(card).toContainText('로그인하면 다른 기기에서도 기록을 이어 써요.');
    await card.getByRole('link', { name: '로그인', exact: true }).click();
    await expect(page).toHaveURL(/\/auth$/);
  });

  test('휴대폰(390px): 로그인하면 프로필 아이콘 이름이 "프로필, 카카오로 로그인됨"이고 계정 카드에 계정 줄과 계정·보안 링크가 보여요', async ({ page, context }) => {
    test.skip(!isMobile(), '390px 전용');
    await mockCloud(context, { signedIn: true, provider: 'kakao' });
    await page.goto('/trips');
    await page.getByRole('banner').getByRole('link', { name: '프로필, 카카오로 로그인됨' }).click();
    const card = page.locator('[aria-labelledby="profile-account"]');
    await expect(card).toContainText(`카카오 · ${USER_EMAIL}`);
    await card.getByRole('link', { name: '계정·보안' }).click();
    await expect(page).toHaveURL(/\/settings\?tab=security$/);
  });

  test('설정 › 계정·보안 계정 줄: 로그인 전에는 안내와 로그인 링크, 누르면 /auth에서 나중에 할게요로 설정 화면에 돌아와요', async ({ page, context }) => {
    await mockCloud(context);
    await page.goto('/settings?tab=security');
    await expect(accountCard(page)).toContainText('로그인 전');
    await expect(accountCard(page)).toContainText('로그인하지 않아도 모든 기능을 쓸 수 있어요. 기록은 이 기기에 저장돼요.');
    await accountCard(page).getByRole('link', { name: '로그인', exact: true }).click();
    await expect(page).toHaveURL(/\/auth$/);
    await page.getByRole('button', { name: '나중에 할게요' }).click();
    await expect(page).toHaveURL(/\/settings\?tab=security$/); // 로그인을 시작한 설정 화면으로 돌아와요
  });

  test('설정 › 계정·보안: 로그인한 계정 줄에 제공자와 이메일이 보여요', async ({ page, context }) => {
    await mockCloud(context, { signedIn: true, provider: 'kakao' });
    await page.goto('/settings?tab=security');
    await expect(accountCard(page).getByText('로그인됨', { exact: true })).toBeVisible();
    await expect(accountCard(page)).toContainText('로그인한 계정');
    await expect(accountCard(page)).toContainText(`카카오 · ${USER_EMAIL}`);
    await expect(accountCard(page).getByRole('button', { name: '로그아웃' })).toBeVisible();
  });
});

test.describe('로그인 화면 접근성·대비', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`/auth ${scheme}: axe 심각·치명 0건, 글자 대비 미달 0건`, async ({ page, context }) => {
      await mockCloud(context);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/auth');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(page.getByRole('button', { name: 'Apple로 계속하기' })).toBeEnabled();
      await settleLayout(page);
      const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .exclude('[data-debug-root]')
        .analyze();
      const serious = results.violations
        .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
        .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
      expect(serious).toEqual([]);
      expect(await lowContrastTextScrolled(page)).toEqual([]);
    });
  }
});
