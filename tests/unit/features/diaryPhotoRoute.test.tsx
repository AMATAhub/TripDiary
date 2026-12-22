/**
 * 다이어리 "사진 동선"은 "이렇게 다니셨어요" 미리보기와 같은 흐름 엔진이에요.
 * - 흐름으로 저장한 사진: 저장한 순간·날짜·머문 곳 그대로 → 미리보기와 같은 순서, 새벽 사진은 전날 밤 끝("다음 날 00:30").
 * - 흐름 밖에서 가져온 사진(흐름 칸 없음): 저장한 날짜(앨범 날짜)를 지키고, 그날 안에서 같은 규칙으로 묶어요.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { type FlowPhotoInput, type TripFlow, buildPhotoFlow } from '@/domain/photoFlow';
import type { PhotoMeta } from '@/domain/types';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { PhotoRoute } from '@/features/diary/PhotoRoute';
import { diaryFlow, flowTripKey, routeDay } from '@/features/diary/diaryFlow';
import { applyOps, buildSavePlan } from '@/features/photoflow/flowEdit';
import { ToastProvider } from '@/ui';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

const D1 = '2026-11-04';
const D2 = '2026-11-05';
const trip = makeTrip({
  startDate: D1,
  endDate: '2026-11-07',
  timezone: 'Asia/Tokyo',
  places: [
    makePlace('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785 }),
    makePlace('sannen', { name: '산넨자카', lat: 34.9959, lng: 135.7809 }),
    makePlace('nishiki', { name: '니시키 시장', lat: 35.005, lng: 135.7649 }),
  ],
});

type Spec = [id: string, takenAt: string, lat?: number, lng?: number];
/** e2e(photo-flow)와 같은 교토 사진: 1일 차 밤 21:40 숙소 근처 → 2일 차 00:30 새벽 사진(같은 곳) → 아침 08:40 */
const SPECS: Spec[] = [
  ['k01', `${D1}T09:10:00`, 34.9949, 135.785],
  ['k02', `${D1}T09:40:00`, 34.995, 135.7851],
  ['k03', `${D1}T10:30:00`, 34.9959, 135.7809],
  ['k04', `${D1}T12:30:00`, 35.005, 135.7649],
  ['k05', `${D1}T14:00:00`],
  ['k06', `${D1}T21:40:00`, 35.004, 135.76],
  ['k07', `${D2}T00:30:00`, 35.0041, 135.7601],
  ['k08', `${D2}T08:40:00`, 35.004, 135.76],
  ['k10', `${D2}T15:00:00`, 35.017, 135.6715],
];

const inputs: FlowPhotoInput[] = SPECS.map(([id, takenAt, lat, lng]) => ({ id, takenAt, offset: '+09:00', ...(lat !== undefined ? { lat, lng } : {}) }));

/** 미리보기 흐름 (고친 것 없이) */
function previewFlow(): TripFlow {
  return buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
}

/** 미리보기에서 저장한 모습 (saveFlow와 같은 칸) */
function savedMetas(flow: TripFlow): PhotoMeta[] {
  const plan = buildSavePlan(applyOps(flow, []), trip, { visits: {} });
  return plan.photos.map((planned) => {
    const spec = SPECS.find(([id]) => id === planned.id) as Spec;
    const time = flow.resolved.find((photo) => photo.id === planned.id);
    return makePhoto(planned.id, trip.id, {
      takenAt: spec[1],
      offset: '+09:00',
      ...(spec[2] !== undefined ? { lat: spec[2], lng: spec[3] } : {}),
      date: planned.date,
      ...(planned.placeId ? { placeId: planned.placeId } : {}),
      linkSource: planned.linkSource,
      ...(planned.stopId ? { stopId: planned.stopId } : {}),
      ...(time?.instant !== undefined ? { instant: time.instant, timeSource: time.timeSource, localTimezone: time.local?.timezone } : {}),
    });
  });
}

/** 이 기능 전에 가져온 사진: 흐름 칸 없이 찍은 날짜 그대로 */
function legacyMetas(): PhotoMeta[] {
  return SPECS.map(([id, takenAt, lat, lng]) => makePhoto(id, trip.id, { takenAt, offset: '+09:00', ...(lat !== undefined ? { lat, lng } : {}), date: takenAt.slice(0, 10) }));
}

const order = (flow: TripFlow, date: string) => flow.days.find((day) => day.date === date)?.stops.map((stop) => stop.id) ?? [];

describe('다이어리 사진 동선 = 미리보기 흐름', () => {
  it('흐름으로 저장한 사진: 미리보기와 같은 머문 곳 순서이고, 새벽 사진은 전날 밤 끝에 "다음 날"로 붙어요', () => {
    const preview = previewFlow();
    const metas = savedMetas(preview);
    // 저장 계획도 새벽 사진을 전날로 넣어요
    expect(metas.find((photo) => photo.id === 'k07')?.date).toBe(D1);
    const flow = diaryFlow(trip, metas, DEFAULT_MATCH_THRESHOLDS);
    const day1 = routeDay(flow, trip, metas, D1);
    expect(day1?.stops.map((item) => item.stop.id)).toEqual(order(preview, D1));
    expect(day1?.stops.map((item) => item.name)).toEqual(['기요미즈데라', '산넨자카', '니시키 시장', '이름 없는 곳']);
    const last = day1?.stops.at(-1);
    expect(last?.time).toBe('21:40 – 다음 날 00:30');
    expect(last?.stop.photoIds).toEqual(['k06', 'k07']);
    expect(last?.lodging).toBe(true);
    // 첫 곳이 00:30이 아니에요 (예전 동선은 시각만 보고 맨 위에 놓았어요)
    expect(day1?.stops[0]?.time).toBe('09:10–09:40');
    expect(day1?.stops[1]?.move?.text).toMatch(/^약 0\.4 km · 50분 · 걸어서\(추정\)$/);
    const day2 = routeDay(flow, trip, metas, D2);
    expect(day2?.stops.map((item) => item.stop.id)).toEqual(order(preview, D2));
    expect(day2?.stops.flatMap((item) => item.stop.photoIds)).not.toContain('k07');
    expect(day2?.stops[0]?.lodging).toBe(true);
  });

  it('흐름 밖에서 가져온 사진(흐름 칸 없음)은 저장한 날짜를 지켜요: 새벽 사진도 앨범과 같은 날(찍은 날)에 보여요', () => {
    const metas = legacyMetas();
    const flow = diaryFlow(trip, metas, DEFAULT_MATCH_THRESHOLDS);
    const day1 = routeDay(flow, trip, metas, D1);
    const day2 = routeDay(flow, trip, metas, D2);
    expect(day1?.stops.flatMap((item) => item.stop.photoIds)).not.toContain('k07');
    expect(day1?.stops.at(-1)?.time).toBe('21:40');
    expect(day2?.stops.flatMap((item) => item.stop.photoIds)).toContain('k07');
    // 모든 사진이 저장한 날짜(앨범 날짜)의 흐름에 있어요
    for (const photo of metas) expect(flow.resolved.find((item) => item.id === photo.id)?.day).toBe(photo.date);
    // 직접 다른 날로 옮긴 사진도 그 날짜 그대로
    const moved = metas.map((photo) => (photo.id === 'k10' ? { ...photo, date: '2026-11-06' } : photo));
    expect(diaryFlow(trip, moved, DEFAULT_MATCH_THRESHOLDS).resolved.find((item) => item.id === 'k10')?.day).toBe('2026-11-06');
  });

  it('저장할 때 "찍은 날짜로" 답한 새벽 사진과 직접 나눈 머문 곳은 그대로 지켜요', () => {
    const preview = buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS, lateNightMode: 'same-day' });
    // 기요미즈데라(k01·k02)를 둘로 나눠 저장
    const edited = applyOps(preview, [{ kind: 'split', photoId: 'k02' }]);
    const metas = savedMetas(edited.flow);
    const flow = diaryFlow(trip, metas, DEFAULT_MATCH_THRESHOLDS);
    expect(routeDay(flow, trip, metas, D2)?.stops[0]?.stop.photoIds).toContain('k07');
    expect(routeDay(flow, trip, metas, D1)?.stops.slice(0, 2).map((item) => item.stop.photoIds)).toEqual([['k01'], ['k02']]);
  });

  it('흐름 열쇠는 감상·이름 같은 변경에는 그대로라 다시 계산하지 않아요', () => {
    const renamed = { ...trip, name: '새 이름', notes: [] };
    expect(flowTripKey(renamed)).toBe(flowTripKey(trip));
    expect(flowTripKey({ ...trip, visits: [{ id: 'v1', date: D1, title: '방문', memo: '', updatedAt: trip.updatedAt }] })).not.toBe(flowTripKey(trip));
  });
});

describe('PhotoRoute 화면', () => {
  let store: AppStore;
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
    // jsdom에는 <dialog>의 showModal·close가 없어요
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });
  beforeEach(async () => {
    store = new AppStore(new MemoryRepository());
    await store.init();
  });
  afterEach(cleanup);
  const wrap = (children: ReactNode) => (
    <MemoryRouter>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );

  it('사진이 없는 날도 오른쪽 칸은 보여요: 사진을 가져오면 그려진다고 알려요', () => {
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={[]} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    const card = screen.getByRole('region', { name: '사진 동선' });
    expect(card.textContent).toContain('이 날 사진이 아직 없어요');
  });

  it('그날 흐름: 지도 번호 목록·이동(추정)·숙소(추정)·"다음 날 00:30", 방문 기록은 그 흐름 날짜·시각으로 열려요', () => {
    const metas = savedMetas(previewFlow());
    const onWriteVisit = vi.fn();
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={onWriteVisit} onOpenPhotos={vi.fn()} />));
    const card = screen.getByRole('region', { name: '사진 동선' });
    const thumbs = within(within(card).getByRole('list', { name: '머문 곳 순서' })).getAllByRole('button');
    expect(thumbs.map((thumb) => thumb.getAttribute('aria-label'))).toEqual([
      '1. 기요미즈데라, 09:10–09:40, 사진 2장, 방문 기록 열기',
      '2. 산넨자카, 10:30, 사진 1장, 방문 기록 열기',
      '3. 니시키 시장, 12:30, 사진 1장, 방문 기록 열기',
      '4. 이름 없는 곳 · 숙소(추정), 21:40 – 다음 날 00:30, 사진 2장, 방문 기록 열기',
    ]);
    // 그림 지도: 걸어서 스티커의 글, 날 도장
    expect(within(card).getByRole('group', { name: /사진 동선 지도$/ }).textContent).toContain('1일 차');
    expect(card.textContent).toContain('약 1.8 km · 2시간 · 걸어서(추정)');
    expect(card.textContent).toContain('위치 없는 사진 1장은 이 날에만 담았어요');
    fireEvent.click(within(card).getByRole('button', { name: '4번째 머문 곳 방문 기록으로 남기기' }));
    expect(onWriteVisit).toHaveBeenCalledWith({ date: D1, title: '', time: '21:40', placeId: undefined, memo: '' });
  });

  it('그림 지도 사진을 누르면 방문 기록 창: 기록이 없으면 새로 남기기, 있으면 그 기록 고치기', () => {
    const metas = savedMetas(previewFlow());
    const visit = { id: 'vs_kiyo', date: D1, title: '기요미즈데라 산책', time: '09:15', placeId: 'kiyomizu', memo: '맑음', updatedAt: trip.updatedAt };
    const onWriteVisit = vi.fn();
    render(wrap(<PhotoRoute trip={{ ...trip, visits: [visit] }} date={D1} photos={metas} onWriteVisit={onWriteVisit} onOpenPhotos={vi.fn()} />));
    const map = within(screen.getByRole('list', { name: '머문 곳 순서' }));
    fireEvent.click(map.getByRole('button', { name: /^1\. 기요미즈데라/ }));
    expect(onWriteVisit).toHaveBeenLastCalledWith({ id: 'vs_kiyo', date: D1, title: '기요미즈데라 산책', time: '09:15', placeId: 'kiyomizu', memo: '맑음' });
    fireEvent.click(map.getByRole('button', { name: /^2\. 산넨자카/ }));
    expect(onWriteVisit).toHaveBeenLastCalledWith({ date: D1, title: '산넨자카', time: '10:30', placeId: 'sannen', memo: '' });
    // 목록의 "기록됨"도 눌러 고쳐요
    fireEvent.click(screen.getByRole('button', { name: '1번째 머문 곳 방문 기록 고치기' }));
    expect(onWriteVisit).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'vs_kiyo' }));
  });

  it('시간대만 겹치는 다른 장소 기록은 "기록됨"으로만 보여요: 누르면 그 기록을 고치지 않고 새로 남겨요', () => {
    const metas = savedMetas(previewFlow());
    // 10:30 산넨자카 머문 곳과 시각만 겹치는 다른 장소(니시키 시장) 기록
    const other = { id: 'vs_lunch', date: D1, title: '점심', time: '10:30', placeId: 'nishiki', memo: '', updatedAt: trip.updatedAt };
    const onWriteVisit = vi.fn();
    render(wrap(<PhotoRoute trip={{ ...trip, visits: [other] }} date={D1} photos={metas} onWriteVisit={onWriteVisit} onOpenPhotos={vi.fn()} />));
    const recorded = screen.getByRole('button', { name: '2번째 머문 곳 기록됨, 방문 기록 더 남기기' });
    fireEvent.click(recorded);
    expect(onWriteVisit).toHaveBeenLastCalledWith({ date: D1, title: '산넨자카', time: '10:30', placeId: 'sannen', memo: '' });
    fireEvent.click(within(screen.getByRole('list', { name: '머문 곳 순서' })).getByRole('button', { name: /^2\. 산넨자카/ }));
    expect(onWriteVisit).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'vs_lunch' }));
  });

  it('이름 없는 곳을 누르면 이름을 정해요: 새 장소가 담기고 그 머문 곳 사진이 모두 연결돼요(되돌리기 가능)', async () => {
    const saved = store.putTrip(trip);
    const metas = savedMetas(previewFlow());
    await Promise.all(metas.map((meta) => store.addPhoto(meta, { full: new Blob(['x']), thumb: new Blob(['x']) })));
    const onOpenPhotos = vi.fn();
    render(wrap(<PhotoRoute trip={saved} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={onOpenPhotos} />));
    // 사진 수는 따로 눌러 사진을 봐요
    fireEvent.click(screen.getByRole('button', { name: '4번째 머문 곳 사진 2장 보기' }));
    expect(onOpenPhotos).toHaveBeenCalledWith(['k06', 'k07'], 0);
    fireEvent.click(screen.getByRole('button', { name: '4번째 머문 곳 이름 정하기 (숙소 추정)' }));
    const dialog = screen.getByRole('dialog', { name: '머문 곳 이름 정하기' });
    fireEvent.click(within(dialog).getByRole('button', { name: '이름 저장' }));
    expect(within(dialog).getByText('이름을 적거나 담은 장소를 골라 주세요.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('머문 곳 이름'), { target: { value: '교토 호텔' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '이름 저장' }));
    const place = store.getTrip(saved.id)?.places.find((item) => item.name === '교토 호텔');
    // 사진 GPS는 장소 좌표로 옮기지 않아요(동기화·공유로 나가지 않게, PRD P-05)
    expect(place).toBeTruthy();
    expect(place?.lat).toBeUndefined();
    expect(place?.lng).toBeUndefined();
    const linked = store.getState().photos.filter((photo) => photo.placeId === place?.id).map((photo) => photo.id);
    expect(linked.sort()).toEqual(['k06', 'k07']);
    expect(store.getState().photos.find((photo) => photo.id === 'k06')?.linkSource).toBe('user');
    // 되돌리기: 장소와 연결을 함께
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(store.getTrip(saved.id)?.places.some((item) => item.name === '교토 호텔')).toBe(false);
    expect(store.getState().photos.find((photo) => photo.id === 'k06')?.placeId).toBeUndefined();
  });
});

describe('추정 위치(routePin)로 그린 사진', () => {
  const day = (metas: PhotoMeta[], over: Partial<typeof trip> = {}) => {
    const target = { ...trip, ...over };
    return routeDay(diaryFlow(target, metas, DEFAULT_MATCH_THRESHOLDS), target, metas, D1);
  };

  it('위치 있는 사진과 섞인 묶음의 자리는 진짜 GPS로만 정해요 (도시 좌표에 끌려가지 않아요)', () => {
    const gps = { lat: 34.9949, lng: 135.785 };
    const metas = [
      makePhoto('g', trip.id, { date: D1, takenAt: `${D1}T09:10:00`, offset: '+09:00', ...gps }),
      makePhoto('p', trip.id, { date: D1, takenAt: `${D1}T09:15:00`, offset: '+09:00', routePin: { lat: 34.9962, lng: 135.7862, source: 'auto' } }),
    ];
    const stops = day(metas)?.stops ?? [];
    expect(stops).toHaveLength(1);
    expect(stops[0]?.stop).toMatchObject(gps);
  });

  it('좌표 없는 서로 다른 장소를 골라 그리면 한 곳으로 뭉치지 않고, 거리를 지어내지 않아요', () => {
    const places = [...trip.places, makePlace('cafe'), makePlace('bar')];
    const metas = [
      makePhoto('a', trip.id, { date: D1, routePin: { placeId: 'cafe', approx: true, time: '10:00', source: 'manual' } }),
      makePhoto('b', trip.id, { date: D1, routePin: { placeId: 'bar', approx: true, time: '10:20', source: 'manual' } }),
    ];
    const stops = day(metas, { places })?.stops ?? [];
    expect(stops.map((item) => item.placeId)).toEqual(['cafe', 'bar']);
    expect(stops.every((item) => item.meters === undefined)).toBe(true);
    expect(stops[1]?.move?.text ?? '').not.toMatch(/km/);
  });

  it('고른 장소로 그린 곳에는 "0m 안"이라고 말하지 않아요', () => {
    const metas = [makePhoto('a', trip.id, { date: D1, routePin: { placeId: 'nishiki', lat: 35.005, lng: 135.7649, time: '10:00', source: 'manual' } })];
    const stop = day(metas)?.stops[0];
    expect(stop?.placeId).toBe('nishiki');
    expect(stop?.meters).toBeUndefined();
    expect(stop?.drawn).toBe('manual');
  });

  it('비슷해서 묶은 사진은 저장한 묶음 그대로, 직접 고친 사진은 예전 묶음에서 빠져요', () => {
    const pin = (time: string) => ({ approx: true, time, source: 'auto' as const });
    const metas = [
      makePhoto('a', trip.id, { date: D1, stopId: 'draw~a', routePin: pin('09:00') }),
      makePhoto('b', trip.id, { date: D1, stopId: 'draw~a', routePin: pin('09:05') }),
      makePhoto('c', trip.id, { date: D1, stopId: 'draw~c', routePin: pin('09:40') }),
      makePhoto('d', trip.id, { date: D1, stopId: 'draw~c', routePin: { placeId: 'nishiki', lat: 35.005, lng: 135.7649, time: '09:45', source: 'manual' } }),
    ];
    expect(day(metas)?.stops.map((item) => item.stop.photoIds)).toEqual([['a', 'b'], ['c'], ['d']]);
  });

  it('옛 버전이 한 묶음 id로 남긴 서로 다른 장소는 한 곳으로 합치지 않아요', () => {
    const at = (placeId: string, lat: number, lng: number, time: string) => ({ placeId, lat, lng, time, source: 'auto' as const });
    const metas = [
      makePhoto('a', trip.id, { date: D1, stopId: 'stop-old', routePin: at('kiyomizu', 34.9949, 135.785, '10:00') }),
      makePhoto('b', trip.id, { date: D1, stopId: 'stop-old', routePin: at('nishiki', 35.005, 135.7649, '12:00') }),
    ];
    expect(day(metas)?.stops.map((item) => item.placeId)).toEqual(['kiyomizu', 'nishiki']);
  });
});
