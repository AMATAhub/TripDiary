/** 같이 편집 화면 문구 (docs/design/collab.md 2-1, 3-2 ④) */
import { describe, expect, it } from 'vitest';
import { areaOf, collabButtonLabel, collabButtonText, dotsOf, initialOf, presenceText, presenceTitle } from '@/features/collab/model';

describe('함께 편집 버튼', () => {
  it('글자와 화면 낭독기 이름', () => {
    expect(collabButtonText(false, 1)).toBe('함께 편집');
    expect(collabButtonText(true, 3)).toBe('함께 편집 · 3명');
    expect(collabButtonLabel(true, 3, 2)).toBe('함께 편집, 멤버 3명, 지금 2명이 보는 중');
    expect(collabButtonLabel(true, 3, 0)).toBe('함께 편집, 멤버 3명');
    expect(collabButtonLabel(false, 0, 0)).toBe('함께 편집');
  });

  it('사람 점: 최대 수를 넘으면 마지막 원이 +k', () => {
    expect(dotsOf(['a', 'b'], 3)).toEqual({ shown: ['a', 'b'], extra: 0 });
    expect(dotsOf(['a', 'b', 'c', 'd'], 3)).toEqual({ shown: ['a', 'b', 'c'], extra: 2 });
    expect(dotsOf(['a', 'b', 'c'], 2)).toEqual({ shown: ['a', 'b'], extra: 2 });
    expect(initialOf(' 민지 ')).toBe('민');
    expect(initialOf('')).toBe('?');
  });

  it('편집 중 영역 이름', () => {
    expect(areaOf('schedule.s1.time')).toBe('일정');
    expect(areaOf('notes.2026-11-21.text')).toBe('감상');
    expect(areaOf('unknown.x')).toBeNull();
    expect(presenceText('expenses.e1')).toBe('지금 편집 중 · 경비');
    expect(presenceText(null)).toBe('지금 보는 중');
    expect(presenceTitle([{ nickname: '민지', field: 'schedule.s1' }, { nickname: '준호', field: null }])).toBe('민지 · 일정 편집 중 / 준호 · 보는 중');
  });
});
