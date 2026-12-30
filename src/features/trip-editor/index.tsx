import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowRight, ChevronDown, Trash2, X } from 'lucide-react';
import { useAppState, useCollabActions, usePhotos, useNow, useStore, useTrip, useTripAccess } from '@/data/hooks';
import { addDays, countDays, dateInTimeZone, deviceTimeZone, formatFullDate, weekdayKo } from '@/domain/date';
import { zoneLabel } from '@/domain/zoneLabel';
import { expensesWith } from '@/domain/expenses';
import { tripToday } from '@/domain/trip';
import { COMPANION_STYLES, TRIP_THEMES, type Place, type Trip, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { Button, Card, Chip, Cover, Dialog, EmptyState, LinkButton, Note, PageHeader, SelectField, Skeleton, TextField, cx, useToast } from '@/ui';
import { usePhoneWidth } from '@/features/plan/usePhoneWidth';
import { useLeaveGuard } from './useLeaveGuard';
import { EditFlowBar, editFlowHref } from '@/features/shared/EditFlowBar';
import { InviteSuggestion, inviteAfterCreate, isInviteEmail, useCompanionHint } from '@/features/collab/InviteSuggestion';
import { LeaveTripButton } from '@/features/collab/LeaveTripDialog';
import { SharedDeleteDialog } from '@/features/collab/SharedDeleteDialog';
import { PresenceCell, PresenceScope } from '@/features/collab-presence';
import { fieldPath } from '@/domain/collab';
import { CompanionDialog } from './CompanionDialog';
import { DestinationField } from './DestinationField';
import { RangeCalendar } from './RangeCalendar';
import { FlightRow, datesFromFlights, parsePendingFlights, withPendingFlights } from './FlightRow';
import {
  DETAIL_FIELDS,
  type FormErrors,
  type FormField,
  type RangeSelection,
  type TripForm,
  addToForm,
  renameCompanion,
  savedCompanion,
  takenNames,
  applyDestinations,
  draftKey,
  emptyForm,
  firstInvalid,
  formFromTrip,
  formsEqual,
  outsideMessage,
  outsideRangeCounts,
  parseDraft,
  parseTrip,
  formToTrip,
  prefillForm,
  sanitizeBudget,
  serializeDraft,
  timezoneOptions,
  validateForm,
} from './model';
import styles from './editor.module.css';
import { EditorHead } from './Head';
import { TripPreview } from './Preview';
import { useWideEditor } from './useWideEditor';
import { PopularCities } from './PopularCities';
import { useFlag, useSkin } from '@/parts';

const FIELD_ID: Record<FormField, string> = {
  name: 'tf-name',
  destinations: 'tf-dest',
  dates: 'tf-dates',
  timezone: 'tf-tz',
  budget: 'tf-budget',
  lodging: 'tf-lodging',
  companions: 'tf-companion',
  form: 'tf-submit',
};

const BUILTIN_COVERS = [
  { value: '', label: '자동 그림' },
  { value: 'asset:/img/kyoto-a.webp', label: '교토 A' },
  { value: 'asset:/img/kyoto-b.webp', label: '교토 B' },
] as const;

function readDraft(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeDraft(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    /* 저장 공간을 쓸 수 없어도 화면은 그대로 동작해요 */
  }
}

const dateLabel = (date: string) => `${formatFullDate(date)} ${weekdayKo(date)}`;
const shortDate = (date: string) => `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`;

/** 여행 만들기(/trips/new)와 수정(/trips/:id/edit) 공용 화면 */
export default function TripEditorPage() {
  const { id } = useParams<{ id: string }>();
  const status = useAppState().status;
  const trip = useTrip(id);

  if (id && !trip) {
    if (status === 'loading') return <EditorSkeleton />;
    return (
      <>
        <PageHeader title="여행 수정" />
        <EmptyState
          title="여행을 찾을 수 없어요"
          body="삭제됐거나 이 기기에 없는 여행이에요. 저장된 다른 여행은 그대로예요."
          actions={<LinkButton to="/trips" variant="primary">내 여행으로</LinkButton>}
        />
      </>
    );
  }
  if (!id && status === 'loading') return <EditorSkeleton />;
  return <EditorForm key={id ?? 'new'} trip={trip ?? null} />;
}

function EditorSkeleton() {
  return (
    <div className={styles.page} aria-busy="true">
      <Skeleton height={28} width={160} style={{ marginBottom: 14 }} />
      <Skeleton height={520} style={{ borderRadius: 'var(--radius-card)' }} />
    </div>
  );
}

function EditorForm({ trip }: { trip: Trip | null }) {
  const store = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const now = useNow();
  const today = dateInTimeZone(now, deviceTimeZone());
  const photos = usePhotos(trip?.id);

  const key = draftKey(trip?.id ?? null);
  const base = trip?.updatedAt ?? null;

  const [seed] = useState(() => {
    const initial = trip ? formFromTrip(trip) : prefillForm(emptyForm(today), { city: params.get('city'), start: params.get('start'), end: params.get('end') });
    const restored = parseDraft(readDraft(key), base);
    return { initial, restored: restored && !formsEqual(restored, initial) ? restored : null };
  });
  const [form, setForm] = useState<TripForm>(seed.restored ?? seed.initial);
  const [restored, setRestored] = useState(seed.restored !== null);
  const [picking, setPicking] = useState(false);
  // 새 여행은 날짜를 고르기 전까지 범위를 미리 칠하지 않아요 (주소로 받은 날짜·이어 쓰는 글은 이미 고른 것으로 봐요)
  const [datesChosen, setDatesChosen] = useState(() => Boolean(trip) || params.has('start') || (seed.restored !== null && (seed.restored.startDate !== seed.initial.startDate || seed.restored.endDate !== seed.initial.endDate)));
  const [clamped, setClamped] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [schemaErrors, setSchemaErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [companionText, setCompanionText] = useState('');
  const [companionOpen, setCompanionOpen] = useState<string | null>(null);
  // 함께 편집: 새 여행에서 저장 뒤 초대할 이메일, 편집자 여부 (docs/design/collab.md 4장, 2-6)
  const [pendingInvites, setPendingInvites] = useState<string[]>([]);
  const collab = useCollabActions();
  const tripAccess = useTripAccess(trip?.id ?? null);
  const editorRole = tripAccess.role === 'editor' && Boolean(trip);
  // 소유자가 같이 쓰는 여행을 지우면 먼저 물어요 (혼자 쓰는 여행은 바로 지우고 되돌리기)
  const sharedOwned = Boolean(trip) && !editorRole && tripAccess.shared;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const companionHint = useCompanionHint(trip, companionText);

  const idRef = useRef(trip?.id ?? newId('trip'));
  // 새 여행: 저장 전에 적어 둔 항공편(저장할 때 일정에 함께 넣어요)
  // 작성 중 임시저장을 불러왔으면 그때 적어 둔 항공편도 함께 불러와요
  const [pendingFlights, setPendingFlights] = useState<Place[]>(() => (trip || !seed.restored ? [] : parsePendingFlights(readDraft(`${key}:flights`))));
  const lockRef = useRef(false);
  const doneRef = useRef(false); // 저장·취소·삭제 뒤에는 임시저장을 다시 쓰지 않아요

  // 임시저장: 처음 값과 같으면 지우고, 다르면 이 탭(sessionStorage)에 남겨요
  useEffect(() => {
    if (doneRef.current) return;
    writeDraft(key, formsEqual(form, seed.initial) ? null : serializeDraft(form, base));
  }, [form, key, base, seed.initial]);
  useEffect(() => {
    if (doneRef.current || trip) return;
    writeDraft(`${key}:flights`, pendingFlights.length > 0 ? JSON.stringify(pendingFlights) : null);
  }, [pendingFlights, key, trip]);

  // 폰에서 새 여행을 쓰는 동안 뒤로가기 막기(플래그 editor.leaveGuard): 첫 뒤로가기는 "저장하지 않고 나갈까요?" 창, 두 번째에 나가요
  const leaveGuardOn = useFlag('editor.leaveGuard');
  const phone = usePhoneWidth();
  const dirty = !formsEqual(form, seed.initial) || pendingFlights.length > 0;
  const guard = useLeaveGuard(leaveGuardOn && phone && !trip && dirty);

  const update = (patch: Partial<TripForm>) => setForm((current) => ({ ...current, ...patch }));
  const check = (): FormErrors => {
    const found = validateForm(form, { picking });
    if (!datesChosen && !found.dates) found.dates = '떠나는 날과 돌아오는 날을 달력에서 골라 주세요.';
    return found;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const errors = useMemo<FormErrors>(() => (submitted ? { ...check(), ...schemaErrors } : {}), [submitted, form, picking, datesChosen, schemaErrors]);
  const tzOptions = useMemo(() => timezoneOptions(form.timezone), [form.timezone]);
  const nights = countDays(form.startDate, form.endDate) - 1;
  // 새 디자인(새 여행 위쪽 조각이 새 디자인일 때)에서만 인기 도시 칸·아래 고정 줄을 붙여요
  const tripiEditor = useSkin('editor.head') === 'tripi' && !trip;
  const showPopular = useFlag('editor.popular') && tripiEditor;
  // 새 디자인: 돋보기 검색 칸 + "국기 + 지역 이름" 칩, 인기 도시 카드에도 국기(플래그 editor.flagChips)
  const flagChips = useFlag('editor.flagChips') && tripiEditor;
  // 넓은 화면(1024px 이상)의 새 여행은 두 칸: 아래 고정 줄 대신 오른쪽 칸의 버튼을 써요(분홍 버튼은 하나만)
  const wide = useWideEditor();
  const twoCol = tripiEditor && wide;
  const stickyBar = useFlag('editor.stickyBar') && tripiEditor && !twoCol;
  const popularMonth = Number((datesChosen ? form.startDate : today).slice(5, 7));
  const outside = useMemo(() => (trip ? outsideRangeCounts(trip, form.startDate, form.endDate) : null), [trip, form.startDate, form.endDate]);
  const coverOptions = useMemo(() => [...BUILTIN_COVERS, ...photos.slice(0, 8).map((photo, index) => ({ value: `photo:${photo.id}`, label: `다이어리 사진 ${index + 1}` }))], [photos]);

  // 지난 여행은 다이어리에서 관리해요: 저장·취소·삭제 뒤 다이어리로 돌아가요 (내 여행에는 다가오는·여행 중만 보여요)
  const homeOf = (target: Trip): string => (tripToday(target, now) > target.endDate ? '/diary' : '/trips');

  const finish = () => {
    doneRef.current = true;
    writeDraft(key, null);
    writeDraft(`${key}:flights`, null);
  };

  const focusField = (field: FormField | null) => {
    if (!field) return;
    if (DETAIL_FIELDS.includes(field)) flushSync(() => setDetailsOpen(true));
    const element = field === 'dates' ? document.querySelector<HTMLElement>('[data-date][tabindex="0"]') : document.getElementById(FIELD_ID[field]);
    element?.focus();
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  // 여행 계획의 날짜 칩에서 왔을 때(?focus=dates): 날짜 달력으로 바로 내려가 지금 고른 날에 포커스를 둬요
  const focusDates = params.get('focus') === 'dates' && Boolean(trip);
  useEffect(() => {
    if (!focusDates) return;
    const frame = requestAnimationFrame(() => focusField('dates'));
    return () => cancelAnimationFrame(frame);
    // 처음 열 때 한 번만 (focusField는 매번 새로 만들어져서 의존성에 넣지 않아요)
  }, [focusDates]);

  const onRange = (selection: RangeSelection) => {
    setForm((current) => ({ ...current, startDate: selection.start, endDate: selection.end }));
    setPicking(selection.picking);
    setDatesChosen(true);
    setClamped(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (lockRef.current) return;
    setSubmitted(true);
    setSchemaErrors({});
    const found = check();
    if (Object.keys(found).length > 0) {
      focusField(firstInvalid(found));
      return;
    }
    const parsed = parseTrip(form, trip, { id: idRef.current, nowIso: getNow().toISOString() });
    if (!parsed.ok) {
      setSchemaErrors(parsed.errors);
      focusField(firstInvalid(parsed.errors));
      return;
    }
    lockRef.current = true;
    setSaving(true);
    try {
      store.putTrip(trip ? parsed.trip : withPendingFlights(parsed.trip, pendingFlights, getNow().toISOString()));
    } catch {
      lockRef.current = false;
      setSaving(false);
      toast.error('저장하지 못했어요. 작성한 내용은 그대로 남아 있어요.');
      return;
    }
    finish();
    if (trip) {
      // 여행 수정 2단계: 1 시간 설정(여기) → 2 여행 계획 → 변경 저장
      toast.show({ message: '시간 설정을 저장했어요. 이어서 여행 계획을 다듬어 볼까요?' });
      navigate(editFlowHref(parsed.trip.id, 2));
    } else {
      // 다이어리 책장에서 왔으면(지난 여행 기록·사진으로 시작) 계획 대신 그 여행 다이어리로 이어가요
      const intent = params.get('intent');
      if (intent === 'photos') {
        toast.show({ message: '여행을 만들었어요. 사진을 골라 기록을 시작해요.' });
        navigate(`/diary?trip=${idRef.current}&import=1`, { replace: guard.takeGuard() });
      } else if (intent === 'memory') {
        toast.show({ message: '여행을 만들었어요. 그날의 이야기를 남겨 보세요.' });
        navigate(`/diary?trip=${idRef.current}`, { replace: guard.takeGuard() });
      } else {
        toast.show({ message: '여행을 만들었어요. 일정을 채워 보세요.' });
        navigate(`/plan?trip=${idRef.current}`, { replace: guard.takeGuard() });
      }
      if (pendingInvites.length > 0) void inviteAfterCreate(collab, idRef.current, pendingInvites, (message) => toast.show({ message }));
    }
  };

  const cancel = () => {
    finish();
    navigate(trip && homeOf(trip) === '/diary' ? `/diary?trip=${trip.id}` : '/trips', { replace: guard.takeGuard() });
  };

  const remove = () => {
    if (!trip) return;
    finish();
    const undo = store.removeTrip(trip.id);
    toast.undo(`“${trip.name}” 여행을 삭제했어요.`, undo);
    navigate(homeOf(trip));
  };

  const resetDraft = () => {
    setForm(seed.initial);
    setRestored(false);
    setPicking(false);
    setSubmitted(false);
    setPendingFlights([]);
    writeDraft(key, null);
  };

  // 입력창에서 Enter는 폼 제출 대신 막아요 (한글 조합 중 Enter 오작동 방지). 제출은 버튼으로.
  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const target = event.target as HTMLElement;
    if (event.key === 'Enter' && target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'radio') event.preventDefault();
  };

  const toggleTheme = (theme: string) => update({ themes: form.themes.includes(theme) ? form.themes.filter((item) => item !== theme) : [...form.themes, theme] });

  const addCompanionName = () => {
    // 이메일은 동행 이름(아바타)이 되지 않게 해요. 함께 편집 초대 제안이 따로 떠요
    if (isInviteEmail(companionText)) return;
    update(addToForm(form, companionText));
    setCompanionText('');
  };

  const dropCompanion = (name: string) => update({ companions: form.companions.filter((item) => item !== name) });
  /** 경비에 있는 사람은 바로 빼지 않고 물어요: 이름만 고치려던 것이면 정산이 틀어져요 */
  const pressCompanion = (name: string) => {
    if (spentBy(name) > 0) setCompanionOpen(name);
    else dropCompanion(name);
  };
  const spentBy = (name: string): number => {
    const saved = trip ? savedCompanion(form, trip, name) : undefined;
    return trip && saved ? expensesWith(trip, saved) : 0;
  };

  const restoredNote = restored ? (
    <Note>
      <span className={styles.noteRow}>
        작성하던 내용을 이어서 불러왔어요.
        <Button variant="quiet" size="sm" onClick={resetDraft}>
          처음 상태로
        </Button>
      </span>
    </Note>
  ) : null;

  const destinationField = <DestinationField id={FIELD_ID.destinations} destinations={form.destinations} onChange={(list) => setForm((current) => applyDestinations(current, list))} error={errors.destinations} search={flagChips} />;

  const nameField = (
    <PresenceCell path={trip ? fieldPath('trip', 'name') : null}>
    <TextField
      id={FIELD_ID.name}
      label="여행 이름"
      value={form.name}
      onChange={(value) => update({ name: value, nameTouched: true })}
      placeholder="예: 교토 가을 산책"
      autoComplete="off"
      error={errors.name}
      hint={`${form.name.trim().length}/60`}
      required
    />
    </PresenceCell>
  );

  const popular = showPopular ? <PopularCities month={popularMonth} destinations={form.destinations} onChange={(list) => setForm((current) => applyDestinations(current, list))} flags={flagChips} /> : null;

  // 항공편 한 줄: 누르면 왕복 항공편 팝업. 새 여행은 저장할 때 함께 들어가요
  const flightRow = (
    <FlightRow
      draft={trip ?? formToTrip(form, null, { id: idRef.current, nowIso: getNow().toISOString() })}
      // 기간을 아직 안 골랐으면 팝업의 날짜 목록이 오늘부터 120일을 보여 줘요
      dateRange={datesChosen ? undefined : { start: today, end: addDays(today, 119) }}
      existing={Boolean(trip)}
      pending={pendingFlights}
      compact={tripiEditor}
      onPending={(places) => {
        setPendingFlights(places);
        // 기간을 아직 안 골랐으면 가는 편·오는 편 출발 날짜로 채워요
        const guess = datesChosen ? null : datesFromFlights(places, { startDate: today, endDate: addDays(today, 119) });
        if (guess) onRange({ start: guess.start, end: guess.end, picking: false });
      }}
    />
  );

  const datesFieldset = (
    <fieldset className={styles.fieldset}>
      {tripiEditor ? (
        <legend className={cx(styles.legend, styles.tLegend)}>
          언제 가요?<span className={styles.tLegendHint}> · 떠나는 날과 돌아오는 날을 차례로 눌러요</span>
        </legend>
      ) : (
        <legend className={styles.legend}>여행 기간</legend>
      )}
      <div className={styles.summary} id={FIELD_ID.dates} aria-live="polite">
        <div>
          <span className={styles.summaryLabel}>떠나는 날</span>
          <strong>{datesChosen ? dateLabel(form.startDate) : '날짜를 골라 주세요'}</strong>
        </div>
        <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
        <div>
          <span className={styles.summaryLabel}>돌아오는 날</span>
          <strong>{!datesChosen ? '—' : picking ? '날짜를 눌러 주세요' : dateLabel(form.endDate)}</strong>
        </div>
        {datesChosen ? <span className={styles.badge}>{nights <= 0 ? '당일 · 1일' : `${nights}박 ${nights + 1}일`}</span> : null}
      </div>
      <RangeCalendar value={{ start: form.startDate, end: form.endDate, picking }} onChange={onRange} today={today} onClamp={() => setClamped(true)} invalid={Boolean(errors.dates)} empty={!datesChosen} />
      {clamped ? <Note tone="warn">한 여행은 최대 120일까지예요. 120일에 맞춰 골랐어요.</Note> : null}
      {errors.dates ? <Note tone="error">{errors.dates}</Note> : null}
      {outside && outside.total > 0 ? <Note tone="warn">{outsideMessage(outside)}</Note> : null}
    </fieldset>
  );

  const details = (
    <details className={styles.details} open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
      <summary className={styles.summaryToggle}>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
        스타일·세부 설정
        <span className={styles.optional}>선택</span>
      </summary>
      <div className={styles.detailsBody}>
        <div className={styles.group}>
          <p className={styles.groupLabel} id="tf-with">누구와 가나요</p>
          <div className={styles.chips} role="group" aria-labelledby="tf-with">
            {COMPANION_STYLES.map((item) => (
              <Chip key={item} selected={form.companionStyle === item} onClick={() => update({ companionStyle: form.companionStyle === item ? '' : item })}>
                {item}
              </Chip>
            ))}
          </div>
        </div>

        <div className={styles.group}>
          <p className={styles.groupLabel} id="tf-themes">여행 스타일</p>
          <div className={styles.chips} role="group" aria-labelledby="tf-themes">
            {TRIP_THEMES.map((item) => (
              <Chip key={item} selected={form.themes.includes(item)} onClick={() => toggleTheme(item)}>
                {item}
              </Chip>
            ))}
          </div>
        </div>

        <div className={styles.group}>
          <TextField
            id={FIELD_ID.companions}
            label="함께 가는 사람"
            value={companionText}
            onChange={setCompanionText}
            onEnter={addCompanionName}
            onBlur={() => companionText.trim() && addCompanionName()}
            placeholder="이름을 쓰고 Enter"
            hint={companionHint ?? '홈 화면에 동그란 아바타로 보여요.'}
            autoComplete="off"
            error={errors.companions}
          />
          <InviteSuggestion trip={trip} text={companionText} onClear={() => setCompanionText('')} pending={pendingInvites} onPendingChange={setPendingInvites} />
          {form.companions.length > 0 ? (
            <ul className={styles.chips} aria-label="함께 가는 사람 목록">
              {form.companions.map((name) => (
                <li key={name}>
                  <Chip variant="lime" icon={X} ariaLabel={`${name} 빼기`} onClick={() => pressCompanion(name)}>
                    {name}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className={styles.twoCol}>
          <TextField
            id={FIELD_ID.budget}
            label="예산 (원)"
            value={form.budget}
            onChange={(value) => update({ budget: sanitizeBudget(value) })}
            inputMode="numeric"
            autoComplete="off"
            placeholder="예: 1200000"
            error={errors.budget}
            hint={form.budget ? `₩${Number(form.budget).toLocaleString('ko-KR')}` : '숫자만 적어요.'}
          />
          <TextField id={FIELD_ID.lodging} label="숙소 이름" value={form.lodging} onChange={(value) => update({ lodging: value })} placeholder="숙소 이름이나 동네" autoComplete="off" error={errors.lodging} />
        </div>

        <SelectField
          id={FIELD_ID.timezone}
          label="여행지 시간대"
          value={form.timezone}
          onChange={(value) => update({ timezone: value, tzTouched: true })}
          options={tzOptions}
          hint={errors.timezone ?? '첫 도시를 고르면 자동으로 정해져요. 바꾸려면 목록에서 골라요.'}
        />

        <div className={styles.group}>
          <p className={styles.groupLabel} id="tf-cover">대표 이미지</p>
          <div className={styles.covers} role="radiogroup" aria-labelledby="tf-cover">
            {coverOptions.map((option) => (
              <label key={option.value || 'auto'} className={styles.coverOption}>
                <input type="radio" name="cover" className="sr-only" checked={form.cover === option.value} onChange={() => update({ cover: option.value })} />
                <span className={styles.coverThumb}>
                  <Cover src={option.value || undefined} seed={form.name || form.destinations[0]?.city || '여행'} variant="thumb" />
                </span>
                <span className={styles.coverLabel}>{option.label}</span>
              </label>
            ))}
          </div>
          {!trip ? <p className={styles.mutedNote}>여행을 만들고 다이어리에 사진을 담으면 여기서 대표 사진으로 고를 수 있어요.</p> : null}
        </div>
      </div>
    </details>
  );

  const formError = errors.form ? <Note tone="error">{errors.form}</Note> : null;

  const settingsLine = <p className={styles.settingsLine}>{[form.companionStyle || '동행 미정', zoneLabel(form.timezone, form.destinations, form.startDate)].join(' · ')}</p>;

  const cancelRow = stickyBar ? (
    <div className={styles.cancelRow}>
      <Button variant="quiet" size="sm" onClick={cancel}>
        취소
      </Button>
    </div>
  ) : null;

  // 분홍 "여행 만들기"(수정은 "다음")는 화면에 하나만: 넓은 화면의 새 여행은 오른쪽 칸, 좁은 화면은 아래 고정 줄
  const actions = (
    <div className={cx(styles.actions, stickyBar && styles.stickyBar, twoCol && styles.tSideActions)}>
      {stickyBar ? (
        <span className={styles.stickyPreview}>
          <strong>{form.name.trim() || '이름 없는 여행'}</strong>
          <span>{datesChosen && !picking ? `${shortDate(form.startDate)} – ${shortDate(form.endDate)} · ${nights <= 0 ? '당일' : `${nights}박 ${nights + 1}일`}` : '기간을 골라 주세요'}</span>
        </span>
      ) : null}
      {trip && editorRole ? (
        <LeaveTripButton trip={trip} label="이 여행에서 나가기" className={styles.deleteButton} />
      ) : trip ? (
        <Button variant="danger" icon={Trash2} onClick={sharedOwned ? () => setConfirmRemove(true) : remove} className={styles.deleteButton}>
          여행 삭제
        </Button>
      ) : null}
      {trip && sharedOwned ? (
        <SharedDeleteDialog
          trip={trip}
          open={confirmRemove}
          onClose={() => setConfirmRemove(false)}
          onConfirm={() => {
            setConfirmRemove(false);
            remove();
          }}
        />
      ) : null}
      {/* 넓은 화면의 새 여행은 위쪽 뒤로 버튼이 취소 대신이에요 */}
      {stickyBar || twoCol ? null : <Button onClick={cancel}>취소</Button>}
      <Button variant="primary" type="submit" id={FIELD_ID.form} disabled={saving} icon={twoCol ? undefined : ArrowRight} className={cx(styles.submit)}>
        {trip ? '다음' : '여행 만들기'}
      </Button>
    </div>
  );

  return (
    <div className={styles.page}>
      {trip ? (
        <PageHeader title="여행 수정" />
      ) : (
        <EditorHead
          where={form.destinations.length > 0}
          when={datesChosen}
          name={form.name.trim() !== ''}
          onBack={() => {
            if (!guard.askFromButton()) navigate('/trips');
          }}
        />
      )}
      <Dialog
        open={guard.ask !== null}
        onClose={guard.stay}
        backCloses={false}
        title="저장하지 않고 나갈까요?"
        actions={
          <>
            <Button
              onClick={() => {
                const from = guard.ask;
                guard.setAsk(null);
                if (from === 'history') window.history.back();
                else navigate('/trips', { replace: guard.takeGuard() });
              }}
            >
              나가기
            </Button>
            <Button variant="primary" onClick={guard.stay}>
              계속 쓰기
            </Button>
          </>
        }
      >
        <p>만들던 새 여행은 아직 저장하지 않았어요. {guard.ask === 'history' ? '한 번 더 뒤로 가면 나가요. ' : ''}쓰던 내용은 이 탭에 잠시 남아서, 다시 들어오면 이어 쓸 수 있어요.</p>
      </Dialog>
      {companionOpen !== null ? (
        <CompanionDialog
          name={companionOpen}
          count={spentBy(companionOpen)}
          taken={trip ? takenNames(form, trip, companionOpen) : []}
          onRename={(to) => {
            setForm((current) => ({ ...current, ...renameCompanion(current, companionOpen, to) }));
            setCompanionOpen(null);
          }}
          onRemove={() => {
            dropCompanion(companionOpen);
            setCompanionOpen(null);
          }}
          onClose={() => setCompanionOpen(null)}
        />
      ) : null}
      {trip ? <EditFlowBar tripId={trip.id} step={1} /> : null}
      <MaybePresenceScope tripId={trip?.id ?? null}>
      {tripiEditor ? (
        // 새 디자인의 새 여행: 단계별 카드(어디로 → 언제 → 이름). 넓은 화면은 오른쪽에 미리보기와 만들기 버튼을 붙여 둬요
        <form className={cx(styles.form, styles.tForm, twoCol && styles.tWide)} onSubmit={submit} onKeyDown={onFormKeyDown} noValidate aria-label="새 여행 만들기">
          <div className={styles.tMain}>
            {restoredNote}
            <Card as="section" labelledBy="tf-where" className={styles.tCard}>
              <h2 className={styles.tCardTitle} id="tf-where">
                어디로 가요?
              </h2>
              {destinationField}
              {popular}
            </Card>
            <Card as="div" className={styles.tCard}>
              {datesFieldset}
            </Card>
            {twoCol ? null : (
              <Card as="div" className={styles.tCard}>
                {nameField}
                {flightRow}
              </Card>
            )}
            {details}
            {twoCol ? null : formError}
            {settingsLine}
          </div>
          {twoCol ? (
            <div className={styles.tSide}>
              <TripPreview name={form.name} destinations={form.destinations} startDate={form.startDate} endDate={form.endDate} datesReady={datesChosen && !picking} timezone={form.timezone} cover={form.cover} today={today} />
              <Card as="div" className={styles.tCard}>
                {nameField}
                {flightRow}
              </Card>
              {formError}
              {actions}
              {/* 뒤로(쓰던 내용 남김)와 달리 취소는 쓰던 내용을 지우고 나가요: 좁은 화면과 같게 두 칸 화면에도 둬요 */}
              <div className={styles.cancelRow}>
                <Button variant="quiet" size="sm" onClick={cancel}>
                  취소
                </Button>
              </div>
            </div>
          ) : (
            <>
              {cancelRow}
              {actions}
            </>
          )}
        </form>
      ) : (
      <Card variant="strong" label={trip ? '여행 수정' : '여행 만들기'} className={cx(styles.card, stickyBar && styles.cardSticky)}>
        <form className={styles.form} onSubmit={submit} onKeyDown={onFormKeyDown} noValidate>
          {restoredNote}

          {/* 나라·도시를 먼저 골라요: 고르면 여행 이름이 저절로 채워져요(이름을 직접 고치기 전까지) */}
          <div className={styles.twoCol}>
            {destinationField}
            {nameField}
          </div>
          {popular}
          {flightRow}
          {datesFieldset}
          {details}
          {formError}
          {settingsLine}
          {cancelRow}
          {actions}
        </form>
      </Card>
      )}
      </MaybePresenceScope>
    </div>
  );
}

/** 이미 있는 여행을 고칠 때만 편집 중 표시를 켜요 (새 여행은 서버에 없어요) */
function MaybePresenceScope({ tripId, children }: { tripId: string | null; children: ReactNode }) {
  return tripId ? <PresenceScope tripId={tripId}>{children}</PresenceScope> : <>{children}</>;
}
