/**
 * 사진 위치 기록 확인 — 분류·요약·안내 기준(AC-PL-1·2·3·7)과 방법 안내 부품(AC-PL-8).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PhotoFacts } from '@/domain/photoMatch';
import {
  LOCATION_NOTICE_THRESHOLD,
  type LocationSummaryItem,
  classifyLocation,
  isAppleDevice,
  shouldShowLocationNotice,
  summarizeLocations,
} from '@/features/photocheck/locationSummary';
import { HOW_TO_STEPS, HOW_TO_SUMMARY, HowToLocation, LOCATION_TIPS, PICKER_TIPS, TIPS_SUMMARY } from '@/features/photocheck/HowToLocation';
import type { FlowItem } from '@/features/photoflow/useFlowSession';
import type { ImportItem } from '@/features/diary/import/importModel';

afterEach(cleanup);

const TIME = '2026-11-20T10:15:00';
const NONE: PhotoFacts = {};
const DEVICE_ONLY: PhotoFacts = { device: 'Apple iPhone 15' };
const TIME_ONLY: PhotoFacts = { takenAt: TIME, offset: '+09:00' };
const LOCATED: PhotoFacts = { takenAt: TIME, lat: 35.7148, lng: 139.7967 };
const LOCATED_NO_TIME: PhotoFacts = { lat: 35.7148, lng: 139.7967 };

const done = (facts: PhotoFacts, extra: Partial<LocationSummaryItem> = {}): LocationSummaryItem => ({ state: 'done', photo: { facts }, ...extra });
const failed = (): LocationSummaryItem => ({ state: 'failed' });

function many(count: number, facts: PhotoFacts): LocationSummaryItem[] {
  return Array.from({ length: count }, () => done(facts));
}

describe('classifyLocation (AC-PL-1)', () => {
  it('시각·GPS가 없으면 none — 기기 이름만 있어도 none', () => {
    expect(classifyLocation(NONE)).toBe('none');
    expect(classifyLocation(DEVICE_ONLY)).toBe('none');
  });
  it('시각만 있으면 time-only', () => {
    expect(classifyLocation({ takenAt: TIME })).toBe('time-only');
    expect(classifyLocation(TIME_ONLY)).toBe('time-only');
  });
  it('GPS가 있으면 시각이 없어도 located', () => {
    expect(classifyLocation(LOCATED)).toBe('located');
    expect(classifyLocation(LOCATED_NO_TIME)).toBe('located');
  });
  it('위도·경도 중 하나만 있거나 숫자가 아니면 위치로 보지 않아요', () => {
    expect(classifyLocation({ lat: 35.7 })).toBe('none');
    expect(classifyLocation({ takenAt: TIME, lng: 139.7 })).toBe('time-only');
    expect(classifyLocation({ lat: Number.NaN, lng: 139.7 })).toBe('none');
  });
  it('GPS 위성 시각(gpsUtc)만 있는 것은 촬영 시각으로 보지 않아요', () => {
    expect(classifyLocation({ gpsUtc: '2026-11-20T01:15:00Z' })).toBe('none');
    expect(classifyLocation({ takenAt: '' })).toBe('none');
  });
});

describe('summarizeLocations (AC-PL-2)', () => {
  it('성공·비중복 사진만 세고 세 갈래 합이 모수예요', () => {
    const summary = summarizeLocations([
      done(NONE),
      done(DEVICE_ONLY),
      done(TIME_ONLY),
      done(LOCATED),
      done(LOCATED_NO_TIME),
      failed(),
      { state: 'failed', failure: { fileName: 'a.heic', problem: 'heic', message: 'HEIC' } } as LocationSummaryItem,
      done(NONE, { duplicateOf: '도쿄 여행' }),
      done(LOCATED, { duplicateOf: '이번에 고른 사진' }),
    ]);
    expect(summary).toEqual({ total: 5, none: 2, timeOnly: 1, located: 2, missing: 3, device: 'Apple iPhone 15' });
    expect(summary.none + summary.timeOnly + summary.located).toBe(summary.total);
  });

  it('빈 목록·모두 실패면 모수 0', () => {
    expect(summarizeLocations([])).toEqual({ total: 0, none: 0, timeOnly: 0, located: 0, missing: 0 });
    expect(summarizeLocations([failed(), failed()]).total).toBe(0);
  });

  it('사진(photo)이 없는 done 항목은 세지 않아요', () => {
    expect(summarizeLocations([{ state: 'done' }]).total).toBe(0);
  });

  it('기기 이름은 가장 많이 나온 것, 같으면 먼저 나온 것', () => {
    const samsung: PhotoFacts = { takenAt: TIME, device: 'samsung SM-S921N' };
    const apple: PhotoFacts = { takenAt: TIME, device: 'Apple iPhone 15' };
    expect(summarizeLocations([done(samsung), done(apple), done(apple)]).device).toBe('Apple iPhone 15');
    expect(summarizeLocations([done(samsung), done(apple)]).device).toBe('samsung SM-S921N');
    // 중복 사진의 기기는 세지 않아요
    expect(summarizeLocations([done(samsung), done(apple, { duplicateOf: 'x' }), done(apple, { duplicateOf: 'x' })]).device).toBe('samsung SM-S921N');
    expect(summarizeLocations([done(NONE)]).device).toBeUndefined();
  });

  it('여러 입력에서 늘 세 갈래 합 = 모수 = 성공·비중복 수, missing = none + timeOnly (속성)', () => {
    // 씨앗 고정 의사난수 (테스트가 매번 같게)
    let seed = 20261128;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const factsPool: PhotoFacts[] = [NONE, DEVICE_ONLY, TIME_ONLY, LOCATED, LOCATED_NO_TIME, { gpsUtc: '2026-11-20T01:15:00Z' }, { lat: 1 }];
    const states: LocationSummaryItem['state'][] = ['waiting', 'working', 'done', 'failed'];
    for (let run = 0; run < 200; run += 1) {
      const length = Math.floor(rand() * 40);
      const items: LocationSummaryItem[] = Array.from({ length }, () => {
        const state = states[Math.floor(rand() * states.length)] as LocationSummaryItem['state'];
        const facts = factsPool[Math.floor(rand() * factsPool.length)] as PhotoFacts;
        const withPhoto = state === 'done' || rand() < 0.2;
        return { state, ...(withPhoto ? { photo: { facts } } : {}), ...(rand() < 0.2 ? { duplicateOf: '다른 여행' } : {}) };
      });
      const counted = items.filter((item) => item.state === 'done' && item.photo && !item.duplicateOf);
      const summary = summarizeLocations(items);
      expect(summary.total).toBe(counted.length);
      expect(summary.none + summary.timeOnly + summary.located).toBe(summary.total);
      expect(summary.missing).toBe(summary.none + summary.timeOnly);
      expect(summary.located).toBe(counted.filter((item) => classifyLocation((item.photo as { facts: PhotoFacts }).facts) === 'located').length);
    }
  });

  it('사진 흐름 FlowItem과 가져오기 ImportItem을 그대로 받아요 (타입)', () => {
    const flowItems: FlowItem[] = [{ id: 'ph1', fileName: 'a.jpg', state: 'failed' }];
    const importItems: ImportItem[] = [{ id: 'ph2', fileName: 'b.jpg', state: 'failed', choice: { include: false, target: null, linkSource: 'none' } }];
    expect(summarizeLocations(flowItems).total).toBe(0);
    expect(summarizeLocations(importItems).total).toBe(0);
  });
});

describe('shouldShowLocationNotice (AC-PL-3)', () => {
  it('기준 비율은 50%', () => {
    expect(LOCATION_NOTICE_THRESHOLD).toBe(0.5);
  });
  it('GPS 0장이면 보여요 (모두 위치 없음)', () => {
    const summary = summarizeLocations([...many(3, TIME_ONLY), ...many(2, NONE)]);
    expect(summary.located).toBe(0);
    expect(summary.missing).toBe(summary.total);
    expect(shouldShowLocationNotice(summary)).toBe(true);
  });
  it('10장 중 6장 없음 → 보여요, 갈래별로 세요', () => {
    const summary = summarizeLocations([...many(4, LOCATED), ...many(4, TIME_ONLY), ...many(2, NONE)]);
    expect(summary).toMatchObject({ total: 10, missing: 6, timeOnly: 4, none: 2, located: 4 });
    expect(shouldShowLocationNotice(summary)).toBe(true);
  });
  it('정확히 절반이면 보여요, 절반보다 적으면 안 보여요', () => {
    expect(shouldShowLocationNotice(summarizeLocations([...many(5, LOCATED), ...many(5, TIME_ONLY)]))).toBe(true);
    expect(shouldShowLocationNotice(summarizeLocations([...many(6, LOCATED), ...many(4, TIME_ONLY)]))).toBe(false);
    expect(shouldShowLocationNotice({ total: 3, missing: 1 })).toBe(false);
    expect(shouldShowLocationNotice({ total: 3, missing: 2 })).toBe(true);
  });
  it('10장 중 1장 없음 → 안 보여요', () => {
    expect(shouldShowLocationNotice(summarizeLocations([...many(9, LOCATED), ...many(1, NONE)]))).toBe(false);
  });
  it('모두 HEIC(모수 0)면 안 보여요', () => {
    const summary = summarizeLocations([failed(), failed(), failed()]);
    expect(summary.total).toBe(0);
    expect(shouldShowLocationNotice(summary)).toBe(false);
  });
  it('실패·중복은 비율에 들어가지 않아요', () => {
    // 성공 2장 모두 위치 있음 + 실패 5장 + 위치 없는 중복 5장 → 안 보여요
    const items = [...many(2, LOCATED), ...Array.from({ length: 5 }, failed), ...Array.from({ length: 5 }, () => done(NONE, { duplicateOf: 'x' }))];
    expect(shouldShowLocationNotice(summarizeLocations(items))).toBe(false);
  });
});

describe('이미 읽은 facts로만 요약 (AC-PL-7)', () => {
  it('500장도 파일을 다시 열지 않고 facts만 읽어 한 번에 요약해요', () => {
    let factsReads = 0;
    const items: LocationSummaryItem[] = Array.from({ length: 500 }, (_, index) => {
      const facts = index % 5 === 0 ? LOCATED : index % 5 === 1 ? NONE : TIME_ONLY;
      const photo = {
        get facts() {
          factsReads += 1;
          return facts;
        },
        get file(): File {
          throw new Error('파일을 다시 열면 안 돼요');
        },
      };
      return { state: 'done', photo };
    });
    const summary = summarizeLocations(items);
    expect(summary).toMatchObject({ total: 500, located: 100, none: 100, timeOnly: 300, missing: 400 });
    expect(factsReads).toBe(500);
    expect(shouldShowLocationNotice(summary)).toBe(true);
  });

  it("'여기까지만 보기'로 멈추면 분석한 사진만 세요", () => {
    const items: LocationSummaryItem[] = [...many(3, LOCATED), { state: 'working' }, { state: 'waiting' }, { state: 'waiting' }];
    expect(summarizeLocations(items)).toMatchObject({ total: 3, located: 3, missing: 0 });
  });
});

describe('HowToLocation (AC-PL-8)', () => {
  function stepLabels(): string[] {
    return Array.from(document.querySelectorAll('dt'), (node) => node.textContent ?? '');
  }

  it('아이폰 경로, 제조사 차이를 말하는 안드로이드 문구, 고르는 창 팁(기기별 2개 + 공통 2개)을 접어서 보여요', () => {
    const { container } = render(createElement(HowToLocation));
    const folds = container.querySelectorAll('details');
    expect(folds).toHaveLength(2);
    expect(screen.getByText(HOW_TO_SUMMARY)).toBeTruthy();
    expect(screen.getByText(TIPS_SUMMARY)).toBeTruthy();
    expect(screen.getByText("설정 › 개인정보 보호 및 보안 › 위치 서비스 › 카메라에서 '앱을 사용하는 동안'을 골라 주세요.")).toBeTruthy();
    expect(screen.getByText(/제조사와 기종마다 이름과 자리가 조금 달라요\.$/)).toBeTruthy();
    expect(container.querySelectorAll('li')).toHaveLength(4);
    expect(LOCATION_TIPS).toHaveLength(2);
    for (const tip of [...LOCATION_TIPS, PICKER_TIPS.iphone, PICKER_TIPS.android]) expect(screen.getByText(tip)).toBeTruthy();
    // 안드로이드 웹은 위치가 빠질 수 있다고 사실대로 알리고 장소를 직접 고르게 해요, 아이폰은 고르는 창의 '옵션' › '위치'
    expect(PICKER_TIPS.android).toContain('웹 브라우저로 고른 사진은 위치가 빠질 수 있어요');
    expect(PICKER_TIPS.android).toContain('장소는 직접 골라 주세요');
    expect(PICKER_TIPS.android).not.toMatch(/DCIM|파일 앱/);
    expect(PICKER_TIPS.iphone).toContain("'옵션'에서 '위치'를 켜고");
  });

  it('고르는 창 팁도 기기 순서를 따라요 (Apple이면 아이폰 먼저, 아니면 안드로이드 먼저)', () => {
    const first = (device?: string) => {
      const { container, unmount } = render(createElement(HowToLocation, { device }));
      const text = container.querySelectorAll('details')[1]?.querySelector('li')?.textContent;
      unmount();
      return text;
    };
    expect(first('Apple iPhone 15')).toBe(PICKER_TIPS.iphone);
    expect(first('samsung SM-S921N')).toBe(PICKER_TIPS.android);
    expect(first(undefined)).toBe(PICKER_TIPS.android);
  });

  it('기기 이름이 Apple이면 아이폰 먼저, 아니거나 없으면 안드로이드 먼저', () => {
    render(createElement(HowToLocation, { device: 'Apple iPhone 15 Pro' }));
    expect(stepLabels()).toEqual([HOW_TO_STEPS.iphone.label, HOW_TO_STEPS.android.label]);
    cleanup();
    render(createElement(HowToLocation, { device: 'samsung SM-S921N' }));
    expect(stepLabels()).toEqual([HOW_TO_STEPS.android.label, HOW_TO_STEPS.iphone.label]);
    cleanup();
    render(createElement(HowToLocation));
    expect(stepLabels()).toEqual([HOW_TO_STEPS.android.label, HOW_TO_STEPS.iphone.label]);
  });

  it('isAppleDevice: Apple·iPhone으로 시작하는 이름만', () => {
    expect(isAppleDevice('Apple iPhone 15')).toBe(true);
    expect(isAppleDevice('  apple ')).toBe(true);
    expect(isAppleDevice('iPhone 12')).toBe(true);
    expect(isAppleDevice('Google Pixel 8')).toBe(false);
    expect(isAppleDevice('')).toBe(false);
    expect(isAppleDevice(undefined)).toBe(false);
  });

  it('링크가 없고, OS 설정 바로가기(app-settings:, intent:, prefs:)와 geolocation을 쓰지 않아요', () => {
    const { container } = render(createElement(HowToLocation, { device: 'Apple iPhone 15' }));
    expect(container.querySelectorAll('a, [href]')).toHaveLength(0);
    const dir = join(process.cwd(), 'src', 'features', 'photocheck');
    const sources = readdirSync(dir).map((name) => readFileSync(join(dir, name), 'utf8'));
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) expect(source).not.toMatch(/app-settings:|intent:|prefs:/i);
    // AC-PL-14: 이 폴더는 지금 위치를 묻지 않아요
    for (const source of sources) expect(source).not.toMatch(/geolocation/);
  });
});
