/**
 * 같이 편집 남은 조각 (docs/design/collab.md 2-3, 2-6).
 * - "○○님의 여행": 편집자로 참여한 여행의 카드 메타 줄·계획 머리에 소유자 닉네임. 내 여행에는 없어요.
 *   같이 쓰지 않는 내 여행은 멤버 목록을 묻지 않아요(ownSharedStatus 규칙).
 * - 공개 막기: 편집자 여행의 공유 미리보기(/shared/preview:<id>)와 게시 대화상자에는 공개 진입점이 없어요.
 */
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabAccess, setCollabMe, setOwnShared, setTripMembers } from '@/data/supabase/collabState';
import { ME, OWNER, fakeCollab, makeStore, member, polyfillDialog, renderUi, resetFakeCollab } from '../helpers/collabUi';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

const { TripCard } = await import('@/features/trips/TripCard');
const { TripSummary } = await import('@/features/plan/TripSummary');
const { PublishDialog } = await import('@/features/explore/PublishDialog');
const { default: SharedPage } = await import('@/features/shared');

const MINE = makeTrip({ id: 'mine', name: '혼자 제주' });
const SHARED = makeTrip({ id: 'shared', name: '교토 가을 산책' });
const JOINED = makeTrip({
  id: 'joined',
  name: '오사카 먹방',
  places: [makePlace('p1', { name: '도톤보리', lat: 34.6687, lng: 135.5013 })],
  schedule: [makeItem('s1', 'p1', '2026-11-21', '10:00', '12:00')],
});

const NOW = new Date('2026-10-20T03:00:00.000Z');

beforeAll(polyfillDialog);
beforeEach(() => {
  resetFakeCollab();
  setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });
  act(() => {
    resetCollab(ME);
    setCollabAccess({ joined: { ownerId: OWNER, role: 'editor' } });
    setOwnShared({ shared: 3 }, 'ready');
  });
});
afterEach(() => {
  cleanup();
  act(() => resetCollab(null));
});

async function storeWithTrips() {
  const store = await makeStore();
  for (const trip of [MINE, SHARED, JOINED]) store.putTrip(trip);
  return store;
}

const card = (trip: typeof MINE) => <TripCard trip={trip} status="upcoming" onArchive={vi.fn()} onRemove={vi.fn()} />;
const ownerMembers = (nickname: string) => ({ status: 'ready' as const, list: [member(OWNER, nickname, 'owner'), member(ME, '지우', 'editor', true)] });

describe('○○님의 여행', () => {
  it('편집자로 참여한 여행 카드 메타 줄 끝에 소유자 닉네임을 보여요', async () => {
    act(() => setTripMembers('joined', ownerMembers('하나')));
    renderUi(card(JOINED), { store: await storeWithTrips() });
    expect(screen.getByText('하나님의 여행')).toBeTruthy();
  });

  it('멤버 목록이 없으면 대기열(동시 2개)로 한 번 받고, 받은 뒤에 보여요', async () => {
    renderUi(card(JOINED), { store: await storeWithTrips() });
    expect(screen.queryByText(/님의 여행/)).toBeNull();
    await vi.waitFor(() => expect(fakeCollab.refreshMembersQueued).toHaveBeenCalledWith('joined'));
    expect(fakeCollab.refreshMembers).not.toHaveBeenCalled();
    act(() => setTripMembers('joined', ownerMembers('하나')));
    expect(screen.getByText('하나님의 여행')).toBeTruthy();
  });

  it('세션이 생기기 전(me 없음)에 그려지면 묻지 않고, 세션이 생긴 뒤 다시 돌아 받아요', async () => {
    act(() => {
      resetCollab(null);
      setCollabAccess({ joined: { ownerId: OWNER, role: 'editor' } });
    });
    renderUi(card(JOINED), { store: await storeWithTrips() });
    await Promise.resolve();
    expect(fakeCollab.refreshMembersQueued).not.toHaveBeenCalled();
    act(() => setCollabMe(ME));
    await vi.waitFor(() => expect(fakeCollab.refreshMembersQueued).toHaveBeenCalledWith('joined'));
    expect(fakeCollab.refreshMembersQueued).toHaveBeenCalledTimes(1);
  });

  it('소유자 닉네임이 비어 있으면(멤버로 보임) 줄을 그리지 않아요', async () => {
    act(() => setTripMembers('joined', ownerMembers('멤버')));
    renderUi(card(JOINED), { store: await storeWithTrips() });
    expect(screen.queryByText(/님의 여행/)).toBeNull();
  });

  it('내 여행(같이 쓰는 것·혼자 쓰는 것)에는 줄이 없고, 혼자 쓰는 여행은 멤버를 묻지 않아요', async () => {
    act(() => setTripMembers('shared', { status: 'ready', list: [member(ME, '지우', 'owner', true), member(OWNER, '하나', 'editor')] }));
    const store = await storeWithTrips();
    renderUi(
      <>
        {card(MINE)}
        {card(SHARED)}
      </>,
      { store },
    );
    await Promise.resolve();
    expect(screen.queryByText(/님의 여행/)).toBeNull();
    expect(fakeCollab.refreshMembers).not.toHaveBeenCalled();
    expect(fakeCollab.refreshMembersQueued).not.toHaveBeenCalled();
  });

  it('계획 머리에도 소유자 닉네임을 보여요(편집자일 때만)', async () => {
    act(() => setTripMembers('joined', ownerMembers('하나')));
    const store = await storeWithTrips();
    renderUi(<TripSummary trip={JOINED} now={NOW} />, { store });
    expect(screen.getByText('하나님의 여행')).toBeTruthy();
    cleanup();
    renderUi(<TripSummary trip={MINE} now={NOW} />, { store });
    expect(screen.queryByText(/님의 여행/)).toBeNull();
  });
});

describe('편집자 여행 공개 막기', () => {
  it('공유 미리보기에서 편집자에게는 "이 일정 공유하기"가 없고 안내를 보여요', async () => {
    renderUi(<SharedPage />, { store: await storeWithTrips(), path: '/shared/preview:joined', route: '/shared/:token' });
    expect(await screen.findByText('소유자만 공개할 수 있어요.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: '이 일정 공유하기' })).toBeNull();
  });

  it('공유 미리보기에서 내 여행은 지금처럼 공유하기로 가요', async () => {
    const mine = makeTrip({ ...JOINED, id: 'mine-full', name: '내 오사카' });
    const store = await storeWithTrips();
    store.putTrip(mine);
    renderUi(<SharedPage />, { store, path: '/shared/preview:mine-full', route: '/shared/:token' });
    expect(await screen.findByRole('link', { name: '이 일정 공유하기' })).toBeTruthy();
    expect(screen.queryByText('소유자만 공개할 수 있어요.')).toBeNull();
  });

  it('게시 대화상자를 편집자 여행으로 열면 소유자만 공개할 수 있다고 알려요', async () => {
    renderUi(<PublishDialog open initialTripId="joined" onClose={vi.fn()} />, { store: await storeWithTrips() });
    expect(await screen.findByText('그 여행은 소유자만 공개할 수 있어요. 내 여행을 골라 주세요.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: '이 내용을 공유할까요?' })).toBeNull();
  });
});
