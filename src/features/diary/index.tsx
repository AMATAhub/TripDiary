import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { BookOpen, CalendarRange, ChevronLeft, GitCompareArrows, ImagePlus, Layers, NotebookPen, Plus, Upload } from 'lucide-react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { useAppState, useNow, usePhotos, usePreferences, useStore } from '@/data/hooks';
import type { LocalDate } from '@/domain/date';
import { tripStatus, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { filesFromDataTransfer, isFileDrag, photoPlatform } from '@/platform/photos';
import { Button, Card, CardHead, Chip, Icon, LinkButton, Note, PageHeader, PillTabs, SelectField, Skeleton, cx, useToast } from '@/ui';
import { DayNav } from './DayNav';
import { DayStory } from './DayStory';
import { DiaryShelf } from './DiaryShelf';
import { DiaryMap } from './DiaryMap';
import { NotStartedCard } from './NotStartedCard';
import { ImportDialog } from './import/ImportDialog';
import { PhotoConsentDialog } from './import/PhotoConsentDialog';
import { PhotoAlbum } from './PhotoAlbum';
import { PhotoLightbox } from './PhotoLightbox';
import { TripBanner } from './TripBanner';
import { VisitDialog } from './VisitDialog';
import { defaultDiaryTrip, diaryView, recordedDates, resolveDiaryDate, summarizeDay, tripDates } from './model';
import { type VisitDraft, useDiaryActions } from './useDiaryActions';
import styles from './diary.module.css';

type Tab = 'day' | 'album' | 'map';

const TABS = [
  { value: 'day', label: '하루 기록', icon: BookOpen },
  { value: 'album', label: '사진 앨범', icon: ImagePlus },
  { value: 'map', label: '지도', icon: Layers },
] as const;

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

function tripOptionLabel(trip: Trip): string {
  return `${trip.name} · ${trip.startDate.slice(2).replace(/-/g, '.')}${trip.isSample ? ' · 샘플' : ''}`;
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

  if (view === 'shelf') return <DiaryShelf trips={app.trips} now={now} />;

  const requested = params.get('trip');
  const found = requested ? app.trips.find((trip) => trip.id === requested) : undefined;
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

  const today = tripToday(trip, now);
  const status = tripStatus(trip, now);
  const date = resolveDiaryDate(trip, now, params.get('date'), readRememberedDate(trip.id));
  const dates = useMemo(() => tripDates(trip), [trip]);
  const recorded = useMemo(() => recordedDates(trip, tripPhotos), [trip, tripPhotos]);
  const notStarted = today < trip.startDate;

  const [tab, setTab] = useState<Tab>('day');
  const [compare, setCompare] = useState(readCompare);
  // 사진으로 시작하기(?import=1): 여행을 만든 뒤 바로 사진 고르기 안내를 열어요
  const [consentOpen, setConsentOpen] = useState(() => params.get('import') === '1');
  const [visitDraft, setVisitDraft] = useState<{ key: number; draft: VisitDraft } | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; index: number } | null>(null);
  const [importFiles, setImportFiles] = useState<File[] | null>(null);
  const [declined, setDeclined] = useState(false);
  const [dragging, setDragging] = useState(false);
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
    void photoPlatform.pick().then(startImport, () => toast.error('사진 선택 창을 열지 못했어요. 사진 파일을 이 화면에 끌어다 놓아도 돼요.'));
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
    // 직접 끌어다 놓은 것 자체가 고른 행동이에요
    if (preferences.permissions.photos !== 'granted') setPhotoPermission('granted');
    setDeclined(false);
    startImport(filesFromDataTransfer(event.dataTransfer));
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
  const dayCounts = useMemo(() => summarizeDay(trip, date, tripPhotos), [trip, date, tripPhotos]);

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

  // 고르는 목록에는 이미 시작한 여행(여행 중·지난·보관)만, 그리고 딥링크로 연 지금 여행이 있어요
  const tripOptions = useMemo(
    () =>
      trips
        .filter((item) => item.id === trip.id || tripToday(item, now) >= item.startDate)
        .sort((a, b) => Number(a.archived) - Number(b.archived) || b.startDate.localeCompare(a.startDate))
        .map((item) => ({ value: item.id, label: tripOptionLabel(item) })),
    [trips, trip.id, now],
  );
  const picker = tripOptions.length > 1 ? <SelectField label="다이어리 여행 선택" hideLabel value={trip.id} options={tripOptions} onChange={chooseTrip} className={styles.tripPicker} /> : null;
  // 아직 시작하지 않았고 남긴 기록도 없는 여행: 계획은 내 여행에서 다뤄요
  const waiting = notStarted && tripPhotos.length === 0 && trip.visits.length === 0;

  if (waiting) {
    return (
      <div className={styles.page}>
        <PageHeader
          title="여행 다이어리"
          actions={
            <>
              <LinkButton to="/diary" icon={ChevronLeft} variant="quiet" className={styles.shelfLink}>
                내 다이어리
              </LinkButton>
              {picker}
            </>
          }
        />
        {missing ? <Note tone="warn">찾는 여행이 없어서 &lsquo;{trip.name}&rsquo; 다이어리를 열었어요.</Note> : null}
        <TripBanner trip={trip} status={status} photoCount={0} visitCount={0} photos={tripPhotos} />
        <NotStartedCard trip={trip} today={today} />
      </div>
    );
  }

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
            <Button variant="primary" icon={ImagePlus} onClick={requestImport} disabled={!!importFiles}>
              사진 가져오기
            </Button>
          </>
        }
      />

      {missing ? <Note tone="warn">찾는 여행이 없어서 &lsquo;{trip.name}&rsquo; 다이어리를 열었어요.</Note> : null}

      <TripBanner trip={trip} status={status} photoCount={tripPhotos.length} visitCount={trip.visits.length} photos={tripPhotos} />

      {declined ? <Note>사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요. 마음이 바뀌면 &lsquo;사진 가져오기&rsquo;를 다시 눌러 주세요.</Note> : null}

      <div className={styles.layout}>
        <Card variant="strong" className={styles.mainCard} label="일차별 기록">
          <DayNav trip={trip} date={date} dates={dates} recorded={recorded} today={today} onDate={setDate} />
          <div className={styles.tabBar}>
            <PillTabs items={TABS} value={tab} onChange={setTab} label="다이어리 보기" />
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
          <div role="tabpanel" aria-label={TABS.find((item) => item.value === tab)?.label} className={styles.tabPanel}>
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
              <PhotoAlbum trip={trip} date={date} photos={tripPhotos} onOpen={(ids, index) => setLightbox({ ids, index })} onImport={requestImport} />
            ) : (
              <DiaryMap trip={trip} date={date} photos={tripPhotos} />
            )}
          </div>
        </Card>

        <aside className={styles.aside} aria-label="이 날 요약">
          <Card className={styles.summary} labelledBy="diary-day-summary">
            <CardHead id="diary-day-summary" icon={CalendarRange} title="이 날 한눈에" level={2} />
            <dl className={styles.summaryGrid}>
              <div>
                <dt>
                  <span className={styles.dot_lime} aria-hidden="true" />
                  계획
                </dt>
                <dd>{dayCounts.planned}</dd>
              </div>
              <div>
                <dt>
                  <span className={styles.dot_pink} aria-hidden="true" />
                  다녀옴
                </dt>
                <dd>{dayCounts.visited}</dd>
              </div>
              <div>
                <dt>
                  <span className={styles.dot_ink} aria-hidden="true" />
                  사진
                </dt>
                <dd>{dayCounts.photos}</dd>
              </div>
            </dl>
            {dayCounts.planned > 0 && !notStarted ? (
              <p className={styles.summaryLine}>
                계획한 {dayCounts.planned}곳 중 {dayCounts.plannedVisited}곳을 다녀왔어요.
                {dayCounts.extraVisited > 0 ? ` 계획 밖 ${dayCounts.extraVisited}곳도 다녀왔어요.` : ''}
              </p>
            ) : null}
            <LinkButton to={`/plan?trip=${trip.id}&date=${date}`} size="sm" variant="quiet">
              이 날 일정 계획 보기 ›
            </LinkButton>
          </Card>
          <Note>선택한 사진만 이 기기에서 분석해요. 촬영 시각·GPS가 없으면 직접 고르게 해 드리고, 파일 수정일이나 현재 위치로 추측하지 않아요.</Note>
        </aside>
      </div>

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
        onAccept={() => {
          setConsentOpen(false);
          setDeclined(false);
          setPhotoPermission('granted');
          pickNow();
        }}
        onDecline={() => {
          setConsentOpen(false);
          setDeclined(true);
          setPhotoPermission('denied');
        }}
      />
      {importFiles ? (
        <ImportDialog trip={trip} files={importFiles} trips={trips} allPhotos={allPhotos} currentDate={date} onClose={() => setImportFiles(null)} onApplied={onApplied} />
      ) : null}
    </div>
  );
}
