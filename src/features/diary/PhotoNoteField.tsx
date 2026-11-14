import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '@/data/hooks';
import { LIMITS, type PhotoMeta } from '@/domain/types';
import { TextAreaField } from '@/ui';
import styles from './diary.module.css';

const SAVE_DELAY = 600;

/**
 * 사진 메모 (원본 "사진 메모"). 쓰는 대로 잠깐 뒤 저장하고, 칸을 벗어나거나 사진을 넘기면 바로 저장해요.
 * 백업에는 들어가고 공유 일정에는 들어가지 않아요. 사진마다 key를 바꿔 새로 그려요.
 */
export function PhotoNoteField({ photo }: { photo: PhotoMeta }) {
  const store = useStore();
  const saved = photo.note ?? '';
  const [draft, setDraft] = useState(saved);
  const [lastSaved, setLastSaved] = useState(saved);
  const [status, setStatus] = useState<'idle' | 'pending' | 'saved'>('idle');
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const photoId = photo.id;

  // 다른 탭에서 바뀐 메모: 쓰는 중이 아닐 때만 받아들여요
  if (saved !== lastSaved) {
    setLastSaved(saved);
    if (pending.current === null && !composing.current && saved !== draft) setDraft(saved);
  }

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const text = pending.current;
    if (text === null) return;
    pending.current = null;
    const note = text.slice(0, LIMITS.photoNote);
    store.updatePhoto(photoId, { note: note.trim() ? note : undefined });
  }, [store, photoId]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  // 사진을 넘기거나 닫거나 탭을 숨길 때 바로 저장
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
      if (composing.current) return; // 조합 중 낱자는 저장하지 않고 조합이 끝날 때 저장해요
      flush();
      setStatus('saved');
    }, SAVE_DELAY);
  };

  return (
    <TextAreaField
      label="사진 메모"
      value={draft}
      onChange={onChange}
      maxLength={LIMITS.photoNote}
      rows={3}
      placeholder="이 장면에 남기고 싶은 말"
      hint={status === 'pending' ? '저장 중…' : status === 'saved' ? '저장됨 · 공유 일정에는 들어가지 않아요' : `${LIMITS.photoNote}자까지 · 공유 일정에는 들어가지 않아요`}
      className={styles.photoNote}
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
    />
  );
}
