/**
 * 날짜별 일정 접기: 접은 날짜 목록을 여행마다 이 기기에만 기억해요 (localStorage `ttotteona:plan-collapsed:<tripId>`).
 * 읽기·쓰기는 모두 try/catch — 저장소를 못 쓰는 환경(사생활 보호 창 등)에서는 기억 없이 그대로 동작해요.
 */
import { useCallback, useMemo, useState } from 'react';
import type { LocalDate } from '@/domain/date';
import type { ScheduleItem } from '@/domain/types';

export const collapseKey = (tripId: string) => `ttotteona:plan-collapsed:${tripId}`;

/** 저장된 문자열 → 접은 날짜 집합 (깨진 값은 빈 집합) */
export function parseCollapsed(raw: string | null): Set<LocalDate> {
  if (!raw) return new Set();
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return new Set();
    return new Set(value.filter((entry): entry is LocalDate => typeof entry === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry)));
  } catch {
    return new Set();
  }
}

/** 접은 날 한 줄 요약: "3곳 · 09:30–15:45" / "일정 없음" */
export function daySummary(items: readonly Pick<ScheduleItem, 'start' | 'end'>[]): string {
  if (items.length === 0) return '일정 없음';
  const start = items.reduce((min, item) => (item.start < min ? item.start : min), items[0]?.start ?? '');
  const end = items.reduce((max, item) => (item.end > max ? item.end : max), items[0]?.end ?? '');
  return `${items.length}곳 · ${start}–${end}`;
}

export interface DayCollapse {
  isCollapsed: (date: LocalDate) => boolean;
  toggle: (date: LocalDate) => void;
  expand: (date: LocalDate) => void;
  setAll: (dates: readonly LocalDate[], collapsed: boolean) => void;
}

export function useDayCollapse(tripId: string): DayCollapse {
  const [collapsed, setCollapsed] = useState<Set<LocalDate>>(() => {
    try {
      return parseCollapsed(window.localStorage.getItem(collapseKey(tripId)));
    } catch {
      return new Set();
    }
  });

  const commit = useCallback(
    (update: (current: Set<LocalDate>) => Set<LocalDate>) => {
      setCollapsed((current) => {
        const next = update(new Set(current));
        if (next.size === current.size && [...next].every((date) => current.has(date))) return current;
        try {
          if (next.size === 0) window.localStorage.removeItem(collapseKey(tripId));
          else window.localStorage.setItem(collapseKey(tripId), JSON.stringify([...next].sort()));
        } catch {
          /* 저장하지 못해도 이번 화면에서는 그대로 접혀 있어요 */
        }
        return next;
      });
    },
    [tripId],
  );

  // 바꾸는 함수들은 값이 달라져도 그대로라서, 효과(useEffect)의 의존성에 넣어도 다시 돌지 않아요
  const changers = useMemo(
    () => ({
      toggle: (date: LocalDate) =>
        commit((set) => {
          if (!set.delete(date)) set.add(date);
          return set;
        }),
      expand: (date: LocalDate) =>
        commit((set) => {
          set.delete(date);
          return set;
        }),
      setAll: (dates: readonly LocalDate[], value: boolean) =>
        commit((set) => {
          for (const date of dates) {
            if (value) set.add(date);
            else set.delete(date);
          }
          return set;
        }),
    }),
    [commit],
  );
  return useMemo(() => ({ ...changers, isCollapsed: (date: LocalDate) => collapsed.has(date) }), [changers, collapsed]);
}
