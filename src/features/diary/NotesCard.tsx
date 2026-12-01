import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, NotebookPen } from 'lucide-react';
import { fieldPath, useAppState, useStore } from '@/data/hooks';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { type LocalDate, formatMonthDay } from '@/domain/date';
import { LIMITS, type Trip } from '@/domain/types';
import { PresenceCell } from '@/features/collab-presence';
import { getNow } from '@/platform/clock';
import { CardHead, Icon } from '@/ui';
import { upsertNote } from './model';
import styles from './diary.module.css';

const SAVE_DELAY = 600;

type Status = 'idle' | 'pending' | 'saved';

/**
 * 탭을 닫거나 새로고침하는 순간에는 기기 저장(IndexedDB)이 끝나지 못할 수 있어요.
 * 그래서 입력할 때마다 이 브라우저에 작은 임시본을 남기고, 다음에 열 때 저장본보다 새로우면 되살려요.
 */
const draftKey = (tripId: string, date: string) => `ttotteona:diary-note-draft:${tripId}:${date}`;

function readDraft(tripId: string, date: string): { text: string; at: string } | null {
  try {
    const raw = localStorage.getItem(draftKey(tripId, date));
    if (!raw) return null;
    const value = JSON.parse(raw) as { text?: unknown; at?: unknown };
    return typeof value.text === 'string' && typeof value.at === 'string' ? { text: value.text, at: value.at } : null;
  } catch {
    return null;
  }
}

function writeDraft(tripId: string, date: string, text: string): void {
  try {
    localStorage.setItem(draftKey(tripId, date), JSON.stringify({ text, at: getNow().toISOString() }));
  } catch {
    /* 임시본을 못 남겨도 저장은 그대로 진행돼요 */
  }
}

function dropDraft(tripId: string, date: string): void {
  try {
    localStorage.removeItem(draftKey(tripId, date));
  } catch {
    /* 무시 */
  }
}

/**
 * 하루 감상 ("그날의 이야기"의 첫 칸). 입력하면 잠깐 뒤 자동 저장하고, 날짜·화면을 옮기거나 탭을 닫을 때는 바로 저장해요.
 * 날짜마다 key가 바뀌어 새로 그려지고, 이전 날짜의 남은 글은 사라지기 전에 저장돼요.
 * 한글 조합 중에는 바깥 변경(다른 탭)으로 글을 덮어쓰지 않아요.
 */
export function NotesCard({ trip, date, textareaRef, notStarted }: { trip: Trip; date: LocalDate; textareaRef: RefObject<HTMLTextAreaElement | null>; notStarted: boolean }) {
  const store = useStore();
  const { save, failedWrites } = useAppState();
  const note = trip.notes.find((item) => item.date === date);
  const saved = note?.text ?? '';
  // 저장본보다 새로운 임시본이 있으면 되살려요 (처음 그릴 때 한 번)
  const [restored] = useState(() => {
    const backup = readDraft(trip.id, date);
    if (backup && backup.text !== saved && backup.text.length <= LIMITS.note && backup.at > (note?.updatedAt ?? '')) return backup.text;
    if (backup) dropDraft(trip.id, date);
    return null;
  });
  const [draft, setDraft] = useState(restored ?? saved);
  const [status, setStatus] = useState<Status>('idle');
  const [lastSaved, setLastSaved] = useState(saved);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  // 마지막으로 저장소에 보낸 글과 그때까지의 저장 실패 수. 저장이 실패해 저장소가 이전 글로 돌아가도 쓴 글은 화면에 남겨요.
  const written = useRef<{ text: string; failedBefore: number } | null>(null);
  const failedNow = useRef(failedWrites);
  failedNow.current = failedWrites;
  const tripId = trip.id;
  const id = useId();

  // 다른 탭에서 바뀐 글: 쓰는 중이 아닐 때만 받아들여요
  if (saved !== lastSaved) {
    setLastSaved(saved);
    const rolledBack = written.current !== null && saved !== written.current.text && (failedWrites > written.current.failedBefore || save === 'error');
    if (pending.current === null && !composing.current && !rolledBack && saved !== draft) setDraft(saved);
  }

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = pending.current;
    if (text === null) return;
    pending.current = null;
    written.current = { text, failedBefore: failedNow.current };
    try {
      store.updateTrip(tripId, (current) => upsertNote(current, date, text, getNow().toISOString()));
    } catch {
      /* 검증 실패(너무 김)는 maxLength로 막혀 있어요 */
    }
  }, [store, tripId, date]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    if (restored === null) return;
    pending.current = restored;
    flushRef.current();
  }, [restored]);

  // 날짜를 옮기거나 화면을 떠날 때, 탭을 숨기거나 닫을 때 바로 저장 (store가 그 순간 닫기 직전 변경 기록을 남겨요)
  useSaveOnLeave(flush);

  const onChange = (value: string) => {
    setDraft(value);
    writeDraft(tripId, date, value);
    pending.current = value;
    setStatus('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // 한글 조합 중이면 낱자("김ㅈ")를 저장하지 않고 조합이 끝날 때 저장해요
      if (composing.current) return;
      flush();
      setStatus('saved');
    }, SAVE_DELAY);
  };

  const statusText =
    save === 'error' || failedWrites > 0
      ? '아직 저장을 확인하지 못했어요. 글은 화면에 그대로 있어요.'
      : status === 'pending' || save === 'saving'
        ? '저장 중…'
        : status === 'saved'
          ? '저장됨'
          : '쓰는 대로 이 기기에 저장돼요';

  return (
    <section aria-labelledby={`${id}-title`} className={styles.notes}>
      <CardHead id={`${id}-title`} icon={NotebookPen} title="감상 노트" level={3} right={<span className={styles.notesDate}>{formatMonthDay(date)}</span>} />
      <label htmlFor={`${id}-text`} className="sr-only">
        {formatMonthDay(date)}의 감상
      </label>
      {/* 같이 쓰는 여행: 다른 멤버가 이날 감상을 쓰는 중이면 칸에 표시해요 (DayStory의 PresenceScope 안) */}
      <PresenceCell path={fieldPath('notes', date, 'text')}>
        <textarea
          id={`${id}-text`}
          ref={textareaRef}
          className={styles.notesText}
          value={draft}
          maxLength={LIMITS.note}
          placeholder={notStarted ? '기대되는 점을 먼저 적어 둬도 좋아요…' : '잊고 싶지 않은 장면을 적어 보세요…'}
          onChange={(event) => onChange(event.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
            if (pending.current !== null) {
              flush();
              setStatus('saved');
            }
          }}
          onBlur={() => {
            if (pending.current !== null) {
              flush();
              setStatus('saved');
            }
          }}
          aria-describedby={`${id}-status`}
        />
      </PresenceCell>
      <p className={styles.notesStatus} id={`${id}-status`} aria-live="polite">
        {status === 'saved' && save !== 'error' && failedWrites === 0 ? <Icon icon={Check} size={13} /> : null}
        {statusText}
        {draft.length > LIMITS.note - 200 ? <span className={styles.notesCount}> · {draft.length}/{LIMITS.note}자</span> : null}
      </p>
    </section>
  );
}
