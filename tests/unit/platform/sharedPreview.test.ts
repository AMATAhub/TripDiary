import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CITY_SAMPLE_CATALOG, citySamplePhoto } from '@/platform/citySamples';
import { OG_CITIES } from '../../../api/_lib/ogCities';
import { type SharedPreviewDeps, handleSharedPreview, previewFrom } from '../../../api/_lib/sharedPreview';
import { siteOrigin } from '../../../api/_lib/siteOrigin';

const TOKEN = 'abcd1234EFGH_-xy';
const ENV = { SUPABASE_URL: 'https://db.example.co/', SUPABASE_ANON_KEY: 'public-key' };

/** 서버 함수 get_shared_by_token이 돌려주는 모양 (이름·메모·좌표처럼 미리보기에 나가면 안 되는 것도 넣어 둬요) */
const SHARED = {
  id: 'row-1',
  token: TOKEN,
  tripId: 'trip-secret',
  title: '부산 한 바퀴',
  author: { id: 'user-secret', name: '김비밀' },
  days: 4,
  month: 7,
  destinations: [{ id: 'd1', city: '부산', country: '대한민국', lat: 35.1796, lng: 129.0756 }],
  items: [
    { dayOffset: 0, name: '태종대', note: '비밀 메모', lat: 35.0531, lng: 129.0873 },
    { dayOffset: 1, name: '광안리해수욕장' },
    { dayOffset: 2, name: '태종대' },
  ],
};

function deps(respond: () => Promise<Response> | Response, extra: Pick<Partial<SharedPreviewDeps>, 'env'> = {}) {
  const fetch = vi.fn<SharedPreviewDeps['fetch']>(async () => respond());
  return { env: ENV, ...extra, fetch };
}
const ask = (token: string, options: SharedPreviewDeps) => handleSharedPreview(new Request(`https://trip.example/api/shared-preview?token=${encodeURIComponent(token)}`), options);
const tag = (html: string, property: string) => new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`).exec(html)?.[1];

describe('공유 일정 링크 미리보기', () => {
  it('여행 이름, 일수와 곳 수, 전체 주소로 적은 도시 사진을 줘요', async () => {
    const options = deps(() => Response.json(SHARED));
    const response = await ask(TOKEN, options);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(tag(html, 'og:title')).toBe('부산 한 바퀴');
    // 같은 곳을 두 번 가도 한 곳이에요
    expect(tag(html, 'og:description')).toBe('3박 4일 · 2곳 · TripDiary에서 일정 보기');
    expect(tag(html, 'og:image')).toBe(`https://trip.example/og/${OG_CITIES['부산']}`);
    expect(tag(html, 'og:url')).toBe(`https://trip.example/shared/${TOKEN}`);
    const [url, init] = options.fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://db.example.co/rest/v1/rpc/get_shared_by_token');
    expect(init?.body).toBe(JSON.stringify({ p_token: TOKEN }));
  });

  it('작성자·달·좌표·메모·장소 이름은 어디에도 없어요', async () => {
    const response = await ask(TOKEN, deps(() => Response.json(SHARED)));
    const all = `${await response.text()}${JSON.stringify([...response.headers])}`;
    for (const secret of ['김비밀', 'user-secret', 'trip-secret', 'row-1', '7월', '35.', '129.', '비밀 메모', '태종대', '광안리']) expect(all, secret).not.toContain(secret);
  });

  it('없는·멈춘·틀린 링크, 서버 오류, 늦은 답은 모두 같은 기본 미리보기예요', async () => {
    const abortable = (_input: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const failures: Record<string, SharedPreviewDeps> = {
      없음: deps(() => Response.json(null)),
      오류: deps(() => new Response('boom', { status: 500 })),
      끊김: deps(() => Promise.reject(new Error('network'))),
      깨짐: deps(() => new Response('<html>')),
      늦음: { env: ENV, fetch: abortable, timeoutMs: 10 },
      꺼둠: deps(() => Response.json(SHARED), { env: { ...ENV, SHARE_PREVIEW: 'off' } }),
      설정없음: deps(() => Response.json(SHARED), { env: {} }),
    };
    const pages = await Promise.all(
      Object.values(failures).map(async (options) => {
        const response = await ask(TOKEN, options);
        return `${response.status} ${JSON.stringify([...response.headers])} ${await response.text()}`;
      }),
    );
    expect(new Set(pages).size).toBe(1);
    expect(pages[0]).toContain('TripDiary 공유 일정');
    expect(pages[0]).toContain('https://trip.example/og/default.jpg');
  });

  it('본문을 받다 멈춰도 시간 안에 끝나요', async () => {
    const stuck = async (_input: string, init: RequestInit) =>
      ({ ok: true, json: () => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))) }) as unknown as Response;
    const response = await ask(TOKEN, { env: ENV, fetch: stuck, timeoutMs: 10 });
    expect(await response.text()).toContain('TripDiary 공유 일정');
  });

  it('토큰 모양이 아니면 서버에 묻지 않아요', async () => {
    for (const bad of ['', 'abc', 'preview:123456', '../../secret', 'a b c d', 'x'.repeat(121), '<script>']) {
      const options = deps(() => Response.json(SHARED));
      const html = await (await ask(bad, options)).text();
      expect(options.fetch, bad).not.toHaveBeenCalled();
      expect(tag(html, 'og:title')).toBe('TripDiary 공유 일정');
      expect(tag(html, 'og:url')).toBe('https://trip.example/');
      expect(html).not.toContain('<script');
    }
  });

  it('요청 주소가 원래 주소로 와도 그 토큰을 읽어요', async () => {
    const options = deps(() => Response.json(SHARED));
    await handleSharedPreview(new Request(`https://trip.example/shared/${TOKEN}?token=other-token`), options);
    expect(options.fetch.mock.calls[0]?.[1].body).toBe(JSON.stringify({ p_token: TOKEN }));
  });

  it('여행 이름의 특수 문자를 그대로 넣지 않아요', async () => {
    const title = `"><script>alert('x')</script>\u202E제주\n여행 &`;
    const html = await (await ask(TOKEN, deps(() => Response.json({ ...SHARED, title })))).text();
    expect(html).not.toContain('<script');
    expect(html).not.toContain('\u202E');
    expect(tag(html, 'og:title')).toBe('&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; 제주 여행 &amp;');
  });

  it('검색에 안 나오고 중간 서버에 남지 않아요. GET·HEAD만 받아요', async () => {
    const response = await ask(TOKEN, deps(() => Response.json(SHARED)));
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('cache-control')).toBe('private, max-age=60');
    expect(await response.text()).toContain('<meta name="robots" content="noindex" />');
    const options = deps(() => Response.json(SHARED));
    const post = await handleSharedPreview(new Request('https://trip.example/api/shared-preview?token=abcd1234', { method: 'POST' }), options);
    expect(post.status).toBe(405);
    expect(options.fetch).not.toHaveBeenCalled();
  });

  it('일수·곳 수·도시가 없거나 이상하면 그 부분만 빼요', () => {
    expect(previewFrom({ title: '당일치기', days: 1, items: [{ name: 'A' }], destinations: [] })).toEqual({ title: '당일치기', description: '당일 · 1곳 · TripDiary에서 일정 보기', image: 'default.jpg' });
    expect(previewFrom({ title: '이상한 값', days: 'x', items: 'x', destinations: [{ city: '__proto__' }] })).toEqual({ title: '이상한 값', description: 'TripDiary에서 일정 보기', image: 'default.jpg' });
    expect(previewFrom({ title: '   ' }).title).toBe('TripDiary 공유 일정');
    expect(Array.from(previewFrom({ title: '가'.repeat(200) }).title)).toHaveLength(80);
  });
});

describe('미리보기 그림', () => {
  it('대표 사진이 있는 도시마다 그림이 있고, 메신저가 받기 좋게 가벼워요', () => {
    const cities = [...new Set(CITY_SAMPLE_CATALOG.map((sample) => sample.city))].filter((city) => citySamplePhoto(city));
    expect(Object.keys(OG_CITIES).sort()).toEqual([...cities].sort());
    for (const file of ['default.jpg', ...Object.values(OG_CITIES)]) {
      expect(existsSync(`public/og/${file}`), file).toBe(true);
      expect(statSync(`public/og/${file}`).size, file).toBeLessThan(300_000);
    }
  });

  it('기본 미리보기 그림은 배포 주소로 적어요', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('content="%SITE_ORIGIN%/og/default.jpg"');
    expect(siteOrigin({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'trip.example', VERCEL_BRANCH_URL: 'branch.example' })).toBe('https://trip.example');
    expect(siteOrigin({ VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'trip.example', VERCEL_BRANCH_URL: 'branch.example' })).toBe('https://branch.example');
    expect(siteOrigin({})).toBe('https://tripdiary-ashy.vercel.app');
  });
});

describe('메신저 봇만 미리보기 함수로 보내요 (vercel.json)', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string; has?: { type: string; key: string; value: string }[] }[] };
  const rule = config.rewrites[0];
  const re = new RegExp(`^${rule?.has?.[0]?.value ?? ''}$`);

  it('앱 화면으로 보내는 규칙보다 먼저 있어요', () => {
    expect(rule?.source).toBe('/shared/:token');
    expect(rule?.destination).toBe('/api/shared-preview?token=:token');
    expect(rule?.has).toHaveLength(1);
    expect(rule?.has?.[0]?.key).toBe('user-agent');
  });

  it('봇은 맞고, 메신저 안의 브라우저와 보통 브라우저는 안 맞아요', () => {
    for (const bot of [
      'facebookexternalhit/1.1; kakaotalk-scrap/1.0; +https://devtalk.kakao.com/t/scrap/33984',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'facebookexternalhit/1.1;line-poker/1.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'TelegramBot (like TwitterBot)',
      'WhatsApp/2.23.20.0',
    ])
      expect(re.test(bot), bot).toBe(true);
    for (const person of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 11.0.0',
      'Mozilla/5.0 (Linux; Android 15; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36;KAKAOTALK 2511000',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ])
      expect(re.test(person), person).toBe(false);
  });
});
