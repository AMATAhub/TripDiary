import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TRANSLATE_CHARS, createApiProvider, externalProvider, getTranslateProvider, googleTranslateUrl, isTranslateConnected, papagoUrl, registerTranslateProvider, setActiveTranslateProvider, translate } from '@/platform/translate';

afterEach(() => {
  setActiveTranslateProvider(undefined);
  vi.unstubAllEnvs();
});

describe('번역 사이트 주소', () => {
  it('Papago: 언어와 글을 URL 인코딩해요', () => {
    const url = papagoUrl('창가 자리 부탁드려요 & 알레르기: 땅콩?', 'ko', 'ja');
    expect(url).toBe('https://papago.naver.com/?sk=ko&tk=ja&st=' + encodeURIComponent('창가 자리 부탁드려요 & 알레르기: 땅콩?'));
    const parsed = new URL(url ?? '');
    expect(parsed.hostname).toBe('papago.naver.com');
    expect(parsed.searchParams.get('st')).toBe('창가 자리 부탁드려요 & 알레르기: 땅콩?');
  });
  it('Google 번역: sl·tl·text·op', () => {
    const parsed = new URL(googleTranslateUrl('후시미 이나리 신사\n본전 앞', 'ko', 'ja') ?? '');
    expect(parsed.hostname).toBe('translate.google.com');
    expect(parsed.searchParams.get('sl')).toBe('ko');
    expect(parsed.searchParams.get('tl')).toBe('ja');
    expect(parsed.searchParams.get('text')).toBe('후시미 이나리 신사\n본전 앞');
    expect(parsed.searchParams.get('op')).toBe('translate');
  });
  it('필리핀어는 Google 코드 tl, 중국어 간체는 zh-CN', () => {
    expect(new URL(googleTranslateUrl('안녕', 'ko', 'fil') ?? '').searchParams.get('tl')).toBe('tl');
    expect(new URL(googleTranslateUrl('안녕', 'ko', 'zh-CN') ?? '').searchParams.get('tl')).toBe('zh-CN');
    expect(new URL(papagoUrl('안녕', 'ko', 'zh-CN') ?? '').searchParams.get('tk')).toBe('zh-CN');
  });
  it('Papago가 지원하지 않는 언어는 null, Google은 열려요', () => {
    expect(papagoUrl('안녕', 'ko', 'pt')).toBeNull();
    expect(googleTranslateUrl('안녕', 'ko', 'pt')).not.toBeNull();
  });
  it('빈 글·500자 초과·같은 언어·모르는 언어는 null', () => {
    expect(papagoUrl('   ', 'ko', 'ja')).toBeNull();
    expect(googleTranslateUrl('가'.repeat(MAX_TRANSLATE_CHARS + 1), 'ko', 'ja')).toBeNull();
    expect(googleTranslateUrl('가'.repeat(MAX_TRANSLATE_CHARS), 'ko', 'ja')).not.toBeNull();
    expect(googleTranslateUrl('안녕', 'ko', 'ko')).toBeNull();
    expect(googleTranslateUrl('안녕', 'ko', 'xx')).toBeNull();
  });
  it('따옴표·꺾쇠 같은 글자가 주소 구조를 깨지 않아요', () => {
    const parsed = new URL(googleTranslateUrl('"><script>alert(1)</script>&tl=en', 'ko', 'ja') ?? '');
    expect(parsed.searchParams.get('tl')).toBe('ja');
    expect(parsed.searchParams.get('text')).toBe('"><script>alert(1)</script>&tl=en');
  });
});

describe('translate(): 제공자', () => {
  it('기본은 external이라 not-connected', async () => {
    expect(getTranslateProvider()).toBe(externalProvider);
    expect(isTranslateConnected()).toBe(false);
    expect(await translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason: 'not-connected' });
  });
  it('엔드포인트가 정해지면 api가 기본 제공자가 돼요', () => {
    vi.stubEnv('VITE_TRANSLATE_ENDPOINT', '/api/translate');
    expect(getTranslateProvider().id).toBe('api');
    expect(isTranslateConnected()).toBe(true);
  });
  it('긴 글·같은 언어·모르는 언어는 제공자를 부르기 전에 막아요', async () => {
    const spy = vi.fn(async () => ({ ok: true as const, text: 'x', provider: 'fake' }));
    registerTranslateProvider({ id: 'fake', isConnected: () => true, translate: spy });
    setActiveTranslateProvider('fake');
    expect(await translate('가'.repeat(501), 'ko', 'ja')).toEqual({ ok: false, reason: 'too-long' });
    expect(await translate('안녕', 'ko', 'ko')).toEqual({ ok: false, reason: 'unsupported' });
    expect(await translate('안녕', 'ko', 'xx')).toEqual({ ok: false, reason: 'unsupported' });
    expect(await translate('  ', 'ko', 'ja')).toEqual({ ok: false, reason: 'unsupported' });
    expect(spy).not.toHaveBeenCalled();
    expect(await translate(' 안녕 ', 'ko', 'ja')).toEqual({ ok: true, text: 'x', provider: 'fake' });
    expect(spy).toHaveBeenCalledWith('안녕', 'ko', 'ja');
  });
});

describe('api 제공자 (서버 함수 약속)', () => {
  const reply = (status: number, body?: unknown) => vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  it('엔드포인트가 비어 있으면 not-connected이고 요청하지 않아요', async () => {
    const fetchSpy = reply(200, { text: 'x' });
    const provider = createApiProvider('', fetchSpy);
    expect(provider.isConnected()).toBe(false);
    expect(await provider.translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason: 'not-connected' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('POST JSON {text, from, to}를 보내고 {text}를 받아요', async () => {
    const fetchSpy = reply(200, { text: ' こんにちは ' });
    const result = await createApiProvider('/api/translate', fetchSpy).translate('안녕', 'ko', 'ja');
    expect(result).toEqual({ ok: true, text: 'こんにちは', provider: 'api' });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/translate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ text: '안녕', from: 'ko', to: 'ja' });
    expect(init.credentials).toBe('omit');
  });
  it.each([
    [413, 'too-long'],
    [400, 'unsupported'],
    [404, 'not-connected'],
    [501, 'not-connected'],
    [429, 'network'],
    [500, 'network'],
  ])('상태 %i → %s', async (status, reason) => {
    expect(await createApiProvider('/api/translate', reply(status as number)).translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason });
  });
  it('이상한 응답과 연결 실패는 network', async () => {
    expect(await createApiProvider('/api/translate', reply(200, { text: 3 })).translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason: 'network' });
    expect(await createApiProvider('/api/translate', reply(200, { text: '  ' })).translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason: 'network' });
    const broken = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await createApiProvider('/api/translate', broken as unknown as typeof fetch).translate('안녕', 'ko', 'ja')).toEqual({ ok: false, reason: 'network' });
  });
});
