import { useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, PlaneLanding, PlaneTakeoff, ScanText, Search } from 'lucide-react';
import { hasFlightLookup, lookupFlight } from '@/platform/flights';
import { readImageText } from '@/platform/ocr';
import { type TicketLeg, airportLabel, parseTicketText } from '@/domain/ticketParse';
import { eachDate, formatMonthDay } from '@/domain/date';
import { flightInputOf, flightLegs, type FlightInput } from '@/domain/dayPlan';
import type { Trip } from '@/domain/types';
import { Button, cx, Dialog, SelectField, TextField } from '@/ui';
import styles from './plan.module.css';

type LegKey = 'out' | 'back';
type Draft = FlightInput & { found: string };
export type FlightLegSave = { label: string; input: FlightInput | null; replaceId?: string };

const LEGS: readonly [{ key: LegKey; label: string; icon: typeof PlaneTakeoff }, { key: LegKey; label: string; icon: typeof PlaneTakeoff }] = [
  { key: 'out', label: '가는 편', icon: PlaneTakeoff },
  { key: 'back', label: '오는 편', icon: PlaneLanding },
];

const FIELDS = ['number', 'from', 'to', 'depDate', 'depTime', 'arrDate', 'arrTime'] as const;
const isEmpty = (draft: Draft) => !draft.number.trim() && !draft.depTime && !draft.arrTime;
/** 편명은 몰라도 돼요: 출발·도착 시각을 직접 적었으면 그 편은 다 적은 거예요 */
const isFilled = (draft: Draft) => !!draft.depTime && !!draft.arrTime;
const sameInput = (a: FlightInput, b: FlightInput) => FIELDS.every((field) => a[field].trim() === b[field].trim());
const toInput = (draft: Draft): FlightInput => ({ number: draft.number, from: draft.from, to: draft.to, depDate: draft.depDate, depTime: draft.depTime, arrDate: draft.arrDate, arrTime: draft.arrTime });

/**
 * 왕복 항공편 설정: 가는 편 → 오는 편 두 단계로 한 편씩 적고, 마지막에 한 번에 일정에 넣어요.
 * 위의 단계 표시를 눌러 언제든 오가요. 이미 넣은 항공편은 채워진 채로 열려서 고치거나 비워서 뺄 수 있어요.
 */
/** dateRange: 날짜 목록에 보일 범위 (여행 기간을 아직 안 정한 여행 만들기에서 넓게 줘요). 없으면 여행 기간이에요. */
export function RoundTripDialog({ trip, onClose, onSave, dateRange, saveLabel = '일정에 넣기' }: { trip: Trip; onClose: () => void; onSave: (legs: FlightLegSave[]) => void; dateRange?: { start: string; end: string }; saveLabel?: string }) {
  const home = '인천';
  const city = trip.destinations[0]?.city ?? '';
  const existing = flightLegs(trip.places, trip);
  const initial: Record<LegKey, Draft> = {
    out: { number: '', from: home, to: city, depDate: trip.startDate, depTime: '', arrDate: trip.startDate, arrTime: '', ...(existing.out ? flightInputOf(existing.out) : null), found: '' },
    back: { number: '', from: city, to: home, depDate: trip.endDate, depTime: '', arrDate: trip.endDate, arrTime: '', ...(existing.back ? flightInputOf(existing.back) : null), found: '' },
  };
  const [drafts, setDrafts] = useState(initial);
  // 처음 열었을 때와 달라졌으면 바깥을 눌러도 바로 닫지 않고 "저장되지 않아요" 확인을 띄워요
  const [start] = useState(() => JSON.stringify([toInput(initial.out), toInput(initial.back)]));
  const unsaved = JSON.stringify([toInput(drafts.out), toInput(drafts.back)]) !== start;
  const [step, setStep] = useState<0 | 1>(existing.out && !existing.back ? 1 : 0);
  const [error, setError] = useState('');
  const leg = LEGS[step];
  const draft = drafts[leg.key];
  const patch = (key: LegKey, change: Partial<Draft>) => setDrafts((current) => ({ ...current, [key]: { ...current[key], ...change } }));

  // 항공권 캡처로 채우기 (AC-FLTOCR): 이 기기 안에서만 읽고, 읽은 칸만 바로 채워요. 저장은 원래 버튼으로.
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const [scanNote, setScanNote] = useState('');
  const fillFrom = (key: LegKey, read: TicketLeg) => {
    const change: Partial<Draft> = {};
    if (read.number) change.number = read.number;
    if (read.from) change.from = airportLabel(read.from).slice(0, 20);
    if (read.to) change.to = airportLabel(read.to).slice(0, 20);
    if (read.depDate) change.depDate = read.depDate;
    if (read.depTime) change.depTime = read.depTime;
    // 도착 날짜를 못 읽었으면 출발 날짜와 같은 날로 둬요(도착 시각이 더 이르면 해석기가 이미 다음 날로 정했어요)
    if (read.arrDate) change.arrDate = read.arrDate;
    else if (read.depDate) change.arrDate = read.depDate;
    if (read.arrTime) change.arrTime = read.arrTime;
    const missing = [
      !read.from && '출발 공항',
      !read.to && '도착 공항',
      !read.depDate && '출발 날짜',
      !read.depTime && '출발 시각',
      !read.arrDate && !read.depDate && '도착 날짜',
      !read.arrTime && '도착 시각',
    ].filter(Boolean);
    const route = [read.from && `${read.from} ${read.depTime}`.trim(), read.to && `${read.to} ${read.arrTime}`.trim()].filter(Boolean).join(' → ');
    change.found = `캡처에서 읽었어요 · ${read.number}${route ? ` · ${route}` : ''}${missing.length > 0 ? ` · 못 읽은 칸(${missing.join('·')})은 직접 적어 주세요` : ' · 맞는지 보고 저장해 주세요'}`;
    patch(key, change);
  };
  const scan = async (file: File) => {
    setError('');
    setScanNote('');
    setScanning('읽을 준비 중…');
    try {
      const text = await readImageText(file, (stage, progress) => setScanning(stage === 'read' ? `캡처 읽는 중… ${Math.round(progress * 100)}%` : '처음 한 번 판독 도구를 받는 중…'));
      const result = parseTicketText(text, { near: dateRange?.start || trip.startDate });
      const [first, second] = result.legs;
      if (result.tooMany) setScanNote('편이 셋 이상 보여요. 경유 항공권은 편마다 직접 적어 주세요.');
      else if (!first) setScanNote('캡처에서 항공편을 찾지 못했어요. 편명·시각이 잘 보이게 다시 캡처하거나 직접 적어 주세요. 적어 둔 칸은 그대로예요.');
      else if (second) {
        fillFrom('out', first);
        fillFrom('back', second);
        setScanNote('가는 편과 오는 편을 함께 채웠어요. 위 단계를 눌러 확인해 주세요.');
      } else fillFrom(leg.key, first);
    } catch {
      setScanNote('캡처를 읽지 못했어요. 직접 적어 주세요. 적어 둔 칸은 그대로예요.');
    } finally {
      setScanning(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const goTo = (next: 0 | 1) => {
    setError('');
    // 오는 편을 아직 안 적었으면 가는 편의 반대 방향으로 미리 채워요
    if (next === 1 && isEmpty(drafts.back) && !existing.back && drafts.out.to.trim()) patch('back', { from: drafts.out.to, to: drafts.out.from });
    setStep(next);
  };

  const check = (key: LegKey, value: Draft): string => {
    const name = key === 'out' ? '가는 편' : '오는 편';
    if (isEmpty(value)) return '';
    if (!isFilled(value)) return `${name}의 출발·도착 시각을 모두 적어 주세요(편명은 몰라도 돼요). 아직 모르면 비워 두세요.`;
    if (value.arrDate < value.depDate || (value.arrDate === value.depDate && value.arrTime <= value.depTime)) return `${name}은 도착이 출발보다 늦어야 해요.`;
    return '';
  };

  const save = () => {
    for (const [index, key] of (['out', 'back'] as const).entries()) {
      const problem = check(key, drafts[key]);
      if (problem) {
        setError(problem);
        setStep(index as 0 | 1);
        return;
      }
    }
    const { out, back } = drafts;
    if (isFilled(out) && isFilled(back) && back.depDate + back.depTime < out.arrDate + out.arrTime) {
      setError('오는 편 출발이 가는 편 도착보다 늦어야 해요.');
      setStep(1);
      return;
    }
    const legs: FlightLegSave[] = [];
    for (const { key, label } of LEGS) {
      const value = drafts[key];
      const before = existing[key];
      const beforeInput = before ? flightInputOf(before) : null;
      if (isFilled(value)) {
        if (beforeInput && sameInput(beforeInput, toInput(value))) continue;
        legs.push({ label, input: toInput(value), replaceId: before?.id });
      } else if (before) {
        legs.push({ label, input: null, replaceId: before.id });
      }
    }
    if (legs.length === 0 && !existing.out && !existing.back) {
      setError('가는 편이나 오는 편 중 하나는 적어 주세요.');
      return;
    }
    if (legs.length > 0) onSave(legs);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="왕복 항공편 설정"
      unsaved={unsaved}
      actions={
        step === 0 ? (
          <>
            <Button onClick={onClose}>취소</Button>
            <Button variant="primary" onClick={() => goTo(1)}>
              다음: 오는 편 <ArrowRight size={18} strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </>
        ) : (
          <>
            <Button icon={ArrowLeft} onClick={() => goTo(0)}>
              가는 편
            </Button>
            <Button variant="primary" icon={Check} onClick={save}>
              {saveLabel}
            </Button>
          </>
        )
      }
    >
      <div className={styles.flightForm}>
        <ol className={styles.legSteps} aria-label="항공편 단계">
          {LEGS.map(({ key, label, icon: LegIcon }, index) => {
            const value = drafts[key];
            const filled = isFilled(value);
            return (
              <li key={key}>
                <button type="button" className={cx(styles.legStep, step === index && styles.legStepActive)} aria-current={step === index ? 'step' : undefined} onClick={() => goTo(index as 0 | 1)}>
                  <span className={cx(styles.legStepNum, filled && styles.legStepDone)} aria-hidden="true">
                    {filled ? <Check size={14} strokeWidth={2.4} /> : index + 1}
                  </span>
                  <span className={styles.legStepText}>
                    <strong>
                      <LegIcon size={14} strokeWidth={1.8} aria-hidden="true" /> {label}
                    </strong>
                    <span>{filled ? `${value.number.trim().toUpperCase() || '편명 미정'} · ${formatMonthDay(value.depDate)} ${value.depTime}` : isEmpty(value) ? '아직 비어 있어요' : '적는 중'}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className={styles.ticketScan}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            aria-label="항공권 캡처 고르기"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void scan(file);
            }}
          />
          <Button size="sm" icon={ScanText} onClick={() => fileRef.current?.click()} disabled={scanning !== null}>
            {scanning ?? '항공권 캡처로 채우기'}
          </Button>
          <p className={styles.legHint}>예약 확인 화면을 캡처해 올리면 편명·공항·날짜·시각을 이 기기 안에서 읽어 채워요. 사진은 어디로도 보내지 않아요.</p>
          {scanNote ? (
            <p className={styles.legHint} role="status">
              {scanNote}
            </p>
          ) : null}
        </div>
        <LegFields key={leg.key} trip={trip} dateRange={dateRange} label={leg.label} draft={draft} onChange={(change) => patch(leg.key, change)} onError={setError} />
        {leg.key === 'back' ? <p className={styles.legHint}>오는 편을 아직 모르면 비워 두고 가는 편만 넣어도 돼요. 나중에 이 버튼으로 다시 열어 채우면 돼요.</p> : null}
        {error ? (
          <p className={styles.formError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** 한 편의 입력칸: 편명(+불러오기) → 출발·도착 공항 → 출발·도착 날짜와 현지 시각 */
function LegFields({ trip, dateRange, label, draft, onChange, onError }: { trip: Trip; dateRange?: { start: string; end: string }; label: string; draft: Draft; onChange: (change: Partial<Draft>) => void; onError: (message: string) => void }) {
  const canLookup = hasFlightLookup();
  const [looking, setLooking] = useState(false);
  // 조회 결과가 모자랄 때 이유와 사과를 알려 주는 팝업
  // - noArrival: 편은 찾았지만 도착 날짜·시각이 항공 정보에 없어요(예: 7C2157 부산→보홀 팡라오)
  // - notFound: 그 날짜에 그 편이 항공 정보에 아예 없어요(예: 7C2158 보홀 팡라오 출발 — 서비스에 아직 없는 공항 출발 편)
  const [notice, setNotice] = useState<{ kind: 'noArrival'; number: string; airport: string } | { kind: 'notFound'; number: string; date: string } | null>(null);
  const arrDateId = useId();
  const depTimeId = useId();
  const days = eachDate(dateRange?.start ?? trip.startDate, dateRange?.end ?? trip.endDate);
  const extra = [draft.depDate, draft.arrDate].filter((value) => value && !days.includes(value));
  const options = [...days.map((value) => ({ value, label: formatMonthDay(value) })), ...[...new Set(extra)].sort().map((value) => ({ value, label: `${formatMonthDay(value)} (${value < trip.startDate ? '여행 전' : '여행 뒤'})` }))];

  /** 알림을 닫고, 직접 적을 칸(도착 날짜 또는 출발 시각)으로 옮겨요 */
  const closeNotice = () => {
    const target = notice?.kind === 'noArrival' ? arrDateId : depTimeId;
    setNotice(null);
    window.requestAnimationFrame(() => document.getElementById(target)?.focus());
  };

  /** 편명 + 출발 날짜로 공항·시각을 채워요 (버튼을 눌렀을 때만 한 번 불러요) */
  const lookup = async () => {
    onError('');
    onChange({ found: '' });
    if (!draft.number.trim()) {
      onError('편명을 먼저 적어 주세요.');
      return;
    }
    setLooking(true);
    try {
      const [flight] = await lookupFlight(draft.number, draft.depDate);
      if (!flight) {
        onError(`${formatMonthDay(draft.depDate)}에 출발하는 ${draft.number.trim().toUpperCase()} 편을 찾지 못했어요. 출발·도착 시각을 직접 적어 주세요.`);
        setNotice({ kind: 'notFound', number: draft.number.trim().toUpperCase(), date: draft.depDate });
        return;
      }
      // 2차 시간표(AirLabs)로만 찾은 공항은 도시 이름이 없어요 → 지금 적힌 이름(없으면 코드)을 써요
      const place = (leg: { city: string; code: string }, fallback: string) => {
        if (!leg.code) return fallback;
        const name = leg.city || fallback.replace(/\s*\([A-Z]{3}\)$/, '').trim();
        return (name ? `${name} (${leg.code})` : leg.code).slice(0, 20);
      };
      const airline = flight.airline ? `${flight.airline} ` : '';
      if (!flight.to.time) {
        // 도착 공항·시각이 항공 정보에 없는 편(예: 보홀 팡라오 TAG): 출발만 채우고, 팝업으로 이유를 알린 뒤 도착은 직접 적게 해요
        setNotice({ kind: 'noArrival', number: flight.number, airport: flight.to.code ? `${flight.to.city} (${flight.to.code})` : flight.to.city });
        onChange({
          number: flight.number,
          from: place(flight.from, draft.from),
          to: place(flight.to, draft.to),
          depTime: flight.from.time,
          found: `${airline}${flight.number} · ${flight.from.code} ${flight.from.time} 출발 · 도착 날짜·시각은 직접 적어 주세요`,
        });
        return;
      }
      onChange({
        number: flight.number,
        from: place(flight.from, draft.from),
        to: place(flight.to, draft.to),
        depTime: flight.from.time,
        arrDate: flight.to.date,
        arrTime: flight.to.time,
        found: `${airline}${flight.number} · ${flight.from.code} ${flight.from.time} → ${flight.to.code} ${flight.to.time}${flight.to.date !== draft.depDate ? ` (${formatMonthDay(flight.to.date)} 도착)` : ''}`,
      });
    } catch (problem) {
      onError(problem instanceof Error ? problem.message : '항공 정보를 불러오지 못했어요.');
    } finally {
      setLooking(false);
    }
  };

  return (
    <section className={styles.legPanel} aria-label={`${label} 항공편`}>
      <p className={styles.legRoute}>
        <span>{draft.from.trim() || '출발지'}</span>
        <span className={styles.legRouteLine} aria-hidden="true" />
        <span>{draft.to.trim() || '도착지'}</span>
      </p>
      <div className={styles.geoRow}>
        <TextField label={`${label} 편명`} value={draft.number} onChange={(number) => onChange({ number })} placeholder="예: 7C2307" maxLength={10} autoFocus className={styles.geoName} onEnter={canLookup ? () => void lookup() : undefined} />
        {canLookup ? (
          <Button size="sm" icon={Search} onClick={() => void lookup()} disabled={looking}>
            {looking ? '찾는 중…' : '편명으로 불러오기'}
          </Button>
        ) : null}
      </div>
      {draft.found ? (
        <p className={styles.flightFound} role="status">
          <Check size={14} strokeWidth={2} aria-hidden="true" /> {draft.found}
        </p>
      ) : null}
      <div className={styles.fieldRow}>
        <TextField label="출발" value={draft.from} onChange={(from) => onChange({ from })} maxLength={20} placeholder="인천" />
        <TextField label="도착" value={draft.to} onChange={(to) => onChange({ to })} maxLength={20} placeholder="보홀" />
      </div>
      <div className={styles.fieldRow}>
        <SelectField label="출발 날짜" value={draft.depDate} onChange={(depDate) => onChange(draft.arrDate < depDate ? { depDate, arrDate: depDate } : { depDate })} options={options} />
        <TextField id={depTimeId} label="출발 시각(현지)" type="time" value={draft.depTime} onChange={(depTime) => onChange({ depTime })} />
      </div>
      <div className={styles.fieldRow}>
        <SelectField id={arrDateId} label="도착 날짜" value={draft.arrDate} onChange={(arrDate) => onChange({ arrDate })} options={options} />
        <TextField label="도착 시각(현지)" type="time" value={draft.arrTime} onChange={(arrTime) => onChange({ arrTime })} />
      </div>
      <p className={styles.legHint}>
        {canLookup
          ? '출발 날짜를 고르고 편명으로 불러오면 공항과 각 공항의 현지 시각이 채워져요. 편명을 모르면 출발·도착 시각만 직접 적어도 돼요.'
          : '항공권의 출발·도착 시각(각 공항 현지 시각)을 그대로 적어요. 편명을 몰라도 시각만 적으면 돼요.'}
      </p>
      {notice ? (
        <Dialog
          open
          title={notice.kind === 'noArrival' ? '도착 정보를 찾지 못했어요' : '항공편을 찾지 못했어요'}
          onClose={() => closeNotice()}
          actions={
            <Button variant="primary" onClick={() => closeNotice()}>
              {notice.kind === 'noArrival' ? '도착 직접 적기' : '시각 직접 적기'}
            </Button>
          }
        >
          {notice.kind === 'noArrival' ? (
            <>
              <p className={styles.legHint}>
                죄송해요. <strong>{notice.number}</strong> 편은 찾았지만, 항공 정보에 이 편의 <strong>도착 날짜·시각</strong>이 아직 없어요
                {notice.airport ? ` (도착 공항: ${notice.airport})` : ''}.
              </p>
              <p className={styles.legHint}>새로 연 공항(예: 보홀 팡라오 TAG)이나 새 노선은 정보가 늦게 올라오기도 해요. 출발 공항·시각만 채웠으니, 항공권에 적힌 도착 날짜와 시각을 직접 골라 주세요.</p>
            </>
          ) : (
            <>
              <p className={styles.legHint}>
                죄송해요. 항공 정보에 <strong>{formatMonthDay(notice.date)}</strong>에 출발하는 <strong>{notice.number}</strong> 편이 없어요.
              </p>
              <p className={styles.legHint}>
                이 서비스에 아직 없는 공항에서 출발하는 편(예: 보홀 팡라오 TAG 출발 편)이거나, 편명·출발 날짜가 항공권과 다를 수 있어요. 항공권에 적힌 출발·도착 날짜와 시각을 직접 적어 주세요. 편명은 그대로 둬도 돼요.
              </p>
            </>
          )}
        </Dialog>
      ) : null}
    </section>
  );
}
