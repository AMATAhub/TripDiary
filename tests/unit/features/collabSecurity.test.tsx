/**
 * 설정 › 계정·보안의 같이 편집 문구 (docs/design/collab.md 8장, 9-5, 11장, 12장).
 * 충돌 "내 값 / {닉네임}의 값", 값 표기, 계정 전환 "내 여행만 합치기", 탈퇴 경고 숫자, 가져오지 못한 같이 쓰는 여행.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabAccess, setOwnShared, setProfile, setTripMembers } from '@/data/supabase/collabState';
import type { CloudStatus, SyncConflict } from '@/data/supabase/sync';
import { conflictWording, deleteWarningLines } from '@/features/collab/model';
import { FRIEND, ME, OWNER, fakeCollab, makeStore, member, polyfillDialog, renderUi, resetFakeCollab } from '../helpers/collabUi';
import { makeTrip } from '../helpers/factories';

const fake = vi.hoisted(() => ({
  status: { enabled: true, state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], issue: null, message: null, clashes: [], heldBack: 0 } as unknown as CloudStatus,
}));
vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);
vi.mock('@/data/supabase/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/data/supabase/config')>()), isCloudConfigured: () => true }));
vi.mock('@/data/supabase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/auth')>();
  const { useSyncExternalStore } = await import('react');
  const state = await import('@/data/supabase/authState');
  return { ...actual, useAuth: () => useSyncExternalStore(state.subscribeAuth, state.getAuthState, state.getAuthState) };
});
vi.mock('@/data/supabase/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/sync')>();
  return { ...actual, useCloudStatus: () => fake.status, getCloudStatus: () => fake.status, subscribeCloudStatus: () => () => undefined };
});

const { SecurityTab } = await import('@/features/settings/SecurityTab');

const BASE = fake.status;
const conflict = (over: Partial<SyncConflict>): SyncConflict => ({ key: 'k1', tripId: 'tr', tripName: '교토 가을 산책', kind: 'expense', id: 'e1', local: { title: '공항 택시', amount: 3000, currency: 'JPY' }, remote: { title: '공항 택시', amount: 3200, currency: 'JPY' }, chosen: 'remote', ...over });

async function open() {
  const store = await makeStore();
  store.putTrip(makeTrip({ id: 'tr', name: '교토 가을 산책' }));
  store.putTrip(makeTrip({ id: 'solo', name: '혼자 여행' }));
  store.putTrip(makeTrip({ id: 'joined', name: '오사카' }));
  renderUi(<SecurityTab />, { store, path: '/settings?tab=security' });
}

beforeAll(polyfillDialog);
beforeEach(() => {
  resetFakeCollab();
  fake.status = BASE;
  setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });
  act(() => {
    resetCollab(ME);
    setProfile({ status: 'ready', nickname: '지우' });
    setTripMembers('tr', { status: 'ready', list: [member(ME, '지우', 'owner', true), member(FRIEND, '민지', 'editor')] });
  });
});
afterEach(() => {
  cleanup();
  act(() => resetCollab(null));
});

describe('conflictWording', () => {
  const names = (id: string) => (id === FRIEND ? '민지' : null);
  it('같이 쓰는 여행: 멤버 · 내 다른 기기 · 모름, 혼자 쓰는 여행은 지금 그대로', () => {
    expect(conflictWording(true, FRIEND, ME, names)).toMatchObject({ localLabel: '내 값', remoteLabel: '민지의 값', localButton: '내 값 남기기', remoteButton: '민지의 값 남기기' });
    expect(conflictWording(true, ME.toUpperCase(), ME, names)).toMatchObject({ remoteLabel: '다른 기기의 값', remoteButton: '다른 기기 값 남기기' });
    expect(conflictWording(true, undefined, ME, names)).toMatchObject({ remoteLabel: '멤버의 값', remoteButton: '멤버 값 남기기' });
    expect(conflictWording(true, OWNER, ME, names)).toMatchObject({ remoteLabel: '멤버의 값' });
    expect(conflictWording(false, FRIEND, ME, names)).toMatchObject({ localLabel: '이 기기', remoteLabel: '클라우드', localButton: '이 기기 내용', remoteButton: '클라우드 내용' });
  });

  it('탈퇴 경고: 숫자를 모르면 숫자 없는 문구', () => {
    expect(deleteWarningLines(2, 1, true)).toEqual({ owned: '같이 쓰는 여행 2개 — 멤버에게서도 사라져요. 멤버 기기에는 각자 사본이 남아요.', joined: '참여한 같이 쓰는 여행 1개에서 빠져요. 이 기기에는 사본으로 남아요.' });
    expect(deleteWarningLines(0, 0, true)).toEqual({ owned: null, joined: null });
    expect(deleteWarningLines(0, 0, false).owned).toBe('내가 만든 같이 쓰는 여행이 있으면 멤버에게서도 사라져요. 멤버 기기에는 각자 사본이 남아요.');
  });
});

describe('내용이 다른 항목', () => {
  it('같이 쓰는 여행이면 "내 값 / 민지의 값", 지금 적용된 쪽을 글자로, 버튼 이름에 항목', async () => {
    fake.status = { ...BASE, conflicts: [conflict({ remoteBy: FRIEND })] };
    await open();
    const card = screen.getByRole('region', { name: '내용이 다른 항목' });
    expect(within(card).getByText(/같은 항목을 멤버와 동시에 다르게 고쳤어요/)).toBeTruthy();
    expect(within(card).getByText('내 값: 공항 택시 · 3,000 JPY')).toBeTruthy();
    expect(within(card).getByText('민지의 값: 공항 택시 · 3,200 JPY')).toBeTruthy();
    expect(within(card).getByRole('button', { name: '교토 가을 산책 경비, 민지의 값 남기기' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: '교토 가을 산책 경비, 내 값 남기기' })).toBeTruthy();
    expect(within(card).getByText('지금 적용됨')).toBeTruthy();
  });

  it('상대가 내 다른 기기면 "다른 기기의 값", remoteBy가 없으면 서버 값의 updatedBy로 짐작해요', async () => {
    fake.status = {
      ...BASE,
      conflicts: [conflict({ key: 'a', remoteBy: ME }), conflict({ key: 'b', kind: 'packing', id: 'p1', local: { text: '보조배터리', done: true }, remote: { text: '보조배터리', done: false, updatedBy: FRIEND } }), conflict({ key: 'c', kind: 'note', id: '2026-11-21', local: { text: '좋았다' }, remote: null })],
    };
    await open();
    const card = screen.getByRole('region', { name: '내용이 다른 항목' });
    expect(within(card).getByText('다른 기기의 값: 공항 택시 · 3,200 JPY')).toBeTruthy();
    expect(within(card).getByText('내 값: 보조배터리 · 챙김')).toBeTruthy();
    expect(within(card).getByText('민지의 값: 보조배터리 · 안 챙김')).toBeTruthy();
    expect(within(card).getByText('멤버의 값: 지웠어요')).toBeTruthy();
  });

  it('혼자 쓰는 여행은 지금 문구 그대로', async () => {
    fake.status = { ...BASE, conflicts: [conflict({ tripId: 'solo', tripName: '혼자 여행', remoteBy: ME })] };
    await open();
    const card = screen.getByRole('region', { name: '내용이 다른 항목' });
    expect(within(card).getByText('이 기기: 공항 택시 · 3,000 JPY')).toBeTruthy();
    expect(within(card).getByText('클라우드: 공항 택시 · 3,200 JPY')).toBeTruthy();
    expect(within(card).getByRole('button', { name: '혼자 여행 경비, 클라우드 내용' })).toBeTruthy();
    expect(within(card).queryByText('지금 적용됨')).toBeNull();
  });
});

describe('계정 전환·가져오지 못한 여행', () => {
  it('참여한 여행이 있으면 안내와 "내 여행만 합치기"', async () => {
    fake.status = { ...BASE, issue: 'account-switch', heldBack: 2 };
    await open();
    const card = screen.getByRole('region', { name: '다른 계정으로 로그인했어요' });
    expect(within(card).getByText(/함께 편집으로 참여한 여행 2개는 합치지 않아요/)).toBeTruthy();
    expect(within(card).getByRole('button', { name: '내 여행만 합치기' })).toBeTruthy();
  });

  it('참여한 여행이 없으면 지금 그대로 "지금 계정에 합치기"', async () => {
    fake.status = { ...BASE, issue: 'account-switch', heldBack: 0 };
    await open();
    expect(screen.getByRole('button', { name: '지금 계정에 합치기' })).toBeTruthy();
  });

  it('id가 겹쳐 받지 못한 같이 쓰는 여행: 숫자와 해결 버튼', async () => {
    fake.status = { ...BASE, clashes: [{ kind: 'shared', ownerId: OWNER, tripId: 'tr', name: '오사카 먹방', localName: '교토 가을 산책', resolvable: true }, { kind: 'own', ownerId: ME, tripId: 'x', name: '', localName: null, resolvable: false }] };
    fakeCollab.resolveSkippedClash.mockResolvedValue({ ok: true, data: { movedTo: 'new', localId: 'tr' } });
    await open();
    const card = screen.getByRole('region', { name: '가져오지 못한 같이 쓰는 여행' });
    expect(within(card).getByText(/같이 쓰는 여행 1개를 가져오지 않았어요/)).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '내 여행을 새 번호로 옮기고 가져오기' }));
    await waitFor(() => expect(fakeCollab.resolveSkippedClash).toHaveBeenCalledWith('tr'));
    expect(await screen.findByText(/'오사카 먹방' 여행을 가져왔어요/)).toBeTruthy();
  });
});

describe('회원탈퇴 경고', () => {
  it('내가 만든 같이 쓰는 여행 n개와 참여한 여행 m개를 맨 위에 알려요', async () => {
    act(() => {
      setOwnShared({ tr: 2 }, 'ready');
      setCollabAccess({ joined: { ownerId: OWNER, role: 'editor' } });
    });
    await open();
    const account = screen.getByRole('region', { name: '계정·동기화' });
    expect(within(account).getByText(/같이 쓰는 여행 1개도 함께 사라져요/)).toBeTruthy();
    fireEvent.click(within(account).getByRole('button', { name: '회원탈퇴' }));
    const dialog = screen.getByRole('dialog', { name: '회원탈퇴할까요?' });
    const items = within(dialog).getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('같이 쓰는 여행 1개 — 멤버에게서도 사라져요.');
    expect(items[1]?.textContent).toContain('참여한 같이 쓰는 여행 1개에서 빠져요.');
  });
});
