/**
 * 설정 › 권한: 이미 거절된 권한 카드.
 * 거절 상태에서는 눌러도 아무 창이 뜨지 않는 '허용 요청' 버튼 대신, 바꾸는 길을 아이콘 단계로 보여 주고
 * '다시 확인'으로 바뀐 상태를 읽어 와요. 앱(WebView)에는 주소창이 없어서 휴대폰 설정 길을 보여 줘요.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PermissionState } from '@/domain/types';
import { ToastProvider } from '@/ui';

const fake = vi.hoisted(() => ({
  states: { location: 'denied', photos: 'unknown', notifications: 'unknown' } as Record<string, string>,
  query: vi.fn(),
  request: vi.fn(),
}));

vi.mock('@/features/settings/permissionsWeb', () => ({
  queryPermission: (kind: string) => {
    fake.query(kind);
    return Promise.resolve(fake.states[kind]);
  },
  watchPermission: () => () => undefined,
  requestPermission: (kind: string) => {
    fake.request(kind);
    return Promise.resolve({ state: fake.states[kind] });
  },
}));

const { PermissionsTab } = await import('@/features/settings/PermissionsTab');

let store: AppStore;

beforeEach(async () => {
  store = new AppStore(new MemoryRepository());
  await store.init();
  fake.states = { location: 'denied', photos: 'unknown', notifications: 'unknown' };
  fake.query.mockClear();
  fake.request.mockClear();
});
afterEach(() => {
  cleanup();
  const win = window as unknown as Record<string, unknown>;
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
});

function asApp(platform: 'ios' | 'android') {
  const win = window as unknown as Record<string, unknown>;
  win.TripDiaryApp = { bridge: 1, platform, capabilities: [], authRedirect: 'tripdiary://auth' };
  win.ReactNativeWebView = { postMessage: () => undefined };
}

function wrap(children: ReactNode) {
  return (
    <MemoryRouter initialEntries={['/settings?tab=permissions']}>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );
}

async function openLocationCard() {
  render(wrap(<PermissionsTab />));
  await act(async () => undefined);
  return screen.getByRole('region', { name: '위치' });
}

const steps = (card: HTMLElement) =>
  within(within(card).getByRole('list', { name: '허용하는 방법' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim());

describe('거절된 권한 카드', () => {
  it('브라우저: 허용 요청 버튼 대신 아이콘 단계(사이트 설정 › 위치 › 허용)와 다시 확인 버튼', async () => {
    const card = await openLocationCard();
    expect(within(card).queryByRole('button', { name: '지금 위치 허용 요청' })).toBeNull();
    expect(steps(card)).toEqual(['사이트 설정', '위치', '허용']);
    expect(within(card).getByRole('button', { name: '다시 확인' })).toBeTruthy();
  });

  it('다시 확인은 묻지 않고 상태만 다시 읽어요. 그대로면 알려 주고, 허용됐으면 단계가 사라져요', async () => {
    const card = await openLocationCard();
    fake.query.mockClear();
    fireEvent.click(within(card).getByRole('button', { name: '다시 확인' }));
    await act(async () => undefined);
    expect(fake.query).toHaveBeenCalledWith('location');
    expect(fake.request).not.toHaveBeenCalled();
    expect(await screen.findByText('아직 꺼져 있어요.')).toBeTruthy();

    fake.states.location = 'granted' satisfies PermissionState;
    fireEvent.click(within(card).getByRole('button', { name: '다시 확인' }));
    await act(async () => undefined);
    expect(within(card).queryByRole('list', { name: '허용하는 방법' })).toBeNull();
    expect(within(card).getByRole('button', { name: '허용돼 있어요' })).toBeTruthy();
  });

  it('iOS 앱: 주소창 안내 없이 설정 › TripDiary › 위치', async () => {
    asApp('ios');
    const card = await openLocationCard();
    expect(steps(card)).toEqual(['설정', 'TripDiary', '위치']);
    expect(card.textContent).not.toContain('주소창');
  });

  it('안드로이드 앱: 설정 › 앱 › TripDiary › 권한', async () => {
    asApp('android');
    const card = await openLocationCard();
    expect(steps(card)).toEqual(['설정', '앱', 'TripDiary', '권한']);
  });

  it('긴 설명 문단 대신 ⓘ 버튼: 누르면 아이콘 짧은 줄이 펼쳐지고 다시 누르면 접혀요', async () => {
    const card = await openLocationCard();
    expect(card.textContent).not.toContain('어디에 써요');
    const info = within(card).getByRole('button', { name: '위치 자세히' });
    expect(info.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByRole('list', { name: '위치 자세히' })).toBeNull();

    fireEvent.click(info);
    expect(info.getAttribute('aria-expanded')).toBe('true');
    const points = within(within(card).getByRole('list', { name: '위치 자세히' })).getAllByRole('listitem');
    expect(points.map((item) => item.textContent?.trim())).toEqual(['가까운 장소·길찾기 출발점', '‘내 위치에서 출발’을 누를 때만', '꺼져 있어도 검색으로 골라요']);

    fireEvent.click(info);
    expect(within(card).queryByRole('list', { name: '위치 자세히' })).toBeNull();
  });

  it('사진·알림 카드에도 ⓘ 버튼이 있어요', async () => {
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: '사진 자세히' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '알림 자세히' })).toBeTruthy();
  });

  it('아직 묻지 않은 권한은 예전처럼 허용 요청 버튼이에요', async () => {
    fake.states.location = 'unknown';
    const card = await openLocationCard();
    expect(within(card).getByRole('button', { name: '지금 위치 허용 요청' })).toBeTruthy();
    expect(within(card).queryByRole('list', { name: '허용하는 방법' })).toBeNull();
  });
});
