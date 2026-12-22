/**
 * 인터넷 없이 열었을 때의 로그인 상태 (src/data/supabase/auth.ts keptLogin).
 * 접속 표(1시간)가 지나 SDK가 "세션 없음"이라고 답해도 기기에 로그인이 남아 있으면 로그인한 상태로 보고,
 * 서버가 거절해서 SDK가 지우고 SIGNED_OUT을 알리면 로그아웃 상태가 돼요.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: string, session: unknown) => void;
let listener: Listener = () => undefined;
let getSession: () => Promise<{ data: { session: unknown } }>;
let loaded = true;
let created = 0;
const signOut = vi.fn();

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => true, getCloudConfig: () => ({ url: 'https://abc.supabase.co', anonKey: 'anon' }) };
});
vi.mock('@/data/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'ttotteona:auth',
  isSupabaseLoaded: () => loaded,
  getSupabase: () => {
    created += 1;
    return Promise.resolve(
      loaded
        ? {
            auth: {
              signOut,
              onAuthStateChange: (next: Listener) => {
                listener = next;
                return { data: { subscription: { unsubscribe: () => undefined } } };
              },
              getSession: () => getSession(),
            },
          }
        : null,
    );
  },
}));

const USER = { id: 'u1', email: 'a@example.test', app_metadata: { provider: 'google' }, user_metadata: {} };
const keep = (value: unknown = { access_token: 'old', refresh_token: 'r1', expires_at: 1, user: USER }) => localStorage.setItem('ttotteona:auth', JSON.stringify(value));
const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

/** 새로 연 앱 */
async function open() {
  vi.resetModules();
  const auth = await import('@/data/supabase/auth');
  const state = await import('@/data/supabase/authState');
  return { auth, now: () => state.getAuthState() };
}

const LIVE = { access_token: 'new', refresh_token: 'r2', user: USER };
const FRESH = { access_token: 'ok', refresh_token: 'r1', expires_at: Math.floor(Date.now() / 1000) + 3000, user: USER };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.restoreAllMocks();
  signOut.mockReset();
  localStorage.clear();
  loaded = true;
  created = 0;
  listener = () => undefined;
  getSession = () => Promise.resolve({ data: { session: null } });
});

describe('인터넷 없이 열기', () => {
  it('접속 표가 지났으면 SDK를 부르지 않고 바로 로그인한 상태로 보고, 연결되면 표를 받아 와요', async () => {
    const line = online(false);
    keep();
    const { auth, now } = await open();
    await auth.initAuth();
    await auth.initAuth(); // 화면마다 불러도 같아요
    expect(now()).toMatchObject({ status: 'signed-in', user: { id: 'u1' }, kept: true });
    expect(created).toBe(0);

    getSession = () => Promise.resolve({ data: { session: LIVE } });
    line.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(created).toBe(1);
    expect(now()).toMatchObject({ status: 'signed-in', user: { id: 'u1' }, kept: false });
  });

  it('접속 표가 아직 살아 있으면 예전처럼 SDK에 물어요', async () => {
    online(false);
    keep(FRESH);
    getSession = () => Promise.resolve({ data: { session: FRESH } });
    const { auth, now } = await open();
    await auth.initAuth();
    expect(now()).toMatchObject({ status: 'signed-in', kept: false });
  });

  it('연결은 됐는데 서버가 답하지 않아 SDK가 "세션 없음"이라고 해도(첫 알림 포함) 남은 로그인을 지켜요. 표를 받으면 풀려요', async () => {
    online(true);
    keep();
    const { auth, now } = await open();
    await auth.initAuth();
    expect(now()).toMatchObject({ status: 'signed-in', kept: true });
    listener('INITIAL_SESSION', null);
    expect(now()).toMatchObject({ status: 'signed-in', user: { id: 'u1' }, kept: true });
    listener('TOKEN_REFRESHED', LIVE);
    expect(now()).toMatchObject({ status: 'signed-in', kept: false });
  });

  it('SDK 파일을 못 받았어도 남은 로그인을 지키고, 다시 연결되면 이어서 확인해요', async () => {
    online(true);
    keep();
    loaded = false;
    const { auth, now } = await open();
    await auth.initAuth();
    expect(now()).toMatchObject({ status: 'signed-in', kept: true });
    loaded = true;
    getSession = () => Promise.resolve({ data: { session: LIVE } });
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(now()).toMatchObject({ status: 'signed-in', kept: false });
  });

  it('연결된 뒤 서버가 거절하면(SDK가 지우고 SIGNED_OUT) 로그아웃 상태예요', async () => {
    online(true);
    keep();
    const { auth, now } = await open();
    await auth.initAuth();
    localStorage.removeItem('ttotteona:auth');
    listener('SIGNED_OUT', null);
    expect(now()).toMatchObject({ status: 'signed-out', user: null, kept: false });
  });
});

describe('인터넷 없이 로그아웃', () => {
  it('접속 표가 지났으면 SDK를 기다리지 않고 이 기기의 로그인을 바로 지워요', async () => {
    online(false);
    keep();
    const { auth, now } = await open();
    await auth.initAuth();
    await expect(auth.signOut()).resolves.toMatchObject({ ok: true });
    expect(localStorage.getItem('ttotteona:auth')).toBeNull();
    expect(now()).toMatchObject({ status: 'signed-out', user: null, kept: false });
    expect(created).toBe(0);
  });

  it('SDK가 기기의 로그인을 지우고 오류도 함께 주면 로그아웃한 것으로 알려요. 지우지 못했으면 오류예요', async () => {
    online(false);
    keep(FRESH);
    const { auth } = await open();
    signOut.mockImplementation(() => {
      localStorage.removeItem('ttotteona:auth');
      return Promise.resolve({ error: { name: 'AuthRetryableFetchError', status: 0 } });
    });
    await expect(auth.signOut()).resolves.toMatchObject({ ok: true });
    keep(FRESH);
    signOut.mockResolvedValue({ error: { status: 500 } });
    await expect(auth.signOut()).resolves.toMatchObject({ ok: false });
  });
});

describe('남은 로그인이 아니면 로그아웃 상태', () => {
  it.each([
    ['아무것도 없음', null],
    ['갱신 표가 없음', { access_token: 'old', user: USER }],
    ['사용자가 없음', { access_token: 'old', refresh_token: 'r1' }],
    ['모양이 다름', 'text'],
  ])('%s', async (_name, value) => {
    online(false);
    if (value !== null) keep(value);
    const { auth, now } = await open();
    await auth.initAuth();
    expect(now()).toMatchObject({ status: 'signed-out', user: null });
  });

  it('읽을 수 없는 값', async () => {
    online(false);
    localStorage.setItem('ttotteona:auth', '{깨짐');
    const { auth, now } = await open();
    await auth.initAuth();
    expect(now().status).toBe('signed-out');
  });
});
