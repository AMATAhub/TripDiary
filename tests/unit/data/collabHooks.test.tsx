/**
 * 같이 편집 — 저장 경로와 화면 훅.
 * - 로그인한 사람(store.setActor)이 고친 항목에 updatedBy, 준비물 체크에 updatedAt이 남아요.
 * - useTripAccess·useTripPresence·useTripMembers·useCollabNotices는 SDK 없이 collabState만 읽어요.
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { StoreProvider, useCollabNotices, useTripAccess, useTripMembers, useTripPresence } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { getCollab, pushCollabNotices, resetCollab, setCollabAccess, setTripMembers, setTripPresence } from '@/data/supabase/collabState';
import { presenceColor } from '@/domain/collab';
import { setFakeNow } from '@/platform/clock';
import { packingItemSchema } from '@/domain/types';
import { makeTrip } from '../helpers/factories';

const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
const NOW = '2026-11-30T00:00:00.000Z';

afterEach(() => {
  resetCollab(null);
  setFakeNow(null);
});

describe('저장 경로의 updatedBy·updatedAt', () => {
  it('로그인했으면 고친 항목에 내 id, 준비물 체크에 시각을 남겨요. 로그아웃하면 남기지 않아요', async () => {
    setFakeNow(new Date(NOW));
    const store = new AppStore(new MemoryRepository());
    await store.init();
    store.putTrip(makeTrip({ id: 'tr', packing: [packingItemSchema.parse({ id: 'k1', text: '여권' }), packingItemSchema.parse({ id: 'k2', text: '우산' })] }));
    store.setActor(ME);
    store.updateTrip('tr', (trip) => ({ ...trip, packing: trip.packing?.map((item) => (item.id === 'k1' ? { ...item, done: true } : item)) }));
    const packing = store.getTrip('tr')?.packing;
    expect(packing?.[0]).toMatchObject({ id: 'k1', done: true, updatedBy: ME });
    expect(packing?.[0]?.updatedAt?.slice(0, 16)).toBe(NOW.slice(0, 16)); // 가짜 시계 기준 지금 (밀리초는 흘러요)
    expect(packing?.[1]).not.toHaveProperty('updatedBy');
    store.setActor(null);
    store.updateTrip('tr', (trip) => ({ ...trip, packing: trip.packing?.map((item) => (item.id === 'k2' ? { ...item, done: true } : item)) }));
    expect(store.getTrip('tr')?.packing?.[1]).not.toHaveProperty('updatedBy');
    await store.flush();
  });
});

describe('같이 편집 훅', () => {
  function wrapper(store: AppStore) {
    return ({ children }: { children: ReactNode }) => <StoreProvider store={store}>{children}</StoreProvider>;
  }

  it('useTripAccess: 내 여행은 owner, 남의 여행은 주인·역할, 멤버가 있으면 shared', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    act(() => resetCollab(ME));
    const own = renderHook(() => useTripAccess('mine'), { wrapper: wrapper(store) });
    expect(own.result.current).toEqual({ role: 'owner', ownerId: ME, shared: false });
    act(() => setTripMembers('mine', { status: 'ready', list: [{ userId: ME, nickname: '나', role: 'owner', isMe: true, color: presenceColor(ME) }, { userId: OTHER, nickname: '친구', role: 'editor', isMe: false, color: presenceColor(OTHER) }] }));
    expect(own.result.current.shared).toBe(true);
    act(() => setCollabAccess({ theirs: { ownerId: OWNER, role: 'editor' } }));
    const theirs = renderHook(() => useTripAccess('theirs'), { wrapper: wrapper(store) });
    expect(theirs.result.current).toEqual({ role: 'editor', ownerId: OWNER, shared: true });
  });

  it('useTripPresence: 열면 여행을 열린 것으로 표시하고, 남의 칸에 닉네임·색을 붙여요. 내 칸은 setEditingField로', async () => {
    setFakeNow(new Date(NOW));
    const store = new AppStore(new MemoryRepository());
    await store.init();
    act(() => resetCollab(ME));
    const hook = renderHook(() => ({ presence: useTripPresence('tr'), members: useTripMembers('tr') }), { wrapper: wrapper(store) });
    expect(getCollab().open).toEqual({ tr: 2 });
    act(() => {
      setTripMembers('tr', { status: 'ready', list: [{ userId: OTHER, nickname: '친구', role: 'editor', isMe: false, color: presenceColor(OTHER) }] });
      setTripPresence('tr', [
        { userId: OTHER, field: 'expenses.e1.amount', at: NOW },
        { userId: OWNER, field: 'trip.name', at: '2026-11-29T00:00:00.000Z' }, // 오래된 표시
      ]);
    });
    expect(hook.result.current.presence.others).toEqual([{ userId: OTHER, nickname: '친구', color: presenceColor(OTHER), field: 'expenses.e1.amount' }]);
    expect(hook.result.current.members.members.map((member) => member.nickname)).toEqual(['친구']);
    act(() => hook.result.current.presence.setEditingField('packing.k1.text'));
    expect(getCollab().editing).toEqual({ tripId: 'tr', field: 'packing.k1.text' });
    hook.unmount();
    expect(getCollab().open).toEqual({});
    expect(getCollab().editing).toBeNull();
  });

  it('useCollabNotices: 사본 알림을 보여 주고 닫을 수 있어요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    const hook = renderHook(() => useCollabNotices(), { wrapper: wrapper(store) });
    act(() => pushCollabNotices([{ id: 'detached:c1', kind: 'detached', tripId: 'c1', fromId: 't', name: '교토', copyName: '교토 (내 사본)', reason: 'removed', title: "'교토' 함께 편집이 끝났어요", message: '끝났어요' }]));
    expect(hook.result.current.notices.map((notice) => notice.tripId)).toEqual(['c1']);
    act(() => hook.result.current.dismiss('detached:c1'));
    expect(hook.result.current.notices).toEqual([]);
  });
});
