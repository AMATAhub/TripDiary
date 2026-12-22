/**
 * PRD·인벤토리 E2E가 같이 쓰는 도우미. 앱의 소스는 건드리지 않고, 디버그 API(`?debug=1`의 window.__ttotteona)로만 데이터를 넣어요.
 */
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, reset } from './fixtures';

const STAMP = '2026-01-01T00:00:00.000Z';

export interface PlaceSeed {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
  category?: string;
  stayMinutes?: number;
  openTime?: string;
  closeTime?: string;
  hoursVerified?: boolean;
  source?: 'sample' | 'manual' | 'shared' | 'provider';
}
export interface ItemSeed {
  id: string;
  placeId: string;
  date: string;
  start: string;
  end: string;
  fixed?: boolean;
  travelMinutes?: number;
  travelSource?: 'estimated' | 'user';
  timeSource?: 'auto' | 'user';
}
export interface VisitSeed {
  id: string;
  date: string;
  title: string;
  time?: string;
  placeId?: string;
  scheduleItemId?: string;
}
export interface TripSeed {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  timezone?: string;
  destinations?: { city: string; country: string; countryCode: string; lat?: number; lng?: number }[];
  places?: PlaceSeed[];
  schedule?: ItemSeed[];
  visits?: VisitSeed[];
  isSample?: boolean;
  archived?: boolean;
  notes?: { date: string; text: string }[];
  dayStart?: string;
  dayEnd?: string;
}

export const TOKYO = { city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 };
export const PARIS = { city: '파리', country: '프랑스', countryCode: '250', lat: 48.85, lng: 2.35 };

/** 장소 4곳 · 일정 4개(같은 날) · 계획 밖 방문 1개인 도쿄 여행 (AC-ID1-1 시나리오) */
export function tokyoDay(over: Partial<TripSeed> = {}): TripSeed {
  const coords: [number, number][] = [
    [35.7148, 139.7967],
    [35.6764, 139.6993],
    [35.6585, 139.7022],
    [35.6654, 139.7707],
  ];
  const names = ['센소지', '메이지 신궁', '시부야 스카이', '쓰키지 시장'];
  const times: [string, string][] = [
    ['09:00', '10:00'],
    ['11:00', '12:00'],
    ['13:00', '14:00'],
    ['15:00', '16:00'],
  ];
  return {
    id: 'prd-tokyo',
    name: '도쿄 나들이',
    startDate: '2026-11-03',
    endDate: '2026-11-05',
    timezone: 'Asia/Tokyo',
    destinations: [TOKYO],
    places: names.map((name, i) => ({ id: `p${i + 1}`, name, lat: coords[i]?.[0], lng: coords[i]?.[1], stayMinutes: 60 })),
    schedule: times.map(([start, end], i) => ({ id: `s${i + 1}`, placeId: `p${i + 1}`, date: '2026-11-03', start, end })),
    visits: [{ id: 'v-extra', date: '2026-11-03', title: '편의점', time: '17:00' }],
    ...over,
  };
}

/** 빈 여행장으로 열고 여행들을 넣어요. */
export async function openWithTrips(page: Page, trips: TripSeed[], path = '/'): Promise<void> {
  const url = path.includes('?') ? `${path}&debug=1` : `${path}?debug=1`;
  await page.goto(url);
  await debugReady(page);
  await reset(page);
  await putTrips(page, trips);
  if (trips.length > 0 || path !== '/') {
    await page.goto(url);
    await debugReady(page);
  }
}

export async function putTrips(page: Page, trips: TripSeed[]): Promise<void> {
  await page.evaluate(
    async ({ trips: seeds, stamp }) => {
      const api = (window as unknown as { __ttotteona: { store: { putTrip: (t: unknown) => unknown; flush: () => Promise<void> }; demoTrips: (n: 1) => Record<string, unknown>[] } }).__ttotteona;
      const base = api.demoTrips(1)[0] as Record<string, unknown>;
      for (const seed of seeds) {
        api.store.putTrip({
          ...base,
          id: seed.id,
          name: seed.name,
          startDate: seed.startDate,
          endDate: seed.endDate,
          timezone: seed.timezone ?? 'Asia/Tokyo',
          destinations: seed.destinations ?? [{ city: '도쿄', country: '일본', countryCode: '392', lat: 35.68, lng: 139.76 }],
          isSample: seed.isSample ?? false,
          archived: seed.archived ?? false,
          cover: undefined,
          dayStart: seed.dayStart ?? '09:00',
          dayEnd: seed.dayEnd ?? '21:00',
          places: (seed.places ?? []).map((place) => ({
            city: '',
            category: '문화',
            stayMinutes: 60,
            priority: 2,
            hoursVerified: false,
            source: 'manual',
            note: '',
            updatedAt: stamp,
            ...place,
          })),
          schedule: (seed.schedule ?? []).map((item) => ({ fixed: false, travelMinutes: 0, travelSource: 'estimated', updatedAt: stamp, ...item })),
          visits: (seed.visits ?? []).map((visit) => ({ memo: '', updatedAt: stamp, ...visit })),
          notes: (seed.notes ?? []).map((note) => ({ updatedAt: stamp, ...note })),
          companions: [],
          themes: [],
        });
      }
      await api.store.flush();
    },
    { trips, stamp: STAMP },
  );
}

/** 작은 JPEG를 앱 저장소에 사진으로 넣어요. 연결 필드는 그대로 넘겨요. */
export async function addPhoto(page: Page, meta: { id: string; tripId: string; date?: string; placeId?: string; visitId?: string; linkSource?: string; takenAt?: string; offset?: string; createdAt?: string }): Promise<void> {
  await page.evaluate(async (input) => {
    const api = (window as unknown as { __ttotteona: { store: { addPhoto: (m: unknown, b: { full: Blob; thumb: Blob }) => Promise<void>; flush: () => Promise<void> } } }).__ttotteona;
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = '#c33';
      context.fillRect(0, 0, 40, 30);
    }
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b as Blob), 'image/jpeg'));
    await api.store.addPhoto(
      { linkSource: 'none', fileName: `${input.id}.jpg`, createdAt: '2026-01-01T00:00:00.000Z', width: 40, height: 30, size: blob.size, hash: `hash-${input.id}`, ...input },
      { full: blob, thumb: blob },
    );
    await api.store.flush();
  }, meta);
}

export async function setFakeNow(page: Page, iso: string | null): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { __ttotteona: { setFakeNow?: unknown } }).__ttotteona.setFakeNow === 'function');
  await page.evaluate((value) => (window as unknown as { __ttotteona: { setFakeNow: (d: Date | null) => void } }).__ttotteona.setFakeNow(value ? new Date(value) : null), iso);
}

/** 다이어리 타임라인의 줄(li)들 */
export const timelineRows = (page: Page): Locator => page.locator('ol[aria-label$="타임라인"] > li');

/** 모든 화면 방문 중 외부로 나가는 요청(localhost·data·blob 제외)을 모아요. */
export function watchExternal(page: Page): { requests: string[]; withBody: string[] } {
  const requests: string[] = [];
  const withBody: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    const host = new URL(url).hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') requests.push(`${request.method()} ${url}`);
    if (['POST', 'PUT', 'PATCH'].includes(request.method())) withBody.push(`${request.method()} ${url}`);
  });
  return { requests, withBody };
}

export { expect };
