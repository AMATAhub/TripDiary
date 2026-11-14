import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, NotebookPen } from 'lucide-react';
import { useAppState, useStore } from '@/data/hooks';
import { type LocalDate, formatMonthDay } from '@/domain/date';
import { LIMITS, type Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { Card, CardHead, Icon } from '@/ui';
import { upsertNote } from './model';
import styles from './diary.module.css';

const SAVE_DELAY = 600;

type Status = 'idle' | 'pending' | 'saved';

/**
 * 하루 감상. 입력하면 잠깐 뒤 자동 저장하고, 날짜·화면을 옮기거나 탭을 닫을 때는 바로 저장해요.
 * 날짜마다 key가 바뀌어 새로 그려지고, 이전 날짜의 남은 글은 사라지기 전에 저장돼요.
 * 한글 조합 중에는 바깥 변경(다른 탭)으로 글을 덮어쓰지 않아요.
 */
export function NotesCard({ trip, date, textareaRef, notStarted }: { trip: Trip; date: LocalDate; textareaRef: RefObject<HTMLTextAreaElement | null>; notStarted: boolean }) {
  const store = useStore();
  const { save, failedWrites } = useAppState();
  const saved = trip.notes.find((note) => note.date === date)?.text ?? '';
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState<Status>('idle');
  const [lastSaved, setLastSaved] = useState(saved);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const tripId = trip.id;
  const id = useId();

  // 다른 탭에서 바뀐 글: 쓰는 중이 아닐 때만 받아들여요
  if (saved !== lastSaved) {
    setLastSaved(saved);
    if (pending.current === null && !composing.current && saved !== draft) setDraft(saved);
  }

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = pending.current;
    if (text === null) return;
    pending.current = null;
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

  // 날짜를 옮기거나 화면을 떠날 때 바로 저장
  useEffect(() => {
    const onHide = () => flushRef.current();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
    };
  }, []);

  const onChange = (value: string) => {
    setDraft(value);
    pending.current = value;
    setStatus('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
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
    <Card variant="strong" labelledBy={`${id}-title`} className={styles.notes}>
      <CardHead id={`${id}-title`} icon={NotebookPen} title="감상 노트" right={<span className={styles.notesDate}>{formatMonthDay(date)}</span>} />
      <label htmlFor={`${id}-text`} className="sr-only">
        {formatMonthDay(date)}의 감상
      </label>
      <textarea
        id={`${id}-text`}
        ref={textareaRef}
        className={styles.notesText}
        value={draft}
        maxLength={LIMITS.note}
        placeholder={notStarted ? '떠나기 전 설렘을 먼저 적어 둬도 좋아요…' : '잊고 싶지 않은 장면을 적어 보세요…'}
        onChange={(event) => onChange(event.target.value)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onBlur={() => {
          if (pending.current !== null) {
            flush();
            setStatus('saved');
          }
        }}
        aria-describedby={`${id}-status`}
      />
      <p className={styles.notesStatus} id={`${id}-status`} aria-live="polite">
        {status === 'saved' && save !== 'error' && failedWrites === 0 ? <Icon icon={Check} size={13} /> : null}
        {statusText}
        {draft.length > LIMITS.note - 200 ? <span className={styles.notesCount}> · {draft.length}/{LIMITS.note}자</span> : null}
      </p>
    </Card>
  );
}
