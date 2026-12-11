/**
 * 웹이 만든 위젯 시간표(src/domain/widget.ts)를 앱 쪽 확인 규칙(mobile/src/widgetBridge.ts)이 그대로 받는지 맞춰 보는 계약 테스트.
 * 앱 파일은 Expo 설정(mobile/node_modules)이 있어야 변환돼서 여기서 직접 불러오지 않아요. 대신:
 * - 웹이 만드는 대표 시간표를 mobile/tests/fixtures/widget-snapshots.json에 고정해 두고(여기서 같은지 확인),
 *   앱 테스트(mobile/tests/widgetContract.test.ts)가 그 파일을 확인 규칙에 넣어 봐요.
 * - 두 쪽 한도(항목 수·사진 크기·사진 id 모양)는 앱 파일의 글자를 읽어 같은지 봐요.
 * 웹 시간표 모양을 일부러 바꿨으면 `UPDATE_WIDGET_FIXTURE=1`로 이 테스트를 돌려 파일을 다시 만들고, 앱 테스트도 돌려요.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WIDGET_CONTROL_CHARS,
  WIDGET_INVISIBLE_CHARS,
  WIDGET_LIMITS,
  WIDGET_PHOTO_ID,
  buildWidgetSnapshot,
  type WidgetSnapshot,
} from '@/domain/widget';
import { WIDGET_PHOTO_MAX_BYTES } from '@/platform/native/widget';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const ROOT = resolve(__dirname, '../../..');
const FIXTURE = resolve(ROOT, 'mobile/tests/fixtures/widget-snapshots.json');
const APP_RULES = readFileSync(resolve(ROOT, 'mobile/src/widgetBridge.ts'), 'utf8');
const WIDGET_VIEW = readFileSync(resolve(ROOT, 'mobile/src/widgets/TripWidget.tsx'), 'utf8');
const TOKENS = readFileSync(resolve(ROOT, 'src/ui/tokens.css'), 'utf8');

function appConstant(name: string): string {
  const match = new RegExp(`export const ${name} = (.+);`).exec(APP_RULES);
  if (!match?.[1]) throw new Error(`${name} not found in mobile/src/widgetBridge.ts`);
  return match[1].trim();
}

/** '512 * 1024' 같은 곱셈 상수만 읽어요 */
function product(text: string): number {
  return text.split('*').reduce((total, part) => total * Number(part.trim()), 1);
}

function representativeSnapshots(): Record<string, WidgetSnapshot> {
  const long = '긴이름'.repeat(20);
  const places = [makePlace('p1', { name: long }), makePlace('p2', { name: '시부야' })];
  const trips = [
    makeTrip({ id: 'now', name: long.slice(0, 60), startDate: '2026-11-20', endDate: '2026-11-25', places, schedule: [makeItem('s1', 'p1', '2026-11-20', '09:00', '11:00'), makeItem('s2', 'p2', '2026-11-21', '10:00', '12:00')] }),
    makeTrip({ id: 'next', startDate: '2027-01-10', endDate: '2027-01-12' }),
    makeTrip({ id: 'past', startDate: '2026-10-01', endDate: '2026-10-03' }),
  ];
  const photos = Array.from({ length: 10 }, (_, i) => makePhoto(`ph_${i}`, 'past', { lat: 1, lng: 1, date: '2026-10-02', note: '메모'.repeat(100) }));
  const out: Record<string, WidgetSnapshot> = {};
  const cases: [string, string, typeof trips, boolean][] = [
    ['countdown', '2026-11-01T00:00:00Z', trips, true],
    ['trip', '2026-11-20T01:00:00Z', trips, true],
    ['trip-before-midnight', '2026-11-19T14:59:00Z', trips, true],
    ['memory', '2027-02-01T00:00:00Z', trips, true],
    ['memory-hidden', '2027-02-01T00:00:00Z', trips, false],
    ['memory-only', '2026-11-01T00:00:00Z', trips.slice(2), true],
    ['empty', '2026-11-01T00:00:00Z', [], true],
  ];
  for (const [name, now, subset, showPrivate] of cases) {
    // 3일치면 모든 상태와 시간표 끝 항목이 나와요 (고정 파일을 작게)
    out[name] = buildWidgetSnapshot({ trips: subset, photos, now: new Date(now), showPrivate, random: () => 0.3, horizonMs: 3 * 24 * 3600_000 });
  }
  return out;
}

describe('웹 시간표 ↔ 앱 확인 규칙', () => {
  it('shares the same limits', () => {
    expect(product(appConstant('MAX_ENTRIES'))).toBe(WIDGET_LIMITS.maxEntries);
    expect(product(appConstant('MAX_PHOTOS'))).toBeGreaterThanOrEqual(WIDGET_LIMITS.maxPhotos);
    expect(product(appConstant('PHOTO_MAX_BYTES'))).toBe(WIDGET_PHOTO_MAX_BYTES);
    expect(appConstant('PHOTO_ID_RE')).toBe(String(WIDGET_PHOTO_ID));
  });

  it('pins the representative snapshots the app test checks', () => {
    const built = `{\n${Object.entries(representativeSnapshots()).map(([name, snap]) => ` ${JSON.stringify(name)}: ${JSON.stringify(snap)}`).join(',\n')}\n}\n`;
    if (process.env.UPDATE_WIDGET_FIXTURE === '1') writeFileSync(FIXTURE, built);
    expect(readFileSync(FIXTURE, 'utf8').replace(/\r\n/g, '\n')).toBe(built);
  });
});

describe('웹과 앱이 같은 글자 정리 규칙을 써요', () => {
  it('removes the same characters on both sides', () => {
    const app = (name: string) => {
      const match = new RegExp(`const ${name} = /(.+)/g;`).exec(APP_RULES);
      if (!match?.[1]) throw new Error(`${name} not found in mobile/src/widgetBridge.ts`);
      return match[1];
    };
    expect(app('CONTROL_CHARS')).toBe(WIDGET_CONTROL_CHARS.source);
    expect(app('INVISIBLE_CHARS')).toBe(WIDGET_INVISIBLE_CHARS.source);
  });
});

describe('위젯 색은 웹 토큰과 같아요', () => {
  /** 위젯 함수는 바깥 값을 못 읽어서 색을 직접 적어요. 토큰을 바꾸면 이 테스트가 알려 줘요. */
  const token = (block: 'light' | 'dark', name: string) => {
    const start = block === 'light' ? TOKENS.indexOf(':root {') : TOKENS.indexOf(":root[data-theme='dark'] {");
    const body = TOKENS.slice(start, TOKENS.indexOf('}', start));
    const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(body);
    if (!match?.[1]) throw new Error(`--${name} not found`);
    return match[1].toLowerCase();
  };
  const widget = (name: string) => {
    const match = new RegExp(`const ${name} = dark \\? '(#[0-9a-f]{6})' : '(#[0-9a-f]{6})';`).exec(WIDGET_VIEW);
    if (!match) throw new Error(`${name} not found in TripWidget.tsx`);
    return { dark: match[1], light: match[2] };
  };

  it.each([
    ['surface', 'solid-card'],
    ['ink', 'ink'],
    ['muted', 'muted'],
    ['accent', 'pink-ink'],
  ])('%s = --%s', (name, tokenName) => {
    expect(widget(name)).toEqual({ light: token('light', tokenName), dark: token('dark', tokenName) });
  });
});
