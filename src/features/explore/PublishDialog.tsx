import { useMemo, useRef, useState } from 'react';
import { Link2, Share2 } from 'lucide-react';
import { isCloudConfigured } from '@/data/supabase/config';
import { useJoinedTripIds, useNow, usePreferences, useShared, useTrips } from '@/data/hooks';
import { formatRange } from '@/domain/date';
import { tripStatus, tripTitlePlace } from '@/domain/trip';
import { shareExcludedPlaces, tripToShared } from '@/domain/share';
import type { Trip } from '@/domain/types';
import { Button, Chip, Cover, Dialog, EmptyState, LinkButton, Note, TextField, useToast } from '@/ui';
import { type PublishOutcome, findPublished, useLocalAuthor, useNeedsSignIn, useSharedActions, useUserId } from '@/features/shared/api';
import { copyText } from '@/features/shared/clipboard';
import { SharedDays } from '@/features/shared/SharedDays';
import styles from './explore.module.css';

type Visibility = 'public' | 'link';

function reasonText(reason: 'sample' | 'empty'): string {
  return reason === 'sample' ? '샘플 여행은 공유할 수 없어요.' : '일정에 올린 장소가 있어야 공유할 수 있어요.';
}

function failureText(outcome: PublishOutcome & { ok: false }): string {
  return outcome.reason === 'auth' || outcome.reason === 'error' ? outcome.message : `${reasonText(outcome.reason)} 공유 상태는 그대로예요.`;
}

function TripPicker({ onPick }: { onPick: (id: string) => void }) {
  const trips = useTrips();
  const now = useNow();
  const author = useLocalAuthor();
  // 같이 쓰는 남의 여행(편집자로 참여)은 소유자만 공유 일정으로 올릴 수 있어요 (docs/design/collab.md COD-7)
  const joined = useJoinedTripIds();
  const rows = useMemo(
    () =>
      trips
        .filter((trip) => !trip.isSample && !trip.archived && !joined.has(trip.id))
        .map((trip) => {
          const result = tripToShared(trip, author, { token: 'preview', visibility: 'link', includeNotes: false, now });
          return { trip, past: tripStatus(trip, now) === 'past', blocked: result.ok ? null : result.reason };
        })
        .sort((a, b) => Number(b.past) - Number(a.past) || b.trip.startDate.localeCompare(a.trip.startDate)),
    [trips, author, now, joined],
  );

  if (rows.length === 0) {
    return (
      <EmptyState
        title="공유할 여행이 아직 없어요"
        body="여행을 만들고 일정을 채우면 다른 여행자에게 공유할 수 있어요."
        actions={
          <LinkButton to="/trips/new" variant="primary">
            새 여행 계획
          </LinkButton>
        }
      />
    );
  }
  return (
    <>
      <p>공유할 여행을 골라 주세요. 다녀온 여행이 먼저 나와요.</p>
      <ul className={styles.pick} aria-label="내 여행">
        {rows.map(({ trip, past, blocked }) => (
          <li key={trip.id}>
            <button type="button" className={styles.pickBtn} disabled={blocked !== null} onClick={() => onPick(trip.id)}>
              <span className={styles.pickThumb}>
                <Cover src={trip.cover} seed={trip.name} variant="thumb" />
              </span>
              <span>
                <span className={`display ${styles.pickName}`}>{trip.name}</span>
                <span className={styles.pickMeta}>
                  <Chip variant={past ? 'pink' : 'lime'}>{past ? '다녀온 여행' : '계획 중'}</Chip>
                  <span>
                    {tripTitlePlace(trip)} · {formatRange(trip.startDate, trip.endDate)}
                  </span>
                  {blocked ? <span>{reasonText(blocked)}</span> : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function PreviewStep({ trip, onBack, onDone, onClose }: { trip: Trip; onBack: () => void; onDone: (outcome: PublishOutcome & { ok: true }) => void; onClose: () => void }) {
  const now = useNow();
  const author = useLocalAuthor();
  const actions = useSharedActions();
  const toast = useToast();
  const [visibility, setVisibility] = useState<Visibility>('link');
  const [includeNotes, setIncludeNotes] = useState(false);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const preview = tripToShared(trip, author, { token: 'preview', visibility, includeNotes, now });
  const excluded = shareExcludedPlaces(trip);
  const existing = findPublished(useShared(), trip.id, useUserId());
  const needsSignIn = useNeedsSignIn();

  const publish = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const outcome = await actions.publish(trip, { visibility, includeNotes });
      if (outcome.ok) onDone(outcome);
      else {
        busy.current = false;
        toast.error(failureText(outcome));
      }
    } catch {
      busy.current = false;
      toast.error('공유하지 못했어요. 내 여행은 그대로예요.');
    } finally {
      setPending(false);
    }
  };

  if (!preview.ok) {
    return (
      <Dialog
        open
        onClose={onClose}
        wide
        title="이 내용을 공유할까요?"
        actions={
          <>
            <Button variant="quiet" onClick={onClose}>
              닫기
            </Button>
            <Button onClick={onBack}>다른 여행 고르기</Button>
          </>
        }
      >
        <div className={styles.form}>
          <Note tone="warn">{reasonText(preview.reason)}</Note>
        </div>
      </Dialog>
    );
  }
  const itemCount = preview.shared.items.length;
  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title="이 내용을 공유할까요?"
      actions={
        <>
          <Button variant="quiet" onClick={onBack}>
            뒤로
          </Button>
          <Button variant="primary" icon={Share2} onClick={() => void publish()} disabled={pending} aria-busy={pending || undefined}>
            {existing ? '내용 바꾸기' : visibility === 'public' ? '공개로 공유하기' : '링크로 공유하기'}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <p>
          <span className="display">{trip.name}</span> · {preview.shared.days}일 · {itemCount}곳. 아래 내용이 그대로 공개돼요.
        </p>
        <div className={styles.privacy}>
          <div className={styles.privacyBox}>
            <strong>공개돼요</strong>
            여행 이름, 도시, 다녀온 달, 일차별 장소와 시각, 장소 분류, 스타일 태그, 작성자 이름({author.name}){includeNotes ? ', 장소 메모' : ''}
          </div>
          <div className={styles.privacyBox}>
            <strong>공개되지 않아요</strong>
            사진과 사진 메모, 동행자, 예산, 숙소, 방문 기록, 날짜별 감상, 정확한 날짜{includeNotes ? '' : ', 장소 메모'}
            {excluded.length > 0 ? (
              <span className={styles.privacyExcluded}>
                공유에서 뺀 장소 {excluded.length}곳: {excluded.map((place) => place.name).join(', ')}
              </span>
            ) : null}
          </div>
        </div>
        {needsSignIn ? (
          <Note tone="warn">
            공유 링크를 만들려면 로그인해 주세요. 기기의 여행은 그대로예요.{' '}
            <LinkButton to="/auth" size="sm" variant="quiet">
              로그인
            </LinkButton>
          </Note>
        ) : null}
        {existing ? <Note>이미 공유한 일정이에요. 다시 공유하면 새 링크를 만들지 않고 지금 내용으로 바꿔요. 링크는 그대로예요.</Note> : null}
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>공개 범위</legend>
          <label className={styles.choice}>
            <input type="radio" name="visibility" checked={visibility === 'link'} onChange={() => setVisibility('link')} />
            <span>
              <span className={styles.choiceTitle}>링크만</span>
              <span className={styles.choiceHint}>링크를 아는 사람만 볼 수 있어요. 탐색에는 나오지 않아요.</span>
            </span>
          </label>
          <label className={styles.choice}>
            <input type="radio" name="visibility" checked={visibility === 'public'} onChange={() => setVisibility('public')} />
            <span>
              <span className={styles.choiceTitle}>공개</span>
              <span className={styles.choiceHint}>탐색의 공유 일정에 올라가 누구나 볼 수 있어요.</span>
            </span>
          </label>
        </fieldset>
        <label className={styles.choice}>
          <input type="checkbox" checked={includeNotes} onChange={(event) => setIncludeNotes(event.target.checked)} />
          <span>
            <span className={styles.choiceTitle}>장소 메모도 함께 공개</span>
            <span className={styles.choiceHint}>끄면 메모는 공유본에 들어가지 않아요.</span>
          </span>
        </label>
        <div className={styles.previewScroll} tabIndex={0} role="region" aria-label="공개될 일정 미리보기">
          <SharedDays shared={preview.shared} />
        </div>
      </div>
    </Dialog>
  );
}

function DoneStep({ outcome, onClose, onDismiss }: { outcome: PublishOutcome & { ok: true }; onClose: () => void; onDismiss: () => void }) {
  const toast = useToast();
  const copy = async () => {
    const ok = await copyText(outcome.link);
    if (ok) toast.show({ message: '링크를 복사했어요.' });
    else {
      document.getElementById('share-link')?.focus();
      toast.error('자동으로 복사하지 못했어요. 선택된 주소를 직접 복사해 주세요.');
    }
  };
  return (
    <Dialog
      open
      onClose={onDismiss}
      wide
      title="공유했어요"
      actions={
        <>
          <LinkButton to={`/shared/${encodeURIComponent(outcome.shared.token)}`}>일정 보기</LinkButton>
          <Button variant="quiet" onClick={onClose}>
            닫기
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Note>
          {outcome.shared.visibility === 'public' ? '공유했어요. 탐색의 공유 일정에서 볼 수 있어요.' : '공유했어요. 링크를 아는 사람만 볼 수 있어요.'} 언제든 공유를 멈출 수 있어요.
        </Note>
        <div className={styles.linkRow}>
          <TextField id="share-link" label="공유 링크" value={outcome.link} onChange={() => undefined} readOnly onFocus={(event) => event.currentTarget.select()} />
          <Button variant="primary" icon={Link2} onClick={copy}>
            링크 복사
          </Button>
        </div>
        {isCloudConfigured() && <p className={styles.choiceHint}>메신저로 링크를 보내면 여행 이름과 며칠, 몇 곳인지, 도시 사진이 먼저 보여요. 사진이 없는 도시는 기본 그림이에요.</p>}
      </div>
    </Dialog>
  );
}

/** 내 일정 공유하기: 여행 고르기 → 공개될 내용 미리보기와 공개 범위 → 링크. 열 때마다 새로 시작해요. */
export function PublishDialog({ open, initialTripId, onClose }: { open: boolean; initialTripId: string | null; onClose: () => void }) {
  return open ? <PublishBody initialTripId={initialTripId} onClose={onClose} /> : null;
}

function PublishBody({ initialTripId, onClose }: { initialTripId: string | null; onClose: () => void }) {
  const trips = useTrips();
  usePreferences();
  const joined = useJoinedTripIds();
  const [tripId, setTripId] = useState<string | null>(initialTripId);
  const [done, setDone] = useState<(PublishOutcome & { ok: true }) | null>(null);
  const trip = tripId ? trips.find((candidate) => candidate.id === tripId && !candidate.isSample && !joined.has(candidate.id)) : undefined;
  const doneAt = useRef(0);
  const finish = (outcome: PublishOutcome & { ok: true }) => {
    doneAt.current = performance.now();
    setDone(outcome);
  };
  // 공유하기를 연달아 눌렀을 때 두 번째 클릭이 배경에 떨어져 대화상자가 닫히지 않게 해요.
  const close = () => {
    if (done && performance.now() - doneAt.current < 600) return;
    onClose();
  };

  if (done) return <DoneStep outcome={done} onClose={onClose} onDismiss={close} />;
  if (trip) return <PreviewStep trip={trip} onBack={() => setTripId(null)} onDone={finish} onClose={close} />;
  return (
    <Dialog
      open
      onClose={close}
      wide
      title="내 일정 공유하기"
      actions={
        <Button variant="quiet" onClick={onClose}>
          닫기
        </Button>
      }
    >
      {initialTripId && !trip && tripId === initialTripId ? (
        <Note tone="warn">{joined.has(initialTripId) ? '그 여행은 소유자만 공개할 수 있어요. 내 여행을 골라 주세요.' : '그 여행은 공유할 수 없어요. 다른 여행을 골라 주세요.'}</Note>
      ) : null}
      <TripPicker onPick={setTripId} />
    </Dialog>
  );
}
