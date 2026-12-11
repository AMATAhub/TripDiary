import type { Page } from '@playwright/test';
import { debugReady, expect, openDebug, openWith, test } from './fixtures';
import { setFakeNow } from './prd-helpers';

/**
 * 새로고침·탭 닫기 직전의 변경이 사라지지 않는지 (store의 "아직 저장 안 된 변경" 기록 — docs/DATA_MIGRATIONS.md "닫기 직전 변경 지키기").
 * (a) 쓰기 지연 장애 중 고치고 바로 새로고침 (b) 장애 없이 같은 틱에 새로고침
 * (c) 감상 노트·사진 메모·프로필 이름을 600ms 안에 새로고침 (d) 탭을 닫고 다시 열기 (e) 두 탭
 */

type TripLite = {
  id: string;
  name: string;
  startDate: string;
  rev: number;
  updatedAt: string;
  notes: { date: string; text: string; updatedAt: string }[];
  places: { id: string; name: string }[];
  schedule: { id: string; placeId: string }[];
};
type Api = {
  store: {
    getState: () => { trips: TripLite[]; photos: { id: string; note?: string }[]; preferences: { name: string; theme: string } };
    updateTrip: (id: string, fn: (t: TripLite) => TripLite) => unknown;
    removeTrip: (id: string) => () => void;
    updatePreferences: (fn: (p: { name: string; theme: string }) => unknown) => void;
    addPhoto: (meta: unknown, blobs: { full: Blob; thumb: Blob }) => Promise<void>;
    flush: () => Promise<void>;
  };
  setFaults: (patch: Record<string, unknown>) => void;
};
type Win = { __ttotteona: Api };

const JOURNAL_PREFIX = 'ttotteona:journal:';

function tripOf(page: Page, id: string): Promise<TripLite | undefined> {
  return page.evaluate((tripId) => (window as unknown as Win).__ttotteona.store.getState().trips.find((trip) => trip.id === tripId), id);
}

/** 저장이 다 끝난 뒤 남은 기록(이 탭 것 포함) 키 */
async function journalKeys(page: Page): Promise<string[]> {
  return page.evaluate(async (prefix) => {
    await (window as unknown as Win).__ttotteona.store.flush();
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix));
  }, JOURNAL_PREFIX);
}

async function closeTab(page: Page): Promise<void> {
  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;
}

async function reloadNow(page: Page): Promise<void> {
  await page.reload();
  await debugReady(page);
}

/** 작은 JPEG 하나를 사진으로 넣어요 (메타+파일을 함께 기다려서 넣는 기존 흐름). */
async function addPhoto(page: Page, tripId: string, date: string): Promise<string> {
  return page.evaluate(
    async ({ tripId: trip, date: day }) => {
      const canvas = new OffscreenCanvas(16, 16);
      const context = canvas.getContext('2d');
      if (context) {
        context.fillStyle = '#3a7';
        context.fillRect(0, 0, 16, 16);
      }
      const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
      const id = 'ph_unload_memo';
      await (window as unknown as Win).__ttotteona.store.addPhoto(
        { id, tripId: trip, fileName: 'unload.jpg', date: day, takenAt: `${day}T10:00:00`, linkSource: 'none', width: 16, height: 16, size: blob.size, hash: 'unload-memo', createdAt: new Date().toISOString() },
        { full: blob, thumb: blob },
      );
      return id;
    },
    { tripId, date },
  );
}

test.describe('닫기 직전 변경 지키기', () => {
  // 프로필 이름 칸이 바로 보이는 옛 디자인으로 재요. 새 디자인은 stage8-tripi.spec.ts
  test.use({ parts: { 'profile.body': 'classic' } });
  test('(a) 쓰기 지연 중 고치고 바로 새로고침해도 마지막 변경이 남아요', async ({ page }) => {
    await openWith(page, 4);
    await page.evaluate(() => {
      const api = (window as unknown as Win).__ttotteona;
      api.setFaults({ delayMs: 1500 });
      api.store.updateTrip('demo-paris', (t) => ({ ...t, name: '지연 중 바꾼 이름' }));
      api.store.updatePreferences((p) => ({ ...p, theme: 'dark' }));
      // 지연은 지금 문서의 쓰기에만 걸어 둬요(새로 연 문서까지 느려지면 첫 화면이 늦어 글꼴 preload 경고가 떠요).
      sessionStorage.removeItem('ttotteona:debug:faults');
    });
    await reloadNow(page);
    expect.soft((await tripOf(page, 'demo-paris'))?.name).toBe('지연 중 바꾼 이름');
    expect.soft(await page.evaluate(() => (window as unknown as Win).__ttotteona.store.getState().preferences.theme)).toBe('dark');
    // 남은 기록이 없고, 한 번 더 새로고침해도(= 저장소에 실제로 들어갔어요) 그대로예요
    expect(await journalKeys(page)).toEqual([]);
    await reloadNow(page);
    expect((await tripOf(page, 'demo-paris'))?.name).toBe('지연 중 바꾼 이름');
  });

  test('(b) 장애 없이 같은 틱에 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 4);
    await page.evaluate(() => {
      const api = (window as unknown as Win).__ttotteona;
      api.store.updateTrip('demo-rome', (t) => ({ ...t, name: '같은 틱에 바꾼 이름' }));
      window.location.reload();
    });
    await page.waitForLoadState('load');
    await debugReady(page);
    expect((await tripOf(page, 'demo-rome'))?.name).toBe('같은 틱에 바꾼 이름');
    expect(await journalKeys(page)).toEqual([]);
  });

  test('(c) 감상 노트를 쓰고 600ms 안에 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 4);
    const paris = await tripOf(page, 'demo-paris');
    if (!paris) throw new Error('demo-paris 없음');
    await setFakeNow(page, `${paris.startDate}T12:00:00+01:00`); // 시작 전 여행은 다이어리에서 쓰지 않아요 → 첫날로
    await page.goto(`/diary?trip=demo-paris&date=${paris.startDate}&debug=1`);
    const note = page.getByRole('textbox', { name: /의 감상$/ });
    await note.fill('새로고침 직전에 쓴 감상');
    await reloadNow(page);
    expect((await tripOf(page, 'demo-paris'))?.notes.find((item) => item.date === paris.startDate)?.text).toBe('새로고침 직전에 쓴 감상');
    await expect(page.getByRole('textbox', { name: /의 감상$/ })).toHaveValue('새로고침 직전에 쓴 감상');
  });

  test('(c) 사진 메모를 쓰고 600ms 안에 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 4);
    const paris = await tripOf(page, 'demo-paris');
    if (!paris) throw new Error('demo-paris 없음');
    const photoId = await addPhoto(page, 'demo-paris', paris.startDate);
    await setFakeNow(page, `${paris.startDate}T12:00:00+01:00`); // 시작 전 여행은 다이어리에서 쓰지 않아요 → 첫날로
    await page.goto(`/diary?trip=demo-paris&date=${paris.startDate}&debug=1`);
    await page.getByRole('button', { name: /크게 보기/ }).first().click();
    const dialog = page.getByRole('dialog', { name: '사진 크게 보기' });
    await dialog.getByLabel('사진 메모').fill('닫기 직전 사진 메모');
    await reloadNow(page);
    expect(await page.evaluate((id) => (window as unknown as Win).__ttotteona.store.getState().photos.find((photo) => photo.id === id)?.note, photoId)).toBe('닫기 직전 사진 메모');
  });

  test('(c) 프로필 이름은 "변경 적용"을 눌러야 저장되고, 누른 바로 뒤 새로고침해도 남아요', async ({ page }) => {
    await openWith(page, 0, '/profile');
    await page.getByRole('textbox', { name: '이름' }).fill('바로닫기');
    await expect(page.getByRole('status').filter({ hasText: '변경 적용' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as Win).__ttotteona.store.getState().preferences.name)).not.toBe('바로닫기');
    await page.getByRole('button', { name: '변경 적용' }).click();
    await reloadNow(page);
    expect(await page.evaluate(() => (window as unknown as Win).__ttotteona.store.getState().preferences.name)).toBe('바로닫기');
    await expect(page.getByRole('textbox', { name: '이름' })).toHaveValue('바로닫기');
  });

  test('(d) 탭을 닫았다 다시 열어도 지연 중이던 변경과 쓰던 감상이 남아요', async ({ page, context }) => {
    await openWith(page, 4);
    const paris = await tripOf(page, 'demo-paris');
    if (!paris) throw new Error('demo-paris 없음');
    await setFakeNow(page, `${paris.startDate}T12:00:00+01:00`); // 시작 전 여행은 다이어리에서 쓰지 않아요 → 첫날로
    await page.goto(`/diary?trip=demo-paris&date=${paris.startDate}&debug=1`);
    await debugReady(page);
    await page.evaluate(() => {
      const api = (window as unknown as Win).__ttotteona;
      api.setFaults({ delayMs: 1500 });
      api.store.updateTrip('demo-kyoto', (t) => ({ ...t, name: '닫기 전에 바꾼 이름' }));
    });
    await page.getByRole('textbox', { name: /의 감상$/ }).fill('탭을 닫기 직전에 쓴 감상');
    await closeTab(page);

    const again = await context.newPage();
    await openDebug(again);
    expect.soft((await tripOf(again, 'demo-kyoto'))?.name).toBe('닫기 전에 바꾼 이름');
    expect.soft((await tripOf(again, 'demo-paris'))?.notes.find((item) => item.date === paris.startDate)?.text).toBe('탭을 닫기 직전에 쓴 감상');
    expect(await journalKeys(again)).toEqual([]);
  });

  test('저장 실패로 되돌린 변경은 새로고침해도 되살아나지 않아요', async ({ page, allowConsole }) => {
    allowConsole(/\[store\] write failed/);
    await openWith(page, 4);
    await page.evaluate(() => (window as unknown as Win).__ttotteona.setFaults({ saveFail: true }));
    await page.evaluate(() => (window as unknown as Win).__ttotteona.store.updateTrip('demo-paris', (t) => ({ ...t, name: '되돌린 이름' })));
    await expect(page.getByText(/저장하지 못했어요\. 방금 변경은 되돌렸고/)).toBeVisible();
    await page.evaluate(() => (window as unknown as Win).__ttotteona.setFaults({ saveFail: false }));
    expect(await journalKeys(page)).toEqual([]);
    await reloadNow(page);
    expect((await tripOf(page, 'demo-paris'))?.name).toBe('파리 가을 산책');
  });

  test('(e) 두 탭: 닫힌 탭의 남은 변경은 다른 탭이 나중에 저장한 내용·삭제를 덮지 않고 합쳐져요', async ({ page, context }) => {
    await openWith(page, 4);
    const other = await context.newPage();
    await openDebug(other);
    const paris = await tripOf(page, 'demo-paris');
    if (!paris) throw new Error('demo-paris 없음');
    const doomed = paris.places[0]?.id;
    if (!doomed) throw new Error('장소 없음');

    // 탭 A: 저장이 늦는 사이 이름과 하루 메모를 고치고 바로 닫아요 (삭제할 장소는 아직 들고 있어요)
    await page.evaluate((date) => {
      const api = (window as unknown as Win).__ttotteona;
      api.setFaults({ delayMs: 5000 });
      const at = new Date().toISOString();
      api.store.updateTrip('demo-paris', (t) => ({ ...t, name: 'A 탭 이름', notes: [...t.notes.filter((n) => n.date !== date), { date, text: 'A 탭 메모', updatedAt: at }] }));
      api.store.updateTrip('demo-rome', (t) => ({ ...t, name: 'A 탭이 고친 로마' }));
    }, paris.startDate);
    await closeTab(page);

    // 탭 B: 그 뒤에 같은 여행의 이름을 고치고 장소 하나를 지우고, 로마 여행은 통째로 지워요 (저장 완료)
    await other.evaluate((placeId) => {
      const api = (window as unknown as Win).__ttotteona;
      api.store.updateTrip('demo-paris', (t) => ({ ...t, name: 'B 탭 이름', places: t.places.filter((p) => p.id !== placeId), schedule: t.schedule.filter((s) => s.placeId !== placeId) }));
      api.store.removeTrip('demo-rome');
      return api.store.flush();
    }, doomed);

    // 탭 C: 새로 열면 A의 남은 변경을 저장소에 합쳐 넣어요. A가 아직 닫히는 중이면(잠금이 늦게 풀리면)
    // 열려 있는 탭(B·C)이 잠금이 풀리는 즉시 넣어요 → 곧 합쳐진 모습이 돼요(기다려서 봐요).
    const third = await context.newPage();
    await openDebug(third);
    await expect.poll(async () => (await tripOf(third, 'demo-paris'))?.notes.find((n) => n.date === paris.startDate)?.text).toBe('A 탭 메모');
    const merged = await tripOf(third, 'demo-paris');
    expect.soft(merged?.name).toBe('B 탭 이름');
    expect.soft(merged?.places.some((p) => p.id === doomed)).toBe(false);
    expect.soft(await tripOf(third, 'demo-rome')).toBeUndefined();
    await expect.poll(() => journalKeys(third)).toEqual([]);
    // 열려 있던 탭 B도 합친 결과를 받아요
    await expect.poll(async () => (await tripOf(other, 'demo-paris'))?.notes.find((n) => n.date === paris.startDate)?.text).toBe('A 탭 메모');
    expect((await tripOf(other, 'demo-paris'))?.name).toBe('B 탭 이름');
  });
});
