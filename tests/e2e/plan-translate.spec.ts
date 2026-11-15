/**
 * 5회차 번역: 계획의 이름·주소·메모를 현지어(또는 영어)로. 번역 서비스가 아직 없어서 번역 사이트로 열고 결과를 붙여 넣어요.
 * 외부 사이트로는 이동하지 않아요(주소만 확인). 시계를 고정해요(NOTES §18).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, flushStore, test } from './fixtures';
import { type PlaceSeed, type TripSeed, openWithTrips } from './prd-helpers';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
});

const NOTE = '창가 자리 부탁드려요. 땅콩 알레르기가 있어요.';
const place = (extra: Record<string, unknown>): PlaceSeed => ({ id: 'fushimi', name: '후시미 이나리 신사', lat: 34.9671, lng: 135.7727, ...extra }) as PlaceSeed;
const trip = (places: PlaceSeed[] = [place({ address: '교토시 후시미구', note: NOTE })], destinations: TripSeed['destinations'] = [{ city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 }]): TripSeed => ({
  id: 'plan-tr',
  name: '교토 번역',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  timezone: 'Asia/Tokyo',
  destinations,
  places,
  schedule: [],
});

async function openPlaces(page: Page, seed: TripSeed = trip()): Promise<Locator> {
  await openWithTrips(page, [seed], '/plan?trip=plan-tr');
  await page.getByRole('tab', { name: /가고 싶은 곳/ }).click();
  const card = page.locator('li[id="place-fushimi"]');
  await card.getByRole('button', { name: '후시미 이나리 신사 자세히' }).click();
  return card;
}

const dialog = (page: Page) => page.getByRole('dialog', { name: '번역 사이트에서 번역하기' });

async function translateName(page: Page, card: Locator, text = '伏見稲荷大社') {
  await card.getByRole('button', { name: '후시미 이나리 신사 이름을 일본어로' }).click();
  await dialog(page).getByLabel('일본어 이름 번역').fill(text);
  await dialog(page).getByRole('button', { name: '저장' }).click();
  await expect(dialog(page)).toBeHidden();
}

test.describe('계획: 현지어로 번역 (번역 사이트)', () => {
  test('번역 창: 원문·전송 안내·번역 사이트 주소(인코딩, 새 탭, noopener)를 보여 주고, 붙여 넣은 번역은 "직접 넣음"으로 저장돼요', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (request) => {
      if (/papago|translate\.google/.test(request.url())) external.push(request.url());
    });
    const card = await openPlaces(page);
    // 눌러 보기 전에는 아무 창도 열리지 않아요
    await expect(dialog(page)).toBeHidden();
    await card.getByRole('button', { name: '후시미 이나리 신사 이름을 일본어로' }).click();
    const box = dialog(page);
    await expect(box).toBeVisible();
    await expect(box.locator('blockquote')).toHaveText('후시미 이나리 신사');
    await expect(box).toContainText('앱이 자동으로 보내지는 않아요');
    await expect(box).toContainText('9자'.replace('9', String('후시미 이나리 신사'.length)));
    const papago = box.getByRole('link', { name: 'Papago에서 열기, 일본어로 번역 (새 탭)' });
    const google = box.getByRole('link', { name: 'Google 번역에서 열기, 일본어로 번역 (새 탭)' });
    const text = encodeURIComponent('후시미 이나리 신사');
    await expect(papago).toHaveAttribute('href', `https://papago.naver.com/?sk=ko&tk=ja&st=${text}`);
    await expect(google).toHaveAttribute('href', `https://translate.google.com/?sl=ko&tl=ja&text=${text}&op=translate`);
    for (const link of [papago, google]) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    // 번역문 칸은 목표 언어로 표시돼요. 비어 있으면 저장할 수 없어요
    const field = box.getByLabel('일본어 이름 번역');
    await expect(field).toHaveAttribute('lang', 'ja');
    await expect(box.getByRole('button', { name: '저장' })).toBeDisabled();
    await field.fill('伏見稲荷大社');
    await box.getByRole('button', { name: '저장' }).click();
    await expect(box).toBeHidden();
    // 저장 뒤 포커스는 눌렀던 버튼으로 돌아와요
    await expect(card.getByRole('button', { name: '후시미 이나리 신사 이름을 일본어로' })).toBeFocused();

    // 한국어 원문은 그대로, 번역은 그 아래에 (lang=ja)
    await expect(card.getByRole('button', { name: '후시미 이나리 신사', exact: true })).toBeVisible();
    const line = card.locator('p').filter({ hasText: '일본어' }).first();
    await expect(line).toContainText('伏見稲荷大社');
    await expect(line).toContainText('직접 넣음');
    await expect(line.locator('[lang="ja"]')).toHaveText('伏見稲荷大社');
    expect(external).toEqual([]); // 앱은 번역 사이트로 아무것도 보내지 않았어요
  });

  test('메모는 개인 기록이라고 알려요. 비어 있는 주소는 번역할 수 없고, 500자를 넘는 메모는 사이트 주소를 만들지 않아요', async ({ page }) => {
    const long = '가'.repeat(501);
    const card = await openPlaces(page, trip([place({ note: long })]));
    await expect(card.getByRole('button', { name: '후시미 이나리 신사 주소를 일본어로' })).toBeDisabled();
    await card.getByRole('button', { name: '후시미 이나리 신사 메모를 일본어로' }).click();
    const box = dialog(page);
    await expect(box).toContainText('메모는 개인 기록이에요');
    await expect(box).toContainText('500자까지만');
    await expect(box.getByRole('link')).toHaveCount(0);
    // 직접 번역해서 붙여 넣는 건 할 수 있어요
    await box.getByLabel('일본어 메모 번역').fill('長いメモ');
    await box.getByRole('button', { name: '저장' }).click();
    await expect(card.locator('[lang="ja"]', { hasText: '長いメモ' })).toBeVisible();
  });

  test('새로고침해도 번역이 남고, 수정은 저장된 글로 열려요', async ({ page }) => {
    const card = await openPlaces(page);
    await translateName(page, card);
    await flushStore(page);
    await page.reload();
    await page.getByRole('tab', { name: /가고 싶은 곳/ }).click();
    const again = page.locator('li[id="place-fushimi"]');
    await expect(again.locator('p[lang="ja"], span[lang="ja"]').first()).toHaveText('伏見稲荷大社');
    await again.getByRole('button', { name: '후시미 이나리 신사 자세히' }).click();
    await again.getByRole('button', { name: '후시미 이나리 신사 이름 번역 수정' }).click();
    const field = dialog(page).getByLabel('일본어 이름 번역');
    await expect(field).toHaveValue('伏見稲荷大社');
    await field.fill('伏見稲荷大社（ふしみいなり）');
    await dialog(page).getByRole('button', { name: '저장' }).click();
    await expect(again.locator('span[lang="ja"]').first()).toHaveText('伏見稲荷大社（ふしみいなり）');
  });

  test('지우기는 번역만 지우고(원문 그대로) 되돌리기로 살려요', async ({ page }) => {
    const card = await openPlaces(page);
    await translateName(page, card);
    await expect(card.locator('span[lang="ja"]').first()).toBeVisible();
    await card.getByRole('button', { name: '후시미 이나리 신사 이름 번역 지우기' }).click();
    await expect(page.getByText('이름 번역을 지웠어요. 한국어 원문은 그대로예요.')).toBeVisible();
    await expect(card.locator('[lang="ja"]')).toHaveCount(0);
    await expect(card.getByRole('button', { name: '후시미 이나리 신사', exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: '후시미 이나리 신사 현지인에게 보여 주기' })).toBeDisabled();
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(card.locator('span[lang="ja"]').first()).toHaveText('伏見稲荷大社');
  });

  test('영어로 바꿔 번역하면 다른 언어 번역은 사라지고(되돌리기 가능) 영어 사이트 주소가 만들어져요', async ({ page }) => {
    const card = await openPlaces(page);
    await translateName(page, card);
    await card.getByRole('group', { name: '후시미 이나리 신사 번역할 언어' }).getByRole('button', { name: '영어' }).click();
    await card.getByRole('button', { name: '후시미 이나리 신사 메모를 영어로' }).click();
    const box = dialog(page);
    await expect(box).toContainText('다른 언어예요');
    await expect(box.getByRole('link', { name: 'Google 번역에서 열기, 영어로 번역 (새 탭)' })).toHaveAttribute('href', new RegExp('^https://translate\\.google\\.com/\\?sl=ko&tl=en&text='));
    await expect(box.getByLabel('영어 메모 번역')).toHaveAttribute('lang', 'en');
    await box.getByLabel('영어 메모 번역').fill('A window seat, please. I have a peanut allergy.');
    await box.getByRole('button', { name: '저장' }).click();
    await expect(page.getByText('다른 언어로 저장해서 이전 번역 1칸을 지웠어요.')).toBeVisible();
    await expect(card.locator('[lang="en"]', { hasText: 'peanut allergy' }).first()).toBeVisible();
    await expect(card.locator('[lang="ja"]')).toHaveCount(0);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(card.locator('[lang="ja"]').first()).toBeVisible();
  });

  test('나라 말이 없는 곳(영어권)에서는 언어 고르기 없이 영어만 나와요', async ({ page }) => {
    const card = await openPlaces(page, trip([place({})], [{ city: '뉴욕', country: '미국', countryCode: '840' }]));
    await expect(card.getByRole('group', { name: '후시미 이나리 신사 번역할 언어' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: '후시미 이나리 신사 이름을 영어로' })).toBeVisible();
  });

  test('현지인에게 보여 주기: 전체 화면, 큰 글씨, 번역 언어(lang)로 표시하고 닫으면 포커스가 돌아와요', async ({ page }) => {
    const card = await openPlaces(page);
    await translateName(page, card);
    await card.getByRole('button', { name: '후시미 이나리 신사 주소를 일본어로' }).click();
    await dialog(page).getByLabel('일본어 주소 번역').fill('京都市伏見区');
    await dialog(page).getByRole('button', { name: '저장' }).click();
    const open = card.getByRole('button', { name: '후시미 이나리 신사 현지인에게 보여 주기' });
    await open.click();
    const big = page.getByRole('dialog', { name: '후시미 이나리 신사 현지인에게 보여 주기' });
    await expect(big).toBeVisible();
    const body = big.locator('[lang="ja"]');
    await expect(body).toContainText('伏見稲荷大社');
    await expect(body).toContainText('京都市伏見区');
    await expect(big.getByRole('button', { name: '닫기' })).toBeFocused();
    const size = await body.locator('p').first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    expect(size).toBeGreaterThanOrEqual(36);
    const box = await big.boundingBox();
    const viewport = page.viewportSize();
    expect(box?.width).toBeGreaterThanOrEqual((viewport?.width ?? 0) - 1);
    expect(box?.height).toBeGreaterThanOrEqual((viewport?.height ?? 0) - 1);
    await page.keyboard.press('Escape');
    await expect(big).toBeHidden();
    await expect(open).toBeFocused();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: 번역 창과 큰 글씨 화면을 열어도 심각·치명 위반 0 (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const card = await openPlaces(page);
      const scan = async () => {
        const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('[data-debug-root]').analyze();
        return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }));
      };
      expect(await scan()).toEqual([]);
      await card.getByRole('button', { name: '후시미 이나리 신사 메모를 일본어로' }).click();
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByLabel('일본어 메모 번역').fill('窓際の席をお願いします');
      expect(await scan()).toEqual([]);
      await dialog(page).getByRole('button', { name: '저장' }).click();
      expect(await scan()).toEqual([]);
      await card.getByRole('button', { name: '후시미 이나리 신사 현지인에게 보여 주기' }).click();
      await expect(page.getByRole('dialog', { name: '후시미 이나리 신사 현지인에게 보여 주기' })).toBeVisible();
      expect(await scan()).toEqual([]);
    });
  }
});
