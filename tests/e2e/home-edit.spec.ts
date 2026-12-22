import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, flushStore, openWith, settleLayout, test } from './fixtures';
import { addReelPhotos, freezeClock, setFaults, slotOrder, storedHomeLayout } from './home-helpers';

// 기본 카드 차례 (사진 카드는 없앴어요)
const DESKTOP_DEFAULT = ['account', 'calendar', 'next', 'region', 'map'];
const MOBILE_DEFAULT = ['account', 'next', 'calendar', 'region', 'map'];

const isMobileProject = (name: string) => name === 'mobile';
const editBar = (page: Page) => page.getByRole('region', { name: '홈 편집' });
const status = (page: Page) => page.locator('main p[role="status"]');

async function startEditing(page: Page): Promise<void> {
  await page.getByRole('button', { name: '홈 편집' }).click();
  await expect(editBar(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: '홈 편집' })).toBeFocused();
}

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }));
}

test.describe('홈 편집', () => {
  // 편집 방법은 카드 다섯 장으로 지켜요. 폰에서 내 계정 띠를 빼는 기능(home.accountDesktopOnly)은 아래 "폰 기본"에서 봐요
  test.use({ flags: { 'home.accountDesktopOnly': false } });
  test('기본 배치: 넓은 화면은 캘린더가 두 줄 높이로 가운데에서 가장 커요', async ({ page }, testInfo) => {
    await freezeClock(page);
    await openWith(page, 4);
    if (isMobileProject(testInfo.project.name)) {
      expect(await slotOrder(page)).toEqual(MOBILE_DEFAULT);
      return;
    }
    expect(await slotOrder(page)).toEqual(DESKTOP_DEFAULT);
    for (const size of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size);
      await expect.poll(async () => {
        const areas = await page.locator('[data-slot-id]').evaluateAll((slots) => slots.map((slot) => ({ id: (slot as HTMLElement).dataset.slotId, area: slot.getBoundingClientRect().width * slot.getBoundingClientRect().height })));
        return areas.sort((a, b) => b.area - a.area)[0]?.id;
      }, `가장 큰 카드 @${size.width}`).toBe('calendar');
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollHeight, h: innerHeight }));
      expect(m.s, `한 화면 @${size.width}`).toBeLessThanOrEqual(m.h);
    }
  });

  test('키보드로 앞으로·뒤로 옮기고, 저장하면 새로고침 뒤에도 그대로예요', async ({ page }, testInfo) => {
    await freezeClock(page);
    await openWith(page, 4);
    const base = isMobileProject(testInfo.project.name) ? MOBILE_DEFAULT : DESKTOP_DEFAULT;
    await startEditing(page);
    const forward = page.getByRole('button', { name: '지도 카드 앞으로' });
    await forward.focus();
    await page.keyboard.press('Enter');
    const moved = [...base];
    const at = moved.indexOf('map');
    moved.splice(at, 1);
    moved.splice(at - 1, 0, 'map');
    await expect.poll(() => slotOrder(page)).toEqual(moved);
    await expect(status(page)).toContainText(`지도 카드를 앞으로 옮겼어요. 5장 중 ${at}번째예요.`);
    // 카드 자리가 바뀌어도 포커스는 같은 단추에 남아요
    await expect(page.getByRole('button', { name: '지도 카드 앞으로' })).toBeFocused();
    // 맨 앞 카드의 "앞으로"는 쓸 수 없어요
    await expect(page.getByRole('button', { name: `${base[0] === 'next' ? '다음 여행' : '계정'} 카드 앞으로` })).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: '저장' }).click();
    await expect(editBar(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '홈 편집' })).toBeFocused();
    await flushStore(page);
    await page.reload();
    await expect.poll(() => slotOrder(page)).toEqual(moved);
    // 다른 폭의 배치는 그대로예요
    const stored = (await storedHomeLayout(page)) as { desktop: { id: string }[]; mobile: { id: string }[] };
    const other = isMobileProject(testInfo.project.name) ? stored.desktop : stored.mobile;
    expect(other.map((item) => item.id)).toEqual(isMobileProject(testInfo.project.name) ? DESKTOP_DEFAULT : MOBILE_DEFAULT);
  });

  test('크기를 바꾸고, 2줄을 넘으면 "한 화면을 넘어요"를 보여 줘요', async ({ page }, testInfo) => {
    test.skip(isMobileProject(testInfo.project.name), '크기는 넓은 화면 배치에만 있어요');
    await freezeClock(page);
    await openWith(page, 4);
    await startEditing(page);
    const sizes = page.getByRole('group', { name: '계정 카드 크기' });
    await expect(sizes.getByRole('button', { name: '계정 카드 크기 S' })).toHaveAttribute('aria-pressed', 'true');
    const before = (await page.locator('[data-slot-id="account"]').boundingBox())!.width;
    await sizes.getByRole('button', { name: '계정 카드 크기 L' }).click();
    await expect(sizes.getByRole('button', { name: '계정 카드 크기 L' })).toHaveAttribute('aria-pressed', 'true');
    expect((await page.locator('[data-slot-id="account"]').boundingBox())!.width).toBeGreaterThan(before);
    // 계정·다음 여행·지역을 모두 L로 하면 3줄 → 한 화면을 넘어요
    await page.getByRole('group', { name: '다음 여행 카드 크기' }).getByRole('button', { name: '다음 여행 카드 크기 L' }).click();
    await page.getByRole('group', { name: '지역 둘러보기 카드 크기' }).getByRole('button', { name: '지역 둘러보기 카드 크기 L' }).click();
    await expect(editBar(page).getByText('한 화면을 넘어요')).toBeVisible();
    await expect(status(page)).toContainText('지역 둘러보기 카드 크기를 L로 바꿨어요. 한 화면을 넘어요.');
    // 넘는 배치도 허용해요: 홈 칸 안에서 스크롤하고 페이지는 한 화면 그대로
    await expect(page.locator('[data-overflow="true"]')).toHaveCount(1);
    await page.getByRole('button', { name: '기본 배치로 되돌리기' }).click();
    await expect(editBar(page).getByText('한 화면을 넘어요')).toHaveCount(0);
    await sizes.getByRole('button', { name: '계정 카드 크기 M' }).click();
    await page.getByRole('button', { name: '저장' }).click();
    await flushStore(page);
    await page.reload();
    await expect(page.locator('[data-slot-id="account"]')).toHaveAttribute('data-size', 'M');
    const m = await page.evaluate(() => ({ s: document.documentElement.scrollHeight, h: innerHeight }));
    expect(m.s).toBeLessThanOrEqual(m.h);
  });

  test('숨기기·보이기, 취소하면 바뀐 것이 없어요', async ({ page }, testInfo) => {
    await freezeClock(page);
    await openWith(page, 4);
    const base = isMobileProject(testInfo.project.name) ? MOBILE_DEFAULT : DESKTOP_DEFAULT;
    await startEditing(page);
    await page.getByRole('button', { name: '지도 카드 숨기기' }).click();
    await expect.poll(() => slotOrder(page)).toEqual(base.filter((id) => id !== 'map'));
    await expect(status(page)).toContainText('지도 카드를 숨겼어요.');
    const show = page.getByRole('group', { name: '숨긴 카드' }).getByRole('button', { name: '지도 카드 보이기' });
    await expect(show).toBeFocused();
    await show.click();
    await expect.poll(() => slotOrder(page)).toEqual(base);
    await page.getByRole('button', { name: '계정 카드 숨기기' }).click();
    await expect.poll(() => slotOrder(page)).toEqual(base.filter((id) => id !== 'account'));
    await page.getByRole('button', { name: '취소' }).click();
    await expect(editBar(page)).toHaveCount(0);
    await expect.poll(() => slotOrder(page)).toEqual(base);
    expect(await storedHomeLayout(page)).toBeUndefined();
  });

  test('숨긴 카드는 저장 뒤에도 숨긴 채로, 기본 배치로 되돌리면 다시 보여요', async ({ page }, testInfo) => {
    await freezeClock(page);
    await openWith(page, 4);
    const base = isMobileProject(testInfo.project.name) ? MOBILE_DEFAULT : DESKTOP_DEFAULT;
    await startEditing(page);
    await page.getByRole('button', { name: '지역 둘러보기 카드 숨기기' }).click();
    await page.getByRole('button', { name: '저장' }).click();
    await flushStore(page);
    await page.reload();
    await expect.poll(() => slotOrder(page)).toEqual(base.filter((id) => id !== 'region'));
    await expect(page.locator('[data-slot-id="region"]')).toHaveCount(0);

    await startEditing(page);
    await page.getByRole('button', { name: '기본 배치로 되돌리기' }).click();
    await expect(status(page)).toContainText('기본 배치로 되돌렸어요. 저장하면 적용돼요.');
    await expect.poll(() => slotOrder(page)).toEqual(base);
    await page.getByRole('button', { name: '저장' }).click();
    await flushStore(page);
    // 기본 배치는 따로 저장하지 않아요(다음 버전의 기본 배치를 따라가요)
    expect(await storedHomeLayout(page)).toBeUndefined();
    await page.reload();
    await expect.poll(() => slotOrder(page)).toEqual(base);
  });

  test('저장하지 못하면 오류를 보여 주고 편집을 이어 가요', async ({ page, allowConsole }) => {
    allowConsole(/write failed|StorageWriteFailed/);
    await freezeClock(page);
    await openWith(page, 4);
    await startEditing(page);
    await page.getByRole('button', { name: '지도 카드 앞으로' }).click();
    const order = await slotOrder(page);
    await setFaults(page, { saveFail: true });
    await page.getByRole('button', { name: '저장' }).click();
    await expect(editBar(page).getByRole('alert')).toContainText('배치를 저장하지 못했어요. 지금까지의 홈 배치는 그대로예요.');
    await expect(editBar(page)).toBeVisible();
    expect(await slotOrder(page)).toEqual(order);
    expect(await storedHomeLayout(page)).toBeUndefined();
    await setFaults(page, { saveFail: false });
    await page.getByRole('button', { name: '저장' }).click();
    await expect(editBar(page)).toHaveCount(0);
    await flushStore(page);
    expect(await storedHomeLayout(page)).toBeTruthy();
  });

  test('마우스로 끌어 놓아 차례를 바꿔요', async ({ page }, testInfo) => {
    test.skip(isMobileProject(testInfo.project.name), '모바일은 길게 눌러 끌기(아래 테스트)');
    await freezeClock(page);
    await openWith(page, 4);
    await startEditing(page);
    const from = (await page.locator('[data-slot-id="map"]').boundingBox())!;
    const to = (await page.locator('[data-slot-id="account"]').boundingBox())!;
    // 카드의 빈 곳(편집 판 바깥)을 잡아요
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 40, { steps: 3 });
    await expect(page.locator('[data-slot-id="map"]')).toHaveAttribute('data-dragging', 'true');
    await page.mouse.move(to.x + 20, to.y + to.height / 2, { steps: 10 });
    await expect(page.locator('[data-slot-id="account"]')).toHaveAttribute('data-drop', 'before');
    await page.mouse.up();
    await expect.poll(() => slotOrder(page)).toEqual(['map', ...DESKTOP_DEFAULT.filter((id) => id !== 'map')]);
    await expect(status(page)).toContainText('지도 카드를 계정 카드 앞으로 옮겼어요.');
    // Esc로 끌기를 취소해요
    const region = (await page.locator('[data-slot-id="region"]').boundingBox())!;
    await page.mouse.move(region.x + 16, region.y + 16);
    await page.mouse.down();
    await page.mouse.move(to.x + 30, to.y + 30, { steps: 8 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(status(page)).toContainText('끌기를 취소했어요.');
    expect(await slotOrder(page)).toEqual(['map', ...DESKTOP_DEFAULT.filter((id) => id !== 'map')]);
  });

  test('터치: 길게 눌러야 끌기가 시작되고, 바로 밀면 스크롤로 봐요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await freezeClock(page);
    await openWith(page, 4);
    await startEditing(page);
    const touch = async (type: string, x: number, y: number) =>
      page.locator('[data-drag-id="account"]').dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true });
    const account = (await page.locator('[data-slot-id="account"]').boundingBox())!;
    const next = (await page.locator('[data-slot-id="next"]').boundingBox())!;
    const x = account.x + 12;
    const y = account.y + 8;
    // 바로 미는 것은 스크롤 → 끌지 않아요
    await touch('pointerdown', x, y);
    await touch('pointermove', x, y - 40);
    await page.clock.runFor(600);
    await touch('pointermove', next.x + 20, next.y + 10);
    await touch('pointerup', next.x + 20, next.y + 10);
    expect(await slotOrder(page)).toEqual(MOBILE_DEFAULT);
    // 길게 누르면 끌기 → 다음 여행 카드 위쪽 절반에 놓으면 그 앞으로
    await touch('pointerdown', x, y);
    await page.clock.runFor(600);
    await expect(page.locator('[data-slot-id="account"]')).toHaveAttribute('data-dragging', 'true');
    await touch('pointermove', next.x + 20, next.y + 10);
    await touch('pointerup', next.x + 20, next.y + 10);
    await expect.poll(() => slotOrder(page)).toEqual(['account', 'next', 'calendar', 'region', 'map']);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 홈 편집 중·사진이 있는 홈 (${scheme}) 심각·치명 위반 0`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await freezeClock(page);
      await openWith(page, 4);
      await addReelPhotos(page);
      await page.reload();
      await expect(page.locator('section[aria-labelledby="home-map"] svg path').first()).toBeVisible();
      await settleLayout(page);
      expect(await seriousViolations(page)).toEqual([]);
      await startEditing(page);
      await page.getByRole('button', { name: '지도 카드 숨기기' }).click();
      await settleLayout(page);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
});

test.describe('홈 편집 · 폰 기본', () => {
  test('내 계정 띠 없이 네 장이고, 편집·저장해도 그대로예요', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await freezeClock(page);
    await openWith(page, 4);
    const base = MOBILE_DEFAULT.filter((id) => id !== 'account');
    expect(await slotOrder(page)).toEqual(base);
    await startEditing(page);
    await page.getByRole('button', { name: '지도 카드 앞으로' }).click();
    await expect.poll(() => slotOrder(page)).toEqual(['next', 'calendar', 'map', 'region']);
    await editBar(page).getByRole('button', { name: '저장' }).click();
    await flushStore(page);
    await page.reload();
    await expect.poll(() => slotOrder(page)).toEqual(['next', 'calendar', 'map', 'region']);
  });
});
