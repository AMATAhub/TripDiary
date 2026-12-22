/**
 * 촬영 시각·위치가 없는 사진으로 동선 그리기: 비슷한 사진끼리 묶기 → 여러 곳 합치기·순서 뒤집기·묶는 정도 → 저장,
 * 나눠 올린 사진이 앞서 올린 사진 다음으로 이어지기, 다이어리 자동 그리기.
 * 사진은 화면 안에서 그린 풍경(EXIF 없음)이라 장면마다 색과 모양이 달라요.
 */
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, flushStore, openWith, test } from './fixtures';

type FileBytes = { name: string; mimeType: string; buffer: Buffer };
type SavedPhoto = { id: string; fileName: string; date?: string; stopId?: string; instant?: number; routePin?: { time?: string; approx?: boolean; source: string } };

/** 장면(바다·숲·밤거리·사막)마다 조금씩 다른 사진. EXIF가 없어요 */
async function scenePhotos(page: Page, list: { name: string; scene: number; shift: number }[]): Promise<FileBytes[]> {
  const raw = await page.evaluate(async (specs) => {
    const draw = (ctx: CanvasRenderingContext2D, scene: number, shift: number) => {
      const sky = ['#8ecbff', '#dfeedd', '#0b1030', '#ffd9a0'][scene] as string;
      const ground = ['#1c6fa8', '#1f5a2a', '#23202e', '#c98a3c'][scene] as string;
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 480, 360);
      ctx.fillStyle = ground;
      ctx.fillRect(0, [150, 260, 220, 190][scene] as number, 480, 360);
      for (let i = 0; i < 9; i += 1) {
        const x = i * 56 + shift * 5;
        if (scene === 0) { ctx.fillStyle = '#e8f6ff'; ctx.fillRect(x, 190 + (i % 3) * 40, 40, 5); }
        if (scene === 1) { ctx.fillStyle = '#2f7a3a'; ctx.beginPath(); ctx.moveTo(x, 270); ctx.lineTo(x + 28, 60 + (i % 4) * 18); ctx.lineTo(x + 56, 270); ctx.fill(); }
        if (scene === 2) { ctx.fillStyle = '#3a3550'; ctx.fillRect(x, 70 + (i % 3) * 35, 44, 160); ctx.fillStyle = '#ffd35c'; for (let w = 0; w < 5; w += 1) ctx.fillRect(x + 8 + (w % 2) * 18, 110 + (i % 3) * 35 + w * 18, 8, 9); }
        if (scene === 3) { ctx.fillStyle = '#e0a552'; ctx.beginPath(); ctx.arc(x, 250, 60, Math.PI, 0); ctx.fill(); }
      }
    };
    return Promise.all(specs.map(async ({ name, scene, shift }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 360;
      draw(canvas.getContext('2d') as CanvasRenderingContext2D, scene, shift);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value as Blob), 'image/jpeg', 0.9));
      return { name, bytes: [...new Uint8Array(await blob.arrayBuffer())] };
    }));
  }, list);
  return raw.map((file) => ({ name: file.name, mimeType: 'image/jpeg', buffer: Buffer.from(file.bytes) }));
}

const flowScreen = (page: Page): Locator => page.locator('dialog').filter({ has: page.getByRole('list', { name: '단계' }) });

async function pick(page: Page, files: FileBytes[]): Promise<Locator> {
  const flow = flowScreen(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 10_000 });
  await flow.getByRole('button', { name: '사진 고르기', exact: true }).first().click();
  const consent = page.getByRole('dialog', { name: '여행 사진을 골라 볼까요?' });
  // 처음 한 번만 안내가 나와요
  if (await consent.isVisible().catch(() => false)) await consent.getByRole('button', { name: '사진 고르기' }).click();
  await (await chooser).setFiles(files);
  await expect(flow.getByRole('heading', { level: 2, name: '이렇게 다니셨어요' })).toBeVisible({ timeout: 20_000 });
  await expect(flow.getByRole('button', { name: '올린 순서 뒤집기' })).toBeVisible({ timeout: 20_000 });
  return flow;
}

/** 저장한 사진을 놓인 날짜·시각순으로 */
async function savedInOrder(page: Page): Promise<SavedPhoto[]> {
  const photos = await page.evaluate(() => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { photos: { tripId: string }[] } } } }).__ttotteona;
    return api.store.getState().photos.filter((photo) => photo.tripId === 'demo-kyoto') as unknown as SavedPhoto[];
  });
  const key = (photo: SavedPhoto) => `${photo.date} ${photo.routePin?.time}`;
  return photos.sort((a, b) => key(a).localeCompare(key(b)));
}

async function openFlow(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: '사진으로 흐름 채우기' }).click();
  await expect(flowScreen(page)).toBeVisible();
}

/** 미리보기 → 확인 → 저장 */
async function save(page: Page, flow: Locator): Promise<void> {
  const review = flow.getByRole('button', { name: /^확인할 것 \d+개 보기$/ });
  const done = flow.getByRole('button', { name: /^사진 \d+장 저장$/ });
  await expect(review.or(done)).toBeVisible();
  if (await review.isVisible()) await review.click();
  await done.click();
  await expect(flowScreen(page)).toHaveCount(0, { timeout: 20_000 });
}

test.describe('촬영 시각·위치 없는 사진 동선', () => {
  test('비슷한 사진끼리 묶고, 여러 곳을 한 번에 합치고, 나눠 올려도 순서가 이어져요', async ({ page }) => {
    await openWith(page, 4);
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    const first = await scenePhotos(page, [0, 0, 1, 1, 2, 2].map((scene, index) => ({ name: `photo${index + 1}.jpg`, scene, shift: index % 2 })));
    await openFlow(page);
    let flow = await pick(page, first);
    await expect(flow).toContainText('시각 정보가 없는 사진 6장은 올린 순서대로');
    // 세 장면 → 세 곳
    await expect(flow.getByText('3일 · 3곳')).toBeVisible();

    // 순서 뒤집기는 눌린 상태로 알 수 있고, 다시 누르면 돌아와요
    const flip = flow.getByRole('button', { name: '올린 순서 뒤집기' });
    await flip.click();
    await expect(flip).toHaveAttribute('aria-pressed', 'true');
    await flip.click();
    await expect(flip).toHaveAttribute('aria-pressed', 'false');
    await save(page, flow);
    await flushStore(page);
    const saved = await savedInOrder(page);
    expect(saved.map((photo) => photo.fileName)).toEqual(first.map((file) => file.name));
    expect(new Set(saved.map((photo) => photo.stopId)).size).toBe(3);
    // 정한 시각은 사실이 아니라 추정으로 남아요
    expect(saved.every((photo) => photo.instant === undefined && photo.routePin?.source === 'auto' && photo.routePin.approx)).toBe(true);

    // 두 번째로 올린 사진은 첫날로 돌아가지 않고 먼저 올린 사진 다음으로
    const second = await scenePhotos(page, [3, 3, 0, 0].map((scene, index) => ({ name: `photo${index + 7}.jpg`, scene, shift: 3 + (index % 2) })));
    await openFlow(page);
    flow = await pick(page, second);
    await expect(flow.getByRole('checkbox', { name: /먼저 올린 6장 다음으로 이어 그리기/ })).toBeChecked();
    await save(page, flow);
    await flushStore(page);
    expect((await savedInOrder(page)).map((photo) => photo.fileName)).toEqual([...first, ...second].map((file) => file.name));
  });

  test('하루에 순서대로 그리면 여러 곳 합치기로 처음~마지막 곳을 한 곳으로 합쳐요', async ({ page }) => {
    await openWith(page, 4);
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    const files = await scenePhotos(page, [0, 0, 1, 1, 2, 2, 3, 3].map((scene, index) => ({ name: `one${index + 1}.jpg`, scene, shift: index % 2 })));
    await openFlow(page);
    const flow = await pick(page, files);
    const where = flow.getByRole('combobox', { name: /촬영 시각 없는 사진 8장/ });
    const day = await where.locator('option').nth(1).getAttribute('value');
    await where.selectOption(day as string);
    // 촘촘히: 네 장면 → 네 곳
    await flow.getByRole('combobox', { name: '묶는 정도' }).selectOption('fine');
    await expect(flow.getByText('4곳 · 사진 8장').first()).toBeVisible();
    await flow.getByRole('button', { name: /여러 곳 합치기$/ }).click();
    const boxes = flow.getByRole('checkbox', { name: /번째 머문 곳 합치기에 넣기/ });
    await expect(boxes).toHaveCount(4);
    await boxes.nth(0).check();
    await expect(flow.getByRole('button', { name: '합치기', exact: true })).toBeDisabled();
    await boxes.nth(2).check();
    await expect(flow).toContainText('1번째부터 3번째까지 3곳을 한 곳으로 합쳐요.');
    await flow.getByRole('button', { name: '합치기', exact: true }).click();
    await expect(flow.getByText('2곳 · 사진 8장').first()).toBeVisible();
    await save(page, flow);
    await flushStore(page);
    const saved = await savedInOrder(page);
    expect(saved.map((photo) => photo.fileName)).toEqual(files.map((file) => file.name));
    expect(saved.map((photo) => photo.stopId === saved[0]?.stopId)).toEqual([true, true, true, true, true, true, false, false]);
  });

  test('다이어리 자동 그리기: 비슷한 사진끼리 묶어 일정 순서로 제안하고, 저장·되돌리기가 돼요', async ({ page }) => {
    await openWith(page, 4);
    await page.goto('/diary?trip=demo-kyoto&debug=1');
    await debugReady(page);
    const files = await scenePhotos(page, [3, 3, 0, 0].map((scene, index) => ({ name: `day${index + 1}.jpg`, scene, shift: index % 2 })));
    // 흐름을 거치지 않고 첫날 앨범에만 넣어 둔 사진 (시각·위치 없음)
    const date = await page.evaluate(async (list) => {
      const { store } = (window as unknown as { __ttotteona: { store: { getTrip: (id: string) => { startDate: string }; addPhoto: (meta: unknown, blobs: { full: Blob; thumb: Blob }) => Promise<void> } } }).__ttotteona;
      const day = store.getTrip('demo-kyoto').startDate;
      for (const [index, { name, bytes }] of list.entries()) {
        const blob = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
        await store.addPhoto({ id: `ph_day${index}`, tripId: 'demo-kyoto', fileName: name, date: day, linkSource: 'none', width: 480, height: 360, size: blob.size, hash: `day${index}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString() }, { full: blob, thumb: blob });
      }
      return day;
    }, files.map((file) => ({ name: file.name, bytes: [...file.buffer] })));
    await flushStore(page);
    await page.goto(`/diary?trip=demo-kyoto&date=${date}&debug=1`);
    await debugReady(page);
    const draw = page.getByRole('button', { name: '위치 없는 사진 4장 자동 그리기' });
    // 폰에서는 사진 동선이 탭 안에 있어요
    const tab = page.getByRole('tab', { name: '사진 동선' });
    await expect(draw.or(tab).first()).toBeVisible();
    if (await tab.isVisible()) await tab.click();
    await draw.click();
    const dialog = page.getByRole('dialog', { name: '자동 그리기' });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const places = dialog.getByRole('combobox', { name: /찍은 곳$/ });
    await expect(places).toHaveCount(4);
    const chosen = await places.evaluateAll((list) => list.map((item) => (item as HTMLSelectElement).value));
    expect(chosen[0]).toBe(chosen[1]);
    expect(chosen[2]).toBe(chosen[3]);
    expect(chosen[0]).not.toBe(chosen[2]);
    await dialog.getByRole('button', { name: '동선 저장' }).click();
    await expect(page.getByText('2곳', { exact: true })).toBeVisible();
    expect((await savedInOrder(page)).map((photo) => photo.fileName)).toEqual(files.map((file) => file.name));
    await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(async () => (await savedInOrder(page)).every((photo) => photo.routePin === undefined && photo.stopId === undefined)).toBe(true);
  });
});
