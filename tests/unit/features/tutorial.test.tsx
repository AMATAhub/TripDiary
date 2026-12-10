/**
 * 앱 사용법 튜토리얼: 언제 띄우는지(shouldShowTutorial), 저장 실패, 단계 이동·닫기·다시 보기.
 * 로그인 상태는 실제 authState 저장소를 바꿔요. 클라우드 설정 여부만 가짜예요.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { LOGIN_LATER_KEY } from '@/data/supabase/loginFlow';

const fake = vi.hoisted(() => ({ configured: true }));
vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => fake.configured };
});

const { TUTORIAL_DONE_KEY, isTutorialDone, markTutorialDone, requestTutorial, shouldShowTutorial } = await import('@/features/tutorial/tutorialState');
const { TutorialGate, syncStepBody } = await import('@/features/tutorial/TutorialGate');

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<TutorialGate />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const dialog = () => document.querySelector('dialog');
const isOpen = () => dialog()?.hasAttribute('open') ?? false;
const title = () => dialog()?.querySelector('h2')?.textContent;

beforeAll(() => {
  // jsdom에는 <dialog>의 showModal·close가 없어요
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  fake.configured = true;
  localStorage.clear();
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('shouldShowTutorial', () => {
  const base = { cloud: true, status: 'signed-in' as const, deferredAtRender: false, done: false, pathname: '/' };

  it('홈에서 아직 안 봤으면 보여 줘요', () => {
    expect(shouldShowTutorial(base)).toBe(true);
  });

  it('이미 봤거나 홈이 아니면 보여 주지 않아요', () => {
    expect(shouldShowTutorial({ ...base, done: true })).toBe(false);
    for (const pathname of ['/auth', '/trips', '/shared/abc', '/join/x', '/settings']) {
      expect(shouldShowTutorial({ ...base, pathname })).toBe(false);
    }
  });

  it('클라우드 빌드: 로그아웃이면 첫 실행 로그인 화면을 이미 지난 기기에서만', () => {
    expect(shouldShowTutorial({ ...base, status: 'signed-out', deferredAtRender: false })).toBe(false);
    expect(shouldShowTutorial({ ...base, status: 'signed-out', deferredAtRender: true })).toBe(true);
  });

  it('클라우드 빌드: 로그인 상태를 확인하는 중이면 기다려요', () => {
    expect(shouldShowTutorial({ ...base, status: 'loading', deferredAtRender: true })).toBe(false);
  });

  it('비클라우드 빌드: 홈 첫 방문에 바로 보여 줘요', () => {
    expect(shouldShowTutorial({ ...base, cloud: false, status: 'disabled' })).toBe(true);
  });
});

describe('저장', () => {
  it('본 것으로 남기면 다시 읽어도 본 것이에요', () => {
    expect(isTutorialDone()).toBe(false);
    markTutorialDone();
    expect(localStorage.getItem(TUTORIAL_DONE_KEY)).toBe('1');
    expect(isTutorialDone()).toBe(true);
  });

  it('저장소를 못 읽으면 본 것으로 쳐서 매번 뜨지 않아요', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(isTutorialDone()).toBe(true);
  });

  it('저장하지 못해도 오류를 내지 않아요', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => markTutorialDone()).not.toThrow();
  });

  it('마지막 단계 문구는 로그인 상태에 따라 달라요', () => {
    expect(syncStepBody(true, 'signed-in')).toContain('동기화');
    expect(syncStepBody(true, 'signed-out')).toContain('언제든 로그인');
    expect(syncStepBody(false, 'disabled')).toContain('내려받아');
  });
});

describe('TutorialGate', () => {
  it('로그인한 채로 홈을 열면 1단계부터 보여 줘요', () => {
    setAuthState({ status: 'signed-in' });
    open('/');
    expect(isOpen()).toBe(true);
    expect(title()).toBe('여행 만들기');
    expect(screen.getByText('4단계 중 1단계')).toBeTruthy();
  });

  it('클라우드 빌드에서 첫 실행 로그인 화면을 아직 안 봤으면 띄우지 않아요', () => {
    open('/');
    expect(isOpen()).toBe(false);
  });

  it('"나중에 할게요"로 첫 실행 화면을 지났으면 띄워요', () => {
    localStorage.setItem(LOGIN_LATER_KEY, '1');
    open('/');
    expect(isOpen()).toBe(true);
  });

  it('다음·이전으로 단계를 옮기고, 마지막 단계에서 "첫 여행 만들기"는 새 여행 화면으로 가요', () => {
    setAuthState({ status: 'signed-in' });
    open('/');
    fireEvent.click(screen.getByRole('button', { name: '사용법 계속 보기' }));
    expect(title()).toBe('일정 짜기');
    fireEvent.click(screen.getByRole('button', { name: '이전' }));
    expect(title()).toBe('여행 만들기');
    fireEvent.click(screen.getByRole('button', { name: '사용법 계속 보기' }));
    for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(title()).toBe('어디서든 이어 쓰기');
    expect(screen.queryByRole('button', { name: '건너뛰기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '첫 여행 만들기' }));
    expect(isOpen()).toBe(false);
    expect(isTutorialDone()).toBe(true);
    expect(screen.getByTestId('where').textContent).toBe('/trips/new');
  });

  it('첫 단계의 주 버튼 "내 여행 만들기"는 바로 빈 새 여행 화면으로 가요', () => {
    setAuthState({ status: 'signed-in' });
    open('/');
    expect(screen.queryByRole('button', { name: '다음' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '내 여행 만들기' }));
    expect(isOpen()).toBe(false);
    expect(isTutorialDone()).toBe(true);
    expect(screen.getByTestId('where').textContent).toBe('/trips/new');
  });

  it('건너뛰면 본 것으로 남기고, 다시 열어도 뜨지 않아요', () => {
    setAuthState({ status: 'signed-in' });
    open('/');
    fireEvent.click(screen.getByRole('button', { name: '건너뛰기' }));
    expect(isOpen()).toBe(false);
    expect(isTutorialDone()).toBe(true);
    cleanup();
    open('/');
    expect(isOpen()).toBe(false);
  });

  it('Esc(취소)로 닫아도 본 것으로 남겨요', () => {
    setAuthState({ status: 'signed-in' });
    open('/');
    fireEvent(dialog()!, new Event('cancel', { cancelable: true }));
    expect(isOpen()).toBe(false);
    expect(isTutorialDone()).toBe(true);
  });

  it('다시 보기 요청이 오면 본 뒤에도 어느 화면에서든 1단계부터 열어요', () => {
    markTutorialDone();
    setAuthState({ status: 'signed-in' });
    open('/settings');
    expect(isOpen()).toBe(false);
    act(() => requestTutorial());
    expect(isOpen()).toBe(true);
    expect(title()).toBe('여행 만들기');
  });
});
