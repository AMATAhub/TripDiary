import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Heart, MapPinned, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { useAppState, useStore } from '@/data/hooks';
import { type LocalDate, dateInTimeZone } from '@/domain/date';
import { placesFarFromDestinations } from '@/domain/destinationFit';
import { type AutoScheduleResult, type Conflict, type RecommendationReport, autoSchedule, conflictsByItem, detectConflicts, recommendationReport } from '@/domain/schedule';
import { tripStatus } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { Button, Card, Chip, EmptyState, LinkButton, Note, PageHeader, PillTabs, SelectField, Skeleton } from '@/ui';
import { useDayCollapse } from './dayCollapse';
import { PlaceSearch } from './PlaceSearch';
import { PlanMap } from './PlanMap';
import { RecommendBanner } from './RecommendBanner';
import { RecommendDialog } from './RecommendDialog';
import { SavedPlaces } from './SavedPlaces';
import { ScheduleTab } from './ScheduleTab';
import { ConflictPanel, UnplacedPanel } from './SidePanels';
import { TripSummary } from './TripSummary';
import { usePlanActions } from './usePlanActions';
import { usePlanTrip } from './usePlanTrip';
import styles from './plan.module.css';

type Tab = 'places' | 'schedule';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 일정이 같은지 (날짜·시각만): 추천을 적용한 뒤 사용자가 고쳤는지 알아봐요 */
function scheduleSignature(items: readonly ScheduleItem[]): string {
  return items
    .map((item) => `${item.id}|${item.date}|${item.start}|${item.end}`)
    .sort()
    .join(',');
}

interface AppliedRecommendation {
  report: RecommendationReport;
  signature: string;
  undo: () => void;
  undone: boolean;
}

function scrollToId(id: string) {
  requestAnimationFrame(() => {
    document.getElementById(id)?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
}

/** 여행 계획: 가고 싶은 곳 담기 → 추천 일정(미리 보고 적용) → 날짜별 일정 다듬기 → 충돌 확인 */
export default function PlanPage() {
  const { status } = useAppState();
  const plan = usePlanTrip();

  if (status === 'loading') {
    return (
      <div className={styles.page} aria-busy="true" aria-label="여행 계획을 불러오는 중이에요">
        <PageHeader title="여행 계획" />
        <Skeleton height={96} style={{ borderRadius: 'var(--radius-card)' }} />
        <div className={styles.layout}>
          <Skeleton height={420} style={{ borderRadius: 'var(--radius-card)' }} />
          <Skeleton height={420} style={{ borderRadius: 'var(--radius-card)' }} />
        </div>
      </div>
    );
  }

  if (!plan.trip) {
    return (
      <div className={styles.page}>
        <PageHeader title="여행 계획" />
        <Card>
          <EmptyState
            icon={MapPinned}
            title="어디로 떠날까요?"
            body="먼저 여행 날짜와 도시를 정하면 가고 싶은 곳을 담고 일정을 짤 수 있어요."
            actions={
              <LinkButton to="/trips/new" variant="primary" icon={Plus}>
                새 여행 만들기
              </LinkButton>
            }
          />
        </Card>
      </div>
    );
  }

  return <PlanScreen key={plan.trip.id} trip={plan.trip} trips={plan.trips} date={plan.date} missingId={plan.missingId} now={plan.now} onTrip={plan.selectTrip} onDate={plan.selectDate} />;
}

function PlanScreen({ trip, trips, date, missingId, now, onTrip, onDate }: { trip: Trip; trips: Trip[]; date: LocalDate | null; missingId: boolean; now: Date; onTrip: (id: string) => void; onDate: (date: LocalDate | null) => void }) {
  const store = useStore();
  const baseActions = usePlanActions(trip.id);
  const collapse = useDayCollapse(trip.id);
  const savedScroll = useRef(0);
  // 접어 둔 날에 일정을 넣거나 옮기면 그 날을 펴요 (넣었다는 토스트가 날짜를 알려 줘요)
  const expandDay = collapse.expand;
  const actions = useMemo(
    () => ({
      ...baseActions,
      addToSchedule: (placeId: string, day: LocalDate) => {
        expandDay(day);
        baseActions.addToSchedule(placeId, day);
      },
      moveToDate: (itemId: string, day: LocalDate) => {
        expandDay(day);
        baseActions.moveToDate(itemId, day);
      },
    }),
    [baseActions, expandDay],
  );
  const [tab, setTab] = useState<Tab>(() => (date || trip.schedule.length > 0 ? 'schedule' : 'places'));
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | undefined>();
  const [preview, setPreview] = useState<AutoScheduleResult | null>(null);
  const [applied, setApplied] = useState<AppliedRecommendation | null>(null);
  // 주소의 ?date= 로 날짜를 골랐으면 그날은 펴 둬요
  useEffect(() => {
    if (date) expandDay(date);
  }, [date, expandDay]);
  const currentSignature = useMemo(() => scheduleSignature(trip.schedule), [trip.schedule]);

  const conflicts = useMemo(() => detectConflicts(trip), [trip]);
  const far = useMemo(() => placesFarFromDestinations(trip), [trip]);
  const byItem = useMemo(() => conflictsByItem(conflicts), [conflicts]);
  // 일정에 없는 장소가 "왜" 못 들어가는지 알려 주려고 추천을 미리 계산해 둬요 (저장하지 않아요).
  const background = useMemo(() => autoSchedule(trip, now), [trip, now]);
  const today = dateInTimeZone(now, trip.timezone);
  const defaultDate: LocalDate = date ?? (today >= trip.startDate && today <= trip.endDate ? today : trip.startDate);

  const tripOptions = useMemo(
    () =>
      [...trips]
        .sort((a, b) => Number(a.archived) - Number(b.archived) || a.startDate.localeCompare(b.startDate))
        .map((entry) => ({ value: entry.id, label: `${entry.name}${entry.archived ? ' (보관)' : tripStatus(entry, now) === 'past' ? ' (지난 여행)' : ''}${entry.isSample ? ' · 샘플' : ''}` })),
    [trips, now],
  );

  const select = useCallback(
    (placeId: string, reveal: boolean) => {
      setSelectedPlaceId(placeId);
      if (!reveal) return;
      if (tab === 'places') {
        scrollToId(`place-${placeId}`);
      } else {
        const item = trip.schedule.filter((entry) => entry.placeId === placeId && (!date || entry.date === date))[0];
        if (item) expandDay(item.date);
        scrollToId(item ? `item-${item.id}` : `place-${placeId}`);
      }
    },
    [tab, trip.schedule, date, expandDay],
  );

  const openConflict = (conflict: Conflict) => {
    setTab('schedule');
    if (date && conflict.date && conflict.date !== date) onDate(conflict.date >= trip.startDate && conflict.date <= trip.endDate ? conflict.date : null);
    const placeId = conflict.placeIds[0];
    if (placeId) setSelectedPlaceId(placeId);
    const itemId = conflict.itemIds[0];
    if (itemId) {
      expandDay(conflict.date ?? trip.schedule.find((item) => item.id === itemId)?.date ?? '');
      scrollToId(`item-${itemId}`);
    }
    else if (placeId) {
      setTab('places');
      scrollToId(`place-${placeId}`);
    }
  };

  const recommend = () => {
    const current = store.getTrip(trip.id) ?? trip;
    setPreview(autoSchedule(current, getNow()));
  };

  const hasSchedule = trip.schedule.length > 0;

  return (
    <div className={styles.page}>
      <PageHeader
        title="여행 계획"
        actions={<SelectField label="선택한 여행" hideLabel value={trip.id} onChange={onTrip} options={tripOptions} className={styles.tripSelect} />}
      />
      {missingId ? <Note tone="warn">찾는 여행이 없어요. 지워졌거나 주소가 바뀌었을 수 있어요. 대신 {trip.name} 여행을 보여 드려요.</Note> : null}
      <TripSummary trip={trip} now={now} />

      <div className={styles.layout}>
        <Card className={styles.mainCard} label="계획">
          <div className={styles.mainHead}>
            <PillTabs<Tab>
              label="계획 보기"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'places', label: `가고 싶은 곳 ${trip.places.length}`, icon: Heart },
                { value: 'schedule', label: `날짜별 일정 ${trip.schedule.length}`, icon: CalendarDays },
              ]}
            />
            <Button variant="primary" size="sm" icon={hasSchedule ? RefreshCw : Sparkles} onClick={recommend} disabled={trip.places.length === 0} title={trip.places.length === 0 ? '장소를 담으면 추천할 수 있어요' : undefined}>
              {hasSchedule ? '고정하지 않은 일정 다시 추천' : '추천 일정 적용'}
            </Button>
          </div>
          {applied ? (
            <RecommendBanner
              report={applied.report}
              undone={applied.undone}
              canUndo={applied.signature === currentSignature}
              onUndo={() => {
                applied.undo();
                setApplied({ ...applied, undone: true });
              }}
              onClose={() => setApplied(null)}
            />
          ) : null}
          <div role="tabpanel" aria-label={tab === 'places' ? '가고 싶은 곳' : '날짜별 일정'} className={styles.panel}>
            {tab === 'places' ? (
              <>
                <PlaceSearch trip={trip} actions={actions} onAdded={(placeId) => select(placeId, true)} />
                <section aria-labelledby="plan-saved-title" className={styles.savedBlock}>
                  <h3 id="plan-saved-title" className={styles.blockTitle}>
                    내가 담은 장소 <span className={styles.count}>{trip.places.length}</span>
                  </h3>
                  <SavedPlaces trip={trip} actions={actions} selectedId={selectedPlaceId} onSelect={(id) => select(id, false)} defaultDate={defaultDate} unplaced={background.unplaced} scrollMemo={savedScroll} />
                </section>
              </>
            ) : (
              <ScheduleTab
                trip={trip}
                date={date}
                onDate={onDate}
                conflicts={byItem}
                actions={actions}
                selectedPlaceId={selectedPlaceId}
                onSelect={(id) => select(id, false)}
                onRecommend={recommend}
                onGoPlaces={() => setTab('places')}
                collapse={collapse}
              />
            )}
          </div>
        </Card>

        <div className={styles.side}>
          <PlanMap trip={trip} date={tab === 'schedule' ? date : null} selectedId={selectedPlaceId} onSelect={(id) => select(id, true)} />
          <ConflictPanel trip={trip} conflicts={conflicts} onOpen={openConflict} far={far} destinationNames={trip.destinations.map((destination) => destination.city).join('·')} />
          <UnplacedPanel trip={trip} unplaced={background.unplaced} actions={actions} defaultDate={defaultDate} onSelect={(id) => select(id, true)} />
          <p className={styles.fineNote}>
            <Chip variant="dashed" className={styles.fineChip}>추정</Chip> 이동 시간은 직선거리로 계산해요. 직접 정한 시간은 그대로 둬요.
          </p>
        </div>
      </div>

      <RecommendDialog
        trip={trip}
        result={preview}
        open={preview !== null}
        onClose={() => setPreview(null)}
        onApply={() => {
          if (preview) {
            const current = store.getTrip(trip.id) ?? trip;
            const done = actions.applyRecommendation(preview);
            if (done) setApplied({ report: recommendationReport(current, preview), signature: scheduleSignature(preview.schedule), undo: done.undo, undone: false });
          }
          setPreview(null);
          setTab('schedule');
        }}
      />
    </div>
  );
}
