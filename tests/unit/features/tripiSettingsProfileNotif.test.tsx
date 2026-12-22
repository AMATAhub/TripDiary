/**
 * 새 디자인(Tripi 시안) 설정·프로필·알림:
 * - 설정 › 권한의 사진 연결 기준: 숫자 두 개를 막대로, 입력 칸은 "바꾸기"를 눌러야 펼쳐져요(입력 기능은 그대로).
 * - 프로필 머리(profile.head): 배너 + 동그란 사진, 이름 오른쪽 "이름·사진 바꾸기", 숫자 세 칸은 배너 아래 타일.
 * - 알림이 꺼져 있을 때(notifications.off): 가운데 카드, 왼쪽 때 표시 · 오른쪽 제목과 한 줄 설명.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { PhotoMatchCard } from '@/features/settings/PhotoMatchCard';
import { OffPreview } from '@/features/notifications/OffPreview';
import ProfilePage from '@/features/profile/index';
import { PARTS_KEY } from '@/parts';
import { setFakeNow } from '@/platform/clock';
import { ToastProvider } from '@/ui';
import { makeTrip } from '../helpers/factories';

let store: AppStore;

beforeEach(async () => {
  store = new AppStore(new MemoryRepository());
  await store.init();
  setFakeNow(new Date('2026-12-01T03:00:00Z'));
});
afterEach(() => {
  cleanup();
  setFakeNow(null);
  window.localStorage.removeItem(PARTS_KEY);
});

/** 숫자 세 칸(dl, aria-label) */
const statsOf = () => document.querySelector<HTMLElement>('dl[aria-label="나의 여행 기록"]');

function wrap(children: ReactNode) {
  return (
    <MemoryRouter>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );
}

describe('사진 연결 기준 (settings.nav tripi)', () => {
  it('막대 두 개에 지금 값을 글자로도 보여 주고, 입력 칸은 처음에 접혀 있어요', () => {
    render(wrap(<PhotoMatchCard />));
    const bars = within(screen.getByRole('list', { name: '지금 기준' })).getAllByRole('listitem');
    expect(bars.map((bar) => bar.textContent)).toEqual(['장소 거리150m', '시간 차이90분']);
    expect(screen.queryByRole('spinbutton', { name: '장소와의 거리 (m)' })).toBeNull();
    const toggle = screen.getByRole('button', { name: '사진 연결 기준 바꾸기' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')?.hidden).toBe(true);
  });

  it('"바꾸기"로 펼쳐 값을 고치면 저장되고 막대 숫자도 바뀌어요. 기본값으로 되돌릴 수 있어요', async () => {
    render(wrap(<PhotoMatchCard />));
    fireEvent.click(screen.getByRole('button', { name: '사진 연결 기준 바꾸기' }));
    expect(screen.getByRole('button', { name: '사진 연결 기준 접기' }).getAttribute('aria-expanded')).toBe('true');
    const field = screen.getByRole('spinbutton', { name: '장소와의 거리 (m)' });
    fireEvent.change(field, { target: { value: '300' } });
    fireEvent.blur(field);
    await act(async () => undefined);
    expect(store.getState().preferences.photoMatch.distanceM).toBe(300);
    expect(screen.getByRole('list', { name: '지금 기준' }).textContent).toContain('300m');
    fireEvent.click(screen.getByRole('button', { name: /기본값으로/ }));
    await act(async () => undefined);
    expect(store.getState().preferences.photoMatch.distanceM).toBe(150);
  });

  it('옛 디자인(settings.nav classic)은 입력 칸이 바로 보이고 막대가 없어요', () => {
    window.localStorage.setItem(PARTS_KEY, JSON.stringify({ skins: { 'settings.nav': 'classic' } }));
    render(wrap(<PhotoMatchCard />));
    expect(screen.getByRole('spinbutton', { name: '장소와의 거리 (m)' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: '지금 기준' })).toBeNull();
  });
});

describe('프로필 머리 (profile.head·profile.body tripi)', () => {
  it('이름(제목) 오른쪽에 "이름·사진 바꾸기", 숫자 세 칸은 배너 밖 타일이에요', async () => {
    await store.importTrips([makeTrip({ id: 'past', name: '지난 여행', startDate: '2026-11-01', endDate: '2026-11-03' })], [], { overwrite: true });
    render(wrap(<ProfilePage />));
    const name = screen.getByRole('heading', { name: '여행자', level: 2 });
    const toggle = screen.getByRole('button', { name: '이름·사진 바꾸기' });
    expect(name.parentElement).toBe(toggle.parentElement);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const stats = statsOf();
    if (!stats) throw new Error('숫자 칸이 없어요');
    expect([...stats.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['다녀온 여행', '다녀온 나라', '여행한 날']);
    expect(stats.querySelector('dd')?.textContent).toBe('1');
    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
  });

  it('누르면 이름 바로 아래에 편집 칸이 펼쳐지고, 다시 누르면 접혀요', () => {
    render(wrap(<ProfilePage />));
    fireEvent.click(screen.getByRole('button', { name: '이름·사진 바꾸기' }));
    const close = screen.getByRole('button', { name: '이름·사진 접기' });
    expect(close.getAttribute('aria-expanded')).toBe('true');
    const edit = document.getElementById('profile-edit');
    expect(edit).not.toBeNull();
    expect(within(edit!).getByRole('textbox', { name: '이름' })).toBeTruthy();
    // 편집 칸은 숫자 타일보다 앞(이름 줄 바로 아래)이에요
    const stats = statsOf();
    if (!stats) throw new Error('숫자 칸이 없어요');
    expect(edit!.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(close);
    expect(document.getElementById('profile-edit')).toBeNull();
  });

  it('머리 조각만 옛 디자인이면 버튼은 따로 남아요(편집 기능을 잃지 않아요)', () => {
    window.localStorage.setItem(PARTS_KEY, JSON.stringify({ skins: { 'profile.head': 'classic' } }));
    render(wrap(<ProfilePage />));
    expect(statsOf()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '이름·사진 바꾸기' }));
    expect(screen.getByRole('textbox', { name: '이름' })).toBeTruthy();
  });
});

describe('알림 꺼짐 미리 보기 (notifications.off tripi)', () => {
  it('제목·부제, 예시 세 줄은 왼쪽 때 표시와 오른쪽 제목·설명, 그 아래 "알림 켜기"와 "알림 설정"', async () => {
    await store.importTrips(
      [
        makeTrip({ id: 'next', name: '파리 가을 산책', destinations: [{ city: '파리', country: '프랑스', countryCode: 'FR', lat: 48.85, lng: 2.35 }], startDate: '2026-12-24', endDate: '2026-12-27', timezone: 'Europe/Paris' }),
        makeTrip({ id: 'past', name: '교토 단풍 여행', startDate: '2026-11-18', endDate: '2026-11-21' }),
      ],
      [],
      { overwrite: true },
    );
    render(wrap(<OffPreview />));
    const card = screen.getByRole('region', { name: '여행 알림이 꺼져 있어요' });
    expect(within(card).getByText('켜면 이런 걸 알려 드려요')).toBeTruthy();
    const items = within(within(card).getByRole('list', { name: '알림 예시' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    const daysBefore = [...store.getState().preferences.notifications.daysBefore].sort((a, b) => b - a);
    const when = items.map((item) => item.firstElementChild?.textContent);
    expect(when).toEqual([daysBefore.map((d) => (d === 0 ? 'D-day' : `D-${d}`)).join('·'), '여행 중 그날', '다녀온 뒤']);
    expect(items[0]?.textContent).toContain('파리');
    expect(items[2]?.textContent).toContain('교토 단풍 여행');
    expect(within(card).getByRole('button', { name: '알림 켜기' })).toBeTruthy();
    expect(within(card).getByRole('link', { name: '알림 설정' }).getAttribute('href')).toBe('/settings?tab=notifications');
  });
});
