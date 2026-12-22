/**
 * 설정 › 권한: 이미 거절된 권한 카드.
 * 거절 상태에서는 눌러도 아무 창이 뜨지 않는 '허용 요청' 버튼 대신, 바꾸는 길을 아이콘 단계로 보여 주고
 * '다시 확인'으로 바뀐 상태를 읽어 와요. 앱(WebView)에는 주소창이 없어서 휴대폰 설정 길을 보여 줘요.
 * 옛 디자인(카드 줄 + ⓘ)과 새 디자인(settings.nav tripi: 한 줄 목록, 줄을 눌러 펼침)을 둘 다 확인해요.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PermissionState } from '@/domain/types';
import { PARTS_KEY } from '@/parts';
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
  window.localStorage.removeItem(PARTS_KEY);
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

const SKINS = [
  { skin: 'classic', labels: { denied: '거절됨', granted: '허용됨', unsupported: '이 기기에서 지원 안 함' } },
  { skin: 'tripi', labels: { denied: '꺼짐', granted: '허용', unsupported: '지원 안 함' } },
] as const;

let currentSkin: 'classic' | 'tripi' = 'tripi';

function pinSkin(skin: 'classic' | 'tripi') {
  currentSkin = skin;
  window.localStorage.setItem(PARTS_KEY, JSON.stringify({ skins: { 'settings.nav': skin } }));
}

/** 새 디자인은 줄을 눌러 펼쳐야 단계 칩·버튼이 보여요 (옛 디자인은 늘 보여요) */
function expand(card: HTMLElement, name: string) {
  if (currentSkin !== 'tripi') return;
  const toggle = within(card).getByRole('button', { name: `${name} 자세히` });
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
}

async function openLocationCard({ open = true }: { open?: boolean } = {}) {
  render(wrap(<PermissionsTab />));
  await act(async () => undefined);
  const card = screen.getByRole('region', { name: '위치' });
  if (open) expand(card, '위치');
  return card;
}

const steps = (card: HTMLElement) =>
  within(within(card).getByRole('list', { name: '허용하는 방법' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim());

describe.each(SKINS)('거절된 권한 카드 ($skin)', ({ skin, labels }) => {
  beforeEach(() => pinSkin(skin));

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
    // 허용되면 머리 줄(이름 · 칩 · ⓘ)만 남아요. 칩과 같은 말인 비활성 버튼은 두지 않아요
    expect(within(card).getByText(labels.granted)).toBeTruthy();
    expect(within(card).queryByRole('button', { name: '다시 확인' })).toBeNull();
    expect(within(card).queryByRole('button', { name: /허용 요청|허용돼 있어요/ })).toBeNull();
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
    const card = await openLocationCard({ open: false });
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
    // 접혀 있어도 목록은 그려 두고 hidden으로 숨겨요(aria-controls가 있는 id를 가리키게)
    const more = document.getElementById(info.getAttribute('aria-controls') ?? '');
    expect(more?.hidden).toBe(true);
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

  it('큰 줄 목록: 세 권한은 카드 하나 안의 줄이고, 맨 위 안내 문장은 없어요', async () => {
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    const rows = ['위치', '사진', '알림'].map((name) => screen.getByRole('region', { name }));
    const list = rows[0]!.parentElement;
    expect(rows.every((row) => row.parentElement === list)).toBe(true);
    expect(list?.tagName).toBe('DIV');
    expect(document.body.textContent).not.toContain('필요한 순간에만 물어보고');
  });

  it('머리 줄 읽는 순서: 이름 → 상태 칩 → ⓘ', async () => {
    const card = await openLocationCard({ open: false });
    const name = within(card).getByRole('heading', { name: '위치' });
    const chip = within(card).getByText(labels.denied);
    const info = within(card).getByRole('button', { name: '위치 자세히' });
    expect(name.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chip.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('지원 안 함: 칩만 보이고 안내 문장·비활성 버튼이 없어요', async () => {
    fake.states.location = 'unsupported';
    const card = await openLocationCard();
    expect(within(card).getByText(labels.unsupported)).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /허용 요청|다시 확인/ })).toBeNull();
    expect(card.textContent).not.toContain('쓸 수 없어요');
  });

  it('ⓘ를 펼치면 짧은 줄 → 단계 칩 → 버튼 순서예요', async () => {
    const card = await openLocationCard({ open: false });
    fireEvent.click(within(card).getByRole('button', { name: '위치 자세히' }));
    const points = within(card).getByRole('list', { name: '위치 자세히' });
    const fix = within(card).getByRole('list', { name: '허용하는 방법' });
    const recheck = within(card).getByRole('button', { name: '다시 확인' });
    expect(points.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fix.compareDocumentPosition(recheck) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('새 디자인 권한 줄, 줄에 바로 버튼 (settings.rowAction, PR #43)', () => {
  beforeEach(() => pinSkin('tripi'));

  it('펼치지 않아도 "허용 요청"·"고르러 가기"가 줄에 있고, 순서는 위치·알림·사진이에요', async () => {
    fake.states = { location: 'unknown', photos: 'granted', notifications: 'denied' };
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['위치', '알림', '사진']);
    const row = screen.getByRole('region', { name: '위치' });
    expect(within(row).getByRole('button', { name: '위치 자세히' }).getAttribute('aria-expanded')).toBe('false');
    expect(within(row).queryByText('묻기 전')).toBeNull();
    fake.states.location = 'granted';
    fireEvent.click(within(row).getByRole('button', { name: '지금 위치 허용 요청' }));
    await act(async () => undefined);
    expect(fake.request).toHaveBeenCalledWith('location');
    // 결과가 나오면 같은 자리에 상태 알약
    expect(within(row).getByText('허용')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: '지금 위치 허용 요청' })).toBeNull();
    // 꺼진 권한은 알약 그대로, 사진은 고르러 가기 하나(펼쳐도 두 번 나오지 않아요)
    expect(within(screen.getByRole('region', { name: '알림' })).getByText('꺼짐')).toBeTruthy();
    const photos = screen.getByRole('region', { name: '사진' });
    fireEvent.click(within(photos).getByRole('button', { name: '사진 자세히' }));
    expect(within(photos).getAllByRole('link', { name: '사진 고르러 가기' })).toHaveLength(1);
    expect(within(photos).getByRole('button', { name: '카메라 확인하기' })).toBeTruthy();
  });
});

describe('새 디자인 권한 줄 (settings.nav tripi, settings.rowAction 끔)', () => {
  beforeEach(() => {
    currentSkin = 'tripi';
    window.localStorage.setItem(PARTS_KEY, JSON.stringify({ skins: { 'settings.nav': 'tripi' }, flags: { 'settings.rowAction': false } }));
  });

  it('"권한" 소제목 아래 줄마다 이름 · 한 줄 설명 · 상태 알약 · ›, 처음에는 접혀 있어요', async () => {
    fake.states = { location: 'unknown', photos: 'granted', notifications: 'denied' };
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    expect(screen.getByRole('heading', { name: '권한', level: 2 })).toBeTruthy();
    const rows = [
      ['위치', '여행 중 지금 있는 곳 보여 주기', '묻기 전'],
      ['사진', '사진으로 여행 만들기', '허용'],
      ['알림', '출발 전·여행 중 알림', '꺼짐'],
    ] as const;
    for (const [name, summary, pill] of rows) {
      const row = screen.getByRole('region', { name });
      expect(within(row).getByRole('heading', { name, level: 3 })).toBeTruthy();
      expect(within(row).getByText(summary)).toBeTruthy();
      expect(within(row).getByText(pill)).toBeTruthy();
      expect(within(row).getByRole('button', { name: `${name} 자세히` }).getAttribute('aria-expanded')).toBe('false');
    }
    // 접혀 있을 때는 큰 버튼이 줄에 나오지 않아요
    expect(screen.queryByRole('button', { name: '카메라 확인하기' })).toBeNull();
    expect(screen.queryByRole('link', { name: '사진 고르러 가기' })).toBeNull();
  });

  it('사진 줄을 펼치면 "사진 고르러 가기"와 "카메라 확인하기"가 보이고, 다시 누르면 접혀요', async () => {
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    const row = screen.getByRole('region', { name: '사진' });
    const toggle = within(row).getByRole('button', { name: '사진 자세히' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')?.hidden).toBe(false);
    expect(within(row).getByRole('link', { name: '사진 고르러 가기' }).getAttribute('href')).toBe('/diary');
    expect(within(row).getByRole('button', { name: '카메라 확인하기' })).toBeTruthy();
    fireEvent.click(toggle);
    expect(within(row).queryByRole('button', { name: '카메라 확인하기' })).toBeNull();
  });

  it('알림 줄을 펼쳐 허용 요청을 누르면 묻고, 알약이 결과로 바뀌어요', async () => {
    render(wrap(<PermissionsTab />));
    await act(async () => undefined);
    const row = screen.getByRole('region', { name: '알림' });
    expand(row, '알림');
    fake.states.notifications = 'granted';
    fireEvent.click(within(row).getByRole('button', { name: '알림 허용 요청' }));
    await act(async () => undefined);
    expect(fake.request).toHaveBeenCalledWith('notifications');
    expect(within(row).getByText('허용')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: '알림 허용 요청' })).toBeNull();
  });
});
