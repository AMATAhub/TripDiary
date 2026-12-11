import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { addMonths, dateInTimeZone, deviceTimeZone, formatDate, formatRangeShort, parseDate, startOfMonth } from '@/domain/date';
import { defaultTimelineStart, estimateTextWidth, layoutTimeline, timelineWindow, tripCoverRef, tripStatus, visibleMonthCount } from '@/domain/trip';
import { Button, Card, CardHead, Cover, IconButton, PillTabs, SelectField, cx } from '@/ui';
import { skinned } from '@/parts';
import { CalendarMonth } from './CalendarMonth';
import { CalendarCardTripi } from './CalendarTripi';
import styles from './home.module.css';

const LANE_HEIGHT = 40;
/** 칩 높이(home.module.css .tripChip)와 줄 시작 위치(.lanes의 top) */
const CHIP_HEIGHT = 36;
const LANES_TOP = 22;
/** 타임라인 아래 줄("+n 더 보기"·"크게 보기")이 차지하는 높이 */
const FOOT_HEIGHT = 24;

/** 'six'는 예전 "6개월 보기"의 저장값이에요 — 지금은 "기간 보기"(폭에 맞춰 2~6개월)지만 값은 그대로 둬서 기기에 저장된 선택이 유지돼요 */
type CalendarView = 'six' | 'month';

const VIEW_KEY = 'ttotteona:home-calendar-view';
function readView(): CalendarView {
  try {
    const saved = globalThis.localStorage?.getItem(VIEW_KEY);
    return saved === 'month' ? 'month' : 'six';
  } catch {
    return 'six';
  }
}
function saveView(view: CalendarView) {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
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
 * ② 캘린더: 기간 가로 타임라인(폭에 맞춰 2~6개월)과 날짜별 보기. 여행 칩은 실제 시작일 위치에, 겹치면 계단식으로.
 * 처음에는 예정된 여행의 시작일을 기준으로 보여 줘요(그 달·그 날을 골라 둠). 예정된 여행이 없으면 오늘 기준이에요.
 */
export function CalendarCardClassic() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const today = dateInTimeZone(now, deviceTimeZone());
  const upcoming = useMemo(
    () => trips.filter((trip) => { const status = tripStatus(trip, now); return status === 'upcoming' || status === 'ongoing'; }).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [trips, now],
  );
  const nextTrip = upcoming[0];
  // 처음 보여 줄 기준 날: 예정된 여행이 있으면 그 여행의 시작일(여행 중이면 오늘), 없으면 오늘
  const [anchor] = useState(() => (nextTrip && nextTrip.startDate > today ? nextTrip.startDate : today));
  const [start, setStart] = useState(() => defaultTimelineStart(anchor));
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.('(max-width: 767px)').matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  // 좁은 화면에서는 기본으로 접어 요약만 보여 줘요(다음 여행 카드 같은 주요 동작이 먼저 보이게). 펼침은 이 화면에서만 기억해요.
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const expanded = !narrow || open;
  const nextStart = nextTrip ? parseDate(nextTrip.startDate) : null;
  const summary = nextTrip && nextStart ? `다가오는 여행 ${upcoming.length}개 · 다음: ${nextTrip.name} ${nextStart.m}/${nextStart.d}` : '다가오는 여행이 없어요';
  const capacity = useLaneCapacity();
  const window = useMemo(() => timelineWindow(start, visibleMonthCount(capacity.width)), [start, capacity.width]);
  // 칩은 실제 시작일 위치에 놓고, 가로 길이만 남는 공간(다음 칩·오른쪽 끝까지)에 맞춰요 — 카드 폭이 바뀌면 다시 계산
  const stacked = useMemo(
    () => layoutTimeline(trips, window, { width: capacity.width, measure: (trip) => ({ name: estimateTextWidth(trip.name, 12, true), date: estimateTextWidth(formatRangeShort(trip.startDate, trip.endDate), 11) }) }),
    [trips, window, capacity.width],
  );
  const chips = stacked.filter((chip) => chip.lane < capacity.lanes);
  const hiddenTrips = stacked.filter((chip) => chip.lane >= capacity.lanes);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const [view, setView] = useState<CalendarView>(readView);
  const [cursor, setCursor] = useState<string>(anchor);
  // 예정된 여행이 있으면 그 시작일을 골라 둬서 날짜별 보기에서 바로 그 여행이 보여요
  const [selected, setSelected] = useState<string | null>(anchor !== today ? anchor : null);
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
    setDirection(months > 0 ? 'next' : 'prev');
    setMoreOpen(false);
    setStart((current) => addMonths(current, months));
  };
  const changeView = (next: CalendarView) => {
    if (next === view) return;
    if (next === 'month') {
      // 보던 기간 안의 달에서 시작해요(오늘이 창 안이면 오늘)
      const inWindow = window.months.some((month) => month.year === parseDate(cursor).y && month.month === parseDate(cursor).m);
      if (!inWindow) setCursor(window.start);
    } else {
      // 달 보기에서 옮겨 간 달이 기간 밖이면 창을 그 달에 맞춰요
      const ym = parseDate(cursor);
      if (!window.months.some((month) => month.year === ym.y && month.month === ym.m)) setStart(startOfMonth(cursor));
    }
    setMoreOpen(false);
    setView(next);
    saveView(next);
  };
  const cursorYm = parseDate(cursor);
  const moveMonth = (months: number) => setCursor((current) => addMonths(current, months));
  const todayIndex = window.months.findIndex((month) => month.year === todayYm.y && month.month === todayYm.m);
  const emptyOffset = todayIndex >= 0 ? (todayIndex + 0.1) / window.months.length : 0.38;

  return (
    <Card labelledBy="home-calendar" className={styles.calendarCard}>
      <CardHead
        icon={CalendarDays}
        title="캘린더"
        id="home-calendar"
        right={
          expanded ? (
            <PillTabs
              className={styles.viewTabs}
              label="달력 보기 방식"
              value={view}
              onChange={changeView}
              items={[
                { value: 'six', label: '기간 보기' },
                { value: 'month', label: '날짜별 보기' },
              ]}
            />
          ) : null
        }
      />
      {narrow ? (
        <div className={styles.calendarSummary} data-collapsed={!expanded}>
          {!expanded ? <p className={styles.calendarSummaryText}>{summary}</p> : null}
          <Button variant="ghost" size="sm" icon={expanded ? ChevronUp : ChevronDown} aria-expanded={expanded} aria-controls={bodyId} onClick={() => setOpen(!expanded)}>
            {expanded ? '달력 접기' : '달력 펼치기'}
          </Button>
        </div>
      ) : null}
      <div id={bodyId} hidden={!expanded} className={styles.calendarBody} data-view={view}>
        {view === 'six' ? (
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
                  setDirection(next >= year ? 'next' : 'prev');
                  setMoreOpen(false);
                  setStart(formatDate({ y: next, m: first?.month ?? 1, d: 1 }));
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
        ) : (
          <>
            <div className={styles.period}>
              <IconButton icon={ChevronLeft} label="이전 달" variant="bare" size="sm" onClick={() => moveMonth(-1)} />
              <p className={styles.periodLabel} aria-live="polite">
                {cursorYm.y}년 {cursorYm.m}월
              </p>
              <IconButton icon={ChevronRight} label="다음 달" variant="bare" size="sm" onClick={() => moveMonth(1)} />
              <Link to="/calendar" className={cx(styles.textLink, styles.periodEnd)}>
                크게 보기
              </Link>
            </div>
            <CalendarMonth trips={trips} now={now} today={today} cursor={cursor} selected={selected} onCursor={setCursor} onSelect={setSelected} />
          </>
        )}
      </div>
    </Card>
  );
}

/** ② 캘린더 카드: 옛 디자인(기간 타임라인) / 새 디자인(작은 달력 + 다가오는 여행) — 조각 id home.calendar */
export const CalendarCard = skinned('home.calendar', { classic: CalendarCardClassic, tripi: CalendarCardTripi });
