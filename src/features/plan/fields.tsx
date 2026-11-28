/** 계획 화면 전용 입력 도우미: 입력 중에는 화면에만 두고, 다 쓰면(blur·Enter) 저장해요. */
import { useState } from 'react';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { TextAreaField, TextField } from '@/ui';

/** 바깥 값이 바뀌면 초안도 따라가요(렌더 중 비교 방식). */
function useDraft(value: string): [string, (next: string) => void, () => void] {
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(value);
  }
  return [draft, setDraft, () => setDraft(value)];
}

export function NumberDraftField({
  label,
  value,
  min,
  max,
  step = 1,
  onCommit,
  hint,
  hideLabel,
  className,
  suffix,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => void;
  hint?: string;
  hideLabel?: boolean;
  className?: string;
  suffix?: string;
}) {
  const [draft, setDraft, reset] = useDraft(String(value));
  const [error, setError] = useState<string | undefined>();
  const commit = () => {
    const parsed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setError(`${min}~${max} 사이 숫자로 입력해 주세요.`);
      reset();
      return;
    }
    const clamped = Math.min(max, Math.max(min, Math.round(parsed)));
    setError(clamped !== Math.round(parsed) ? `${min}~${max} 사이로 맞췄어요.` : undefined);
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <TextField
      label={suffix ? `${label} (${suffix})` : label}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={setDraft}
      onBlur={commit}
      onEnter={commit}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      className={className}
    />
  );
}

export function TimeField({ label, value, onCommit, className, hideLabel }: { label: string; value: string | undefined; onCommit: (value: string | undefined) => void; className?: string; hideLabel?: boolean }) {
  const [draft, setDraft] = useDraft(value ?? '');
  const commit = () => {
    const next = draft || undefined;
    if (next !== value) onCommit(next);
  };
  return <TextField label={label} type="time" step={300} value={draft} onChange={setDraft} onBlur={commit} onEnter={commit} className={className} hideLabel={hideLabel} />;
}

export function DateField({ label, value, min, max, onCommit, className }: { label: string; value: string | undefined; min: string; max: string; onCommit: (value: string | undefined) => void; className?: string }) {
  const [draft, setDraft] = useDraft(value ?? '');
  const commit = () => {
    const next = draft || undefined;
    if (next !== value) onCommit(next);
  };
  return <TextField label={label} type="date" min={min} max={max} value={draft} onChange={setDraft} onBlur={commit} onEnter={commit} className={className} />;
}

export function MemoField({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useDraft(value);
  // 칸을 벗어나지 않은 채 탭을 닫거나 새로고침해도 쓰던 메모를 저장해요
  useSaveOnLeave(() => {
    if (draft !== value) onCommit(draft);
  });
  return (
    <TextAreaField
      label={label}
      value={draft}
      maxLength={1000}
      rows={2}
      onChange={setDraft}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
    />
  );
}

/** 한 줄 글자 칸: 다 쓰면(blur·Enter) 저장해요. 비우면 undefined. */
export function TextDraftField({ label, value, maxLength, placeholder, onCommit }: { label: string; value: string | undefined; maxLength: number; placeholder?: string; onCommit: (value: string | undefined) => void }) {
  const [draft, setDraft] = useDraft(value ?? '');
  const commit = () => {
    const next = draft.trim() || undefined;
    if (next !== value) onCommit(next);
  };
  useSaveOnLeave(commit);
  return <TextField label={label} value={draft} maxLength={maxLength} placeholder={placeholder} onChange={setDraft} onBlur={commit} onEnter={commit} />;
}
