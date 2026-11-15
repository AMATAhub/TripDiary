/**
 * 회귀 테스트 P1~P13 중 순수 로직·정적 검사로 확인하는 부분 (브라우저 검사는 tests/e2e/regression-p01-p13.spec.ts).
 * 문제 번호는 AUDIT.md의 표를 따라요.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OSM_TILES, getTileConfig } from '@/platform/mapTiles';

const ROOT = join(__dirname, '..', '..', '..');

function walk(dir: string, accept: (file: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, accept, out);
    else if (accept(full)) out.push(full);
  }
  return out;
}

/** 주석을 지워서 설명 글이 검사에 걸리지 않게 해요. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('P2: 지도 타일 제공자는 설정으로 바꿀 수 있어요 (공개 OSM 타일에 묶이지 않아요)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('기본값은 OSM이고 출처 문구가 있어요', () => {
    expect(getTileConfig()).toEqual(OSM_TILES);
    expect(OSM_TILES.attribution).not.toBe('');
  });

  it('VITE_MAP_TILE_URL(https)로 제공자를 바꿀 수 있어요', () => {
    vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.example.com/{z}/{x}/{y}.png');
    vi.stubEnv('VITE_MAP_TILE_ATTRIBUTION', '예시 지도');
    const config = getTileConfig();
    expect(config.url).toBe('https://tiles.example.com/{z}/{x}/{y}.png');
    expect(config.attribution).toBe('예시 지도');
  });

  it('https가 아니거나 {z}가 없는 주소는 무시해요', () => {
    vi.stubEnv('VITE_MAP_TILE_URL', 'http://tiles.example.com/{z}/{x}/{y}.png');
    expect(getTileConfig()).toEqual(OSM_TILES);
    vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.example.com/static.png');
    expect(getTileConfig()).toEqual(OSM_TILES);
  });
});

describe('P4: 소스에 12px 미만 글자 크기가 없어요 (5회차: 11px → 12px)', () => {
  const cssFiles = walk(join(ROOT, 'src'), (file) => file.endsWith('.css'));

  it('CSS 파일을 찾았어요', () => {
    expect(cssFiles.length).toBeGreaterThan(5);
  });

  it('font-size가 12px 미만인 선언이 없어요', () => {
    const offenders: string[] = [];
    for (const file of cssFiles) {
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, index) => {
          for (const match of line.matchAll(/font-size\s*:\s*([\d.]+)px/g)) {
            if (Number(match[1]) < 12) offenders.push(`${relative(ROOT, file)}:${index + 1} ${match[0]}`);
          }
          // 인라인 스타일 객체/최소값이 12 미만인 clamp·max도 잡아요
          for (const match of line.matchAll(/font-size\s*:\s*(?:clamp|max|min)\(([\d.]+)px/g)) {
            if (Number(match[1]) < 12) offenders.push(`${relative(ROOT, file)}:${index + 1} ${match[0]}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });
});

/** WCAG 상대 휘도·대비 */
function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
function tokens(block: 'light' | 'dark'): Record<string, string> {
  const css = stripComments(readFileSync(join(ROOT, 'src/ui/tokens.css'), 'utf8'));
  const start = block === 'light' ? css.indexOf(':root {') : css.indexOf(":root[data-theme='dark'] {");
  const end = css.indexOf('}', start);
  const out: Record<string, string> = {};
  for (const match of css.slice(start, end).matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[match[1] as string] = match[2] as string;
  return out;
}

describe('P5: 글자 토큰의 대비가 4.5:1 이상이에요 (불투명한 대체 배경 기준)', () => {
  it('라이트: --ink·--ink-2는 셸·카드 위에서, --muted는 카드 위에서 4.5:1 이상이에요', () => {
    const t = tokens('light');
    for (const name of ['--ink', '--ink-2']) {
      for (const bg of ['--solid-shell', '--solid-card']) {
        expect(contrast(t[name] as string, t[bg] as string), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(t['--muted'] as string, t['--solid-card'] as string)).toBeGreaterThanOrEqual(4.5);
  });

  // 유리 효과를 못 쓰는 환경(투명도 줄이기·backdrop-filter 미지원)의 대체 셸 배경(--solid-shell) 위에서도 같아야 해요.
  it('P5: --muted는 대체 셸 배경(--solid-shell)과 카드 위에서도 4.5:1 이상이에요', () => {
    const t = tokens('light');
    expect(contrast(t['--muted'] as string, t['--solid-shell'] as string)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['--muted'] as string, '#e1eff8')).toBeGreaterThanOrEqual(4.5);
  });

  it('P5/P31: 연두·분홍 면 위의 글자 쌍이 라이트·다크 모두 4.5:1 이상이에요', () => {
    for (const mode of ['light', 'dark'] as const) {
      const t = tokens(mode);
      for (const name of ['--ink', '--ink-2', '--muted', '--lime-ink', '--on-lime']) {
        expect(contrast(t[name] as string, t['--lime-soft'] as string), `${mode} ${name} on --lime-soft`).toBeGreaterThanOrEqual(4.5);
      }
      // 반투명한 분홍 면은 카드(--solid-card) 위에 겹쳐 그려요 (알파는 tokens.css의 --pink-soft, 다크 블록이 라이트 값을 덮어써요)
      const css = readFileSync(join(ROOT, 'src/ui/tokens.css'), 'utf8');
      const block = mode === 'dark' ? css.slice(css.indexOf("data-theme='dark'")) : css;
      const alpha = Number(/--pink-soft:\s*rgb\([^)]*\/\s*([\d.]+)\)/.exec(block)?.[1] ?? Number.NaN);
      expect(alpha).toBeGreaterThan(0);
      const card = parseInt((t['--solid-card'] as string).slice(1), 16);
      const pink = [245, 188, 234];
      const mix = [(card >> 16) & 255, (card >> 8) & 255, card & 255].map((c, i) => Math.round(c * (1 - alpha) + (pink[i] as number) * alpha));
      const surface = `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      for (const name of ['--ink', '--muted', '--pink-ink']) {
        expect(contrast(t[name] as string, surface), `${mode} ${name} on --pink-soft`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('P33: 셸(반투명 유리) 위에 바로 놓는 글자 --on-shell이 라이트에서 사진 위 가장 밝은·어두운 셸 색 모두 4.5:1 이상이에요', () => {
    const t = tokens('light');
    // 셸 = rgb(222 236 248 / .55) 위에 사진. 사진이 흰색(255)이거나 꽤 어두운 숲·바다(40,70,60)일 때
    const shell = [222, 236, 248];
    for (const photo of [[255, 255, 255], [20, 50, 40], [120, 160, 150]]) {
      const mix = shell.map((c, i) => Math.round(c * 0.55 + (photo[i] as number) * 0.45));
      const hex = `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      expect(contrast(t['--on-shell'] as string, hex), `on-shell on ${hex}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('다크에서도 글자 토큰이 4.5:1 이상이에요', () => {
    const t = tokens('dark');
    for (const name of ['--ink', '--ink-2', '--muted', '--pink-ink', '--lime-ink', '--danger', '--warn-ink']) {
      for (const bg of ['--solid-shell', '--solid-card']) {
        expect(contrast(t[name] as string, t[bg] as string), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('분홍 배경 위 버튼 글자는 흰색이 아니라 어두운 색이고 4.5:1 이상이에요 (원본: 흰 글자 on 분홍 1.67:1)', () => {
    const t = tokens('light');
    expect(t['--pink-btn-text']).not.toBe('#ffffff');
    expect(contrast(t['--pink-btn-text'] as string, t['--pink'] as string)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('P6: 서체 파일은 앱에 포함돼 있어요 (외부 웹폰트 없음)', () => {
  it('pretendard.css·gamja-flower.css·jua.css에 @font-face가 있고 모두 같은 출처의 woff2예요', () => {
    for (const name of ['pretendard', 'gamja-flower', 'jua']) {
      const css = readFileSync(join(ROOT, 'public/fonts', `${name}.css`), 'utf8');
      expect((css.match(/@font-face/g) ?? []).length).toBeGreaterThan(0);
      for (const match of css.matchAll(/url\(([^)]+)\)/g)) {
        const url = (match[1] as string).replace(/['"]/g, '');
        expect(url.startsWith('/fonts/'), url).toBe(true);
        expect(url.endsWith('.woff2'), url).toBe(true);
      }
    }
  });
});

describe('P7: 다크 모드 토큰이 있어요', () => {
  it('data-theme=dark 블록이 글자·배경 토큰을 바꿔요', () => {
    const light = tokens('light');
    const dark = tokens('dark');
    for (const name of ['--ink', '--muted', '--solid-shell', '--solid-card']) expect(dark[name], name).toBeDefined();
    expect(dark['--solid-shell']).not.toBe(light['--solid-shell']);
    expect(luminance(dark['--ink'] as string)).toBeGreaterThan(luminance(light['--ink'] as string));
  });
});

describe('P12: 영문 eyebrow·로그인 카피가 소스에 남아 있지 않아요', () => {
  const sources = walk(join(ROOT, 'src'), (file) => /\.(tsx?|css)$/.test(file) && !file.includes('/debug/'));
  const joined = sources.map((file) => stripComments(readFileSync(file, 'utf8'))).join('\n');

  it.each(['MY LITTLE TRAVEL JOURNAL', 'MAKE YOUR OWN WAY', 'Collect moments, not things', 'Dear, my journey'])('"%s"가 없어요', (phrase) => {
    expect(joined.toLowerCase()).not.toContain(phrase.toLowerCase());
  });
});

describe('P1: 소스에 base64 이미지·외부 이미지가 없어요', () => {
  it('src와 public 텍스트 파일에 data:image;base64가 없어요', () => {
    const files = [...walk(join(ROOT, 'src'), (f) => /\.(tsx?|css|html)$/.test(f)), join(ROOT, 'index.html')];
    const offenders = files.filter((file) => /data:image\/[a-z+.-]+;base64,/i.test(readFileSync(file, 'utf8'))).map((file) => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});
