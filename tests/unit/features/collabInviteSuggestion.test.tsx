/**
 * "함께 가는 사람" 칸의 함께 편집 초대 제안 (docs/design/collab.md 4장).
 * - 이메일이면 제안, Enter·blur로 동행 칩을 만들지 않아요.
 * - 여행 수정: 바로 초대. 새 여행: 저장 뒤 초대할 칩으로 모아요.
 * - 로그인 전·편집자는 hint만 바뀌어요.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabAccess } from '@/data/supabase/collabState';
import { ME, OWNER, fakeCollab, makeStore, renderUi, resetFakeCollab } from '../helpers/collabUi';
import { makeTrip } from '../helpers/factories';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

const { default: TripEditorPage } = await import('@/features/trip-editor');
const { inviteAfterCreate } = await import('@/features/collab/InviteSuggestion');

beforeEach(() => {
  resetFakeCollab();
  sessionStorage.clear();
  setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });
  act(() => resetCollab(ME));
});
afterEach(() => {
  cleanup();
  act(() => resetCollab(null));
});

async function openEditor(path: string, trip = makeTrip({ id: 'tr', name: '교토 가을 산책' })) {
  const store = await makeStore();
  store.putTrip(trip);
  renderUi(<TripEditorPage />, { store, path, route: path.startsWith('/trips/new') ? '/trips/new' : '/trips/:id/edit' });
  return store;
}

const companionField = () => screen.getByLabelText('함께 가는 사람');

describe('초대 제안', () => {
  it('이메일을 적으면 제안이 나오고, blur·Enter로 동행 칩을 만들지 않아요. 이름은 그대로 칩이 돼요', async () => {
    await openEditor('/trips/tr/edit');
    fireEvent.change(companionField(), { target: { value: 'friend@example.com' } });
    expect(screen.getByText('이 이메일을 함께 편집에 초대할까요?')).toBeTruthy();
    fireEvent.keyDown(companionField(), { key: 'Enter' });
    fireEvent.blur(companionField());
    expect(screen.queryByRole('list', { name: '함께 가는 사람 목록' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '아니요' }));
    expect(screen.queryByText('이 이메일을 함께 편집에 초대할까요?')).toBeNull();
    expect((companionField() as HTMLInputElement).value).toBe('friend@example.com');
    fireEvent.change(companionField(), { target: { value: '민지' } });
    fireEvent.keyDown(companionField(), { key: 'Enter' });
    expect(within(screen.getByRole('list', { name: '함께 가는 사람 목록' })).getByText('민지')).toBeTruthy();
  });

  it('여행 수정에서는 바로 초대하고 칸을 비워요', async () => {
    await openEditor('/trips/tr/edit');
    fireEvent.change(companionField(), { target: { value: 'Friend@Example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '초대하기' }));
    await waitFor(() => expect(fakeCollab.inviteByEmail).toHaveBeenCalledWith('tr', 'friend@example.com'));
    expect(await screen.findByText(/friend@example.com로 함께 편집 초대를 해 뒀어요/)).toBeTruthy();
    expect((companionField() as HTMLInputElement).value).toBe('');
  });

  it('새 여행은 저장하면 초대할 칩으로 모으고 X로 뺄 수 있어요', async () => {
    await openEditor('/trips/new');
    fireEvent.change(companionField(), { target: { value: 'a@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '초대하기' }));
    expect(fakeCollab.inviteByEmail).not.toHaveBeenCalled();
    const list = screen.getByRole('list', { name: '저장하면 초대할 이메일' });
    expect(within(list).getByText(/a@example.com · 저장하면 초대/)).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'a@example.com 초대 빼기' }));
    expect(screen.queryByRole('list', { name: '저장하면 초대할 이메일' })).toBeNull();
  });

  it('로그인 전에는 제안 대신 hint를 바꿔요', async () => {
    setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
    await openEditor('/trips/tr/edit');
    fireEvent.change(companionField(), { target: { value: 'friend@example.com' } });
    expect(screen.queryByText('이 이메일을 함께 편집에 초대할까요?')).toBeNull();
    expect(screen.getByText(/함께 편집 초대는 로그인한 뒤 여행 계획의 '함께 편집'에서 할 수 있어요/)).toBeTruthy();
  });

  it('편집자는 초대할 수 없다는 hint, 여행 삭제 대신 이 여행에서 나가기', async () => {
    act(() => setCollabAccess({ tr: { ownerId: OWNER, role: 'editor' } }));
    await openEditor('/trips/tr/edit');
    fireEvent.change(companionField(), { target: { value: 'friend@example.com' } });
    expect(screen.getByText('이름만 적어 주세요. 초대는 소유자만 할 수 있어요.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '여행 삭제' })).toBeNull();
    expect(screen.getByRole('button', { name: '교토 가을 산책에서 나가기' })).toBeTruthy();
  });
});

describe('inviteAfterCreate', () => {
  it('모두 되면 n명, 일부 실패하면 실패 수를 알려요', async () => {
    const show = vi.fn();
    const actions = { inviteByEmail: vi.fn().mockResolvedValueOnce({ ok: true, data: { inviteId: '1' } }).mockResolvedValueOnce({ ok: true, data: { inviteId: '2' } }) };
    await inviteAfterCreate(actions as never, 'tr', ['a@x.com', 'b@x.com'], show);
    expect(show).toHaveBeenCalledWith('여행을 만들고 2명을 함께 편집에 초대해 뒀어요.');
    actions.inviteByEmail.mockResolvedValueOnce({ ok: false, error: 'x', reason: 'network' }).mockResolvedValueOnce({ ok: true, data: { inviteId: '3' } });
    await inviteAfterCreate(actions as never, 'tr', ['a@x.com', 'b@x.com'], show);
    expect(show).toHaveBeenLastCalledWith("여행은 만들었어요. 초대 1개는 하지 못했어요. 여행 계획의 '함께 편집'에서 다시 해 주세요.");
  });
});
