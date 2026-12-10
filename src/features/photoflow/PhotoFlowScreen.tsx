import { type DragEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, ImagePlus, RotateCcw, Undo2, Upload, X } from 'lucide-react';
import { FolderOpen } from 'lucide-react';
import { usePreferences, useStore } from '@/data/hooks';
import { type LocalDate, eachDate, formatMonthDayWeek, formatRange } from '@/domain/date';
import { thresholdsFromPreferences } from '@/domain/photoMatch';
import { type PhotoMeta, type Trip, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { filesFromDataTransfer, isFileDrag, photoPlatform, pickFailureMessage } from '@/platform/photos';
import { Button, Chip, Icon, IconButton, Note, SelectField, TextField, cx } from '@/ui';
import { PhotoConsentDialog } from '@/features/diary/import/PhotoConsentDialog';
import { tripDates } from '@/features/diary/model';
import { LocationNotice } from '@/features/photocheck/LocationNotice';
import { summarizeLocations } from '@/features/photocheck/locationSummary';
import { FILES_PICK_TRIAL, pickFromFiles } from '@/features/photocheck/pickFromFiles';
import { buildSavePlan, flowPhotoCount, pendingReview, progressStep } from './flowEdit';
import { FlowPreview } from './FlowPreview';
import { FlowReview } from './FlowReview';
import { PhotoPrivacyNote } from './PhotoPrivacyNote';
import { SampleBoard } from './SampleBoard';
import { type ManualTripDraft, type NewTripDraft, type SuggestedTrip, defaultDraft, emptyManualDraft, keptSuggestions, manualDates, possibleOrigin, removeSuggested, setManualCity, tripFromManual, tripFromSuggestion } from './newTrip';
import { type SaveResult, saveFlow } from './saveFlow';
import { type FlowPhase, useFlowSession } from './useFlowSession';
import styles from './photoflow.module.css';
import { SharedPhotoLine } from '@/features/collab/chips';

export interface PhotoFlowScreenProps {
  /** 사진을 담을 여행. null이면 사진으로 새 여행을 만들어요 */
  trip: Trip | null;
  trips: readonly Trip[];
  allPhotos: readonly PhotoMeta[];
  /** 이 날 사진만 정리해요 (여행 중 "오늘 사진 정리") */
  scopeDate?: LocalDate;
  /** 열자마자 사진 고르기 창을 열어요 (책장 버튼에서, 이미 허용한 기기만) */
  autoPick?: boolean;
  /** 기기 기준 오늘 (새 여행 폼의 기본값) */
  today: LocalDate;
  /** discarded: 정리한 흐름을 저장하지 않고 닫았어요 (아무것도 만들거나 바꾸지 않았다고 알려요) */
  onClose: (discarded?: boolean) => void;
  /** 저장을 마쳤어요. stillOpen이 false면 저장 중에 화면이 닫혔어요(브라우저 뒤로 가기 등) → 다른 곳으로 옮기지 않아요 */
  onSaved: (result: SaveResult, stillOpen: boolean) => void;
}


const STEPS: { phase: FlowPhase[]; label: string }[] = [
  { phase: ['pick', 'analysing'], label: '사진 고르기' },
  { phase: ['preview'], label: '흐름 보기' },
  { phase: ['review'], label: '확인' },
  { phase: ['saving'], label: '저장' },
];

/**
 * 사진으로 여행 흐름 채우기 (전체 화면): 사진 고르기 → 분석(진행률·멈춤) → "이렇게 다니셨어요" 미리보기 → 애매한 것만 확인 → 저장.
 * 저장 전에는 아무것도 바꾸지 않아요. 닫기·Esc·뒤로 가기는 저장하지 않고 다이어리로 돌아가요.
 */
export default function PhotoFlowScreen({ trip, trips, allPhotos, scopeDate, today, autoPick, onClose, onSaved }: PhotoFlowScreenProps) {
  const store = useStore();
  const preferences = usePreferences();
  const [thresholds] = useState(() => thresholdsFromPreferences(preferences.photoMatch));
  const session = useFlowSession({ trip, trips, allPhotos, thresholds });
  const { phase, setPhase, edited, flow } = session;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [consentOpen, setConsentOpen] = useState(false);
  const [declined, setDeclined] = useState(false);
  /** 앱 사진 선택기가 오류·바쁨·응답 없음으로 끝났을 때의 안내 (거절과 달라요) */
  const [pickFailure, setPickFailure] = useState<string | null>(null);
  /** 이번에 고른 사진 (저장이 끝나면 놓아줘요) */
  const pickedRef = useRef<File[]>([]);
  const [confirmClose, setConfirmClose] = useState(false);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [noTimeDate, setNoTimeDate] = useState<LocalDate | ''>('');
  const [draft, setDraft] = useState<NewTripDraft | null>(null);
  /** 촬영 시각이 없어 기간을 못 찾은 새 여행: 날짜·도시를 직접 정해요 (null이면 아직 열지 않음) */
  const [manual, setManual] = useState<ManualTripDraft | null>(null);
  /** 시각 없는 사진마다 고른 날 (빈 값 = 담지 않기). 없는 사진은 위의 "모든 사진을 담을 날"을 따라요 */
  const [noTimeDates, setNoTimeDates] = useState<Record<string, LocalDate | ''>>({});
  const [tripErrors, setTripErrors] = useState<Record<string, string | undefined>>({});
  const [saved, setSaved] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  /** 아직 허용하지 않은 채 끌어다 놓은 사진 (안내를 먼저 보여요) */
  const [dropped, setDropped] = useState<File[] | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 전체 화면은 모달 대화상자로 열어요 (뒤 화면은 비활성, Esc는 닫기). 닫힐 때 연 곳으로 포커스가 돌아가요(셸이 본문으로).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  // 단계가 바뀌면 제목으로 포커스를 옮겨 화면 읽기 프로그램이 새 단계를 읽어요
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    dialogRef.current?.querySelector(`.${styles.body}`)?.scrollTo?.({ top: 0 });
  }, [phase]);

  const suggested = flow?.suggestedTrip;
  useEffect(() => {
    if (!trip && suggested && !draft) setDraft(defaultDraft(suggested));
  }, [trip, suggested, draft]);

  const onlyDate = scopeDate && !includeOthers ? scopeDate : undefined;
  /** 새 여행인데 모든 사진에 촬영 시각이 없어 기간을 찾지 못했어요 → 날짜와 도시를 직접 정해요 */
  const needsManual = !trip && !!flow && !suggested && flow.noTimePhotoIds.length > 0;
  const manualOn = needsManual && manual !== null;
  const firstDate = trip?.startDate ?? suggested?.startDate ?? flow?.days[0]?.date ?? today;
  const dates = useMemo<LocalDate[]>(() => {
    if (trip) return tripDates(trip);
    if (manualOn) return manualDates(manual);
    if (suggested && suggested.startDate <= suggested.endDate) return eachDate(suggested.startDate, suggested.endDate).slice(0, 120);
    return (flow?.days ?? []).map((day) => day.date);
  }, [trip, suggested, flow, manualOn, manual]);
  // 직접 정한 기간이 바뀌면 기간 밖 날짜는 버리고, 아직 안 고른 사진은 첫날에 담아요(사용자가 사진마다 바꿀 수 있어요)
  const bulkNoTimeDate: LocalDate | '' = manualOn ? (noTimeDate && dates.includes(noTimeDate) ? noTimeDate : (dates[0] ?? '')) : noTimeDate;
  const ownNoTimeDates = useMemo(() => {
    const out: Record<string, LocalDate | ''> = {};
    for (const [id, date] of Object.entries(noTimeDates)) if (date === '' || dates.includes(date)) out[id] = date;
    return out;
  }, [noTimeDates, dates]);

  const review = useMemo(() => (edited ? pendingReview(edited, { answered: session.answered, lateNightMode: session.lateNightMode, deviceOffsets: session.deviceOffsets }) : []), [edited, session.answered, session.lateNightMode, session.deviceOffsets]);
  const plan = useMemo(() => (edited ? buildSavePlan(edited, trip, { visits: session.visits, noTimeDate: bulkNoTimeDate || undefined, noTimeDates: ownNoTimeDates, onlyDate }) : null), [edited, trip, session.visits, bulkNoTimeDate, ownNoTimeDates, onlyDate]);
  const hints = useMemo(() => new Map((flow?.deviceHints ?? []).map((hint) => [hint.device, hint.evidence])), [flow]);
  const firstPhotoOf = useCallback((stopId: string) => edited?.flow.days.flatMap((day) => day.stops).find((stop) => stop.id === stopId)?.photoIds[0], [edited]);

  const locationSummary = useMemo(() => summarizeLocations(session.items), [session.items]);
  const failed = session.items.filter((item) => item.state === 'failed');
  const duplicates = session.items.filter((item) => item.duplicateOf);
  const otherDays = scopeDate && edited ? edited.flow.days.filter((day) => day.date !== scopeDate).reduce((sum, day) => sum + day.stops.reduce((acc, stop) => acc + stop.photoIds.length, 0) + day.dayOnlyPhotoIds.length, 0) : 0;
  const shownDays = edited ? edited.flow.days.filter((day) => !onlyDate || day.date === onlyDate) : [];
  const stopCount = shownDays.reduce((sum, day) => sum + day.stops.length, 0);
  const saveCount = plan?.photos.length ?? 0;

  // ───── 사진 고르기 ─────
  const startSession = session.start;
  const pickNow = useCallback(() => {
    setPickFailure(null);
    void photoPlatform.pick().then(
      (files) => {
        if (files.length > 0) pickedRef.current = files;
        startSession(files);
      },
      (error: unknown) => {
        const message = pickFailureMessage(error);
        if (message) setPickFailure(message);
        else setDeclined(true);
      },
    );
  }, [startSession]);
  // 책장의 "사진으로 여행 만들기"를 누르면 같은 누름(사용자 동작)으로 바로 고르기 창을 열어요. 이미 허용한 기기에서만 (아니면 안내가 있는 고르기 화면)
  const autoPickedRef = useRef(false);
  useEffect(() => {
    if (!autoPick || autoPickedRef.current) return;
    autoPickedRef.current = true;
    if (phase === 'pick' && preferences.permissions.photos === 'granted' && navigator.userActivation?.isActive) pickNow();
    // 처음 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const requestPick = () => {
    if (preferences.permissions.photos === 'granted') pickNow();
    else setConsentOpen(true);
  };
  // 시험(FILES_PICK_TRIAL): 파일 앱에서 고르기. 동의는 '사진 고르기'와 같고, 고른 파일은 끌어다 놓은 사진처럼 session.start로 가요
  const filesTrialRef = useRef(false);
  const pickFilesNow = () => {
    void pickFromFiles().then(session.start, () => setDeclined(true));
  };
  const requestFilesPick = () => {
    if (preferences.permissions.photos === 'granted') pickFilesNow();
    else {
      filesTrialRef.current = true;
      setConsentOpen(true);
    }
  };
  const setPhotoPermission = (value: 'granted' | 'denied') => store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: value } }));
  const onDrop = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer) || phase !== 'pick') return;
    event.preventDefault();
    setDragging(false);
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length === 0) return;
    // 놓은 사진만 읽어요. 아직 허용하지 않았으면(거절했어도) 무엇을 읽는지 먼저 보여 주고, 받아들이면 그 사진만 정리해요
    if (preferences.permissions.photos === 'granted') session.start(files);
    else {
      setDropped(files);
      setConsentOpen(true);
    }
  };

  // ───── 닫기 ─────
  const hasWork = (phase === 'preview' || phase === 'review') && session.usable.length > 0;
  /** "계속 정리하기"·Esc로 닫기 확인을 거두면 뒤로 버튼으로 포커스를 돌려요 */
  const keepEditing = () => {
    setConfirmClose(false);
    requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLButtonElement>('[data-flow-back]')?.focus());
  };
  const requestClose = () => {
    if (phase === 'saving') return;
    if (phase === 'analysing') session.stopAnalysis();
    if (hasWork && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose(hasWork);
  };

  // ───── 저장 ─────
  const save = async () => {
    if (savingRef.current || !plan || !edited) return;
    let newTrip: Trip | undefined;
    if (!trip) {
      const meta = { id: newId('tr'), nowIso: getNow().toISOString(), today };
      const result = manualOn ? tripFromManual(manual, meta) : suggested && draft ? tripFromSuggestion(suggested, draft, meta) : null;
      if (!result) return;
      if (!result.ok) {
        setTripErrors(result.errors);
        setPhase('preview');
        const field = manualOn ? (result.errors.destinations ? 'flow-manual-city' : result.errors.dates ? 'flow-manual-start' : 'flow-trip-name') : 'flow-trip-name';
        requestAnimationFrame(() => document.getElementById(field)?.focus());
        return;
      }
      newTrip = result.trip;
    }
    savingRef.current = true;
    setSaveError(null);
    setSaved(0);
    const back = phase;
    setPhase('saving');
    let result: SaveResult;
    try {
      result = await saveFlow({ store, trip, newTrip, plan, items: session.items, resolved: flow?.resolved ?? [], onProgress: (done) => mountedRef.current && setSaved(done) });
    } catch {
      savingRef.current = false;
      if (!mountedRef.current) return;
      setPhase(back);
      setSaveError('저장하지 못했어요. 고른 사진과 기기의 원본은 그대로예요. 다시 시도해 주세요.');
      return;
    }
    // 저장이 끝났으니 앱이 고른 사본을 지우게 해요(웹에서 고른 파일은 아무 일 없어요). 못 해도 저장 결과는 그대로예요.
    try {
      photoPlatform.release(pickedRef.current);
    } catch {
      /* 앱이 다음 고르기·시작 때 지워요 */
    }
    pickedRef.current = [];
    onSaved(result, mountedRef.current);
  };

  const saveLabel = trip ? `사진 ${saveCount}장 저장` : '이 여행 만들기';
  const title =
    phase === 'pick' ? (trip ? (scopeDate ? '오늘 사진 정리' : '사진으로 흐름 채우기') : '사진으로 여행 만들기')
    : phase === 'analysing' ? '사진 살펴보는 중'
    : phase === 'preview' ? '이렇게 다니셨어요'
    : phase === 'review' ? '애매한 것만 확인해요'
    : '저장하는 중';

  const footer =
    phase === 'pick' ? (
      <Button variant="quiet" onClick={requestClose}>
        닫기
      </Button>
    ) : phase === 'analysing' ? (
      <>
        <Button variant="quiet" onClick={() => onClose()}>
          취소
        </Button>
        <Button onClick={session.stopAnalysis}>여기까지만 보기</Button>
      </>
    ) : phase === 'preview' ? (
      <>
        <Button variant="quiet" icon={RotateCcw} onClick={() => setPhase('pick')}>
          사진 다시 고르기
        </Button>
        {review.length > 0 ? (
          <Button variant="primary" onClick={() => setPhase('review')} disabled={saveCount === 0}>
            확인할 것 {review.length}개 보기
          </Button>
        ) : (
          <Button variant="primary" icon={Check} onClick={() => void save()} disabled={saveCount === 0}>
            {saveLabel}
          </Button>
        )}
      </>
    ) : phase === 'review' ? (
      <>
        <Button variant="quiet" icon={ArrowLeft} onClick={() => setPhase('preview')}>
          흐름으로 돌아가기
        </Button>
        <Button variant="primary" icon={Check} onClick={() => void save()} disabled={saveCount === 0}>
          {saveLabel}
        </Button>
      </>
    ) : null;

  const currentStep = STEPS.findIndex((step) => step.phase.includes(phase));

  return (
    <dialog
      ref={dialogRef}
      className={styles.screen}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (confirmClose) keepEditing();
        else requestClose();
      }}
      onDragOver={(event) => {
        if (phase === 'pick' && isFileDrag(event.dataTransfer)) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className={styles.frame} inert={confirmClose}>
        <header className={styles.top}>
          <IconButton data-flow-back="" icon={ArrowLeft} label={phase === 'saving' ? '저장 중에는 닫을 수 없어요' : '저장하지 않고 돌아가기'} onClick={requestClose} disabled={phase === 'saving'} variant="bare" />
          <div className={styles.topText}>
            <h2 className={styles.title} id={titleId} ref={headingRef} tabIndex={-1}>
              {title}
            </h2>
            <p className={styles.topSub}>
              {trip ? <span className="display">{trip.name}</span> : '새 여행'}
              {scopeDate ? ` · ${formatMonthDayWeek(scopeDate)}` : ''}
            </p>
          </div>
          <ol className={styles.steps} aria-label="단계">
            {STEPS.map((step, index) => (
              <li key={step.label} className={cx(styles.step, index === currentStep && styles.stepOn, index < currentStep && styles.stepDone)} aria-current={index === currentStep ? 'step' : undefined}>
                <span aria-hidden="true">{index + 1}</span>
                {step.label}
              </li>
            ))}
          </ol>
        </header>

        <div className={styles.body}>
          {saveError ? <Note tone="error">{saveError}</Note> : null}

          {phase === 'pick' ? (
            <div className={cx(styles.pick, dragging && styles.pickDragging)}>
              <SampleBoard />
              <span className={styles.pickIcon} aria-hidden="true">
                <Icon icon={ImagePlus} size={28} />
              </span>
              <p className={styles.pickLead}>
                {trip
                  ? scopeDate
                    ? `${formatMonthDayWeek(scopeDate)}에 찍은 사진을 골라 주세요. 머문 곳과 이동을 시간순으로 묶어 보여 드려요.`
                    : '여행 사진을 한꺼번에 골라 주세요. 머문 곳과 이동을 하루씩 시간순으로 묶어 보여 드려요.'
                  : '아직 여행이 없어도 괜찮아요. 사진의 촬영 시각과 위치로 여행 기간·여행지·흐름을 먼저 제안해 드려요.'}
              </p>
              <ul className={styles.pickList}>
                <li>분석은 이 기기 안에서만 해요. 사진은 서버로 올라가지 않아요.</li>
                <li>저장하기 전에 흐름을 보여 드리고, 애매한 것만 물어봐요.</li>
                <li>확실한 것만 장소에 자동으로 이어요. 나머지는 고른 대로 담아요.</li>
                <li>위치 정보가 없는 사진은 찍은 시각만 보고 순서대로 놓아요.</li>
              </ul>
              <p className={styles.pickLimit}>
                <strong>한 번에 최대 {photoPlatform.maxBatch}장</strong>까지 고를 수 있어요. 더 많으면 저장한 뒤 &lsquo;사진 고르기&rsquo;로 이어서 골라 주세요. 이미 가져온 사진은 다시 담지 않아요.
              </p>
              <Button variant="primary" icon={ImagePlus} onClick={requestPick}>
                사진 고르기
              </Button>
              <p className={styles.small}>
                <Icon icon={Upload} size={13} /> 사진 파일을 여기에 끌어다 놓아도 돼요.
              </p>
              {FILES_PICK_TRIAL ? (
                <div className={styles.trialBox}>
                  <Button variant="quiet" icon={FolderOpen} onClick={requestFilesPick}>
                    파일 앱에서 고르기 (위치 유지 시험)
                  </Button>
                  <p className={styles.small}>안드로이드에서 사진 위치가 빠질 때 시험해 보세요. 파일 앱의 카메라 폴더(DCIM › Camera)에서 골라 주세요.</p>
                </div>
              ) : null}
              {pickFailure ? <Note tone="warn">{pickFailure}</Note> : null}
              {declined ? <Note>사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요. 마음이 바뀌면 &lsquo;사진 고르기&rsquo;를 다시 눌러 주세요.</Note> : null}
              {trip ? <SharedPhotoLine tripId={trip.id} /> : null}
            </div>
          ) : null}

          {phase === 'analysing' ? (
            <div className={styles.progressBox}>
              {session.overflow > 0 ? <Note tone="warn">한 번에 {photoPlatform.maxBatch}장까지 봐요. 앞의 {photoPlatform.maxBatch}장만 살펴보고, 나머지 {session.overflow}장은 저장한 뒤 다시 골라 주세요.</Note> : null}
              <p className={styles.progressText}>
                사진 살펴보는 중 {Math.min(session.analysed + 1, session.items.length)} / {session.items.length}
              </p>
              <p className="sr-only" aria-live="polite">
                사진 살펴보는 중 {progressStep(session.analysed, session.items.length)}%
              </p>
              <progress className={styles.progress} max={Math.max(1, session.items.length)} value={session.analysed} aria-label="분석 진행" />
              <p className={styles.small}>촬영 시각·위치(GPS)·기기 이름(카메라·휴대폰 기종)을 읽어요. &lsquo;여기까지만 보기&rsquo;를 누르면 지금까지 본 사진으로 흐름을 보여 드려요.</p>
              <PhotoPrivacyNote />
            </div>
          ) : null}

          {(phase === 'preview' || phase === 'review') && edited && flow ? (
            <>
              <div className={styles.summary} aria-label="분석 결과">
                <Chip variant="pink">사진 {flowPhotoCount(edited.flow)}장</Chip>
                <Chip>
                  {shownDays.length}일 · {stopCount}곳
                </Chip>
                {flow.stats.total > flow.stats.withGps ? <Chip>위치 없음 {flow.stats.total - flow.stats.withGps}</Chip> : null}
                {flow.outsidePhotoIds.length > 0 ? <Chip variant="dashed">여행 기간 밖 {flow.outsidePhotoIds.length}</Chip> : null}
                {flow.noTimePhotoIds.length > 0 ? <Chip variant="dashed">촬영 시각 없음 {flow.noTimePhotoIds.length}</Chip> : null}
                {duplicates.length > 0 ? <Chip variant="dashed">이미 가져온 사진 {duplicates.length}</Chip> : null}
                {failed.length > 0 ? <Chip variant="warn">열지 못함 {failed.length}</Chip> : null}
              </div>
              {/* 위치 없는 사진이 많으면 막지 않는 안내 (확인 단계에서는 감추되 닫기 상태는 남겨요) */}
              <LocationNotice summary={locationSummary} newTrip={!trip} hidden={phase !== 'preview'} />

              {phase === 'preview' ? (
                <>
                  {!trip && needsManual ? (
                    <ManualTripPanel
                      draft={manual}
                      errors={tripErrors}
                      dates={dates}
                      photoIds={flow.noTimePhotoIds}
                      picked={session.items.length}
                      saveCount={saveCount}
                      thumbs={session.thumbs}
                      names={new Map(session.items.map((item) => [item.id, item.fileName]))}
                      bulkDate={bulkNoTimeDate}
                      ownDates={ownNoTimeDates}
                      skipped={{ failed: failed.length, duplicates: duplicates.length }}
                      onOpen={() => {
                        setManual(emptyManualDraft());
                        requestAnimationFrame(() => document.getElementById('flow-manual-city')?.focus());
                      }}
                      onDraft={(next) => {
                        setManual(next);
                        setTripErrors({});
                      }}
                      onBulkDate={(date) => {
                        setNoTimeDate(date);
                        setNoTimeDates({});
                      }}
                      onPhotoDate={(id, date) => setNoTimeDates((current) => ({ ...current, [id]: date }))}
                    />
                  ) : !trip ? (
                    <NewTripPanel suggested={suggested} draft={draft} errors={tripErrors} onDraft={(next) => { setDraft(next); setTripErrors({}); }} />
                  ) : null}
                  {failed.length > 0 ? (
                    <Note tone="warn">
                      열지 못한 사진: {failed.slice(0, 3).map((item) => item.fileName).join(', ')}
                      {failed.length > 3 ? ` 외 ${failed.length - 3}장` : ''}. {failed[0]?.failure?.message}
                    </Note>
                  ) : null}
                  {duplicates.length > 0 ? <p className={styles.small}>이미 가져온 사진 {duplicates.length}장은 빼고 정리했어요.</p> : null}
                  {flow.outsidePhotoIds.length > 0 ? <p className={styles.small}>여행 기간 밖에 찍은 사진 {flow.outsidePhotoIds.length}장은 이번에 담지 않아요.</p> : null}
                  {scopeDate && otherDays > 0 ? (
                    <Note>
                      <span className={styles.noteRow}>
                        오늘이 아닌 날 사진이 {otherDays}장 있어요.
                        <label className={styles.check}>
                          <input type="checkbox" checked={includeOthers} onChange={(event) => setIncludeOthers(event.target.checked)} />
                          다른 날 사진도 함께 담기
                        </label>
                      </span>
                    </Note>
                  ) : null}
                  {flow.noTimePhotoIds.length > 0 && dates.length > 0 && !needsManual ? (
                    <SelectField
                      label={`촬영 시각 없는 사진 ${flow.noTimePhotoIds.length}장을 담을 날`}
                      value={noTimeDate}
                      options={[{ value: '', label: '담지 않기' }, ...dates.map((date) => ({ value: date, label: formatMonthDayWeek(date) }))]}
                      onChange={(value) => setNoTimeDate(value)}
                      className={styles.inlineSelect}
                    />
                  ) : null}
                  {session.ops.length > 0 ? (
                    <div>
                      <Button size="sm" variant="quiet" icon={Undo2} onClick={session.undoOp}>
                        방금 고친 것 되돌리기
                      </Button>
                    </div>
                  ) : null}
                  <FlowPreview edited={edited} trip={trip} firstDate={firstDate} dates={dates} thumbs={session.thumbs} visits={session.visits} onVisit={session.setVisit} onOp={session.addOp} onlyDate={onlyDate} />
                </>
              ) : (
                <FlowReview
                  items={review}
                  thumbs={session.thumbs}
                  firstPhotoOf={firstPhotoOf}
                  hints={hints}
                  actions={{ answer: session.answer, onOp: session.addOp, setLateNightMode: session.setLateNightMode, setDeviceOffset: session.setDeviceOffset }}
                />
              )}
              {plan && (plan.skipped.noTime > 0 || plan.skipped.otherDays > 0) ? (
                <p className={styles.small}>
                  저장하면 사진 {plan.photos.length}장을 담아요
                  {plan.visits.length > 0 ? ` · 방문 기록 ${plan.visits.length}개를 새로 남겨요` : ''}.
                </p>
              ) : null}
            </>
          ) : null}

          {phase === 'saving' ? (
            <div className={styles.progressBox}>
              <p className={styles.progressText}>
                사진을 안전하게 저장하는 중… {saved} / {saveCount}
              </p>
              <p className="sr-only" aria-live="polite">
                사진 저장 {progressStep(saved, saveCount)}%
              </p>
              <progress className={styles.progress} max={Math.max(1, saveCount)} value={saved} aria-label="저장 진행" />
            </div>
          ) : null}
        </div>

        {footer ? <footer className={styles.foot}>{footer}</footer> : null}
      </div>

      {confirmClose ? (
        <div className={styles.confirm} role="alertdialog" aria-modal="true" aria-labelledby={`${titleId}-confirm`}>
          <p id={`${titleId}-confirm`}>정리한 흐름을 저장하지 않고 닫을까요? 고른 사진은 그대로예요.</p>
          <div className={styles.answerRow}>
            <Button autoFocus onClick={keepEditing}>
              계속 정리하기
            </Button>
            <Button variant="danger" onClick={() => onClose(true)}>
              저장하지 않고 닫기
            </Button>
          </div>
        </div>
      ) : null}

      <PhotoConsentDialog
        open={consentOpen}
        dropped={dropped?.length}
        onAccept={() => {
          setConsentOpen(false);
          setDeclined(false);
          setPhotoPermission('granted');
          // 끌어다 놓은 사진이 있으면 그 사진만, 아니면 고르기 창
          const filesTrial = filesTrialRef.current;
          filesTrialRef.current = false;
          if (dropped) session.start(dropped);
          else if (filesTrial) pickFilesNow();
          else pickNow();
          setDropped(null);
        }}
        onDecline={() => {
          setConsentOpen(false);
          setDeclined(true);
          setDropped(null);
          filesTrialRef.current = false;
          setPhotoPermission('denied');
        }}
      />
    </dialog>
  );
}

function NewTripPanel({ suggested, draft, errors, onDraft }: { suggested: SuggestedTrip | undefined; draft: NewTripDraft | null; errors: Record<string, string | undefined>; onDraft: (draft: NewTripDraft) => void }) {
  if (!suggested) {
    return <Note tone="warn">사진에 촬영 시각이 없어 여행 기간을 알 수 없어요. 여행을 먼저 만든 뒤 사진을 가져와 주세요.</Note>;
  }
  const removed = draft?.removed ?? [];
  const destinations = keptSuggestions(suggested, removed);
  const origin = possibleOrigin(suggested, removed);
  const canRemove = !!draft && destinations.length > 1;
  return (
    <section className={styles.newTrip} aria-labelledby="flow-new-trip">
      <h3 className={styles.sectionTitle} id="flow-new-trip">
        사진으로 찾은 여행
      </h3>
      <dl className={styles.facts}>
        <div>
          <dt>기간</dt>
          <dd>{formatRange(suggested.startDate, suggested.endDate)}</dd>
        </div>
        <div className={styles.factsWide}>
          <dt>여행지</dt>
          <dd>
            {destinations.length > 0 ? (
              <ul className={styles.destList} aria-label="제안 여행지">
                {destinations.map((item) => (
                  <li key={item.name} className={styles.destItem}>
                    <span className="display">{item.name}</span>
                    {item.name === origin ? <span className={styles.destHint}>출발지일 수 있어요</span> : null}
                    {canRemove ? <IconButton icon={X} size="sm" variant="bare" label={`${item.name} 여행지에서 빼기`} onClick={() => draft && onDraft(removeSuggested(suggested, draft, item.name))} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              '사진 위치로 찾지 못했어요'
            )}
          </dd>
        </div>
        <div>
          <dt>시간대</dt>
          <dd>{suggested.timezone}</dd>
        </div>
      </dl>
      {draft ? (
        <div className={styles.newTripFields}>
          <TextField id="flow-trip-name" label="여행 이름" value={draft.name} onChange={(name) => onDraft({ ...draft, name })} error={errors.name} autoComplete="off" />
          {destinations.length === 0 ? <TextField label="여행지 (도시)" value={draft.city} onChange={(city) => onDraft({ ...draft, city })} error={errors.destinations} placeholder="예: 도쿄" autoComplete="off" /> : null}
        </div>
      ) : null}
      {errors.dates ? <Note tone="error">{errors.dates}</Note> : null}
      {errors.timezone || errors.form ? <Note tone="error">{errors.timezone ?? errors.form}</Note> : null}
    </section>
  );
}

interface ManualTripPanelProps {
  draft: ManualTripDraft | null;
  errors: Record<string, string | undefined>;
  /** 직접 정한 기간의 날짜 (기간이 아직 맞지 않으면 빈 목록) */
  dates: readonly LocalDate[];
  /** 촬영 시각 없는 사진 */
  photoIds: readonly string[];
  /** 고른 사진 수 (열지 못한 사진·이미 가져온 사진 포함) */
  picked: number;
  /** 저장하면 담을 사진 수 */
  saveCount: number;
  thumbs: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
  bulkDate: LocalDate | '';
  ownDates: Readonly<Record<string, LocalDate | ''>>;
  skipped: { failed: number; duplicates: number };
  onOpen: () => void;
  onDraft: (draft: ManualTripDraft) => void;
  onBulkDate: (date: LocalDate | '') => void;
  onPhotoDate: (id: string, date: LocalDate | '') => void;
}

/** 촬영 시각이 없어 기간을 찾지 못한 사진으로 새 여행: 고른 사진은 그대로 두고 기간·도시·사진마다 날짜를 직접 정해요 */
function ManualTripPanel({ draft, errors, dates, photoIds, picked, saveCount, thumbs, names, bulkDate, ownDates, skipped, onOpen, onDraft, onBulkDate, onPhotoDate }: ManualTripPanelProps) {
  // 적용 전 화면(경고 문구)을 그대로 두고, 그 아래에 직접 정하기 버튼(누르면 입력 칸)을 더해요
  const warning = <Note tone="warn">사진에 촬영 시각이 없어 여행 기간을 알 수 없어요. 여행을 먼저 만든 뒤 사진을 가져와 주세요.</Note>;
  if (!draft) {
    return (
      <div className={styles.manualIntro}>
        {warning}
        <Button variant="primary" icon={CalendarDays} onClick={onOpen}>
          날짜와 도시를 직접 정하기
        </Button>
      </div>
    );
  }
  const options = [{ value: '', label: '담지 않기' }, ...dates.map((date) => ({ value: date, label: formatMonthDayWeek(date) }))];
  const dateOf = (id: string): LocalDate | '' => (id in ownDates ? (ownDates[id] ?? '') : bulkDate);
  const undated = photoIds.filter((id) => !dateOf(id)).length;
  return (
    <>
    {warning}
    <section className={styles.newTrip} aria-labelledby="flow-manual-trip">
      <h3 className={styles.sectionTitle} id="flow-manual-trip">
        날짜와 도시를 직접 정하기
      </h3>
      <p className={styles.small}>사진에 촬영 시각이 없어서 여행 기간과 사진마다 담을 날을 직접 골라 주세요. 저장하기 전에는 아무것도 만들지 않아요.</p>
      <div className={styles.newTripFields}>
        <TextField id="flow-manual-city" label="여행지 (도시)" value={draft.city} onChange={(city) => onDraft(setManualCity(draft, city))} error={errors.destinations} placeholder="예: 서울" autoComplete="off" />
        <TextField
          id="flow-manual-start"
          label="떠나는 날"
          type="date"
          value={draft.startDate}
          onChange={(startDate) => onDraft({ ...draft, startDate, endDate: draft.endDate && draft.endDate >= startDate ? draft.endDate : startDate })}
          error={errors.dates}
        />
        <TextField id="flow-manual-end" label="돌아오는 날" type="date" value={draft.endDate} min={draft.startDate || undefined} onChange={(endDate) => onDraft({ ...draft, endDate })} />
        <TextField id="flow-trip-name" label="여행 이름" value={draft.name} onChange={(name) => onDraft({ ...draft, name, nameTouched: true })} error={errors.name} placeholder="예: 서울 여행" autoComplete="off" />
      </div>
      {dates.length > 0 ? (
        <>
          <SelectField label={`사진 ${photoIds.length}장을 담을 날 (한꺼번에)`} value={bulkDate} options={options} onChange={(value) => onBulkDate(value)} className={styles.inlineSelect} />
          <ul className={styles.manualPhotos} aria-label="사진마다 담을 날">
            {photoIds.map((id, index) => {
              const name = names.get(id) ?? `사진 ${index + 1}`;
              const thumb = thumbs.get(id);
              return (
                <li key={id} className={styles.manualPhoto}>
                  {thumb ? <img src={thumb} alt="" className={styles.manualThumb} /> : <span className={styles.manualThumb} aria-hidden="true" />}
                  <SelectField label={`${name} 담을 날`} value={dateOf(id)} options={options} onChange={(value) => onPhotoDate(id, value)} className={styles.manualSelect} />
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className={styles.small}>떠나는 날과 돌아오는 날을 고르면 사진마다 담을 날을 정할 수 있어요.</p>
      )}
      <p className={styles.manualCount} aria-live="polite">
        고른 사진 {picked}장 · 날짜를 정해 담을 사진 {saveCount}장
      </p>
      {picked !== saveCount ? (
        <ul className={styles.manualReasons}>
          {undated > 0 ? <li>날짜를 정하지 않은 {undated}장은 이번에 담지 않아요.</li> : null}
          {skipped.duplicates > 0 ? <li>이미 가져온 {skipped.duplicates}장은 다시 담지 않아요.</li> : null}
          {skipped.failed > 0 ? <li>열지 못한 {skipped.failed}장은 담을 수 없어요.</li> : null}
        </ul>
      ) : null}
    </section>
    </>
  );
}
