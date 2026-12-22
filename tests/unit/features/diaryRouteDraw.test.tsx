/**
 * 사진 동선 "직접 그리기 / 자동 그리기" 화면: 위치 없는 사진이 있는 날에만 버튼이 나오고, 창에서 저장하면 routePin만 바뀌어요.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PhotoMeta } from '@/domain/types';
import { PhotoRoute } from '@/features/diary/PhotoRoute';
import { ToastProvider } from '@/ui';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const D1 = '2026-11-04';
const base = makeTrip({
  startDate: D1,
  endDate: '2026-11-06',
  timezone: 'Asia/Tokyo',
  places: [makePlace('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785 }), makePlace('nishiki', { name: '니시키 시장', lat: 35.005, lng: 135.7649 })],
  schedule: [makeItem('s1', 'kiyomizu', D1, '09:00', '10:30'), makeItem('s2', 'nishiki', D1, '12:00', '13:00')],
});

describe('사진 동선 직접·자동 그리기', () => {
  let store: AppStore;
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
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
  const photosNow = () => store.getState().photos;
  async function seed(metas: PhotoMeta[]) {
    const trip = store.putTrip(base);
    await Promise.all(metas.map((meta) => store.addPhoto(meta, { full: new Blob(['x']), thumb: new Blob(['x']) })));
    return trip;
  }

  it('위치 있는 사진만 있는 날에는 버튼이 없어요', async () => {
    const metas = [makePhoto('g', base.id, { date: D1, takenAt: `${D1}T09:10:00`, offset: '+09:00', lat: 34.9949, lng: 135.785 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    expect(screen.queryByRole('button', { name: /직접 그리기/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /자동 그리기/ })).toBeNull();
  });

  it('위치·시각이 모두 없는 사진: 장소만 골라도 그 장소의 일정 시각으로 저장돼요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    fireEvent.change(within(dialog).getByLabelText('사진 1 찍은 곳'), { target: { value: 'nishiki' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow()[0]?.routePin).toEqual({ lat: 35.005, lng: 135.7649, placeId: 'nishiki', time: '12:00', source: 'manual' });
  });

  it('장소를 몰라도 "장소 모름 · 여행지 어딘가"로 그릴 수 있어요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    const select = within(dialog).getByLabelText('사진 1 찍은 곳') as HTMLSelectElement;
    const city = [...select.options].find((option) => option.text.startsWith('장소 모름'));
    expect(city).toBeTruthy();
    fireEvent.change(select, { target: { value: city?.value } });
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow()[0]?.routePin).toMatchObject({ approx: true, source: 'manual', time: '12:00' });
    expect(photosNow()[0]?.routePin?.placeId).toBeUndefined();
  });

  it('직접 그리기: 장소와 시각을 골라 저장하면 routePin만 생기고(EXIF 그대로), 되돌리기로 지워져요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    fireEvent.change(within(dialog).getByLabelText('사진 1 찍은 곳'), { target: { value: 'nishiki' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /사진 1 시각/ }));
    fireEvent.click(within(within(dialog).getByRole('group', { name: '사진 1 시각 오전·오후' })).getByRole('button', { name: '오후' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    const saved = photosNow().find((photo) => photo.id === 'a');
    expect(saved?.routePin).toMatchObject({ lat: 35.005, lng: 135.7649, placeId: 'nishiki', source: 'manual' });
    expect(saved?.routePin?.time).toBe('21:00');
    expect(saved?.lat).toBeUndefined();
    expect(saved?.takenAt).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(photosNow().find((photo) => photo.id === 'a')?.routePin).toBeUndefined();
  });

  it('자동 그리기: 일정 순서로 채운 창을 열고, 저장하면 동선에 "자동 그림"으로 나와요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1, takenAt: `${D1}T12:20:00` }), makePhoto('b', base.id, { date: D1, takenAt: `${D1}T09:20:00` })];
    const trip = await seed(metas);
    const view = render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 2장 자동 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '자동 그리기' });
    expect((within(dialog).getByLabelText('사진 1 찍은 곳') as HTMLSelectElement).value).toBe('nishiki');
    expect((within(dialog).getByLabelText('사진 2 찍은 곳') as HTMLSelectElement).value).toBe('kiyomizu');
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow().map((photo) => photo.routePin?.source)).toEqual(['auto', 'auto']);
    view.rerender(wrap(<PhotoRoute trip={trip} date={D1} photos={photosNow()} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    expect(screen.getByRole('button', { name: '기요미즈데라 자동 그림 사진 1장 보기' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '니시키 시장 자동 그림 사진 1장 보기' })).toBeTruthy();
  });

  it('일정도 도시 위치도 모르면: 좌표를 지어내지 않고 "장소 모름"으로 순서만 그려요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1 }), makePhoto('b', base.id, { date: D1 })];
    const trip = { ...(await seed(metas)), places: [], schedule: [], destinations: [{ city: '어딘가모를마을', country: '', countryCode: '' }] };
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 2장 자동 그리기' }));
    const dialog = await screen.findByRole('dialog', { name: '자동 그리기' });
    const select = within(dialog).getByLabelText('사진 1 찍은 곳') as HTMLSelectElement;
    expect(select.selectedOptions[0]?.text).toMatch(/^장소 모름/);
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    const pins = photosNow().map((photo) => photo.routePin);
    for (const pin of pins) {
      expect(pin).toMatchObject({ approx: true, source: 'auto' });
      expect(pin?.lat).toBeUndefined();
      expect(pin?.time).toMatch(/^\d{2}:\d{2}$/);
    }
    expect((pins[0]?.time ?? '') < (pins[1]?.time ?? '')).toBe(true);
  });

  it('가까운 시각에 찍은 위치 있는 사진이 있으면 먼 일정이 아니라 그 사진의 자리에 그려요', async () => {
    const spot = { lat: 35.0394, lng: 135.7292 };
    const metas = [makePhoto('g', base.id, { date: D1, takenAt: `${D1}T10:50:00`, offset: '+09:00', ...spot }), makePhoto('a', base.id, { date: D1, takenAt: `${D1}T10:55:00`, offset: '+09:00' })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 자동 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '자동 그리기' });
    expect((within(dialog).getByLabelText('사진 1 찍은 곳') as HTMLSelectElement).selectedOptions[0]?.text).toBe('10:50에 찍은 사진과 같은 곳');
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow().find((photo) => photo.id === 'a')?.routePin).toEqual({ ...spot, source: 'auto' });
  });

  it('직접 그리기로 위치 있는 다른 사진과 같은 곳을 고를 수 있어요', async () => {
    const spot = { lat: 35.0394, lng: 135.7292 };
    const metas = [makePhoto('g', base.id, { date: D1, takenAt: `${D1}T10:50:00`, offset: '+09:00', ...spot }), makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    fireEvent.change(within(dialog).getByLabelText('사진 1 찍은 곳'), { target: { value: '__photo:g' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow().find((photo) => photo.id === 'a')?.routePin).toMatchObject({ ...spot, source: 'manual' });
  });

  it('먼저 그려 둔 위치를 건드리지 않고 저장하면 아무것도 바뀌지 않아요', async () => {
    const pin = { lat: 35.1, lng: 135.9, time: '10:00', source: 'auto' as const };
    const metas = [makePhoto('a', base.id, { date: D1, routePin: pin, stopId: 'seq~a' })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    expect((within(dialog).getByLabelText('사진 1 찍은 곳') as HTMLSelectElement).selectedOptions[0]?.text).toBe('지금 그려진 위치 그대로');
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow()[0]).toMatchObject({ routePin: pin, stopId: 'seq~a' });
  });

  it('한 곳으로 저장한 사진 사이의 위치 없는 사진을 자동으로 그리면 그 곳에 그대로 남아요', async () => {
    const spot = { lat: 35.0394, lng: 135.7292 };
    const saved = (id: string, time: string, over: Partial<PhotoMeta>) => makePhoto(id, base.id, { date: D1, takenAt: `${D1}T${time}:00`, offset: '+09:00', instant: Date.parse(`${D1}T${time}:00+09:00`), timeSource: 'exif-offset', localTimezone: 'Asia/Tokyo', stopId: 'stop-p1', ...over });
    const metas = [saved('p1', '15:00', spot), saved('p2', '15:10', {}), saved('p3', '15:20', spot)];
    const trip = await seed(metas);
    const view = render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 자동 그리기' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '자동 그리기' })).getByRole('button', { name: '동선 저장' }));
    expect(photosNow().find((photo) => photo.id === 'p2')).toMatchObject({ stopId: 'stop-p1', routePin: { ...spot, source: 'auto' } });
    view.rerender(wrap(<PhotoRoute trip={trip} date={D1} photos={photosNow()} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    expect(screen.getByText('1곳', { exact: true })).toBeTruthy();
  });

  it('직접 그리기: 다른 사진과 같은 곳을 고르고 시각을 비우면 그 사진 시각 곁에 놓아요', async () => {
    const metas = [makePhoto('g', base.id, { date: D1, takenAt: `${D1}T10:50:00`, offset: '+09:00', lat: 35.0394, lng: 135.7292 }), makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={trip} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 직접 그리기' }));
    const dialog = screen.getByRole('dialog', { name: '직접 그리기' });
    fireEvent.change(within(dialog).getByLabelText('사진 1 찍은 곳'), { target: { value: '__photo:g' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '동선 저장' }));
    expect(photosNow().find((photo) => photo.id === 'a')?.routePin?.time).toBe('10:50');
  });
});
