import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { addMonths, formatDate, formatRangeShort, parseDate, startOfMonth, type LocalDate } from '@/domain/date';
import { estimateTextWidth, layoutTimeline, timelineWindow, tripCoverRef, tripStatus, visibleMonthCount, type TimelineWindow } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Cover, IconButton, SelectField, cx } from '@/ui';
import styles from './home.module.css';

const LANE_HEIGHT = 40;
/** 칩 높이(home.module.css .tripChip)와 줄 시작 위치(.lanes의 top) */
const CHIP_HEIGHT = 36;
const LANES_TOP = 22;
/** 타임라인 아래 줄("+n 더 보기"·"크게 보기")이 차지하는 높이 */
const FOOT_HEIGHT = 24;

/** 'six'는 예전 "6개월 보기"의 저장값이에요 — 지금은 "기간 보기"(폭에 맞춰 2~6개월)지만 값은 그대로 둬서 기기에 저장된 선택이 유지돼요 */
export type CalendarView = 'six' | 'month';

/** 옛 디자인 홈 달력의 보기 저장 키(기본 "기간 보기") */
export const VIEW_KEY = 'ttotteona:home-calendar-view';
export function readView(key = VIEW_KEY, fallback: CalendarView = 'six'): CalendarView {
  try {
    const saved = globalThis.localStorage?.getItem(key);
    return saved === 'month' || saved === 'six' ? saved : fallback;
  } catch {
    return fallback;
  }
}
export function saveView(view: CalendarView, key = VIEW_KEY) {
  try {
    globalThis.localStorage?.setItem(key, view);
  } catch {
    /* 저장할 수 없어도 보기는 그대로 동작해요 */
  }
}

/** 타임라인 높이에 들어가는 줄 수(1~3). 넘치는 여행은 "+n 더 보기"에 모아요(칸 밖으로 잘리거나 겹치지 않게). */
function useLaneCapacity() {
  const ref = useRef<HTMLDivElement>(null);
  const [lanes, setLanes] = useState(3);
  const [width, setWidth] = useState(340);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
      const height = element.clientHeight;
      if (height > 0) setLanes(Math.min(3, Math.max(1, Math.floor((height - LANES_TOP - CHIP_HEIGHT - FOOT_HEIGHT) / LANE_HEIGHT) + 1)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, lanes, width };
}

/**
 * 보기를 바꿀 때 맞출 값: 날짜별 보기로 가면 보던 기간 안의 달에서, 기간 보기로 가면 보던 달이 창 안에 들게 해요.
 * window를 모르면(기간 보기를 아직 안 그렸으면) 기본 폭으로 계산해요.
 */
export function switchPeriodView(next: CalendarView, current: { cursor: LocalDate; start: LocalDate; window: TimelineWindow | null }): { cursor?: LocalDate; start?: LocalDate } {
  const window = current.window ?? timelineWindow(current.start, visibleMonthCount(340));
  const ym = parseDate(current.cursor);
  const inWindow = window.months.some((month) => month.year === ym.y && month.month === ym.m);
  if (inWindow) return {};
  return next === 'month' ? { cursor: window.start } : { start: startOfMonth(current.cursor) };
}

interface PeriodTimelineProps {
  trips: readonly Trip[];
  photos: readonly PhotoMeta[];
  now: Date;
  today: LocalDate;
  /** 창의 첫 달(1일) */
  start: LocalDate;
  direction: 'next' | 'prev';
  onStart: (start: LocalDate, direction: 'next' | 'prev') => void;
  /** 창이 바뀔 때마다 알려 줘요(보기 전환에 써요) */
  onWindow?: (window: TimelineWindow) => void;
}

/** 기간 보기: 폭에 맞춰 2~6개월 가로 타임라인. 여행 칩은 실제 시작일 위치에, 겹치면 계단식으로, 오른쪽에 여행 사진. 옛·새 디자인 홈 달력이 같이 써요 */
export function PeriodTimeline({ trips, photos, now, today, start, direction, onStart, onWindow }: PeriodTimelineProps) {
  const capacity = useLaneCapacity();
  const window = useMemo(() => timelineWindow(start, visibleMonthCount(capacity.width)), [start, capacity.width]);
  useEffect(() => {
    onWindow?.(window);
  }, [window, onWindow]);
  // 칩은 실제 시작일 위치에 놓고, 가로 길이만 남는 공간(다음 칩·오른쪽 끝까지)에 맞춰요 — 카드 폭이 바뀌면 다시 계산
  const stacked = useMemo(
    () => layoutTimeline(trips, window, { width: capacity.width, measure: (trip) => ({ name: estimateTextWidth(trip.name, 12, true), date: estimateTextWidth(formatRangeShort(trip.startDate, trip.endDate), 11) }) }),
    [trips, window, capacity.width],
  );
  const chips = stacked.filter((chip) => chip.lane < capacity.lanes);
  const hiddenTrips = stacked.filter((chip) => chip.lane >= capacity.lanes);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const first = window.months[0];
  const last = window.months[window.months.length - 1];
  const todayYm = parseDate(today);
  const year = first?.year ?? todayYm.y;
  const years = useMemo(() => {
    const set = new Set<number>([todayYm.y - 1, todayYm.y, todayYm.y + 1, year]);
    for (const trip of trips) {
      set.add(parseDate(trip.startDate).y);
      set.add(parseDate(trip.endDate).y);
    }
    return [...set].sort((a, b) => a - b);
  }, [trips, todayYm.y, year]);
  const yearOptions = useMemo(() => years.map((value) => ({ value: String(value), label: `${value}년` })), [years]);
  const move = (months: number) => {
    setMoreOpen(false);
    onStart(addMonths(start, months), months > 0 ? 'next' : 'prev');
  };
  const todayIndex = window.months.findIndex((month) => month.year === todayYm.y && month.month === todayYm.m);
  const emptyOffset = todayIndex >= 0 ? (todayIndex + 0.1) / window.months.length : 0.38;

  return (
    <>
      <div className={styles.period}>
        <IconButton icon={ChevronLeft} label="이전 기간" variant="bare" size="sm" onClick={() => move(-window.months.length)} />
        <p className={styles.periodLabel} aria-live="polite">
          {first && last ? `${first.year !== last.year ? `${first.year}년 ` : ''}${first.month}월 – ${last.year !== first.year ? `${last.year}년 ` : ''}${last.month}월` : ''}
        </p>
        <IconButton icon={ChevronRight} label="다음 기간" variant="bare" size="sm" onClick={() => move(window.months.length)} />
        <SelectField
          label="연도 선택"
          hideLabel
          className={styles.headSelect}
          value={String(year)}
          onChange={(value) => {
            const next = Number(value);
            setMoreOpen(false);
            onStart(formatDate({ y: next, m: first?.month ?? 1, d: 1 }), next >= year ? 'next' : 'prev');
          }}
          options={yearOptions}
        />
      </div>
      <div className={styles.timeline} ref={capacity.ref}>
        <div className={styles.months} style={{ '--months': window.months.length } as CSSProperties} aria-hidden="true">
          {window.months.map((month) => (
            <span key={`${month.year}-${month.month}`} className={cx(styles.month, month.year === todayYm.y && month.month === todayYm.m && styles.monthNow)}>
              {month.label}
            </span>
          ))}
        </div>
        <ul className={cx(styles.lanes, direction === 'prev' && styles.lanesBack)} key={start} aria-label="이 기간의 여행">
          {chips.map(({ trip, lane, left, maxWidth, showThumb }) => {
            const status = tripStatus(trip, now);
            const range = formatRangeShort(trip.startDate, trip.endDate);
            return (
              <li key={trip.id}>
                <Link
                  to={status === 'past' ? `/diary?trip=${trip.id}` : `/plan?trip=${trip.id}`}
                  className={cx(styles.tripChip, status === 'past' && styles.tripChipPast)}
                  style={{ left, top: lane * LANE_HEIGHT, maxWidth }}
                  data-thumb={showThumb}
                  title={`${trip.name} · ${range}`}
                >
                  <span className={styles.tripChipText}>
                    <span className={styles.tripChipName}>{trip.name}</span>{' '}
                    <span className={styles.tripChipDate}>{range}</span>
                    {trip.isSample ? <span className="sr-only"> 샘플 여행</span> : null}
                  </span>
                  <Cover src={tripCoverRef(trip, photos)} seed={trip.name} variant="thumb" className={styles.tripChipThumb} />
                </Link>
              </li>
            );
          })}
          {trips.length === 0 ? (
            <li>
              <Link to="/trips/new" className={cx(styles.tripChip, styles.tripChipDashed)} style={{ left: `${emptyOffset * 100}%`, top: 0 }}>
                첫 여행 놓기
              </Link>
            </li>
          ) : null}
        </ul>
        {moreOpen && hiddenTrips.length > 0 ? (
          <div className={styles.morePanel} id={moreId} role="region" aria-label="더 있는 여행">
            <ul className={styles.moreList}>
              {hiddenTrips.map(({ trip }) => {
                const past = tripStatus(trip, now) === 'past';
                return (
                  <li key={trip.id}>
                    <Link to={past ? `/diary?trip=${trip.id}` : `/plan?trip=${trip.id}`} className={styles.moreItem} title={trip.name}>
                      <span className={styles.moreName}>{trip.name}</span>
                      <span className={styles.tripChipDate}>{formatRangeShort(trip.startDate, trip.endDate)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        <div className={styles.calendarFoot}>
          {hiddenTrips.length > 0 ? (
            <button type="button" className={styles.moreButton} aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined} onClick={() => setMoreOpen((value) => !value)}>
              {moreOpen ? <X size={13} aria-hidden="true" /> : null}
              {moreOpen ? '닫기' : `+${hiddenTrips.length} 더 보기`}
            </button>
          ) : (
            <span />
          )}
          <Link to="/calendar" className={styles.textLink}>
            크게 보기
          </Link>
        </div>
      </div>
    </>
  );
}
