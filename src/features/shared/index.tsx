import { type ReactNode, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, Bookmark, BookmarkCheck, CalendarPlus, Flag, Link2, Share2, Undo2 } from 'lucide-react';
import { useNow, useTrip, useTripAccess } from '@/data/hooks';
import { addDays, formatRange, isValidDate } from '@/domain/date';
import { parseShareToken, sharedPlace, tripToShared } from '@/domain/share';
import type { SharedItinerary } from '@/domain/types';
import { Button, Card, Chip, Cover, Dialog, EmptyState, LinkButton, Note, SelectField, Skeleton, TextField, useToast } from '@/ui';
import { ORIGIN_GONE_TEXT, useDeviceToday, useIsMine, useLocalAuthor, useOriginAvailable, useSharedActions, useSharedLookup, type SharedActions } from './api';
import { copyText } from './clipboard';
import { SharedDays } from './SharedDays';
import styles from './shared.module.css';

const REPORT_REASONS = [
  { value: '광고·스팸', label: '광고나 스팸이에요' },
  { value: '부적절한 내용', label: '부적절한 내용이 있어요' },
  { value: '개인 정보', label: '개인 정보가 들어 있어요' },
  { value: '저작권', label: '다른 사람의 글을 가져왔어요' },
  { value: '기타', label: '기타' },
] as const;

function BackLink() {
  return (
    <div className={styles.crumbs}>
      <LinkButton to="/explore?tab=shared" variant="quiet" size="sm" icon={ArrowLeft}>
        공유 일정
      </LinkButton>
    </div>
  );
}

function StateCard({ title, body, actions }: { title: string; body?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.stateWrap}>
      <Card variant="strong">
        <EmptyState title={title} body={body} actions={actions} />
      </Card>
    </div>
  );
}

function OriginAttribution({ origin }: { origin: NonNullable<SharedItinerary['origin']> }) {
  const available = useOriginAvailable(origin.token);
  return (
    <p className={styles.attribution}>
      <span className="display">{origin.author}</span>님의 일정을 다듬었어요
      {origin.token ? (
        available ? (
          <>
            {' · '}
            <Link to={`/shared/${encodeURIComponent(origin.token)}`}>원본 보기</Link>
          </>
        ) : (
          <>
            {' · '}
            {ORIGIN_GONE_TEXT}
          </>
        )
      ) : null}
    </p>
  );
}

function NotFound() {
  return (
    <StateCard
      title="이 공유 일정은 더 이상 볼 수 없어요"
      body="공유가 중지됐거나 주소가 바뀌었어요. 내 여행은 그대로예요."
      actions={
        <LinkButton to="/explore?tab=shared" variant="primary">
          공유 일정 둘러보기
        </LinkButton>
      }
    />
  );
}

// ───────────── 내 여행으로 복사 ─────────────

function CopyDialog({ shared, open, onClose, actions }: { shared: SharedItinerary; open: boolean; onClose: () => void; actions: SharedActions }) {
  const today = useDeviceToday();
  const navigate = useNavigate();
  const toast = useToast();
  const [startDate, setStartDate] = useState(() => addDays(today, 30));
  const [error, setError] = useState<string | undefined>();
  const busy = useRef(false);
  const valid = isValidDate(startDate);

  const submit = () => {
    if (busy.current) return;
    if (!valid) {
      setError('올바른 날짜를 골라 주세요.');
      return;
    }
    busy.current = true;
    try {
      const trip = actions.copyToTrip(shared, startDate);
      toast.show({ message: '내 여행으로 복사했어요. 새 날짜의 영업시간과 이동시간을 다시 확인해 주세요.' });
      onClose();
      navigate(`/plan?trip=${encodeURIComponent(trip.id)}`);
    } catch {
      busy.current = false;
      toast.error('복사하지 못했어요. 내 여행은 그대로예요.');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="내 여행으로 복사"
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" icon={CalendarPlus} onClick={submit}>
            복사하기
          </Button>
        </>
      }
    >
      <div className={styles.dialogForm}>
        <TextField
          label="여행 시작일"
          type="date"
          value={startDate}
          onChange={(value) => {
            setStartDate(value);
            setError(undefined);
          }}
          onEnter={submit}
          error={error}
          hint="고른 날짜부터 일정이 이어져요."
        />
        {valid ? <p className={styles.dialogSummary}>{formatRange(startDate, addDays(startDate, shared.days - 1))} · {shared.days}일</p> : null}
        <Note>복사하면 내 여행에 새로 만들어져요. 원본은 바뀌지 않고, 영업시간은 확인되지 않은 상태로 들어와요.</Note>
      </div>
    </Dialog>
  );
}

function ReportDialog({ shared, open, onClose, actions }: { shared: SharedItinerary; open: boolean; onClose: () => void; actions: SharedActions }) {
  const [reason, setReason] = useState<string>(REPORT_REASONS[0].value);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="이 일정을 신고할까요?"
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            취소
          </Button>
          <Button
            variant="danger"
            icon={Flag}
            onClick={() => {
              void actions.report(shared, reason);
              onClose();
            }}
          >
            신고하기
          </Button>
        </>
      }
    >
      <div className={styles.dialogForm}>
        <p>신고는 보낸 뒤에 취소할 수 없어요.</p>
        <SelectField label="신고 사유" value={reason} onChange={setReason} options={REPORT_REASONS} />
      </div>
    </Dialog>
  );
}

// ───────────── 상세 ─────────────

function Detail({ shared, mode, saved, actions, previewTripId }: { shared: SharedItinerary; mode: 'live' | 'preview'; saved: boolean; actions: SharedActions; previewTripId?: string }) {
  const toast = useToast();
  const [copyOpen, setCopyOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const first = shared.destinations[0];
  const mine = useIsMine()(shared);
  const live = mode === 'live';
  const canModerate = live && !mine && !shared.isSample;
  const ownerOnly = useTripAccess(previewTripId).role !== 'owner';

  const copyLink = async () => {
    const ok = await copyText(actions.linkFor(shared.token));
    if (ok) toast.show({ message: '링크를 복사했어요.' });
    else toast.error('링크를 복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.');
  };

  return (
    <div className={styles.page}>
      <BackLink />
      {mode === 'preview' ? <Note tone="warn">공유 미리보기예요. 아직 아무에게도 공개되지 않았어요. 사진, 동행자, 예산, 숙소, 방문 기록은 들어 있지 않아요.</Note> : null}
      {shared.isSample ? <Note>TripDiary가 예시로 만든 샘플 일정이에요. 실제 여행자의 기록은 아니에요.</Note> : null}
      <Card variant="strong" flush className={styles.hero} label="일정 요약">
        <div className={styles.heroCover}>
          <Cover src={shared.cover} seed={shared.title} eager alt="" />
        </div>
        <div className={styles.heroBody}>
          <div>
            <h1 className={`display ${styles.heroPlace}`}>{first?.city ?? sharedPlace(shared)}</h1>
            {first?.country ? <p className={styles.fine}>{first.country}</p> : null}
          </div>
          <p className={styles.heroTitle}>{shared.title}</p>
          <div className={styles.chips}>
            <Chip variant="lime">{shared.days}일</Chip>
            <Chip>{Number(shared.month.slice(5, 7))}월</Chip>
            {shared.companionStyle ? <Chip>{shared.companionStyle}</Chip> : null}
            {shared.themes.map((theme) => (
              <Chip key={theme}>{theme}</Chip>
            ))}
            {mine ? <Chip variant="pink">{shared.visibility === 'public' ? '공개' : '링크만'}</Chip> : null}
          </div>
          <p className={styles.heroAuthor}>
            <span className="display">{shared.author.name}</span>님의 일정 · 복사 {shared.copies.toLocaleString('ko-KR')}
          </p>
          {shared.origin ? <OriginAttribution origin={shared.origin} /> : null}
          <div className={styles.actions}>
            {live ? (
              <>
                <Button variant="primary" icon={CalendarPlus} onClick={() => setCopyOpen(true)}>
                  내 여행으로 복사
                </Button>
                <Button icon={saved ? BookmarkCheck : Bookmark} aria-pressed={saved} onClick={() => actions.toggleSaved(shared.token)}>
                  {saved ? '저장함' : '저장'}
                </Button>
                <Button icon={Link2} onClick={copyLink}>
                  링크 복사
                </Button>
                {mine ? (
                  <Button variant="danger" icon={Undo2} onClick={() => void actions.unpublish(shared.token)}>
                    공유 멈추기
                  </Button>
                ) : null}
                {canModerate ? (
                  <>
                    <Button variant="quiet" icon={Ban} onClick={() => actions.blockAuthor(shared.author)}>
                      작성자 차단
                    </Button>
                    <Button variant="quiet" icon={Flag} onClick={() => setReportOpen(true)}>
                      신고
                    </Button>
                  </>
                ) : null}
              </>
            ) : ownerOnly ? (
              // 같이 쓰는 남의 여행은 소유자만 공유 일정으로 올려요 (docs/design/collab.md 2-6, 소유자 결정 9)
              <p className={styles.fine}>소유자만 공개할 수 있어요.</p>
            ) : (
              <LinkButton to={`/explore?tab=shared&share=${encodeURIComponent(previewTripId ?? '')}`} variant="primary" icon={Share2}>
                이 일정 공유하기
              </LinkButton>
            )}
          </div>
        </div>
      </Card>
      <SharedDays shared={shared} />
      {live ? (
        <>
          <CopyDialog shared={shared} open={copyOpen} onClose={() => setCopyOpen(false)} actions={actions} />
          <ReportDialog shared={shared} open={reportOpen} onClose={() => setReportOpen(false)} actions={actions} />
        </>
      ) : null}
    </div>
  );
}

function Loading() {
  return (
    <div className={styles.page} aria-busy="true">
      <Skeleton height={240} style={{ borderRadius: 'var(--radius-card)' }} />
      <Skeleton height={180} style={{ borderRadius: 'var(--radius-card)' }} />
    </div>
  );
}

function PreviewView({ tripId }: { tripId: string }) {
  const trip = useTrip(tripId);
  const now = useNow();
  const author = useLocalAuthor();
  const actions = useSharedActions();
  const lookup = useSharedLookup('preview');
  if (lookup.state === 'loading') return <Loading />;
  if (!trip) return <NotFound />;
  const result = tripToShared(trip, author, { token: 'preview', visibility: 'link', includeNotes: false, now });
  if (!result.ok) {
    return (
      <StateCard
        title={result.reason === 'sample' ? '샘플 여행은 공유할 수 없어요.' : '일정에 올린 장소가 있어야 미리 볼 수 있어요.'}
        body={result.reason === 'sample' ? '내 여행을 만들면 공유 일정으로 공유할 수 있어요.' : '여행 계획에서 장소를 일정에 올려 주세요.'}
        actions={
          <LinkButton to={`/plan?trip=${encodeURIComponent(trip.id)}`} variant="primary">
            여행 계획으로
          </LinkButton>
        }
      />
    );
  }
  const previewShared = result.shared;
  return <Detail shared={previewShared} mode="preview" saved={false} actions={actions} previewTripId={trip.id} />;
}

/** /shared/:token — 공유 일정 보기. `preview:<tripId>`는 공유 전 미리보기예요. */
export default function SharedPage() {
  const { token } = useParams();
  const parsed = parseShareToken(token);
  if (!parsed) return <NotFound />;
  if (parsed.kind === 'preview') return <PreviewView tripId={parsed.tripId} />;
  return <LiveView token={parsed.token} />;
}

function LiveView({ token }: { token: string }) {
  const lookup = useSharedLookup(token);
  const actions = useSharedActions();
  if (lookup.state === 'loading') return <Loading />;
  if (lookup.state === 'missing') return <NotFound />;
  if (lookup.state === 'error') {
    return (
      <StateCard
        title="공유 일정을 불러오지 못했어요."
        body={lookup.message}
        actions={
          <>
            <Button variant="primary" onClick={lookup.retry}>
              다시 시도
            </Button>
            <LinkButton to="/explore?tab=shared">공유 일정 둘러보기</LinkButton>
          </>
        }
      />
    );
  }
  if (lookup.state === 'invalid') {
    return (
      <StateCard
        title="이 일정을 열 수 없어요."
        body="내용이 올바르지 않아 보여 드리지 않았어요. 내 여행은 그대로예요."
        actions={
          <LinkButton to="/explore?tab=shared" variant="primary">
            공유 일정 둘러보기
          </LinkButton>
        }
      />
    );
  }
  if (lookup.state === 'blocked') {
    return (
      <StateCard
        title="차단한 작성자의 일정이에요."
        body={`${lookup.shared.author.name}님을 차단해서 일정을 숨겼어요.`}
        actions={
          <>
            <Button variant="primary" onClick={() => actions.unblockAuthor(lookup.shared.author.id)}>
              차단 해제
            </Button>
            <LinkButton to="/explore?tab=shared">공유 일정 둘러보기</LinkButton>
          </>
        }
      />
    );
  }
  return <Detail shared={lookup.shared} mode="live" saved={lookup.saved} actions={actions} />;
}
