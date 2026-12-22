/** 사진 크게 보기에서 날짜를 바꾸면, 순서로 그린 사진은 그 날에 고정돼요 (사진을 더 올려도 다시 옮기지 않아요). */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { useDiaryActions } from '@/features/diary/useDiaryActions';
import { ToastProvider } from '@/ui';
import { makePhoto, makeTrip } from '../helpers/factories';

it('relinkPhoto: 날짜를 바꾼 사진만 고정해요', async () => {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  const trip = store.putTrip(makeTrip({ startDate: '2026-11-04', endDate: '2026-11-06' }));
  const photo = makePhoto('p', trip.id, { date: '2026-11-04', stopId: 'stop-p', routePin: { approx: true, time: '09:00', source: 'auto' } });
  await store.addPhoto(photo, { full: new Blob(['x']), thumb: new Blob(['x']) });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );
  const { result } = renderHook(() => useDiaryActions(trip), { wrapper });
  const now = () => store.getState().photos.find((item) => item.id === 'p');
  act(() => result.current.relinkPhoto(photo, { date: '2026-11-04' }));
  expect(now()?.routePin?.fixed).toBeUndefined();
  act(() => result.current.relinkPhoto(photo, { date: '2026-11-06' }));
  expect(now()).toMatchObject({ date: '2026-11-06', routePin: { approx: true, time: '09:00', source: 'auto', fixed: true } });
});
