import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNow, usePhotos, useSharedTripIds, useTrips } from '@/data/hooks';
import { buildDateIndex, entryFor } from '@/domain/calendar';
import { type LocalDate, addMonths, dateInTimeZone, deviceTimeZone, formatDate, formatRangeShort, parseDate, daysInMonth } from '@/domain/date';
import { tripStatus } from '@/domain/trip';
import type { Trip, TripStatus } from '@/domain/types';
import { Card, IconButton, SelectField, cx } from '@/ui';
import { DayPanel } from './DayPanel';
import { MonthTrips } from './DayPanelTripi';
import { useFlag, useSkin } from '@/parts';
import { type BarTrip, MonthGrid } from './MonthGrid';
import { CalendarHead } from './Head';
import styles from './calendar.module.css';

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}월` }));

/** 캘린더: 월 격자, 여행 기간 막대, 날짜별 일정·방문 기록 수, 날짜 패널. */
export default function CalendarPage() {
  const allTrips = useTrips();
  const now = useNow();
  // "오늘"은 이 기기의 날짜예요. 여행별 날짜는 저장된 현지 날짜를 그대로 써요.
  const today = dateInTimeZone(now, deviceTimeZone());

  const [filter, setFilter] = useState('all');
  const [cursor, setCursor] = useState<LocalDate>(today);
  const [selected, setSelected] = useState<LocalDate | null>(today);

  const visible = useMemo(() => allTrips.filter((trip) => !trip.archived), [allTrips]);
  const activeFilter = filter !== 'all' && visible.some((trip) => trip.id === filter) ? filter : 'all';
  const sharedIds = useSharedTripIds();
  const shown = useMemo(() => (activeFilter === 'all' ? visible : visible.filter((trip) => trip.id === activeFilter)), [visible, activeFilter]);
  const index = useMemo(() => buildDateIndex(shown), [shown]);

  const { statusById, tripsById, barById, bars } = useMemo(() => {
    const status = new Map<string, TripStatus>();
    const byId = new Map<string, Trip>();
    const barMap = new Map<string, BarTrip>();
    for (const trip of shown) {
      const s = tripStatus(trip, now);
      status.set(trip.id, s);
      byId.set(trip.id, trip);
      barMap.set(trip.id, { id: trip.id, name: trip.name, startDate: trip.startDate, endDate: trip.endDate, isSample: trip.isSample, shared: sharedIds.has(trip.id), past: s === 'past', cover: trip.cover });
    }
    return { statusById: status, tripsById: byId, barById: barMap, bars: [...barMap.values()] };
  }, [shown, now, sharedIds]);

  const { y: year, m: month } = parseDate(cursor);
  const yearOptions = useMemo(() => {
    let lo = parseDate(today).y - 3;
    let hi = parseDate(today).y + 3;
    for (const trip of visible) {
      lo = Math.min(lo, parseDate(trip.startDate).y);
      hi = Math.max(hi, parseDate(trip.endDate).y);
    }
    lo = Math.min(lo, year);
    hi = Math.max(hi, year);
    return Array.from({ length: hi - lo + 1 }, (_, i) => ({ value: String(lo + i), label: `${lo + i}년` }));
  }, [visible, today, year]);

  const jump = (y: number, m: number) => setCursor(formatDate({ y, m, d: Math.min(parseDate(cursor).d, daysInMonth(y, m)) }));
  const pick = (date: LocalDate) => {
    setCursor(date);
    setSelected(date);
  };
  const goToday = () => pick(today);

  const filterOptions = useMemo(
    () => [
      { value: 'all', label: '모든 여행' },
      ...[...visible]
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .map((trip) => ({ value: trip.id, label: `${trip.isSample ? '[샘플] ' : ''}${trip.name} · ${formatRangeShort(trip.startDate, trip.endDate)}${sharedIds.has(trip.id) ? ' · 함께 편집' : ''}` })),
    ],
    [visible, sharedIds],
  );

  const panelEntry = selected ? entryFor(index, selected) : entryFor(index, today);
  const photos = usePhotos();
  // 새 디자인(조각 calendar.day)일 때 날짜 칸 아래에 이 달 여행 줄 목록
  const monthTripsOn = useFlag('calendar.monthTrips');
  const daySkin = useSkin('calendar.day');
  const monthTrips = monthTripsOn && daySkin === 'tripi' && visible.length > 0;

  // 새 디자인(조각 calendar.head)이면 달 이동·여행 고르기가 머리말로 올라가요
  const navInHead = useSkin('calendar.head') === 'tripi';
  const monthNav = (
    <div className={cx(styles.monthNav, navInHead && styles.monthNavCompact)}>
      <IconButton icon={ChevronLeft} label="이전 달" variant={navInHead ? 'bare' : 'light'} className={styles.navBtn} onClick={() => setCursor(addMonths(cursor, -1))} />
      <SelectField className={styles.jump} label="연도" hideLabel value={String(year)} onChange={(value) => jump(Number(value), month)} options={yearOptions} />
      <SelectField className={styles.jump} label="월" hideLabel value={String(month)} onChange={(value) => jump(year, Number(value))} options={MONTH_OPTIONS} />
      <IconButton icon={ChevronRight} label="다음 달" variant={navInHead ? 'bare' : 'light'} className={styles.navBtn} onClick={() => setCursor(addMonths(cursor, 1))} />
    </div>
  );
  const tripFilter =
    visible.length > 0 ? (
      <SelectField
        className={cx(styles.filter, navInHead && styles.filterCompact)}
        label="여행별 보기"
        hideLabel
        value={activeFilter}
        onChange={(value) => {
          setFilter(value);
          const trip = visible.find((item) => item.id === value);
          if (trip) setCursor(trip.startDate);
        }}
        options={filterOptions}
      />
    ) : null;

  return (
    <>
      <CalendarHead nav={monthNav} filter={tripFilter} onToday={goToday} />
      <div className={styles.layout}>
        <Card labelledBy="calendar-grid-title">
          <h2 className="sr-only" id="calendar-grid-title">
            월별 여행 달력
          </h2>
          {navInHead ? null : (
            <div className={styles.toolbar}>
              {monthNav}
              <span className={styles.spacer} />
              {tripFilter}
            </div>
          )}

          <MonthGrid
            year={year}
            month={month}
            index={index}
            trips={bars}
            tripsById={barById}
            today={today}
            cursor={cursor}
            selected={selected}
            onCursor={setCursor}
            onPick={pick}
          />

          <div className={styles.legend} aria-label="범례">
            <span className={styles.legendItem}>
              <i className={styles.swatch} /> 예정·여행 중
            </span>
            <span className={styles.legendItem}>
              <i className={`${styles.swatch} ${styles.swatchPast}`} /> 다녀옴
            </span>
            <span className={styles.legendItem}>
              <i className={`${styles.dot} ${styles.dotPlan}`} /> 일정 수
            </span>
            <span className={styles.legendItem}>
              <i className={`${styles.dot} ${styles.dotVisit}`} /> 방문 기록 수
            </span>
          </div>
        </Card>

        <div className={styles.side}>
          <DayPanel
            date={selected}
            today={today}
            entry={panelEntry}
            tripsById={tripsById}
            statusById={statusById}
            hasAnyTrip={visible.length > 0}
            filtered={activeFilter !== 'all'}
          />
          {monthTrips ? <MonthTrips trips={shown} month={cursor.slice(0, 7)} today={today} statusById={statusById} photos={photos} /> : null}
        </div>
      </div>
    </>
  );
}
