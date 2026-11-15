import { describe, expect, it } from 'vitest';
import { collapseKey, daySummary, parseCollapsed } from '@/features/plan/dayCollapse';

describe('daySummary: 접은 날 한 줄 요약', () => {
  it('일정이 없으면 "일정 없음"', () => expect(daySummary([])).toBe('일정 없음'));
  it('곳 수와 가장 이른 시작·가장 늦은 끝 시각', () => {
    expect(daySummary([{ start: '12:00', end: '13:00' }, { start: '09:30', end: '10:30' }, { start: '15:00', end: '15:45' }])).toBe('3곳 · 09:30–15:45');
  });
  it('한 곳이면 그 곳의 시간', () => expect(daySummary([{ start: '10:00', end: '11:00' }])).toBe('1곳 · 10:00–11:00'));
});

describe('parseCollapsed: 저장된 접힘 값', () => {
  it('날짜 배열만 받아요', () => expect([...parseCollapsed('["2026-11-28","2026-11-29"]')]).toEqual(['2026-11-28', '2026-11-29']));
  it('깨진 값·다른 모양은 빈 집합', () => {
    expect(parseCollapsed(null).size).toBe(0);
    expect(parseCollapsed('{').size).toBe(0);
    expect(parseCollapsed('{"a":1}').size).toBe(0);
    expect([...parseCollapsed('["x",3,"2026-11-28"]')]).toEqual(['2026-11-28']);
  });
  it('키는 여행마다', () => expect(collapseKey('t1')).toBe('ttotteona:plan-collapsed:t1'));
});
