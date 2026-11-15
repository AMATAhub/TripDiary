import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { addMonths, dateInTimeZone, deviceTimeZone, formatDate, formatRangeShort, parseDate } from '@/domain/date';
import { defaultTimelineStart, layoutTimeline, timelineWindow, tripCoverRef, tripStatus } from '@/domain/trip';
import { Button, Card, CardHead, Cover, IconButton, SelectField, cx } from '@/ui';
import styles from './home.module.css';

const LANE_HEIGHT = 46;
/** 칩 높이(home.module.css .tripChip)와 줄 시작 위치(.lanes의 top) */
const CHIP_HEIGHT = 40;
const LANES_TOP = 24;

/** 타임라인 높이에 들어가는 줄 수(1~3). 넘치는 여행은 가장 먼저 비는 줄에 겹쳐 놓아요(칸 밖으로 잘리지 않게). */
function useLaneCapacity() {
  const ref = useRef<HTMLDivElement>(null);
  const [lanes, setLanes] = useState(3);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const height = element.clientHeight;
      if (height > 0) setLanes(Math.min(3, Math.max(1, Math.floor((height - LANES_TOP - CHIP_HEIGHT) / LANE_HEIGHT) + 1)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, lanes };
}

/**
 * 줄이 모자라 같은 줄에 겹친 칩은 앞 칩 끝으로 살짝 밀어요(칸 오른쪽 끝을 넘지 않는 만큼만). 밀 수 없으면 그대로 겹쳐요.
 * 칩 위치는 시작일 근처를 가리키는 표시라 몇 날 밀려도 날짜 글자가 정확한 날을 알려 줘요.
 */
function nudgeOverlaps<T extends { offset: number; lane: number }>(chips: readonly T[], span: number): T[] {
  const laneEnd = new Map<number, number>();
  return chips.map((chip) => {
    const end = laneEnd.get(chip.lane) ?? -Infinity;
    const offset = chip.offset < end && end <= 1 - span ? end : chip.offset;
    laneEnd.set(chip.lane, offset + span);
    return offset === chip.offset ? chip : { ...chip, offset };
  });
}

/** ② 캘린더: 6개월 가로 타임라인. 여행 칩은 실제 시작일 위치에, 겹치면 계단식으로. */
export function CalendarCard() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const today = dateInTimeZone(now, deviceTimeZone());
  const [start, setStart] = useState(() => defaultTimelineStart(today));
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const window = useMemo(() => timelineWindow(start), [start]);
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.('(max-width: 767px)').matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  // 좁은 화면에서는 칩이 더 넓은 비율을 차지해요 → 겹침 계산도 그 폭으로.
  // 데스크톱(1280)에서도 여행 이름이 잘리지 않게 한 칸의 31%를 써요(칸이 좁으면 사진 썸네일을 숨겨요 — home.module.css).
  const chipSpan = narrow ? 0.4 : 0.31;
  // 좁은 화면에서는 기본으로 접어 요약만 보여 줘요(다음 여행 카드 같은 주요 동작이 먼저 보이게). 펼침은 이 화면에서만 기억해요.
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const expanded = !narrow || open;
  const upcoming = useMemo(
    () => trips.filter((trip) => { const status = tripStatus(trip, now); return status === 'upcoming' || status === 'ongoing'; }).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [trips, now],
  );
  const nextTrip = upcoming[0];
  const nextStart = nextTrip ? parseDate(nextTrip.startDate) : null;
  const summary = nextTrip && nextStart ? `다가오는 여행 ${upcoming.length}개 · 다음: ${nextTrip.name} ${nextStart.m}/${nextStart.d}` : '다가오는 여행이 없어요';
  const capacity = useLaneCapacity();
  const chips = useMemo(() => nudgeOverlaps(layoutTimeline(trips, window, chipSpan, capacity.lanes), chipSpan), [trips, window, chipSpan, capacity.lanes]);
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
  const yearOptions = useMemo(() => years.map((value) => ({ value: String(value), label: String(value) })), [years]);

  const move = (months: number) => {
    setDirection(months > 0 ? 'next' : 'prev');
    setStart((current) => addMonths(current, months));
  };
  const todayIndex = window.months.findIndex((month) => month.year === todayYm.y && month.month === todayYm.m);
  const emptyOffset = todayIndex >= 0 ? (todayIndex + 0.1) / 6 : 0.38;

  return (
    <Card labelledBy="home-calendar">
      <CardHead
        icon={CalendarDays}
        title="캘린더"
        id="home-calendar"
        right={
          expanded ? <SelectField
            label="연도 선택"
            hideLabel
            className={styles.headSelect}
            value={String(year)}
            onChange={(value) => {
              const next = Number(value);
              setDirection(next >= year ? 'next' : 'prev');
              setStart(formatDate({ y: next, m: first?.month ?? 1, d: 1 }));
            }}
            options={yearOptions}
          /> : null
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
      <div id={bodyId} hidden={!expanded} className={styles.calendarBody}>
      <div className={styles.period}>
        <IconButton icon={ChevronLeft} label="이전 6개월" variant="bare" size="sm" onClick={() => move(-6)} />
        <p className={styles.periodLabel} aria-live="polite">
          {first && last ? `${first.year !== last.year ? `${first.year}년 ` : ''}${first.month}월 – ${last.year !== first.year ? `${last.year}년 ` : ''}${last.month}월` : ''}
        </p>
        <IconButton icon={ChevronRight} label="다음 6개월" variant="bare" size="sm" onClick={() => move(6)} />
      </div>
      <div className={styles.timeline} ref={capacity.ref}>
        <div className={styles.months} aria-hidden="true">
          {window.months.map((month) => (
            <span key={`${month.year}-${month.month}`} className={cx(styles.month, month.year === todayYm.y && month.month === todayYm.m && styles.monthNow)}>
              {month.label}
            </span>
          ))}
        </div>
        <ul className={cx(styles.lanes, direction === 'prev' && styles.lanesBack)} key={start} aria-label="이 기간의 여행">
          {chips.map(({ trip, offset, lane }) => {
            const status = tripStatus(trip, now);
            return (
              <li key={trip.id}>
                <Link
                  to={status === 'past' ? `/diary?trip=${trip.id}` : `/plan?trip=${trip.id}`}
                  className={cx(styles.tripChip, status === 'past' && styles.tripChipPast)}
                  style={{ left: `${offset * 100}%`, top: lane * LANE_HEIGHT, width: `${(chipSpan - 0.01) * 100}%` }}
                >
                  <span className={styles.tripChipText}>
                    <span className={styles.tripChipName}>{trip.name}</span>
                    {' '}
                    <span className={styles.tripChipDate}>{formatRangeShort(trip.startDate, trip.endDate)}</span>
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
        <div className={styles.calendarFoot}>
          <Link to="/calendar" className={styles.textLink}>
            날짜별 달력
          </Link>
        </div>
      </div>
      </div>
    </Card>
  );
}
