import { photoStorageLine } from '@/features/photocloud/copy';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { usePreferences, useStore } from '@/data/hooks';
import { type LocalDate, formatMonthDayWeek, formatDayNumber } from '@/domain/date';
import { type MatchCandidate, thresholdsFromPreferences } from '@/domain/photoMatch';
import { tripDayNumber } from '@/domain/trip';
import { type PhotoMeta, type Trip, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { photoPlatform, yieldToUi } from '@/platform/photos';
import { Button, Chip, Dialog, Note, SelectField, cx } from '@/ui';
import { LocationNotice } from '@/features/photocheck/LocationNotice';
import { summarizeLocations } from '@/features/photocheck/locationSummary';
import { linkOptions, targetFromValue, tripDates, valueFromLink } from '../model';
import { useVisible } from '../useVisible';
import {
  GROUP_LABEL,
  GROUP_ORDER,
  type ImportChoice,
  type ImportItem,
  type ReviewGroup,
  applicable,
  groupItems,
  newItem,
  pendingCandidates,
  resolveItem,
  toPhotoMeta,
  unconfirmedSuggestions,
} from './importModel';
import styles from '../diary.module.css';

interface Props {
  trip: Trip;
  files: File[];
  trips: readonly Trip[];
  allPhotos: readonly PhotoMeta[];
  currentDate: LocalDate;
  onClose: () => void;
  onApplied: (result: { ids: string[]; dates: LocalDate[]; failed: number }) => void;
}

type Phase = 'analysing' | 'review' | 'applying';

const GROUP_HINT: Record<ReviewGroup, string> = {
  linked: '촬영 시각·위치로 날짜와 장소를 찾았어요. 필요하면 바꿀 수 있어요.',
  choose: '맞는 곳을 눌러 확인해 주세요. 확인하지 않으면 날짜에만 담겨요.',
  outside: '여행 기간 밖에 찍은 사진이에요. 날짜를 고르면 이 여행에 넣을 수 있어요.',
  duplicate: '이미 가져온 사진이라 다시 저장하지 않아요.',
  failed: '이 파일들은 가져오지 못했어요. 이유를 확인해 주세요.',
};

function Preview({ blob }: { blob: Blob | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useVisible(ref, '200px');
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!visible || !blob) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [visible, blob]);
  return (
    <span ref={ref} className={styles.reviewThumb} aria-hidden="true">
      {url ? <img src={url} alt="" decoding="async" /> : null}
    </span>
  );
}

const ReviewRow = memo(function ReviewRow({ item, group, trip, currentDate, onChoice }: { item: ImportItem; group: ReviewGroup; trip: Trip; currentDate: LocalDate; onChoice: (id: string, choice: Partial<ImportChoice>) => void }) {
  const match = item.match;
  const moment = match && 'moment' in match ? match.moment : undefined;
  const date = item.choice.date;
  const canInclude = group === 'linked' || group === 'choose' || group === 'outside';
  const dateOptions = useMemo(
    () => [{ value: '', label: '날짜 고르기' }, ...tripDates(trip).map((value) => ({ value, label: `${formatDayNumber(tripDayNumber(trip, value) ?? 0)} · ${formatMonthDayWeek(value)}` }))],
    [trip],
  );
  const needsDate = group === 'outside' || (group === 'choose' && match?.status === 'no-time');
  const candidates: MatchCandidate[] = group === 'choose' ? pendingCandidates(item) : [];
  const suggested = match?.status === 'suggested';

  return (
    <li className={styles.reviewRow}>
      <Preview blob={item.photo?.preview} />
      <div className={styles.reviewBody}>
        <p className={styles.reviewName}>{item.fileName}</p>
        <p className={styles.reviewWhen}>
          {moment ? `${formatMonthDayWeek(moment.date)} ${moment.time}` : item.state === 'failed' ? '' : '촬영 시각 없음'}
          {moment?.assumedLocal ? <Chip variant="warn">시간대 정보 없음 · 현지 시각으로 봤어요</Chip> : null}
        </p>
        <p className={styles.reviewReason}>{item.failure?.message ?? (item.duplicateOf ? `이미 '${item.duplicateOf}'에 있는 사진이에요.` : match?.reason)}</p>

        {candidates.length > 0 ? (
          <div className={styles.chipRow} role="group" aria-label={`${item.fileName} ${suggested ? '제안한 곳 확인하기' : '연결할 곳 고르기'}`}>
            {candidates.map((candidate) => {
              const selected = item.choice.target?.key === candidate.key;
              return (
                <Chip key={candidate.key} variant={selected ? 'pink' : 'dashed'} pressed={selected} onClick={() => onChoice(item.id, { target: candidate, linkSource: 'user', include: true })}>
                  {suggested && !selected ? '여기에 붙이기 · ' : ''}
                  {candidate.time ? `${candidate.time} ` : ''}
                  {candidate.label}
                  {candidate.distanceMeters !== undefined ? ` · ${candidate.distanceMeters}m` : ''}
                </Chip>
              );
            })}
            <Chip variant={item.choice.target === null ? 'lime' : 'dashed'} pressed={item.choice.target === null} onClick={() => onChoice(item.id, { target: null, linkSource: 'none' })}>
              날짜에만
            </Chip>
          </div>
        ) : null}

        {canInclude ? (
          <div className={styles.reviewControls}>
            {needsDate ? (
              <SelectField
                label="담을 날짜"
                value={date ?? ''}
                options={dateOptions}
                onChange={(value) => onChoice(item.id, value ? { date: value, include: true, target: null, linkSource: 'none' } : { date: undefined, include: false, target: null })}
              />
            ) : null}
            {date && candidates.length === 0 ? (
              <SelectField
                label="연결한 곳"
                value={valueFromLink(item.choice.target)}
                options={linkOptions(trip, date)}
                onChange={(value) => {
                  const target = targetFromValue(trip, date, value);
                  onChoice(item.id, { target: target ? { key: value, label: target.label, placeId: target.placeId, visitId: target.visitId } : null, linkSource: target ? 'user' : 'none' });
                }}
              />
            ) : null}
            <label className={styles.check}>
              <input type="checkbox" checked={item.choice.include && !!date} disabled={!date} onChange={(event) => onChoice(item.id, { include: event.target.checked })} />
              {date ? '이 사진 가져오기' : '날짜를 고르면 가져올 수 있어요'}
            </label>
          </div>
        ) : null}
        {needsDate && !date && group === 'choose' ? (
          <Button size="sm" variant="quiet" onClick={() => onChoice(item.id, { date: currentDate, include: true, target: null, linkSource: 'none' })}>
            보고 있던 날({formatMonthDayWeek(currentDate)})에 담기
          </Button>
        ) : null}
      </div>
    </li>
  );
});

/**
 * 사진 가져오기: 파일마다 분석 진행 → 결과 검토(묶음별) → 적용.
 * 적용 전에는 아무것도 저장하지 않아요. 적용은 한 번만 실행돼요(연타 방지).
 */
export function ImportDialog({ trip, files, trips, allPhotos, currentDate, onClose, onApplied }: Props) {
  const store = useStore();
  const photoMatch = usePreferences().photoMatch;
  // 설정의 사진 연결 기준 (가져오기를 시작할 때의 값으로 한 묶음을 끝까지 분석해요)
  const [thresholds] = useState(() => thresholdsFromPreferences(photoMatch));
  const accepted = useMemo(() => files.slice(0, photoPlatform.maxBatch), [files]);
  const overflow = files.length - accepted.length;
  const [items, setItems] = useState<ImportItem[]>(() => accepted.map((file, index) => newItem(`it${index}`, file.name || `사진 ${index + 1}`)));
  const [phase, setPhase] = useState<Phase>('analysing');
  const [current, setCurrent] = useState(0);
  const [applied, setApplied] = useState(0);
  const stopRef = useRef(false);
  const applyingRef = useRef(false);
  const tripRef = useRef(trip);
  useEffect(() => {
    tripRef.current = trip;
  }, [trip]);

  // 분석 (한 장씩, 사이사이 화면에 양보)
  useEffect(() => {
    let cancelled = false;
    stopRef.current = false;
    const tripNames = new Map(trips.map((item) => [item.id, item.name]));
    const known = new Map(allPhotos.filter((photo) => photo.hash).map((photo) => [photo.hash, tripNames.get(photo.tripId) ?? '다른 여행']));
    const seen = new Set<string>();
    void (async () => {
      for (let index = 0; index < accepted.length; index += 1) {
        if (cancelled || stopRef.current) break;
        const file = accepted[index] as File;
        const id = `it${index}`;
        setCurrent(index);
        setItems((list) => list.map((item) => (item.id === id ? { ...item, state: 'working' } : item)));
        const result = await photoPlatform.analyse(file);
        if (cancelled) return;
        // 중복 판정은 상태 갱신 함수 밖에서 (갱신 함수는 두 번 불릴 수 있어요)
        let duplicateOf: string | undefined;
        if (result.ok) {
          const hash = result.photo.hash;
          duplicateOf = known.get(hash) ?? (seen.has(hash) ? '이번에 고른 사진' : undefined);
          seen.add(hash);
        }
        setItems((list) =>
          list.map((item) => {
            if (item.id !== id) return item;
            if (!result.ok) return { ...item, state: 'failed', failure: result.failure };
            return resolveItem(item, result.photo, tripRef.current, thresholds, duplicateOf);
          }),
        );
        await yieldToUi();
      }
      if (cancelled) return;
      // 멈춘 경우 아직 못 본 파일은 빼요
      setItems((list) => list.filter((item) => item.state === 'done' || item.state === 'failed'));
      setPhase('review');
    })();
    return () => {
      cancelled = true;
    };
    // 파일 묶음이 바뀔 때만 다시 분석해요
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted]);

  const onChoice = useCallback((id: string, patch: Partial<ImportChoice>) => {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, choice: { ...item.choice, ...patch } } : item)));
  }, []);

  const groups = useMemo(() => groupItems(items), [items]);
  const ready = useMemo(() => items.filter((item) => applicable(item, trip)), [items, trip]);
  const finished = items.filter((item) => item.state === 'done' || item.state === 'failed').length;
  const noTimeWaiting = groups.choose.filter((item) => item.match?.status === 'no-time' && !item.choice.date);
  const suggestions = useMemo(() => unconfirmedSuggestions(items), [items]);
  const locationSummary = useMemo(() => summarizeLocations(items), [items]);

  const apply = async () => {
    if (applyingRef.current || ready.length === 0) return;
    applyingRef.current = true;
    setPhase('applying');
    const ids: string[] = [];
    const dates: LocalDate[] = [];
    let failed = 0;
    for (let index = 0; index < ready.length; index += 1) {
      const item = ready[index] as ImportItem;
      try {
        const rendition = await photoPlatform.render((item.photo as NonNullable<ImportItem['photo']>).file);
        const meta = toPhotoMeta(item, trip.id, { id: newId('ph'), createdAt: getNow().toISOString() }, { width: rendition.width, height: rendition.height, bytes: rendition.full.size });
        await store.addPhoto(meta, { full: rendition.full, thumb: rendition.thumb });
        // addPhoto는 저장 공간 부족 등으로 실패해도 예외 없이 되돌리기만 해요 → 실제로 남았는지 확인해서 세요
        if (!store.getState().photos.some((photo) => photo.id === meta.id)) {
          failed += 1;
        } else {
          ids.push(meta.id);
          if (meta.date) dates.push(meta.date);
        }
      } catch {
        failed += 1;
      }
      setApplied(index + 1);
      await yieldToUi();
    }
    // 가져오기가 끝났으니 앱이 고른 사본을 지우게 해요(웹에서 고른 파일은 아무 일 없어요). 못 해도 결과는 그대로예요.
    try {
      photoPlatform.release(files);
    } catch {
      /* 앱이 다음 고르기·시작 때 지워요 */
    }
    onApplied({ ids, dates, failed });
  };

  const close = () => {
    if (phase === 'applying') return;
    stopRef.current = true;
    onClose();
  };

  const footer =
    phase === 'analysing' ? (
      <Button variant="quiet" onClick={() => (stopRef.current = true)}>
        여기까지만 보기
      </Button>
    ) : phase === 'review' ? (
      <>
        <Button variant="quiet" onClick={close}>
          가져오지 않기
        </Button>
        <Button variant="primary" icon={ImagePlus} disabled={ready.length === 0} onClick={() => void apply()}>
          {ready.length > 0 ? `${ready.length}장 적용` : '적용할 사진이 없어요'}
        </Button>
      </>
    ) : null;

  return (
    <Dialog open onClose={close} unsaved={phase === 'review' && ready.length > 0} title="사진 가져오기" wide actions={footer}>
      <div className={styles.importBody}>
        <p className={styles.importLead}>원본 분석 → 연결 확인 → 적용. {photoStorageLine()} 예정 일정의 시간은 바꾸지 않아요.</p>
        <p className={styles.reviewHint}>
          연결 기준: 담은 장소에서 {thresholds.distanceMeters}m 안, 일정 시각과 {thresholds.minutes}분 안. 설정의 권한 탭에서 바꿀 수 있어요.
        </p>
        {overflow > 0 ? <Note tone="warn">한 번에 {photoPlatform.maxBatch}장까지 가져와요. 나머지 {overflow}장은 다음에 골라 주세요.</Note> : null}

        {phase === 'analysing' ? (
          <div className={styles.progressBox}>
            <p className={styles.progressText} aria-live="polite">
              사진 살펴보는 중 {Math.min(finished + 1, items.length)} / {items.length}
            </p>
            <progress className={styles.progress} max={items.length} value={finished} aria-label="분석 진행" />
            <ol className={styles.progressList} aria-label="파일별 진행">
              {items.slice(Math.max(0, current - 3), current + 3).map((item) => (
                <li key={item.id} className={cx(styles.progressItem, item.state === 'failed' && styles.progressFailed)}>
                  <span className={styles.progressName}>{item.fileName}</span>
                  <span className={styles.progressState}>{item.state === 'waiting' ? '대기' : item.state === 'working' ? '분석 중…' : item.state === 'failed' ? '가져오지 못함' : '완료'}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {phase === 'applying' ? (
          <div className={styles.progressBox}>
            <p className={styles.progressText} aria-live="polite">
              사진을 안전하게 저장하는 중… {applied} / {ready.length}
            </p>
            <progress className={styles.progress} max={ready.length} value={applied} aria-label="저장 진행" />
          </div>
        ) : null}

        {phase === 'review' ? (
          <>
            <div className={styles.chipRow} aria-label="결과 요약">
              {GROUP_ORDER.map((group) =>
                groups[group].length > 0 ? (
                  <Chip key={group} variant={group === 'linked' ? 'pink' : group === 'choose' ? 'lime' : group === 'failed' ? 'warn' : 'light'}>
                    {GROUP_LABEL[group]} {groups[group].length}
                  </Chip>
                ) : null,
              )}
            </div>
            <LocationNotice summary={locationSummary} context="import" />
            {suggestions.length > 1 ? (
              <Button
                size="sm"
                onClick={() =>
                  suggestions.forEach((item) => {
                    if (item.match?.status === 'suggested') onChoice(item.id, { target: item.match.target, linkSource: 'user', include: true });
                  })
                }
              >
                제안한 곳에 {suggestions.length}장 모두 붙이기
              </Button>
            ) : null}
            {noTimeWaiting.length > 1 ? (
              <Button size="sm" onClick={() => noTimeWaiting.forEach((item) => onChoice(item.id, { date: currentDate, include: true, target: null, linkSource: 'none' }))}>
                촬영 시각 없는 {noTimeWaiting.length}장 모두 {formatMonthDayWeek(currentDate)}에 담기
              </Button>
            ) : null}
            {GROUP_ORDER.map((group) =>
              groups[group].length > 0 ? (
                <section key={group} className={styles.reviewGroup} aria-labelledby={`review-${group}`}>
                  <h3 className={styles.reviewTitle} id={`review-${group}`}>
                    {GROUP_LABEL[group]} <span className={styles.reviewCount}>{groups[group].length}</span>
                  </h3>
                  <p className={styles.reviewHint}>{GROUP_HINT[group]}</p>
                  <ul className={styles.reviewList}>
                    {groups[group].map((item) => (
                      <ReviewRow key={item.id} item={item} group={group} trip={trip} currentDate={currentDate} onChoice={onChoice} />
                    ))}
                  </ul>
                </section>
              ) : null,
            )}
            {items.length === 0 ? <Note>가져올 사진이 없어요.</Note> : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
