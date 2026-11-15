/**
 * 사용자가 넣을 수 있는 주소(장소 웹사이트, 가져온 파일, 공유 일정, 타일 설정)가 http(s)만 통과하는지.
 *
 * 주소를 걸러 주는 곳이 네 군데 있어요:
 *  1) features/backup/sanitize.ts `sanitizeUrl`     — 백업 JSON·ZIP으로 들어오는 장소 url
 *  2) domain/share.ts `safeHttpUrl`                 — 공유 일정 화면에서 링크로 쓸 때
 *  3) domain/legacy.ts `safeUrl` (비공개)            — 원본 기록의 website/sourceUrl (convertLegacyState로 확인)
 *  4) platform/places.ts `candidateToPlace`          — 장소 후보를 담을 때 (정규식 ^https?://)
 * 백업·ZIP·공유 payload 전체의 거르기는 tests/unit/data/backup*.test.ts, tests/unit/domain/share.test.ts, tests/unit/data/zip.test.ts가 이미 다뤄서
 * 여기서는 주소 걸러 주는 함수만 속임수 입력으로 다시 확인해요.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sanitizeImageRef, sanitizeUrl } from '@/features/backup/sanitize';
import { convertLegacyState } from '@/domain/legacy';
import { safeHttpUrl } from '@/domain/share';
import { candidateToPlace } from '@/platform/places';
import { getTileConfig } from '@/platform/mapTiles';

/** 위험한 주소 모음: 스킴 대소문자, 앞뒤 공백, 줄바꿈·탭 끼워 넣기, 제어 문자, 인코딩, 스킴 없는 주소 */
const DANGEROUS = [
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  'JAVASCRIPT:alert(1)',
  'jAvAsCrIpT:alert(1)',
  ' javascript:alert(1)',
  '   \tjavascript:alert(1)',
  '\njavascript:alert(1)',
  '\u0000javascript:alert(1)',
  '\u0001javascript:alert(1)',
  'java\nscript:alert(1)',
  'java\tscript:alert(1)',
  'java\r\nscript:alert(1)',
  '&#106;avascript:alert(1)',
  'javascript&colon;alert(1)',
  '%6Aavascript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'DATA:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  ' data:text/html,x',
  'vbscript:msgbox(1)',
  'file:///etc/passwd',
  'ftp://example.com/x',
  'blob:https://example.com/uuid',
  'about:blank',
  'chrome://settings',
  '//evil.example.com/x',
  '/relative/path',
  'example.com',
  'mailto:a@b.c',
  'tel:+82100000000',
  'ws://example.com',
  '',
  ' ',
  'https',
  'https:',
  'http:',
];

const SAFE = ['https://example.com', 'http://example.com/path?x=1#h', 'HTTPS://EXAMPLE.COM/A', 'https://www.kiyomizudera.or.jp/', 'https://한글.example/경로'];

describe('sanitizeUrl (백업 가져오기)', () => {
  it.each(DANGEROUS)('거절: %j', (value) => {
    expect(sanitizeUrl(value)).toBeUndefined();
  });

  it.each(SAFE)('통과: %s', (value) => {
    expect(sanitizeUrl(value)).toBe(value);
  });

  it('문자열이 아니거나 500자를 넘으면 거절', () => {
    for (const value of [undefined, null, 42, true, {}, [], ['https://a.b'], { toString: () => 'https://a.b' }]) expect(sanitizeUrl(value)).toBeUndefined();
    expect(sanitizeUrl(`https://example.com/${'a'.repeat(500)}`)).toBeUndefined();
    expect(sanitizeUrl(`https://example.com/${'a'.repeat(400)}`)).toBeDefined();
  });

  it('통과한 값은 항상 http(s)로 시작하고(앞 공백 포함 제외) 파서가 http(s)로 읽어요', () => {
    for (const value of [...SAFE, ...DANGEROUS]) {
      const out = sanitizeUrl(value);
      if (out === undefined) continue;
      expect(['http:', 'https:']).toContain(new URL(out).protocol);
    }
  });

  it('앞뒤 공백이 붙은 정상 주소를 통과시켜도 href에서는 http(s)로만 읽혀요', () => {
    // 브라우저는 href의 앞뒤 공백·탭·줄바꿈을 걷어 낸 뒤 스킴을 읽어요 → 위험한 스킴이 되살아나지 않는다는 뜻
    for (const value of [' https://example.com', 'https://example.com ', '\thttps://example.com\n']) {
      const out = sanitizeUrl(value);
      if (out !== undefined) expect(new URL(out.trim()).protocol).toBe('https:');
    }
  });
});

describe('safeHttpUrl (공유 일정)', () => {
  it.each(DANGEROUS)('거절: %j', (value) => {
    expect(safeHttpUrl(value)).toBeNull();
  });
  it.each(SAFE)('통과해서 정규화: %s', (value) => {
    expect(safeHttpUrl(value)).toBe(new URL(value).href);
  });
  it('null · undefined는 null', () => {
    expect(safeHttpUrl(null)).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});

describe('원본 기록의 website/sourceUrl (domain/legacy.ts safeUrl)', () => {
  const trip = (website: unknown, sourceUrl?: unknown) => ({
    version: 1,
    trips: [
      {
        id: 'trip-1',
        name: '주소 시험',
        cities: ['교토'],
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        timezone: 'Asia/Tokyo',
        status: 'completed',
        places: [{ id: 'p1', name: '장소', city: '교토', country: '일본', lat: 35, lng: 135, timezone: 'Asia/Tokyo', category: '문화', provider: 'manual', duration: 60, priority: 2, website, sourceUrl }],
        items: [],
        visits: [],
        routes: [],
        dayNotes: {},
      },
    ],
  });
  const urlOf = (website: unknown, sourceUrl?: unknown) => convertLegacyState(trip(website, sourceUrl), { now: '2026-11-15T00:00:00.000Z' }).trips[0]?.places[0]?.url;

  it.each(DANGEROUS.filter((value) => value.trim() !== value || !/^https?:/i.test(value)))('거절: %j', (value) => {
    expect(urlOf(value)).toBeUndefined();
  });
  it('통과: 평범한 http(s) 주소 · website가 나쁘면 sourceUrl을 봐요', () => {
    expect(urlOf('https://example.com/a')).toBe('https://example.com/a');
    expect(urlOf('javascript:alert(1)', 'http://example.com/b')).toBe('http://example.com/b');
    expect(urlOf('javascript:alert(1)', 'data:text/html,x')).toBeUndefined();
  });
  it('따옴표·꺾쇠·공백이 든 주소는 http(s)여도 거절 (속성 탈출 시도)', () => {
    for (const value of ['https://a.com/"onmouseover="alert(1)', "https://a.com/'><script>", 'https://a.com/<b>', 'https://a.com/ x']) expect(urlOf(value)).toBeUndefined();
  });
  it('이미지 값에 외부 주소·data:·javascript:가 와도 앱 안의 사진 참조만 남아요', () => {
    for (const bad of ['https://evil.example/x.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', '//evil.example/x.png']) {
      const state = trip('https://a.com');
      (state.trips[0]!.places[0] as Record<string, unknown>).image = bad;
      expect(convertLegacyState(state, { now: '2026-11-15T00:00:00.000Z' }).trips[0]?.places[0]?.image).toBeUndefined();
    }
  });
});

describe('sanitizeImageRef (이미지 참조)', () => {
  it.each(['https://evil.example/x.png', 'http://evil.example/x.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', '//evil.example/x', 'asset:/img/../../etc/passwd', 'asset:/img/a.webp/../../x', 'asset:/other/x.webp', 'photo:a b', 'photo:a/b', 'photo:'])('거절: %j', (value) => {
    expect(sanitizeImageRef(value)).toBeUndefined();
  });
  it.each(['asset:/img/kyoto-a.webp', 'asset:/bg/sea-768.webp', 'photo:ph_123', 'art:seed-1', 'art:'])('통과: %j', (value) => {
    expect(sanitizeImageRef(value)).toBe(value);
  });
});

describe('candidateToPlace (장소 후보 담기)', () => {
  const base = { providerId: 'p-1', name: '장소', city: '교토', lat: 35, lng: 135, category: '문화' as const, stayMinutes: 60, source: 'manual' as const };
  it.each(['javascript:alert(1)', 'data:text/html,x', ' https://a.com', 'ftp://a.com', 'HTTPS://a.com'])('거절: %j', (url) => {
    expect(candidateToPlace({ ...base, url }, '2026-11-15T00:00:00.000Z', 'pl_1').url).toBeUndefined();
  });
  it('통과: http(s)', () => {
    expect(candidateToPlace({ ...base, url: 'https://a.com/x' }, '2026-11-15T00:00:00.000Z', 'pl_1').url).toBe('https://a.com/x');
  });
});

describe('타일 설정 환경변수', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('https가 아니거나 {z}가 없는 타일 주소는 무시하고 기본(OpenStreetMap)을 써요', () => {
    for (const url of ['http://tiles.example.com/{z}/{x}/{y}.png', 'javascript:alert(1)//{z}', 'https://tiles.example.com/static.png', 'data:image/png;base64,AAAA{z}']) {
      vi.stubEnv('VITE_MAP_TILE_URL', url);
      expect(getTileConfig().url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    }
  });

  // 결함 D4(낮음): VITE_MAP_TILE_ATTRIBUTION_URL은 검사 없이 <a href>에 들어가요(src/ui/TileMap.tsx). 빌드 때 배포자가 넣는 값이라
  // 위험은 작지만, `javascript:`가 들어가면 그대로 링크가 돼요. 고칠 곳: src/platform/mapTiles.ts getTileConfig — attributionUrl도 https만 통과시켜요.
  it.fails('결함 D4: 출처 링크 환경변수는 https만 통과해요', () => {
    vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.example.com/{z}/{x}/{y}.png');
    vi.stubEnv('VITE_MAP_TILE_ATTRIBUTION_URL', 'javascript:alert(1)');
    expect(getTileConfig().attributionUrl).not.toMatch(/^javascript:/i);
  });
});
