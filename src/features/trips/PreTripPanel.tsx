import { useCallback, useId, useRef, useState } from 'react';
import { Check, MapPinned } from 'lucide-react';
import { useAppState, useStore } from '@/data/hooks';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { LIMITS, type Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { upsertNote } from '@/features/diary/model';
import { Icon, LinkButton, TextAreaField } from '@/ui';
import styles from './trips.module.css';

const SAVE_DELAY = 600;

/**
 * 떠나기 전 준비: D-day 옆에 일정·담은 곳 수와 "기대되는 점" 한 줄 메모.
 * 메모는 예전 다이어리의 "떠나기 전 감상"과 같은 곳 — 여행 첫날(startDate)의 감상 노트(trip.notes)에 저장해요.
 * 그래서 여행이 시작되면 다이어리 첫날의 감상 칸에 그대로 나타나고, 예전에 적은 글도 여기서 이어 써요.
 */
export function PreTripPanel({ trip, panelId }: { trip: Trip; panelId: string }) {
  const store = useStore();
  const { save, failedWrites } = useAppState();
  const first = trip.startDate;
  const saved = trip.notes.find((note) => note.date === first)?.text ?? '';
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState<'idle' | 'pending' | 'saved'>('idle');
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const statusId = useId();
  const fieldId = useId();
  const tripId = trip.id;

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = pending.current;
    if (text === null) return;
    pending.current = null;
    try {
      store.updateTrip(tripId, (current) => upsertNote(current, current.startDate, text, getNow().toISOString()));
    } catch {
      /* 길이는 maxLength로 막혀 있어요 */
    }
  }, [store, tripId]);
  useSaveOnLeave(flush);

  const commit = () => {
    if (pending.current === null) return;
    flush();
    setStatus('saved');
  };

  const onChange = (value: string) => {
    setDraft(value);
    pending.current = value;
    setStatus('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (composing.current) return;
      commit();
    }, SAVE_DELAY);
  };

  const failed = save === 'error' || failedWrites > 0;
  const statusText = failed ? '아직 저장을 확인하지 못했어요. 글은 화면에 그대로 있어요.' : status === 'pending' || save === 'saving' ? '저장 중…' : status === 'saved' ? '저장됨' : '쓰는 대로 이 기기에 저장돼요';

  return (
    <div className={styles.pre} id={panelId} role="group" aria-label={`${trip.name} 떠나기 전 준비`}>
      <p className={styles.preStats}>
        일정 {trip.schedule.length}곳 <span aria-hidden="true">·</span> 담은 곳 {trip.places.length}곳
      </p>
      <TextAreaField
        label="기대되는 점"
        value={draft}
        onChange={onChange}
        maxLength={LIMITS.note}
        rows={3}
        placeholder="설레는 점이나 꼭 하고 싶은 일을 적어 두세요"
        hint="첫날 다이어리에 함께 남아요"
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
          commit();
        }}
        onBlur={commit}
        id={fieldId}
        aria-describedby={`${fieldId}-hint ${statusId}`}
      />
      <p className={styles.preStatus} id={statusId} aria-live="polite">
        {status === 'saved' && !failed ? <Icon icon={Check} size={13} /> : null}
        {statusText}
      </p>
      <LinkButton to={`/plan?trip=${trip.id}`} size="sm" icon={MapPinned}>
        계획 보러 가기
      </LinkButton>
    </div>
  );
}
