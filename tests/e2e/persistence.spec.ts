import { debugReady, expect, openDebug, openWith, test } from './fixtures';

/** 좁은 화면에서는 홈 달력이 요약으로 접혀 있어요 → 여행 칩을 확인하기 전에 펼쳐요. 넓은 화면에서는 아무 일도 하지 않아요. */
async function showCalendar(page: import('@playwright/test').Page): Promise<void> {
  const section = page.locator('section[aria-labelledby="home-calendar"]');
  await expect(section).toBeVisible();
  const toggle = section.getByRole('button', { name: '달력 펼치기' });
  if (await toggle.isVisible()) await toggle.click();
}


type Api = {
  store: {
    getState: () => { trips: { id: string; name: string }[]; photos: unknown[]; preferences: { theme: string } };
    updateTrip: (id: string, fn: (t: { name: string }) => unknown) => unknown;
    updatePreferences: (fn: (p: { theme: string }) => unknown) => void;
    flush: () => Promise<void>;
    clearAll: () => Promise<void>;
  };
  setFaults: (patch: Record<string, unknown>) => void;
};

test.describe('저장과 새로고침', () => {
  test('새로고침해도 여행과 설정이 그대로예요', async ({ page }) => {
    await openWith(page, 4);
    await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.updatePreferences((p) => ({ ...p, theme: 'dark' }));
      await api.store.flush();
    });
    await page.reload();
    await debugReady(page);
    const state = await page.evaluate(() => {
      const s = (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState();
      return { ids: s.trips.map((t) => t.id).sort(), theme: s.preferences.theme };
    });
    expect(state.ids).toEqual(['demo-barcelona', 'demo-kyoto', 'demo-nice', 'demo-paris', 'demo-rome']);
    expect(state.theme).toBe('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('section[aria-labelledby="home-past"] article')).toHaveCount(3);
  });

  test('초기화 도우미로 비운 여행장은 새로고침해도 비어 있어요', async ({ page }) => {
    await openWith(page, 4);
    await openWith(page, 0);
    await page.reload();
    await debugReady(page);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.length)).toBe(0);
  });

  // 회귀: clearAll이 "처음 실행했음" 표시까지 지우면 새로고침 때 체험용 샘플 여행이 다시 생겼어요 (지금은 고쳐져 있어요).
  test('store.clearAll() 뒤 새로고침해도 여행장이 비어 있어요', async ({ page }) => {
    await openDebug(page);
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.clearAll());
    await page.reload();
    await debugReady(page);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.length)).toBe(0);
  });

  test('다른 탭에서 바꾼 내용이 열려 있는 탭에 반영돼요 (BroadcastChannel)', async ({ page, context }) => {
    await openWith(page, 4);
    await showCalendar(page);
    await expect(page.locator('section[aria-labelledby="home-calendar"]').getByRole('link', { name: /파리 가을 산책/ })).toBeVisible();

    const second = await context.newPage();
    await openDebug(second);
    await showCalendar(second);
    await expect(second.locator('section[aria-labelledby="home-calendar"]').getByRole('link', { name: /파리 가을 산책/ })).toBeVisible();

    await second.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.updateTrip('demo-paris', (t) => ({ ...t, name: '다른 탭에서 바꾼 이름' }));
      await api.store.flush();
    });
    await showCalendar(page);
    await expect(page.locator('section[aria-labelledby="home-calendar"]').getByRole('link', { name: /다른 탭에서 바꾼 이름/ })).toBeVisible();
    await expect(page.getByText('다른 탭에서 바꾼 이름').first()).toBeVisible();
  });

  test('다른 탭에서 전체 초기화하면 이 탭도 빈 상태가 돼요', async ({ page, context }) => {
    await openWith(page, 4);
    const second = await context.newPage();
    await openDebug(second);
    await second.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: Api & { store: { repository: { setMeta: (k: string, v: unknown) => Promise<void> } } } }).__ttotteona;
      await api.store.clearAll();
      await api.store.repository.setMeta('first-run-done', true);
    });
    await showCalendar(page);
    await expect(page.locator('section[aria-labelledby="home-calendar"]').getByRole('link', { name: '첫 여행 놓기' })).toBeVisible();
  });
});

test.describe('저장 실패 장애 주입', () => {
  test('저장 실패: 오류 토스트가 뜨고, 화면은 되돌아가며, 새로고침해도 이전 기록이 그대로예요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 4);
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ saveFail: true }));
    await page.evaluate(() => {
      (window as unknown as { __ttotteona: Api }).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '저장되면 안 되는 이름' }));
    });

    const toast = page.getByText(/저장하지 못했어요\. 방금 변경은 되돌렸고, 이전 기록은 그대로예요/);
    await expect(toast).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.find((t) => t.id === 'demo-paris')?.name)).toBe('파리 가을 산책');

    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ saveFail: false }));
    await page.reload();
    await debugReady(page);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.find((t) => t.id === 'demo-paris')?.name)).toBe('파리 가을 산책');
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.length)).toBe(5);
    await showCalendar(page);
    await expect(page.locator('section[aria-labelledby="home-calendar"]').getByRole('link', { name: /파리 가을 산책/ })).toBeVisible();
  });

  test('용량 초과: 저장 공간 안내 토스트', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 4);
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ quotaExceeded: true }));
    await page.evaluate(() => {
      (window as unknown as { __ttotteona: Api }).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '안 들어가요' }));
    });
    await expect(page.getByText(/저장 공간이 부족해서 저장하지 못했어요/)).toBeVisible();
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ quotaExceeded: false }));
  });

  test('장애를 끄면 다시 저장돼요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 1);
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ saveFail: true }));
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '실패' })));
    await expect(page.getByText(/저장하지 못했어요\. 방금 변경은 되돌렸고/)).toBeVisible();
    await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults({ saveFail: false }));
    await page.evaluate(async () => {
      const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
      api.store.updateTrip('demo-paris', (t) => ({ ...t, name: '성공한 이름' }));
      await api.store.flush();
    });
    await page.reload();
    await debugReady(page);
    expect(await page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().trips.find((t) => t.id === 'demo-paris')?.name)).toBe('성공한 이름');
  });
});
