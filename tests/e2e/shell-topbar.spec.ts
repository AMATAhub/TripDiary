/**
 * 상단 바(프로필(계정 메뉴, 맨 위 알림) · 화면 테마 · 설정), 독립 프로필·알림 화면, 알림 설정 스위치, 모바일 하단 메뉴 글자 (4.5회차 §1·§6).
 */
import type { Page } from '@playwright/test';
import { accountButton, accountMenuItem, expect, flushStore, openWith, test } from './fixtures';

const isMobile = (name: string) => name === 'mobile';

function header(page: Page) {
  return page.locator('header').first();
}

function themeButton(page: Page) {
  return page.getByRole('button', { name: /^(다크|라이트) 모드로 바꾸기$/ });
}

/** 계정 메뉴 맨 위 "알림" (메뉴가 닫혀 있으면 열어요) */
function bell(page: Page) {
  return accountMenuItem(page, /^알림( \(안 읽음 \d+개\))?$/);
}

type Box = { name: string; x: number; y: number; w: number; h: number };

/** 상단 바의 버튼·링크 상자들 (보이는 것만) */
async function topBoxes(page: Page): Promise<Box[]> {
  return header(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>(':scope > a, nav a, [class*="actions"] a, [class*="actions"] button')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '', x: r.left, y: r.top, w: r.width, h: r.height };
      })
      .filter((b) => b.w > 0 && b.h > 0),
  );
}

function overlaps(boxes: Box[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) out.push(`${a.name} ↔ ${b.name}`);
    }
  }
  return out;
}

test.describe('상단 바', () => {
  // 프로필 이름 칸이 바로 보이는 옛 디자인으로 재요
  test.use({ parts: { 'profile.body': 'classic' } });
  test('순서는 프로필 · 화면 테마 · 설정이고(알림 종은 프로필 메뉴 안), 서로 겹치지 않아요', async ({ page }, testInfo) => {
    const widths = isMobile(testInfo.project.name) ? [390, 360] : [1280, 1024, 800];
    await openWith(page, 4, '/');
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      const profile = await accountButton(page).boundingBox();
      const theme = await themeButton(page).boundingBox();
      const settings = await page.getByRole('link', { name: '설정', exact: true }).boundingBox();
      expect([profile, theme, settings].every(Boolean), `${width}px: 세 버튼이 모두 보여요`).toBe(true);
      await expect(page.getByRole('banner').getByRole('link', { name: /^알림/ }), `${width}px: 따로 있는 종 버튼은 없어요`).toHaveCount(0);
      const xs = [profile!, theme!, settings!].map((b) => b.x);
      expect(xs, `${width}px 순서`).toEqual([...xs].sort((a, b) => a - b));
      expect(overlaps(await topBoxes(page)), `${width}px 겹침`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px 가로 스크롤`).toBeLessThanOrEqual(width);
      if (isMobile(testInfo.project.name)) for (const box of [profile!, theme!, settings!]) expect(box.height, `${width}px 터치 영역`).toBeGreaterThanOrEqual(44);
    }
  });

  test('프로필 버튼 메뉴: 맨 위 "알림"은 /notifications, "프로필"은 /profile 로 가요', async ({ page }) => {
    await openWith(page, 4, '/');
    await expect((await accountMenuItem(page, /.+/)).first()).toHaveAccessibleName(/^알림/);
    await (await accountMenuItem(page, '프로필')).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '이름', exact: true })).toBeVisible();
    await (await bell(page)).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByRole('heading', { level: 1, name: '알림' })).toBeVisible();
  });
});

test.describe('화면 테마 버튼', () => {
  test('한 번 누르면 라이트 ↔ 다크로 바뀌고, 이름은 누르면 일어날 일을 말해요', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openWith(page, 0, '/');
    const button = themeButton(page);
    await expect(button).toHaveAccessibleName('다크 모드로 바꾸기');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await button.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(button).toHaveAccessibleName('라이트 모드로 바꾸기');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await button.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(button).toHaveAccessibleName('다크 모드로 바꾸기');
  });

  test('기기가 다크이고 기기 설정 따르기 상태에서 누르면 라이트로 가요', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openWith(page, 0, '/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(themeButton(page)).toHaveAccessibleName('라이트 모드로 바꾸기');
    await themeButton(page).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('설정의 화면 테마는 세 가지이고 상단 버튼과 같은 값이에요. 이번 방문 동안 남고 새로고침해도 유지돼요', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openWith(page, 0, '/settings?tab=general');
    const radios = page.getByRole('radiogroup', { name: '화면 테마' });
    await expect(radios.getByRole('radio')).toHaveText(['라이트', '다크', '기기 설정 따르기']);
    await expect(radios.getByRole('radio', { name: '기기 설정 따르기' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('로그인하지 않으면 다음 방문 때 기기 설정으로 돌아가요.')).toBeVisible();

    await radios.getByRole('radio', { name: '다크' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(themeButton(page)).toHaveAccessibleName('라이트 모드로 바꾸기');

    // 상단 버튼으로 바꾸면 설정의 선택도 따라와요
    await themeButton(page).click();
    await expect(radios.getByRole('radio', { name: '라이트' })).toHaveAttribute('aria-checked', 'true');

    // 같은 방문(같은 탭)에서는 새로고침·화면 이동 뒤에도 남아요
    await radios.getByRole('radio', { name: '다크' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await (await accountMenuItem(page, '프로필')).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('새 방문(새 브라우저 창)은 저장된 값과 상관없이 기기 설정을 따라요. 선택은 저장소에 쓰지 않아요', async ({ page, browser }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openWith(page, 0, '/');
    await themeButton(page).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await flushStore(page);
    // 저장된 설정에는 테마가 들어가지 않아요
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { theme: string } } } } }).__ttotteona.store.getState().preferences.theme)).toBe('system');

    for (const scheme of ['dark', 'light'] as const) {
      const context = await browser.newContext({ colorScheme: scheme });
      try {
        const fresh = await context.newPage();
        await fresh.goto('/');
        await expect(fresh.locator('html')).toHaveAttribute('data-theme', scheme);
      } finally {
        await context.close();
      }
    }
  });
});

test.describe('독립 프로필 화면', () => {
  // 프로필 이름 칸이 바로 보이는 옛 디자인으로 재요
  // 설정 가로 탭(옛 메뉴)도 옛 디자인으로 고정해요. 새 디자인 폰 목록은 stage8-tripi.spec.ts
  test.use({ parts: { 'profile.body': 'classic', 'settings.nav': 'classic' } });
  test('예전 주소 /settings?tab=profile 은 /profile 로 바뀌고, 설정에는 프로필 탭이 없어요', async ({ page }) => {
    await openWith(page, 4, '/settings?tab=profile');
    await expect(page).toHaveURL(/\/profile(\?|$)/);
    await expect(page.getByRole('heading', { level: 1, name: '프로필' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '이름' })).toBeVisible();
    await expect(page.getByRole('button', { name: '프로필 사진 바꾸기' })).toBeVisible();
    await expect(page.getByRole('button', { name: '변경 적용' })).toBeEnabled();
    // 테마·데이터 관리는 프로필에 없고 설정에 있어요
    await expect(page.getByRole('radiogroup', { name: '화면 테마' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '빈 여행장으로 초기화' })).toHaveCount(0);

    await page.getByRole('link', { name: '설정', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByRole('tab', { name: '화면·데이터' }).click();
    await expect(page.getByRole('button', { name: '빈 여행장으로 초기화' })).toBeVisible();
    await expect(page.getByRole('button', { name: '앱에 저장한 사진 모두 지우기' })).toBeVisible();
    await page.goto('/settings?tab=nope');
    await expect(page.getByRole('tab', { selected: true })).toHaveText('권한');
    await page.getByRole('link', { name: '설정', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    const tabs = page.getByRole('tablist', { name: '설정 메뉴' }).getByRole('tab');
    await expect(tabs).toHaveText(['권한', '알림 설정', '화면·데이터', '디자인', '계정·보안', '도움말']);
    await expect(page.getByRole('tab', { selected: true })).toHaveText('권한');
  });
});

test.describe('알림 설정과 받은 알림', () => {
  // 꺼짐 화면의 "알림 설정 열기"(옛 디자인)를 지켜요. 새 미리 보기는 stage8-tripi.spec.ts
  test.use({ parts: { 'notifications.off': 'classic', 'settings.nav': 'classic' } });
  test('스위치 하나로 켜고 끄고, 켰을 때만 상세 설정이 보이며, 끄면 접혀도 고른 값은 남아요', async ({ page }) => {
    await openWith(page, 4, '/settings?tab=notifications');
    await expect(page.getByRole('tab', { selected: true })).toHaveText('알림 설정');
    const main = page.getByRole('main');
    const toggle = main.getByRole('switch', { name: '여행 알림 받기' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-controls', 'set-notif-details');
    await expect(page.locator('#set-notif-details')).toBeHidden();
    // "켜짐/꺼짐" 표시가 따로 있지 않아요 (스위치 하나)
    await expect(main.getByText(/^(켜짐|꺼짐)$/)).toHaveCount(0);
    await expect(main.getByRole('button', { name: '14일 전' })).toHaveCount(0);
    await expect(main).not.toContainText('방해 금지 시간');
    await expect(main).toContainText('앱을 닫아 둔 동안 기기로 알림을 보내지는 않아요');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#set-notif-details')).toBeVisible();
    for (const label of ['14일 전', '7일 전', '3일 전', '1일 전', '출발 당일']) await expect(main.getByRole('button', { name: label })).toBeVisible();
    await expect(main.getByRole('switch', { name: '당일 일정 요약' })).toBeVisible();
    await expect(main).toContainText('방해 금지 시간');
    await main.getByRole('button', { name: '14일 전' }).click();
    await expect(main.getByRole('button', { name: '14일 전' })).toHaveAttribute('aria-pressed', 'true');
    await main.getByRole('switch', { name: '당일 일정 요약' }).click();
    await expect(main.getByRole('switch', { name: '당일 일정 요약' })).toHaveAttribute('aria-checked', 'false');

    // 앱 안 스위치를 켰다고 기기 권한이 허용된 것처럼 보이지 않아요(이 브라우저는 허용하지 않았어요)
    const permission = page.locator('section[aria-labelledby="set-notif-permission"]');
    await expect(permission).toBeVisible();
    await expect(permission).not.toContainText('허용됨');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(main.getByRole('button', { name: '14일 전' })).toHaveCount(0);
    const saved = await page.evaluate(() => (window as unknown as { __ttotteona: { store: { getState: () => { preferences: { notifications: { daysBefore: number[]; dailyBriefing: boolean } } } } } }).__ttotteona.store.getState().preferences.notifications);
    expect(saved.daysBefore).toContain(14);
    expect(saved.dailyBriefing).toBe(false);

    await toggle.click();
    await expect(main.getByRole('button', { name: '14일 전' })).toHaveAttribute('aria-pressed', 'true');
    await expect(main.getByRole('switch', { name: '당일 일정 요약' })).toHaveAttribute('aria-checked', 'false');
  });

  test('기기 알림 권한은 스위치와 따로 실제 상태를 한 줄로 보여 주고, 바꾸는 곳은 권한 탭이에요 (허용된 브라우저)', async ({ page, context }) => {
    await context.grantPermissions(['notifications']);
    await openWith(page, 0, '/');
    // 빈 여행장으로 초기화(openWith)가 기록해 둔 권한 상태도 지워서, 화면에 들어올 때 다시 읽게 해요
    await page.goto('/settings?tab=notifications');
    const permission = page.getByTestId('set-notif-permission');
    await expect(permission).toContainText('허용됨');
    await expect(page.getByRole('main').getByRole('switch', { name: '여행 알림 받기' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('section[aria-labelledby="set-notif-permission"]')).toHaveCount(0); // 따로 있던 카드는 없어요
    await permission.getByRole('link', { name: '권한에서 바꾸기' }).click();
    await expect(page).toHaveURL(/\/settings\?tab=permissions$/);
  });

  test('알림이 꺼져 있으면 알림 화면이 알림 설정으로 안내하고, 프로필 버튼에는 배지가 없어요', async ({ page }) => {
    await openWith(page, 4, '/notifications');
    await expect(page.getByRole('main')).toContainText('여행 알림이 꺼져 있어요');
    await expect(page.locator('[data-testid="bell-badge"]')).toHaveCount(0);
    await expect(await bell(page)).toHaveAccessibleName('알림');
    await page.keyboard.press('Escape');
    await page.getByRole('main').getByRole('link', { name: '알림 설정 열기' }).click();
    await expect(page).toHaveURL(/\/settings\?tab=notifications$/);
  });

  test('받은 알림은 종류별로 묶이고, 읽음 표시·모두 읽음·누르면 그 화면으로 가요. 종 배지는 하나예요', async ({ page }) => {
    await openWith(page, 4, '/');
    await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: { store: { updatePreferences: (f: (p: Record<string, unknown> & { notifications: Record<string, unknown> }) => unknown) => void; flush: () => Promise<void> } } }).__ttotteona;
      api.store.updatePreferences((p) => ({ ...p, notifications: { ...p.notifications, enabled: true, daysBefore: [30, 14, 7, 1, 0], dailyBriefing: true, readIds: [] } }));
      await api.store.flush();
    });
    const badge = page.locator('[data-testid="bell-badge"]');
    await expect(badge).toHaveCount(1);
    // 안 읽은 수는 프로필 버튼 이름과 배지, 메뉴 맨 위 "알림" 줄에 같이 나와요
    const unreadName = /안 읽은 알림 (\d+)개$/;
    await expect(accountButton(page)).toHaveAccessibleName(unreadName);
    const total = Number(unreadName.exec((await accountButton(page).getAttribute('aria-label')) ?? '')?.[1] ?? 0);
    expect(total).toBeGreaterThan(0);
    await expect(badge).toHaveText(total > 9 ? '9+' : String(total));
    await expect(await bell(page)).toHaveAccessibleName(`알림 (안 읽음 ${total}개)`);

    await (await bell(page)).click();
    await expect(page).toHaveURL(/\/notifications$/);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: '출발 알림' })).toBeVisible();
    // 같은 알림이 두 번 나오지 않아요
    const titles = await main.locator('ul li a').allInnerTexts();
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles.length).toBe(total);

    await main.getByRole('button', { name: /읽음으로 표시$/ }).first().click();
    if (total > 1) await expect(accountButton(page)).toHaveAccessibleName(new RegExp(`안 읽은 알림 ${total - 1}개$`));
    else await expect(accountButton(page)).not.toHaveAccessibleName(/안 읽은 알림/);
    await expect(main.getByRole('button', { name: /읽음으로 표시$/ })).toHaveCount(total - 1);
    // 남은 것은 "모두 읽음"으로 (데모 데이터의 알림이 하나뿐이면 이미 다 읽었어요)
    if (total > 1) await main.getByRole('button', { name: '모두 읽음' }).click();
    await expect(accountButton(page)).not.toHaveAccessibleName(/안 읽은 알림/);
    await expect(badge).toHaveCount(0);
    await expect(main.getByRole('button', { name: '모두 읽음' })).toBeDisabled();

    // 누르면 알림이 가리키는 화면(출발 알림 = 그 여행의 계획)으로 가요
    await main.locator('section', { has: page.getByRole('heading', { name: '출발 알림' }) }).locator('ul li a').first().click();
    await expect(page).toHaveURL(/\/plan\?trip=/);
  });
});

test.describe('모바일 하단 메뉴 글자', () => {
  test('메뉴 이름은 13px 이상·굵게, 390·360px에서 잘리거나 아이콘과 겹치지 않아요', async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), '모바일 프로젝트 전용');
    await openWith(page, 4, '/');
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const items = await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link').evaluateAll((links) =>
        links.map((link) => {
          const style = getComputedStyle(link);
          const icon = link.querySelector('svg')?.getBoundingClientRect();
          const box = link.getBoundingClientRect();
          const node = [...link.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
          const range = document.createRange();
          if (node) range.selectNodeContents(node);
          const textBox = node ? range.getBoundingClientRect() : null;
          const text = node?.textContent ?? '';
          return {
            text,
            size: parseFloat(style.fontSize),
            weight: Number(style.fontWeight),
            clipped: link.scrollWidth > link.clientWidth + 1,
            insideX: !!textBox && textBox.left >= box.left - 0.5 && textBox.right <= box.right + 0.5,
            belowIcon: !!textBox && !!icon && textBox.top >= icon.bottom - 0.5,
          };
        }),
      );
      expect(items.map((item) => item.text)).toEqual(['홈', '내 여행', '다이어리', '탐색', '통계']);
      for (const item of items) {
        expect(item.size, `${width}px ${item.text} 글자 크기`).toBeGreaterThanOrEqual(13);
        expect(item.weight, `${width}px ${item.text} 굵기`).toBeGreaterThanOrEqual(600);
        expect(item.clipped, `${width}px ${item.text} 잘림`).toBe(false);
        expect(item.insideX, `${width}px ${item.text} 칸 안`).toBe(true);
        expect(item.belowIcon, `${width}px ${item.text} 아이콘과 겹침`).toBe(true);
      }
    }
  });
});
