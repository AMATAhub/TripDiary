/**
 * 로그인 전 "게스트-0000" 이름: 이 기기에 한 번 만들어 두고(새로고침·재방문에도 같아요),
 * 계정 메뉴 머리와 프로필 화면 이름 자리에 보여요. 로그인하면 원래 계정 이름이에요.
 * 코드는 화면 표시용이라 서버·분석으로 보내지 않아요(localStorage에만 둬요).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';

const fake = vi.hoisted(() => ({ configured: true, name: '' }));

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => fake.configured };
});
vi.mock('@/data/hooks', () => ({
  usePreferences: () => ({ name: fake.name }),
  useStore: () => ({ updatePreferences: vi.fn(), addPhoto: vi.fn(), removePhotos: vi.fn() }),
  useTrips: () => [],
  useAppState: () => ({ photos: [] }),
  useImageUrl: () => ({ url: null, loading: false, failed: false }),
  useMyNickname: () => ({ status: 'idle', nickname: null, needsNickname: false, error: null, refresh: vi.fn(), save: vi.fn() }),
}));

const { GUEST_CODE_KEY, getGuestName } = await import('@/features/auth/guestName');
const { ProfileEntry } = await import('@/features/auth/HeaderAccount');
const { ProfileCard } = await import('@/features/profile/ProfileCards');
const { ToastProvider } = await import('@/ui');

const GUEST = /^게스트-\d{4}$/;

function open(element: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/trips']}>
      <ToastProvider>{element}</ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fake.configured = true;
  fake.name = '';
  localStorage.clear();
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('게스트 이름 — 이 기기에 한 번 만들어 두기', () => {
  it('처음 부를 때 crypto.getRandomValues로 네 자리 코드를 만들어 이 기기에 저장해요', () => {
    const random = vi.spyOn(crypto, 'getRandomValues');
    const name = getGuestName();
    expect(name).toMatch(GUEST);
    expect(random).toHaveBeenCalled();
    expect(localStorage.getItem(GUEST_CODE_KEY)).toBe(name.slice('게스트-'.length));
  });

  it('다시 불러도, 새로고침(모듈을 새로 읽음)해도 같은 코드예요', async () => {
    const first = getGuestName();
    expect(getGuestName()).toBe(first);
    vi.resetModules();
    const reloaded = await import('@/features/auth/guestName');
    const random = vi.spyOn(crypto, 'getRandomValues');
    expect(reloaded.getGuestName()).toBe(first);
    expect(random).not.toHaveBeenCalled();
  });

  it('저장된 값이 코드 모양이 아니면 새로 만들어요', () => {
    localStorage.setItem(GUEST_CODE_KEY, '<script>');
    expect(getGuestName()).toMatch(GUEST);
    expect(localStorage.getItem(GUEST_CODE_KEY)).toMatch(/^\d{4}$/);
  });

  it('기기 저장소를 쓸 수 없어도 이번 방문 동안은 같은 이름이에요', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const first = getGuestName();
    expect(first).toMatch(GUEST);
    expect(getGuestName()).toBe(first);
  });
});

describe('계정 메뉴 머리 — 게스트 이름', () => {
  it('로그인 전: 메뉴 머리에 저장된 게스트 이름이 보여요', () => {
    const name = getGuestName();
    open(<ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, 로그인 전' }));
    const menu = screen.getByRole('menu', { name: '계정' });
    expect(menu.textContent).toContain(name);
  });

  it('로그인 뒤: 게스트 이름 대신 원래 계정 이름이 보여요', () => {
    const guest = getGuestName();
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'google' } });
    open(<ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, 구글로 로그인됨' }));
    const menu = screen.getByRole('menu', { name: '계정' });
    expect(menu.textContent).toContain('내 계정');
    expect(menu.textContent).toContain('구글로 로그인됨');
    expect(menu.textContent).not.toContain(guest);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['알림', '프로필', '로그아웃']);
  });
});

describe('프로필 화면 이름 자리 — 게스트 이름', () => {
  it('로그인 전, 이름을 정하지 않았으면 이름 칸에 게스트 이름이 보여요(저장하지는 않아요)', () => {
    const name = getGuestName();
    open(<ProfileCard />);
    const field = screen.getByLabelText('이름') as HTMLInputElement;
    expect(field.placeholder).toBe(name);
    expect(field.value).toBe('');
  });

  it('로그인 뒤에는 원래 자리 표시("여행자")예요', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'google' } });
    open(<ProfileCard />);
    expect((screen.getByLabelText('이름') as HTMLInputElement).placeholder).toBe('여행자');
  });
});
