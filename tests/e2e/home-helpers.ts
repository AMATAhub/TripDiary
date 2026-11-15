import type { Locator, Page } from '@playwright/test';

/** 홈 사진·편집 spec이 쓰는 도우미 */

type Api = {
  store: {
    getState: () => { trips: { id: string; name: string; startDate: string; places: { id: string; name: string }[] }[]; preferences: { homeLayout?: unknown } };
    addPhoto: (meta: unknown, blobs: { full: Blob; thumb: Blob }) => Promise<void>;
    flush: () => Promise<void>;
  };
  setFaults: (patch: Record<string, unknown>) => void;
};

/**
 * 시각을 2026-11-15 정오(UTC)로 고정해요(데모 여행 날짜가 '오늘' 기준이라). 페이지를 열기 전에 불러요.
 * fixtures가 E2E_FAKE_TIME으로 이미 시계를 달았으면 그 시계를 그대로 써요(runFor로 시간을 넘기는 건 같아요).
 */
export async function freezeClock(page: Page): Promise<void> {
  if (process.env.E2E_FAKE_TIME) return;
  await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
}

/**
 * 데모 여행 중 다녀온 여행 둘에 작은 사진을 넣어요: 교토 단풍 여행 3장(첫 장은 첫 장소에 연결), 로마와 밀라노 2장.
 * 사진 카드의 차례: 최근 여행(교토)부터, 여행 안에서는 찍은 차례.
 */
export async function addReelPhotos(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = (window as unknown as { __ttotteona: Api }).__ttotteona;
    const trips = api.store.getState().trips;
    const plan: [string, number][] = [
      ['demo-kyoto', 3],
      ['demo-rome', 2],
    ];
    const colors = ['#c0392b', '#2e86c1', '#28b463', '#af7ac5', '#f39c12'];
    let n = 0;
    for (const [tripId, count] of plan) {
      const trip = trips.find((item) => item.id === tripId);
      if (!trip) throw new Error(`no trip ${tripId}`);
      for (let i = 0; i < count; i += 1) {
        const canvas = document.createElement('canvas');
        canvas.width = 120;
        canvas.height = 80;
        const context = canvas.getContext('2d');
        if (context) {
          context.fillStyle = colors[n % colors.length] ?? '#888';
          context.fillRect(0, 0, 120, 80);
        }
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b as Blob), 'image/jpeg'));
        const id = `reel_${tripId}_${i}`;
        await api.store.addPhoto(
          {
            id,
            tripId,
            fileName: `${id}.jpg`,
            date: trip.startDate,
            takenAt: `${trip.startDate}T1${i}:00:00`,
            ...(i === 0 && trip.places[0] ? { placeId: trip.places[0].id, linkSource: 'user' } : { linkSource: 'none' }),
            width: 120,
            height: 80,
            size: blob.size,
            hash: `hash-${id}`,
            createdAt: '2026-11-01T00:00:00.000Z',
          },
          { full: blob, thumb: blob },
        );
        n += 1;
      }
    }
    await api.store.flush();
  });
}

export const photoCard = (page: Page): Locator => page.locator('section[aria-labelledby="home-photos"]');
/** 사진 카드의 "3 / 24" 위치 표시 */
export const reelPosition = (page: Page): Locator => photoCard(page).locator('p[aria-live]');
/** 자동 넘기기가 지금 돌고 있는지 (data-playing) */
export const reelHost = (page: Page): Locator => page.locator('[data-playing]');

/** 홈 카드 차례 (화면에 보이는 슬롯 차례 = DOM 차례) */
export async function slotOrder(page: Page): Promise<string[]> {
  return page.locator('[data-slot-id]').evaluateAll((slots) => slots.map((slot) => (slot as HTMLElement).dataset.slotId ?? ''));
}

export async function setFaults(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((value) => (window as unknown as { __ttotteona: Api }).__ttotteona.setFaults(value), patch);
}

export async function storedHomeLayout(page: Page): Promise<unknown> {
  return page.evaluate(() => (window as unknown as { __ttotteona: Api }).__ttotteona.store.getState().preferences.homeLayout);
}

/** 탭을 숨긴 것처럼(visibilitychange) — 브라우저 창은 그대로라 문서 상태만 바꿔요 */
export async function setTabHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
