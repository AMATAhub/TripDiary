/**
 * 같이 편집 화면 테스트 도우미.
 * - fakeCollab: '@/data/supabase/collab'를 바꿔 끼울 가짜 모듈 (useCollabActions·훅의 refresh가 이것을 불러요)
 *   테스트 파일에서: vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab)
 * - renderUi: 저장소·라우터·토스트를 감싸 그려요.
 */
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { CollabMember } from '@/data/supabase/collabState';
import { presenceColor } from '@/domain/collab';
import { ToastProvider } from '@/ui';
import { CollabNoticeHost } from '@/features/collab/CollabNoticeHost';

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

/** 결과 모양을 테스트마다 바꿔 끼울 수 있게 넓게 잡아요 */
type AnyAsync = (...args: never[]) => Promise<unknown>;

export const fakeCollab = {
  refreshMembers: vi.fn<AnyAsync>(() => Promise.resolve()),
  refreshMembersQueued: vi.fn<AnyAsync>(() => Promise.resolve()),
  refreshEmailInvites: vi.fn<AnyAsync>(() => Promise.resolve()),
  refreshNickname: vi.fn<AnyAsync>(() => Promise.resolve()),
  refreshOwnShared: vi.fn<AnyAsync>(() => Promise.resolve()),
  createLinkInvite: vi.fn<AnyAsync>(),
  getLinkInvite: vi.fn<AnyAsync>(() => ok(null)),
  revokeInvite: vi.fn<AnyAsync>(() => ok(true)),
  listInvites: vi.fn<AnyAsync>(() => ok([])),
  inviteByEmail: vi.fn<AnyAsync>(() => ok({ inviteId: 'i1' })),
  previewInvite: vi.fn<AnyAsync>(),
  acceptInvite: vi.fn<AnyAsync>(),
  acceptEmailInvite: vi.fn<AnyAsync>(),
  declineEmailInvite: vi.fn<AnyAsync>(() => ok(true)),
  removeMember: vi.fn<AnyAsync>(() => ok(true)),
  leaveTrip: vi.fn<AnyAsync>(() => ok({ copyId: 'copy' })),
  uploadLocalCopy: vi.fn<AnyAsync>(() => Promise.resolve()),
  saveNickname: vi.fn<AnyAsync>((name: string) => ok(name)),
  resolveSkippedClash: vi.fn<AnyAsync>(),
};

export function resetFakeCollab(): void {
  for (const fn of Object.values(fakeCollab)) fn.mockClear();
  fakeCollab.getLinkInvite.mockImplementation(() => ok(null));
  fakeCollab.listInvites.mockImplementation(() => ok([]));
  fakeCollab.inviteByEmail.mockImplementation(() => ok({ inviteId: 'i1' }));
  fakeCollab.revokeInvite.mockImplementation(() => ok(true));
  fakeCollab.removeMember.mockImplementation(() => ok(true));
  fakeCollab.saveNickname.mockImplementation((name: string) => ok(name));
}

export const ME = '11111111-2222-4333-8444-555555555555';
export const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
export const FRIEND = 'bbbbbbbb-0000-4000-8000-000000000002';

export function member(userId: string, nickname: string, role: 'owner' | 'editor', isMe = false, joinedAt?: string): CollabMember {
  return { userId, nickname, role, isMe, color: presenceColor(userId), ...(joinedAt ? { joinedAt } : {}) };
}

/** jsdom에는 <dialog>의 showModal·close가 없어요 */
export function polyfillDialog(): void {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

export async function makeStore(): Promise<AppStore> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  return store;
}

export function renderUi(ui: ReactNode, { store, path = '/', route }: { store: AppStore; path?: string; route?: string }) {
  return render(
    <StoreProvider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          {route ? (
            <Routes>
              <Route path={route} element={ui} />
              <Route path="*" element={null} />
            </Routes>
          ) : (
            ui
          )}
          <Where />
          <CollabNoticeHost />
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}
