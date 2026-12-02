/**
 * 같이 쓰는 여행에서 소유자만 하는 일 (docs/design/collab.md 2-6, COD-7).
 * - 책장 메뉴: 편집자에게는 공유·삭제 대신 나가기
 * - 공유 일정 올리기: 편집자로 참여한 여행은 고를 수 없어요
 * - 소유자가 같이 쓰는 여행을 지우면 멤버에게 미치는 일을 먼저 알려요(혼자 쓰는 여행은 그대로 바로 삭제)
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabAccess, setOwnShared, setTripMembers } from '@/data/supabase/collabState';
import { FRIEND, ME, OWNER, makeStore, member, polyfillDialog, renderUi, resetFakeCollab } from '../helpers/collabUi';
import { makeTrip } from '../helpers/factories';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

const { ShelfMenu } = await import('@/features/diary/ShelfMenu');
const { PublishDialog } = await import('@/features/explore/PublishDialog');
const { DeleteTripButton } = await import('@/features/plan/DeleteTripButton');

const MINE = makeTrip({ id: 'mine', name: '혼자 제주' });
const SHARED = makeTrip({ id: 'shared', name: '교토 가을 산책' });
const JOINED = makeTrip({ id: 'joined', name: '오사카 먹방' });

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

function openMenu(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `${name} 더 보기` }));
  return screen.getByRole('menu', { name: `${name} 관리` });
}

describe('책장 메뉴', () => {
  it('편집자에게는 공유·삭제가 없고 나가기가 있어요(확인 창)', async () => {
    const onRemove = vi.fn();
    renderUi(<ShelfMenu trip={JOINED} onArchive={vi.fn()} onRemove={onRemove} />, { store: await storeWithTrips() });
    const menu = openMenu(JOINED.name);
    expect(within(menu).queryByRole('menuitem', { name: '공유' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: '삭제' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: '나가기' }));
    expect(screen.getByRole('dialog', { name: '이 여행에서 나갈까요?' })).toBeTruthy();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('소유자가 같이 쓰는 여행을 지우면 먼저 묻고, 멤버 수를 알려요', async () => {
    const onRemove = vi.fn();
    renderUi(<ShelfMenu trip={SHARED} onArchive={vi.fn()} onRemove={onRemove} />, { store: await storeWithTrips() });
    const menu = openMenu(SHARED.name);
    expect(within(menu).getByRole('menuitem', { name: '공유' })).toBeTruthy();
    fireEvent.click(within(menu).getByRole('menuitem', { name: '삭제' }));
    const dialog = screen.getByRole('dialog', { name: '같이 쓰는 여행을 삭제할까요?' });
    expect(within(dialog).getByText(/함께 편집하는 2명에게는 이 여행이 각자 기기의 사본으로 바뀌고/)).toBeTruthy();
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '여행 삭제' }));
    expect(onRemove).toHaveBeenCalledWith(SHARED);
  });

  it('혼자 쓰는 여행은 지금처럼 바로 지워요(되돌리기는 토스트)', async () => {
    const onRemove = vi.fn();
    renderUi(<ShelfMenu trip={MINE} onArchive={vi.fn()} onRemove={onRemove} />, { store: await storeWithTrips() });
    fireEvent.click(within(openMenu(MINE.name)).getByRole('menuitem', { name: '삭제' }));
    expect(onRemove).toHaveBeenCalledWith(MINE);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('공유 일정 올리기', () => {
  it('편집자로 참여한 여행은 고르는 목록에 없어요', async () => {
    renderUi(<PublishDialog open initialTripId={null} onClose={vi.fn()} />, { store: await storeWithTrips() });
    const list = await screen.findByRole('list', { name: '내 여행' });
    expect(within(list).queryByText(JOINED.name)).toBeNull();
    expect(within(list).getByText(MINE.name)).toBeTruthy();
    expect(within(list).getByText(SHARED.name)).toBeTruthy();
  });

  it('주소로 편집자 여행을 골라 열어도 공유 미리보기로 가지 않아요', async () => {
    renderUi(<PublishDialog open initialTripId="joined" onClose={vi.fn()} />, { store: await storeWithTrips() });
    expect(await screen.findByText('그 여행은 소유자만 공개할 수 있어요. 내 여행을 골라 주세요.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: '이 내용을 공유할까요?' })).toBeNull();
  });
});

describe('여행 계획의 삭제 확인 창', () => {
  it('같이 쓰는 내 여행이면 멤버 안내를 더해요(받은 멤버 목록 기준)', async () => {
    act(() => setTripMembers('shared', { status: 'ready', list: [member(ME, '지우', 'owner', true), member(FRIEND, '민지', 'editor')] }));
    renderUi(<DeleteTripButton trip={SHARED} />, { store: await storeWithTrips() });
    fireEvent.click(screen.getByRole('button', { name: `${SHARED.name} 여행 삭제` }));
    const dialog = screen.getByRole('dialog', { name: '이 여행을 삭제할까요?' });
    await waitFor(() => expect(within(dialog).getByText(/함께 편집하는 1명에게는/)).toBeTruthy());
  });

  it('혼자 쓰는 여행에는 멤버 안내가 없어요', async () => {
    renderUi(<DeleteTripButton trip={MINE} />, { store: await storeWithTrips() });
    fireEvent.click(screen.getByRole('button', { name: `${MINE.name} 여행 삭제` }));
    const dialog = screen.getByRole('dialog', { name: '이 여행을 삭제할까요?' });
    expect(within(dialog).queryByText(/함께 편집하는/)).toBeNull();
  });
});
