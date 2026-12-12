import { ClashDialog, type Slot, type SlotEdit, SlotPicker, slotClashes, slotText } from './SlotPicker';
import { type BlockKind, isFramePlace } from '@/domain/dayPlan';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, CalendarPlus, MapPinned, Plus, RefreshCw, Sparkles, Wallet } from 'lucide-react';
import { ExpensesTab } from '@/features/expenses/ExpensesTab';
import { EDIT_FLOW_PARAM, EDIT_FLOW_VALUE, EditFlowBar, editFlowHref } from '@/features/shared/EditFlowBar';
import { SaveTripButton } from './SaveTripButton';
import { useAppState, useSharedTripIds, useStore } from '@/data/hooks';
import { type LocalDate, dateInTimeZone } from '@/domain/date';
import { placesFarFromDestinations } from '@/domain/destinationFit';
import { type AutoScheduleResult, type Conflict, type RecommendationReport, autoSchedule, conflictsByItem, detectConflicts, recommendationReport } from '@/domain/schedule';
import { tripStatus } from '@/domain/trip';
import type { ScheduleItem, Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import type { PlaceCandidate } from '@/platform/places';
import { Button, Card, Chip, EmptyState, FloatingAction, LinkButton, Note, PageHeader, PillTabs, SelectField, Skeleton, useToast } from '@/ui';
import { useDayCollapse } from './dayCollapse';
import { PlaceSearch } from './PlaceSearch';
import { PlanMap } from './PlanMap';
import { RecommendBanner } from './RecommendBanner';
import { RecommendDialog } from './RecommendDialog';
import { SavedPlaces } from './SavedPlaces';
import { ScheduleTab } from './ScheduleTab';
import { ConflictPanel, UnplacedPanel } from './SidePanels';
import { BlockAddSheet, type InsertTarget } from './BlockAddSheet';
import { TripSummary } from './TripSummary';
import { usePlanActions } from './usePlanActions';
import { usePlanTrip } from './usePlanTrip';
import { usePhoneWidth } from './usePhoneWidth';
import styles from './plan.module.css';
import { useFlag, useSkin } from '@/parts';

type Tab = 'places' | 'schedule' | 'expenses';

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

/** 여행 계획: 장소 담기 → 추천 일정(미리 보고 적용) → 날짜별 일정 다듬기 → 충돌 확인 */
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
            body="먼저 여행 날짜와 도시를 정하면 장소를 담고 일정을 짤 수 있어요."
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
  const phone = usePhoneWidth();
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
  // ?tab=expenses 로 경비 탭을 바로 열 수 있어요
  // 여행 수정 2단계의 마지막(여행 계획)으로 왔는지
  const inEditFlow = new URLSearchParams(window.location.search).get(EDIT_FLOW_PARAM) === EDIT_FLOW_VALUE;
  // 날짜가 중심이에요: 기본은 날짜별 계획. ?tab=places · ?tab=expenses 로 다른 탭을 바로 열 수 있어요
  const [tab, setTab] = useState<Tab>(() => {
    const asked = new URLSearchParams(window.location.search).get('tab');
    return asked === 'expenses' || asked === 'places' ? asked : 'schedule';
  });
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | undefined>();
  // 장소 찾기에서 펼친 후보: 지도에 임시 표시하고 확대해요
  const [previewCandidate, setPreviewCandidate] = useState<PlaceCandidate | null>(null);
  const [preview, setPreview] = useState<AutoScheduleResult | null>(null);
  const [applied, setApplied] = useState<AppliedRecommendation | null>(null);
  // 일정 만들기: 시간표에서 고른 날짜와 빈 시간 (고르면 담는 장소가 그 시간에 들어가요)
  const [slotDate, setSlotDate] = useState<LocalDate | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  // 이미 일정이 있는 시간에 넣으려 하면 팝업으로 알려요
  const [clashes, setClashes] = useState<ScheduleItem[] | null>(null);
  const clashing = (target: Slot) => {
    const found = slotClashes(store.getTrip(trip.id) ?? trip, target);
    if (found.length > 0) setClashes(found);
    return found.length > 0;
  };
  const toast = useToast();
  // ① 에서 다시 고르는 중인 일정: 이때 ② 에서 고른 할 일은 새로 넣지 않고 그 일정의 할 일을 바꿔요(확인 팝업 뒤)
  const [editing, setEditing] = useState<SlotEdit | null>(null);
  const editingItem = editing ? trip.schedule.find((item) => item.id === editing.id) : undefined;
  /** ① 에서 다시 고르는 중인 일정의 할 일을 바로 바꿔요 (확인 팝업 없이, 알림에서 되돌리기) */
  const askSwap = (toName: string, next: { placeId: string } | { block: BlockKind; title?: string }) => {
    if (!editingItem) return false;
    actions.swapItemPlace(editingItem.id, next, toName);
    setEditing(null);
    return true;
  };
  /** 공용 일정·새 일정을 ① 에서 고른 시간에 넣어요. 고른 시간이 없으면 ① 로 올려 보내요. */
  const putInSlot = (kind: BlockKind, name: string): boolean => {
    if (askSwap(name, { block: kind, title: name })) return true;
    if (!slot) {
      toast.show({ message: '먼저 ① 시간 정하기에서 시작·완료 시각을 정해 주세요.' });
      document.getElementById('slot-title')?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return false;
    }
    if (clashing(slot)) return false;
    actions.addBlock(kind, slot.date, slot.from, slot.to >= '24:00' ? '23:59' : slot.to, name);
    setSlot(null);
    return true;
  };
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

  const sharedIds = useSharedTripIds();
  const onePink = useFlag('plan.onePink');
  const tripOptions = useMemo(
    () =>
      [...trips]
        .sort((a, b) => Number(a.archived) - Number(b.archived) || a.startDate.localeCompare(b.startDate))
        .map((entry) => ({ value: entry.id, label: `${entry.name}${entry.archived ? ' (보관)' : tripStatus(entry, now) === 'past' ? ' (지난 여행)' : ''}${entry.isSample ? ' · 샘플' : ''}${sharedIds.has(entry.id) ? ' · 함께 편집' : ''}` })),
    [trips, now, sharedIds],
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
  // 떠 있는 "일정 추가"(플래그 plan.addFab): 날짜별 일정에서만. 켜져 있으면 이 버튼이 화면의 분홍 하나예요
  // 옛 디자인(계획 머리말 classic)에서는 버튼을 띄우지 않고 "변경 저장"도 분홍 그대로예요
  const addFabOn = useFlag('plan.addFab');
  const planSkin = useSkin('plan.summary');
  const addFab = addFabOn && planSkin === 'tripi' && tab === 'schedule' && !inEditFlow;
  // 블록 일정(조각 plan.day 새 디자인): 블록 사이 +·떠 있는 버튼이 "장소 넣기" 창을 열어요
  const blocks = useSkin('plan.day') === 'tripi';
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null);
  const openInsert = (day: LocalDate, index: number) => setInsertTarget({ date: day, index });
  const pickInsert = (placeId: string, target: InsertTarget) => {
    setInsertTarget(null);
    expandDay(target.date);
    const item = actions.insertAt(placeId, target.date, target.index);
    if (item) {
      setSelectedPlaceId(placeId);
      scrollToId(`item-${item.id}`);
    }
  };
  const openPlaceSearch = () => {
    setTab('places');
    // 탭이 바뀐 다음 프레임에 장소 찾기 칸으로 옮기고 커서를 둬요
    window.requestAnimationFrame(() => {
      const section = document.querySelector<HTMLElement>('section[aria-labelledby="plan-search-title"]');
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      section?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      section?.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
    });
  };

  // 항공편·빠른 채우기(식사·이동 등)는 일정 뼈대라 "일정 만들기" 장소 수에서 빼요
  const wishCount = trip.places.filter((place) => !isFramePlace(place)).length;
  return (
    <div className={addFab ? `${styles.page} ${styles.pageFab}` : styles.page}>
      <PageHeader
        title="여행 계획"
        actions={<SelectField label="선택한 여행" hideLabel value={trip.id} onChange={onTrip} options={tripOptions} className={styles.tripSelect} />}
      />
      {inEditFlow ? <EditFlowBar tripId={trip.id} step={2} actions={<FlowNav trip={trip} size="sm" />} /> : null}
      {missingId ? <Note tone="warn">찾는 여행이 없어요. 지워졌거나 주소가 바뀌었을 수 있어요. 대신 {trip.name} 여행을 보여 드려요.</Note> : null}
      <TripSummary trip={trip} now={now} quietSave={addFab} />

      <div className={styles.layout}>
        <Card className={styles.mainCard} label="계획">
          <div className={styles.mainHead}>
            <PillTabs<Tab>
              label="계획 보기"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'schedule', label: `날짜별 일정 ${trip.schedule.length}`, icon: CalendarDays, accent: true },
                { value: 'places', label: `일정 만들기 ${wishCount}`, icon: CalendarPlus, accent: true },
                { value: 'expenses', label: `여행 경비 ${trip.expenses?.length ?? 0}`, icon: Wallet, accent: true },
              ]}
            />
            {/* 분홍(주요 행동)은 화면에 하나(플래그 plan.onePink): 일정이 있으면 "변경 저장"이 주요 행동이라 다시 추천은 보조 버튼이에요 */}
            <Button variant={(hasSchedule && onePink) || addFab ? 'ghost' : 'primary'} size="sm" icon={hasSchedule ? RefreshCw : Sparkles} onClick={recommend} disabled={wishCount === 0} title={wishCount === 0 ? '장소를 담으면 추천할 수 있어요' : undefined}>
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
          <div role="tabpanel" aria-label={tab === 'places' ? '일정 만들기' : tab === 'expenses' ? '여행 경비' : '날짜별 일정'} className={styles.panel}>
            {tab === 'expenses' ? (
              <ExpensesTab trip={trip} />
            ) : tab === 'places' ? (
              <>
                <SlotPicker
                  trip={trip}
                  date={slotDate ?? defaultDate}
                  onDate={(day) => {
                    setSlotDate(day);
                    setSlot(null);
                  }}
                  slot={slot}
                  onSlot={setSlot}
                  onRename={(itemId, name) => actions.renameItem(itemId, name)}
                  editing={editing}
                  onEditing={setEditing}
                  onRetime={(itemId, from, to) => {
                    const start = Number(from.slice(0, 2)) * 60 + Number(from.slice(3, 5));
                    const end = Number(to.slice(0, 2)) * 60 + Number(to.slice(3, 5));
                    actions.setTime(itemId, { start: from, stayMinutes: Math.max(5, end - start) });
                  }}
                  onPicked={() =>
                    // 시간을 골랐으면 ② 장소 찾기로 바로 옮기고 검색칸에 커서를 둬요
                    window.requestAnimationFrame(() => {
                      const section = document.querySelector<HTMLElement>('section[aria-labelledby="plan-search-title"]');
                      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                      section?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                      section?.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
                    })
                  }
                />
                <PlaceSearch
                  trip={trip}
                  actions={actions}
                  onAdded={(placeId) => {
                    // 빈 시간을 골랐으면 그 시간에 바로 넣어요 (숙소는 체크인·체크아웃으로 들어가서 빼요)
                    const added = store.getTrip(trip.id)?.places.find((place) => place.id === placeId);
                    // ① 에서 이미 있는 일정을 고쳐 쓰는 중이면 할 일(이름)은 두고 지도에서 고른 위치만 붙여요
                    if (added && editingItem) {
                      if (added.id === editingItem.placeId) return;
                      const justAdded = !trip.places.some((place) => place.id === placeId);
                      if (!actions.setItemLocation(editingItem.id, placeId, justAdded)) toast.show({ message: `${added.name}에는 지도 위치가 없어서 정하지 못했어요. 지도에서 찾기로 골라 주세요.` });
                      return;
                    }
                    if (slot && added && added.category !== '숙소' && !clashing(slot)) {
                      actions.placeInSlot(placeId, slot.date, slot.from, slot.to);
                      setSlot(null);
                    }
                    select(placeId, true);
                  }}
                  previewId={previewCandidate?.providerId}
                  onPreview={setPreviewCandidate}
                  slotLabel={slot ? slotText(slot) : null}
                  onCommon={(item) => putInSlot(item.kind, item.name)}
                  onCustom={(name) => putInSlot('free', name)}
                />
                {clashes ? <ClashDialog trip={trip} clashes={clashes} onClose={() => setClashes(null)} /> : null}
                <section aria-labelledby="plan-saved-title" className={styles.savedBlock}>
                  <h3 id="plan-saved-title" className={styles.blockTitle}>
                    내가 담은 장소 <span className={styles.count}>{wishCount}</span>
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
                onMakeDay={(day) => {
                  // 날짜별 일정의 하루 막대를 누르면: 그날로 맞춘 일정 만들기(① 시간 정하기)로 가요
                  setSlotDate(day);
                  setSlot(null);
                  setEditing(null);
                  setTab('places');
                  window.requestAnimationFrame(() => document.getElementById('slot-title')?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
                }}
                collapse={collapse}
                onInsert={blocks ? openInsert : undefined}
              />
            )}
          </div>
        </Card>

        <div className={styles.side}>
          {/* 폰의 날짜별 일정 탭에서는 아래 지도를 두지 않아요 — 일정을 누르면 팝업에서 그날 동선 지도를 보여 줘요. 데스크톱은 옆에 그대로 둬요. */}
          {tab === 'places' || (tab === 'schedule' && !phone) ? (
            <PlanMap
              trip={trip}
              date={tab === 'schedule' ? date : null}
              selectedId={selectedPlaceId}
              onSelect={(id) => select(id, true)}
              focus={tab === 'places' && previewCandidate && previewCandidate.lat !== undefined && previewCandidate.lng !== undefined ? { id: `preview:${previewCandidate.providerId}`, name: previewCandidate.name, lat: previewCandidate.lat, lng: previewCandidate.lng } : undefined}
            />
          ) : null}
          <ConflictPanel trip={trip} conflicts={conflicts} onOpen={openConflict} far={far} destinationNames={trip.destinations.map((destination) => destination.city).join('·')} />
          <UnplacedPanel trip={trip} unplaced={background.unplaced} actions={actions} defaultDate={defaultDate} onSelect={(id) => select(id, true)} />
          <p className={styles.fineNote}>
            <Chip variant="dashed" className={styles.fineChip}>추정</Chip> 이동 시간은 직선거리로 계산해요. 직접 정한 시간은 그대로 둬요.
          </p>
        </div>
      </div>

      {inEditFlow ? (
        // 여행 수정 2단계의 끝: 1단계(시간 설정)와 같은 자리에 이전·다음
        <div className={styles.flowFooter}>
          <FlowNav trip={trip} size="md" />
        </div>
      ) : null}

      {addFab ? (
        <FloatingAction
          label="일정 추가"
          icon={Plus}
          onClick={() => {
            if (!blocks) return openPlaceSearch();
            const day = date ?? defaultDate;
            openInsert(day, trip.schedule.filter((item) => item.date === day).length);
          }}
        />
      ) : null}

      {blocks ? (
        <BlockAddSheet
          trip={trip}
          target={insertTarget}
          onTarget={setInsertTarget}
          onPick={pickInsert}
          onClose={() => setInsertTarget(null)}
          onFindNew={() => {
            setInsertTarget(null);
            openPlaceSearch();
          }}
        />
      ) : null}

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

/** 여행 수정 2단계(여행 계획)의 이전(1단계 시간 설정으로)·다음(변경 저장으로 마무리) */
function FlowNav({ trip, size }: { trip: Trip; size: 'sm' | 'md' }) {
  return (
    <>
      <LinkButton to={editFlowHref(trip.id, 1)} size={size} icon={ArrowLeft}>
        이전
      </LinkButton>
      <SaveTripButton trip={trip} label="다음" size={size} />
    </>
  );
}
