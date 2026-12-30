import { type ComponentType, type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { BookOpen, ChevronLeft, Footprints, GitCompareArrows, ImageDown, ImagePlus, Layers, Minus, NotebookPen, Plus, Route, Upload } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useAppState, useNow, usePhotos, usePreferences, useSharedTripIds, useStore } from '@/data/hooks';
import { type LocalDate, diffDays } from '@/domain/date';
import { tripStatus, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { filesFromDataTransfer, isFileDrag, photoPlatform, pickFailureMessage } from '@/platform/photos';
import { Button, Card, Chip, Icon, IconButton, LinkButton, Note, PageHeader, PillTabs, SelectField, Skeleton, cx, useToast } from '@/ui';
import { useFlag, useSkin } from '@/parts';
import { usePhoneWidth } from '@/features/plan/usePhoneWidth';
import { DayNav } from './DayNav';
import { DayStory } from './DayStory';
import { DiaryShelf } from './DiaryShelf';
import { DiaryMap } from './DiaryMap';
import { FlightsCard } from './FlightsCard';
import { PackingChecklist } from '@/features/packing/PackingChecklist';
import { PhotoCloudCard } from '@/features/photocloud/PhotoCloudCard';
import { PhotoFlowHost, useOpenPhotoFlow } from '@/features/photoflow/PhotoFlowHost';
import { CameraCheckEntry } from '@/features/photocheck/CameraCheckEntry';
import { PhotoRoute } from './PhotoRoute';
import { ImportDialog } from './import/ImportDialog';
import { PhotoConsentDialog } from './import/PhotoConsentDialog';
import { PhotoAlbum } from './PhotoAlbum';
import { PhotoLightbox } from './PhotoLightbox';
import { TodayPlanCard } from './TodayPlanCard';
import { TripBanner } from './TripBanner';
import { TripExpensesCard } from './TripExpensesCard';
import { VisitDialog } from './VisitDialog';
import { defaultDiaryTrip, diaryView, recordedDates, resolveDiaryDate, tripDates } from './model';
import { type VisitDraft, useDiaryActions } from './useDiaryActions';
import styles from './diary.module.css';
import { PhotoShareNote } from '@/features/collab/chips';

const TAB_VALUES = ['day', 'album', 'route', 'map'] as const;
type Tab = (typeof TAB_VALUES)[number];

const TABS = [
  { value: 'day', label: '하루 기록', icon: BookOpen },
  { value: 'album', label: '사진 앨범', icon: ImagePlus },
  { value: 'map', label: '지도', icon: Layers },
] as const;

// 폰에서는 "사진 동선"을 오른쪽 칸 대신 탭으로(플래그 diary.routeTab). 넓은 화면은 그대로 오른쪽 칸이에요
const PHONE_TABS = [TABS[0], TABS[1], { value: 'route', label: '사진 동선', icon: Footprints }, TABS[2]] as const;

const dateKey = (tripId: string) => `ttotteona:diary-date:${tripId}`;

function readRememberedDate(tripId: string): string | null {
  try {
    return sessionStorage.getItem(dateKey(tripId));
  } catch {
    return null;
  }
}

function rememberDate(tripId: string, date: string): void {
  try {
    sessionStorage.setItem(dateKey(tripId), date);
  } catch {
    /* 기억하지 못해도 화면은 그대로 동작해요 */
  }
}

/** "계획과 비교" 켬/끔은 이 기기에 기억해요 (기본은 꺼짐 = 그날의 이야기 먼저) */
const COMPARE_KEY = 'ttotteona:diary-compare';

function readCompare(): boolean {
  try {
    return localStorage.getItem(COMPARE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberCompare(value: boolean): void {
  try {
    localStorage.setItem(COMPARE_KEY, value ? '1' : '0');
  } catch {
    /* 기억하지 못해도 이번 화면에서는 그대로 동작해요 */
  }
}

/** 아래 "항공편과 준비물" 펼침 여부 (기본은 접힘, 이 기기에 기억해요) */
const PREP_OPEN_KEY = 'ttotteona:diary-prep-open';

function readPrepOpen(): boolean {
  try {
    return localStorage.getItem(PREP_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberPrepOpen(value: boolean): void {
  try {
    localStorage.setItem(PREP_OPEN_KEY, value ? '1' : '0');
  } catch {
    /* 기억하지 못해도 이번 화면에서는 그대로 동작해요 */
  }
}

function tripOptionLabel(trip: Trip, shared = false): string {
  return `${trip.name} · ${trip.startDate.slice(2).replace(/-/g, '.')}${trip.isSample ? ' · 샘플' : ''}${shared ? ' · 함께 편집' : ''}`;
}

export default function DiaryPage() {
  const app = useAppState();
  const now = useNow();
  const [params] = useSearchParams();
  const view = app.status === 'ready' && app.trips.length === 0 ? 'shelf' : diaryView(params);

  // 책장 ↔ 여행 하루 보기는 같은 주소(/diary)의 쿼리만 바뀌어요. 셸은 경로가 바뀔 때만 포커스를 옮기니 여기서 본문으로 옮겨요.
  const lastView = useRef<string | null>(null);
  useEffect(() => {
    if (app.status !== 'ready') return;
    const previous = lastView.current;
    lastView.current = view;
    if (previous === null || previous === view) return;
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [app.status, view]);

  if (app.status === 'loading') {
    return (
      <div aria-busy="true">
        <PageHeader title={view === 'shelf' ? '내 다이어리' : '여행 다이어리'} />
        <Skeleton height={150} style={{ borderRadius: 'var(--radius-card)', marginBottom: 10 }} />
        <Skeleton height={420} style={{ borderRadius: 'var(--radius-card)' }} />
      </div>
    );
  }

  const requested = params.get('trip');
  const found = requested ? app.trips.find((trip) => trip.id === requested) : undefined;

  // 사진으로 흐름 채우기(?flow=photos)는 전체 화면이라 그동안 뒤의 다이어리는 그리지 않아요.
  // 가려서 보이지 않는 다이어리가 사진을 한 장 저장할 때마다(최대 500장) 앨범·사진 동선 흐름을 다시 그리지 않게요.
  // (저장 중에 읽은 사진도 이제 useImageUrl이 저장이 끝나면 다시 읽어요. 저장이 끝나면 다이어리가 새로 열려요)
  if (params.get('flow') === 'photos' && (!requested || found)) return <PhotoFlowHost trips={app.trips} now={now} />;

  if (view === 'shelf') return <DiaryShelf trips={app.trips} now={now} />;

  const trip = found ?? defaultDiaryTrip(app.trips, now);
  if (!trip) return null;
  return (
    <ErrorBoundary resetKey={trip.id}>
      <DiaryScreen key={trip.id} trip={trip} trips={app.trips} now={now} missing={!!requested && !found} />
    </ErrorBoundary>
  );
}

function DiaryScreen({ trip, trips, now, missing }: { trip: Trip; trips: readonly Trip[]; now: Date; missing: boolean }) {
  const store = useStore();
  const toast = useToast();
  const preferences = usePreferences();
  const tripPhotos = usePhotos(trip.id);
  const allPhotos = usePhotos();
  const actions = useDiaryActions(trip);
  const [params, setParams] = useSearchParams();
  const openPhotoFlow = useOpenPhotoFlow();

  const today = tripToday(trip, now);
  const status = tripStatus(trip, now);
  const date = resolveDiaryDate(trip, now, params.get('date'), readRememberedDate(trip.id));
  const dates = useMemo(() => tripDates(trip), [trip]);
  const recorded = useMemo(() => recordedDates(trip, tripPhotos), [trip, tripPhotos]);
  const notStarted = today < trip.startDate;
  // 여행 단계: 떠나기 전 · 여행 중 · 다녀온 후 (보관한 여행도 날짜로 정해요)
  const phase: 'before' | 'during' | 'after' = notStarted ? 'before' : today <= trip.endDate ? 'during' : 'after';
  const prep = (
    <div className={styles.preTrip}>
      <FlightsCard trip={trip} />
      <PackingChecklist trip={trip} />
    </div>
  );

  // 책장의 "사진 앨범·사진 동선·지도"(?tab=)로 왔으면 그 탭부터
  const [pickedTab, setTab] = useState<Tab>(() => TAB_VALUES.find((value) => value === params.get('tab')) ?? 'day');
  const routeTabOn = useFlag('diary.routeTab');
  const phone = usePhoneWidth();
  const routeTab = routeTabOn && phone;
  const tabs = routeTab ? PHONE_TABS : TABS;
  // 폰에서 "사진 동선"을 보다가 넓은 화면이 되면 하루 기록으로 돌아가요(넓은 화면은 오른쪽 칸에 있어요)
  const tab: Tab = pickedTab === 'route' && !routeTab ? 'day' : pickedTab;
  const [compare, setCompare] = useState(readCompare);
  const [prepOpen, setPrepOpen] = useState(readPrepOpen);
  // 사진으로 시작하기(?import=1): 여행을 만든 뒤 바로 사진 고르기 안내를 열어요
  const [consentOpen, setConsentOpen] = useState(() => params.get('import') === '1');
  /** 아직 허용하지 않은 채 끌어다 놓은 사진 (안내를 먼저 보여요) */
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [visitDraft, setVisitDraft] = useState<{ key: number; draft: VisitDraft } | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; index: number } | null>(null);
  const [importFiles, setImportFiles] = useState<File[] | null>(null);
  const [declined, setDeclined] = useState(false);
  const [dragging, setDragging] = useState(false);
  // 여행 카드: 누를 때 창 코드를 받아요
  const cardFlag = useFlag('diary.tripCard');
  const shelfTripi = useSkin('diary.shelf') === 'tripi';
  const cardOn = cardFlag && shelfTripi && phase === 'after' && !trip.isSample;
  const [CardDialog, setCardDialog] = useState<ComponentType<{ trip: Trip; onClose: () => void }> | null>(null);
  const openCard = () => {
    void import('@/features/tripcard/TripCardDialog').then(
      (module) => setCardDialog(() => module.TripCardDialog),
      () => toast.error('여행 카드 화면을 불러오지 못했어요. 연결을 확인하고 다시 눌러 주세요.'),
    );
  };
  const dragDepth = useRef(0);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const draftCounter = useRef(0);
  const focusNotesNext = useRef(false);

  useEffect(() => {
    if (params.get('import') !== '1') return;
    const next = new URLSearchParams(params);
    next.delete('import');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const setDate = useCallback(
    (next: LocalDate) => {
      rememberDate(trip.id, next);
      setParams({ trip: trip.id, date: next }, { replace: true });
    },
    [setParams, trip.id],
  );

  const chooseTrip = (id: string) => setParams({ trip: id });

  // ───── 사진 가져오기 ─────
  const startImport = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (importFiles) {
        toast.error('지금 가져오는 사진이 끝난 뒤 다음 사진을 골라 주세요.');
        return;
      }
      setImportFiles(files);
    },
    [importFiles, toast],
  );

  const pickNow = useCallback(() => {
    // 앱 사진 선택기 실패(iOS 앱)에는 끌어다 놓기를 권하지 않아요
    void photoPlatform.pick().then(startImport, (error: unknown) => toast.error(pickFailureMessage(error) ?? '사진 선택 창을 열지 못했어요. 사진 파일을 이 화면에 끌어다 놓아도 돼요.'));
  }, [startImport, toast]);

  const requestImport = useCallback(() => {
    if (preferences.permissions.photos === 'granted') pickNow();
    else setConsentOpen(true);
  }, [preferences.permissions.photos, pickNow]);

  const setPhotoPermission = (value: 'granted' | 'denied') =>
    store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: value } }));

  const onDragEnter = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragLeave = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length === 0) return;
    // 놓은 사진만 읽어요. 아직 허용하지 않았으면(거절했어도) 무엇을 읽는지 먼저 보여 주고, 받아들이면 그 사진만 가져와요
    if (preferences.permissions.photos === 'granted') {
      setDeclined(false);
      startImport(files);
    } else {
      setDropped(files);
      setConsentOpen(true);
    }
  };

  const onApplied = ({ ids, dates: importedDates, failed }: { ids: string[]; dates: LocalDate[]; failed: number }) => {
    setImportFiles(null);
    if (ids.length > 0) {
      toast.show({
        message: `사진 ${ids.length}장을 정리했어요. 예정 시간은 바꾸지 않았어요.`,
        actionLabel: '가져오기 취소',
        onAction: () => store.removePhotos(ids, 0),
        durationMs: 9000,
      });
      const first = [...importedDates].sort()[0];
      if (first && !importedDates.includes(date)) setDate(first);
    }
    if (failed > 0) toast.error(`${failed}장은 저장하지 못했어요. 나머지 사진은 저장했어요.`);
  };

  // ───── 화면 계산 ─────
  const lightboxPhotos = useMemo(() => {
    if (!lightbox) return [];
    const byId = new Map(tripPhotos.map((photo) => [photo.id, photo]));
    return lightbox.ids.flatMap((id) => byId.get(id) ?? []);
  }, [lightbox, tripPhotos]);

  const openVisit = (draft: VisitDraft) => {
    draftCounter.current += 1;
    setVisitDraft({ key: draftCounter.current, draft });
  };
  // 감상 칸은 하루 기록 탭에 있어요. 다른 탭에서 "감상 쓰기"를 누르면 하루 기록으로 돌아온 뒤 포커스해요.
  const focusNotes = () => {
    if (tab !== 'day' || !notesRef.current) {
      focusNotesNext.current = true;
      setTab('day');
      return;
    }
    notesRef.current.focus({ preventScroll: true });
    notesRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  useEffect(() => {
    if (tab !== 'day' || !focusNotesNext.current || !notesRef.current) return;
    focusNotesNext.current = false;
    notesRef.current.focus({ preventScroll: true });
    notesRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [tab]);
  const toggleCompare = () =>
    setCompare((value) => {
      rememberCompare(!value);
      return !value;
    });
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const setLightboxIndex = useCallback((index: number) => setLightbox((current) => (current ? { ...current, index } : current)), []);

  // 고르는 목록: 모든 여행(떠나기 전 여행도 만들자마자 다이어리를 쓸 수 있어요). 보관한 여행은 뒤로
  const sharedIds = useSharedTripIds();
  const tripOptions = useMemo(
    () =>
      [...trips]
        .sort((a, b) => Number(a.archived) - Number(b.archived) || b.startDate.localeCompare(a.startDate))
        .map((item) => ({ value: item.id, label: tripOptionLabel(item, sharedIds.has(item.id)) })),
    [trips, sharedIds],
  );
  const picker = tripOptions.length > 1 ? <SelectField label="다이어리 여행 선택" hideLabel value={trip.id} options={tripOptions} onChange={chooseTrip} className={styles.tripPicker} /> : null;
  return (
    <div className={styles.page} onDragEnter={onDragEnter} onDragOver={(event) => isFileDrag(event.dataTransfer) && event.preventDefault()} onDragLeave={onDragLeave} onDrop={onDrop}>
      <PageHeader
        title="여행 다이어리"
        actions={
          <>
            <LinkButton to="/diary" icon={ChevronLeft} variant="quiet" className={styles.shelfLink}>
              내 다이어리
            </LinkButton>
            {picker}
            <Button icon={NotebookPen} onClick={focusNotes}>
              감상 쓰기
            </Button>
            {cardOn ? (
              <Button icon={ImageDown} onClick={openCard}>
                여행 카드 만들기
              </Button>
            ) : null}
            {/* 사진 가져오기(한 장씩 연결 확인)는 그대로 두고, 주 행동은 사진으로 흐름 채우기예요 */}
            <Button variant={phase === 'before' ? 'primary' : 'ghost'} icon={ImagePlus} onClick={requestImport} disabled={!!importFiles}>
              사진 가져오기
            </Button>
            {phase !== 'before' ? (
              <Button variant="primary" icon={Route} onClick={() => openPhotoFlow(trip.id)}>
                사진으로 흐름 채우기
              </Button>
            ) : null}
          </>
        }
      />

      {missing ? <Note tone="warn">찾는 여행이 없어서 &lsquo;{trip.name}&rsquo; 다이어리를 열었어요.</Note> : null}


      <PhotoCloudCard />
      <TripBanner trip={trip} status={status} photoCount={tripPhotos.length} visitCount={trip.visits.length} photos={tripPhotos} today={today} daysLeft={notStarted ? diffDays(today, trip.startDate) : undefined} />

      {/* 여행 단계마다 보이는 순서가 달라요.
          - 떠나기 전: 배너(D-day) 바로 아래 비행기 예약 일정·준비물 체크리스트 → 하루 기록
          - 여행 중: 오늘 일정 → 하루 기록 → (맨 아래) 비행기 예약 일정·준비물
          - 다녀온 후: 하루 기록·사진 앨범 → (맨 아래) 비행기 예약 일정·준비물
          여행 경비는 단계마다 오른쪽 칸에 있어요 (다녀온 후에는 결산·분류별 비율 막대). */}
      {phase === 'before' ? prep : null}
      <CameraCheckEntry phase={phase} />
      {phase === 'during' ? <TodayPlanCard trip={trip} today={today} now={now} photos={tripPhotos} onOrganizePhotos={() => openPhotoFlow(trip.id, today)} /> : null}

      {declined ? <Note>사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요. 마음이 바뀌면 &lsquo;사진 가져오기&rsquo;를 다시 눌러 주세요.</Note> : null}

      <div className={styles.layout}>
        <Card variant="strong" className={styles.mainCard} label="일차별 기록">
          <DayNav trip={trip} date={date} dates={dates} recorded={recorded} today={today} onDate={setDate} />
          <div className={styles.tabBar}>
            <PillTabs items={tabs} value={tab} onChange={setTab} label="다이어리 보기" className={routeTab ? styles.phoneTabs : undefined} />
            {tab === 'day' ? (
              <div className={styles.tabTools}>
                <Chip icon={GitCompareArrows} variant={compare ? 'lime' : 'light'} pressed={compare} onClick={toggleCompare} className={styles.compareToggle}>
                  계획과 비교
                </Chip>
                <Button size="sm" icon={Plus} onClick={() => openVisit({ date, title: '', memo: '' })}>
                  방문 기록
                </Button>
              </div>
            ) : null}
          </div>
          <div role="tabpanel" aria-label={tabs.find((item) => item.value === tab)?.label} className={styles.tabPanel}>
            {tab === 'day' ? (
              <DayStory
                trip={trip}
                date={date}
                today={today}
                photos={tripPhotos}
                compare={compare}
                notStarted={notStarted}
                notesRef={notesRef}
                onOpenPhotos={(ids, index) => setLightbox({ ids, index })}
                onWriteVisit={openVisit}
                onMarkVisited={(row) => row.plan && actions.markVisited(row.plan, row.place?.name ?? '계획한 곳')}
                onDeleteVisit={(visit) => actions.deleteVisit(visit, tripPhotos)}
                onImport={requestImport}
                onWriteNote={focusNotes}
                onShowAlbum={() => setTab('album')}
              />
            ) : tab === 'album' ? (
              <>
                {sharedIds.has(trip.id) ? <PhotoShareNote /> : null}
                <PhotoAlbum trip={trip} date={date} photos={tripPhotos} onOpen={(ids, index) => setLightbox({ ids, index })} onImport={requestImport} />
              </>
            ) : tab === 'route' ? (
              <PhotoRoute trip={trip} date={date} photos={tripPhotos} onWriteVisit={openVisit} onOpenPhotos={(ids, index) => setLightbox({ ids, index })} inTab />
            ) : (
              <DiaryMap trip={trip} date={date} photos={tripPhotos} />
            )}
          </div>
        </Card>

        <aside className={styles.aside} aria-label="이 날 요약">
          {routeTab ? null : <PhotoRoute trip={trip} date={date} photos={tripPhotos} onWriteVisit={openVisit} onOpenPhotos={(ids, index) => setLightbox({ ids, index })} />}
          {/* 오른쪽 칸: 여행 경비 (떠나기 전·여행 중은 적는 칸, 다녀온 후는 결산과 분류별 비율 막대) */}
          <TripExpensesCard trip={trip} today={today} mode={phase === 'before' ? 'plan' : phase === 'during' ? 'live' : 'recap'} />
          <Note>선택한 사진만 이 기기에서 분석해요. 촬영 시각·GPS가 없으면 직접 고르게 해 드리고, 파일 수정일이나 현재 위치로 추측하지 않아요.</Note>
        </aside>
      </div>

      {phase !== 'before' ? (
        <section className={styles.prepBottom} aria-labelledby="diary-prep-title">
          <div className={styles.prepHead}>
            <h2 className={styles.prepTitle} id="diary-prep-title">
              항공편과 준비물
            </h2>
            <IconButton
              icon={prepOpen ? Minus : Plus}
              label={prepOpen ? '항공편과 준비물 접기' : '항공편과 준비물 펼치기'}
              size="sm"
              aria-expanded={prepOpen}
              aria-controls="diary-prep-body"
              className={styles.prepToggle}
              onClick={() => {
                setPrepOpen((open) => {
                  rememberPrepOpen(!open);
                  return !open;
                });
              }}
            />
          </div>
          <div id="diary-prep-body" hidden={!prepOpen}>
            {prepOpen ? prep : null}
          </div>
        </section>
      ) : null}

      <div className={cx(styles.dropOverlay, dragging && styles.dropOverlayOn)} aria-hidden={!dragging}>
        <Icon icon={Upload} size={28} />
        <p>여기에 놓으면 &lsquo;{trip.name}&rsquo;으로 사진을 가져와요</p>
      </div>

      {visitDraft ? <VisitDialog key={visitDraft.key} trip={trip} initial={visitDraft.draft} onClose={() => setVisitDraft(null)} /> : null}
      {lightbox && lightboxPhotos.length > 0 ? (
        <PhotoLightbox trip={trip} photos={lightboxPhotos} index={Math.min(lightbox.index, lightboxPhotos.length - 1)} onIndex={setLightboxIndex} onClose={closeLightbox} />
      ) : null}
      <PhotoConsentDialog
        open={consentOpen}
        dropped={dropped?.length}
        onAccept={() => {
          setConsentOpen(false);
          setDeclined(false);
          setPhotoPermission('granted');
          // 끌어다 놓은 사진이 있으면 그 사진만, 아니면 고르기 창
          if (dropped) startImport(dropped);
          else pickNow();
          setDropped(null);
        }}
        onDecline={() => {
          setConsentOpen(false);
          setDeclined(true);
          setDropped(null);
          setPhotoPermission('denied');
        }}
      />
      {cardOn && CardDialog ? <CardDialog trip={trip} onClose={() => setCardDialog(null)} /> : null}
      {importFiles ? (
        <ImportDialog trip={trip} files={importFiles} trips={trips} allPhotos={allPhotos} currentDate={date} onClose={() => setImportFiles(null)} onApplied={onApplied} />
      ) : null}
    </div>
  );
}
