/**
 * 공유 일정 훅: 로컬 전용 빌드는 서버를 부르지 않고 예전처럼, 클라우드 빌드는 서버에서 받아요 (로딩·오류·다시 시도).
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { SAMPLE_SHARED } from '@/data/sampleShared';
import { AppStore } from '@/data/store';
import { type SharedItinerary, sharedItinerarySchema } from '@/domain/types';
import { ToastProvider } from '@/ui';

const OTHER = '22222222-2222-4222-8222-222222222222';

const flags = vi.hoisted(() => ({
  cloud: false,
  client: null as unknown,
  auth: { status: 'signed-out', user: null, recovery: false, linkError: null } as { status: string; user: { id: string; email: null } | null; recovery: boolean; linkError: null },
}));

vi.mock('@/data/supabase/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/data/supabase/config')>()), isCloudConfigured: () => flags.cloud }));
vi.mock('@/data/supabase/client', () => ({ getSupabase: async () => flags.client, isSupabaseLoaded: () => true }));
vi.mock('@/data/supabase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/supabase/auth')>()),
  getAuthState: () => flags.auth,
  useAuth: () => flags.auth,
}));

const { useSharedCatalog, useSharedLookup } = await import('@/features/shared/api');

function shared(token: string): SharedItinerary {
  return sharedItinerarySchema.parse({
    token,
    title: `공유 ${token}`,
    author: { id: OTHER, name: '다른 여행자' },
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    timezone: 'Asia/Tokyo',
    month: '2026-10',
    days: 3,
    items: [{ day: 1, name: '기요미즈데라', category: '문화' }],
    visibility: 'public',
    createdAt: '2026-11-01T00:00:00.000Z',
  });
}

/** 공개 목록·토큰 조회만 하는 작은 가짜 클라이언트 */
function fakeClient(rows: SharedItinerary[]) {
  const state = { down: false };
  const rpc = vi.fn(async (name: string, args: { p_token?: string }) => {
    if (state.down) return { data: null, error: { message: 'fetch failed' } };
    if (name === 'list_public_shared') return { data: rows, error: null };
    if (name === 'get_shared_by_token') return { data: rows.find((row) => row.token === args.p_token) ?? null, error: null };
    return { data: null, error: { message: 'unknown' } };
  });
  return { state, rpc, client: { rpc, from: vi.fn() } };
}

let store: AppStore;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );
}

beforeEach(async () => {
  store = new AppStore(new MemoryRepository());
  await store.init();
});
afterEach(async () => {
  await store.flush();
  flags.cloud = false;
  flags.client = null;
});

describe('로컬 전용 빌드', () => {
  it('서버를 부르지 않고 기기 일정과 샘플을 바로 보여요 (오류 없음)', async () => {
    const fake = fakeClient([shared('srvpub1')]);
    flags.client = fake.client;
    const { result } = renderHook(() => useSharedCatalog(), { wrapper });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.discover.map((s) => s.token)).not.toContain('srvpub1');
    expect(result.current.discover.length).toBe(SAMPLE_SHARED.filter((s) => s.visibility === 'public').length);
    const lookup = renderHook(() => useSharedLookup('srvpub1'), { wrapper });
    expect(lookup.result.current.state).toBe('missing');
    await act(async () => undefined);
    expect(fake.rpc).not.toHaveBeenCalled();
  });
});

describe('클라우드 빌드', () => {
  beforeEach(() => {
    flags.cloud = true;
  });

  it('서버 목록을 받는 동안 loading, 받은 뒤 서버 공개 일정이 둘러보기에 나와요', async () => {
    flags.client = fakeClient([shared('srvpub1')]).client;
    const { result } = renderHook(() => useSharedCatalog(), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.discover.map((s) => s.token)).toContain('srvpub1');
    expect(result.current.error).toBeNull();
  });

  it('서버에 닿지 못하면 안내를 보여 주고, 다시 시도하면 서버 목록으로 바뀌어요', async () => {
    const fake = fakeClient([shared('srvpub1')]);
    fake.state.down = true;
    flags.client = fake.client;
    const { result } = renderHook(() => useSharedCatalog(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toContain('서버에 연결하지 못했어요');
    expect(result.current.discover.map((s) => s.token)).not.toContain('srvpub1');
    fake.state.down = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.discover.map((s) => s.token)).toContain('srvpub1');
  });

  it('링크 조회: 서버 오류면 error(다시 시도 가능), 서버에 있으면 found', async () => {
    const fake = fakeClient([shared('srvlink1')]);
    fake.state.down = true;
    flags.client = fake.client;
    const { result } = renderHook(() => useSharedLookup('srvlink1'), { wrapper });
    expect(result.current.state).toBe('loading');
    await waitFor(() => expect(result.current.state).toBe('error'));
    fake.state.down = false;
    const current = result.current;
    if (current.state !== 'error') throw new Error('expected error');
    act(() => current.retry());
    await waitFor(() => expect(result.current.state).toBe('found'));
  });

  it('링크 조회: 서버가 없다고 하면 missing', async () => {
    flags.client = fakeClient([]).client;
    const { result } = renderHook(() => useSharedLookup('gone0001'), { wrapper });
    await waitFor(() => expect(result.current.state).toBe('missing'));
  });
});
