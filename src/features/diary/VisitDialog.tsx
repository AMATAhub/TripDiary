import { useRef, useState } from 'react';
import { fieldPath } from '@/data/hooks';
import { formatMonthDayWeek, isValidTime } from '@/domain/date';
import { zoneLabel } from '@/domain/zoneLabel';
import { LIMITS, type Trip } from '@/domain/types';
import { PresenceCell, PresenceScope, usePresenceHold } from '@/features/collab-presence';
import { Button, Dialog, Note, SelectField, TextAreaField, TextField, useToast } from '@/ui';
import { type VisitDraft, useDiaryActions } from './useDiaryActions';
import styles from './diary.module.css';

interface Props {
  trip: Trip;
  initial: VisitDraft;
  onClose: () => void;
}

/** 방문 기록 쓰기·고치기. 예정 일정은 건드리지 않아요. 열 때마다 새로 그려요(key). */
export function VisitDialog(props: Props) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <VisitDialogBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 고치는 동안 이 방문을 편집 중으로 보내고, 다른 멤버가 고치는 칸에 표시해요. 새 기록은 보내지 않아요. */
function VisitDialogBody({ trip, initial, onClose }: Props) {
  const actions = useDiaryActions(trip);
  const toast = useToast();
  const [opened] = useState<VisitDraft>(initial);
  const [draft, setDraft] = useState<VisitDraft>(opened);
  const [errors, setErrors] = useState<{ title?: string; time?: string }>({});
  const submitting = useRef(false);
  const editing = !!initial.id;
  const presencePath = (field?: string) => (initial.id ? fieldPath('visits', initial.id, field) : null);
  usePresenceHold(presencePath());

  const placeOptions = [
    { value: '', label: '연결하지 않기' },
    ...trip.places.map((place) => ({ value: place.id, label: place.name })),
  ];

  const submit = () => {
    if (submitting.current) return;
    const next: typeof errors = {};
    if (!draft.title.trim()) next.title = '기록 제목을 적어 주세요.';
    if (draft.time && !isValidTime(draft.time)) next.time = '시각을 다시 확인해 주세요.';
    setErrors(next);
    if (next.title || next.time) return;
    submitting.current = true;
    const saved = actions.saveVisit(draft);
    if (saved) {
      toast.show({ message: editing ? '방문 기록을 고쳤어요.' : '방문 기록을 남겼어요.' });
      onClose();
    } else {
      submitting.current = false;
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      unsaved={(['title', 'time', 'placeId', 'memo'] as const).some((key) => (draft[key] ?? '') !== (opened[key] ?? ''))}
      title={editing ? '방문 기록 고치기' : '방문 기록 남기기'}
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={submit}>
            {editing ? '고친 내용 저장' : '기록 저장'}
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Note>
          {formatMonthDayWeek(draft.date)} · {zoneLabel(trip.timezone, trip.destinations, draft.date)} 기준이에요. 예정 일정은 바뀌지 않아요.
        </Note>
        <PresenceCell path={presencePath('title')}>
          <TextField
            label="다녀온 곳·기록 제목"
            value={draft.title}
            maxLength={LIMITS.placeName}
            required
            autoFocus
            error={errors.title}
            onChange={(title) => setDraft((current) => ({ ...current, title }))}
            onEnter={submit}
          />
        </PresenceCell>
        <div className={styles.formRow}>
          <PresenceCell path={presencePath('time')}>
            <TextField label="실제 방문 시각" type="time" value={draft.time ?? ''} error={errors.time} hint="몰라도 괜찮아요" onChange={(time) => setDraft((current) => ({ ...current, time }))} />
          </PresenceCell>
          <SelectField label="담은 장소와 연결" value={draft.placeId ?? ''} options={placeOptions} onChange={(placeId) => setDraft((current) => ({ ...current, placeId: placeId || undefined }))} />
        </div>
        <PresenceCell path={presencePath('memo')}>
          <TextAreaField label="남기고 싶은 메모" value={draft.memo} maxLength={LIMITS.memo} rows={3} onChange={(memo) => setDraft((current) => ({ ...current, memo }))} />
        </PresenceCell>
      </form>
    </Dialog>
  );
}
