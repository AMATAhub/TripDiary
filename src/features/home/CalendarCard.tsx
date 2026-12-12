import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { addMonths, dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { defaultTimelineStart, tripStatus, type TimelineWindow } from '@/domain/trip';
import { Button, Card, CardHead, IconButton, PillTabs, cx } from '@/ui';
import { skinned } from '@/parts';
import { CalendarMonth } from './CalendarMonth';
import { CalendarCardTripi } from './CalendarTripi';
import { PeriodTimeline, readView, saveView, switchPeriodView, type CalendarView } from './PeriodTimeline';
import styles from './home.module.css';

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
  // 기간 보기가 마지막으로 보여 준 창(날짜별 보기로 갈 때 "보던 기간 안의 달"을 고르려고 기억해요)
  const windowRef = useRef<TimelineWindow | null>(null);
  const rememberWindow = useCallback((next: TimelineWindow) => {
    windowRef.current = next;
  }, []);
  const [view, setView] = useState<CalendarView>(readView);
  const [cursor, setCursor] = useState<string>(anchor);
  // 예정된 여행이 있으면 그 시작일을 골라 둬서 날짜별 보기에서 바로 그 여행이 보여요
  const [selected, setSelected] = useState<string | null>(anchor !== today ? anchor : null);

  const changeView = (next: CalendarView) => {
    if (next === view) return;
    const switched = switchPeriodView(next, { cursor, start, window: windowRef.current });
    if (switched.cursor) setCursor(switched.cursor);
    if (switched.start) setStart(switched.start);
    setView(next);
    saveView(next);
  };
  const cursorYm = parseDate(cursor);
  const moveMonth = (months: number) => setCursor((current) => addMonths(current, months));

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
          <PeriodTimeline
            trips={trips}
            photos={photos}
            now={now}
            today={today}
            start={start}
            direction={direction}
            onStart={(next, dir) => {
              setDirection(dir);
              setStart(next);
            }}
            onWindow={rememberWindow}
          />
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
