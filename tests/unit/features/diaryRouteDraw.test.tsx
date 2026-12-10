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

  it('자동 그리기를 할 수 없으면 이유를 보여 주고 아무것도 저장하지 않아요', async () => {
    const metas = [makePhoto('a', base.id, { date: D1 })];
    const trip = await seed(metas);
    render(wrap(<PhotoRoute trip={{ ...trip, schedule: [], destinations: [{ city: '어딘가모를마을', country: '', countryCode: '' }] }} date={D1} photos={metas} onWriteVisit={vi.fn()} onOpenPhotos={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '위치 없는 사진 1장 자동 그리기' }));
    expect(screen.getByText(/여행지 도시의 위치를 알 수 없어/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(photosNow()[0]?.routePin).toBeUndefined();
  });
});
