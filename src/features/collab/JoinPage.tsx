/**
 * /join/:token — 편집 링크로 참여하기 (docs/design/collab.md 5장).
 * 로그인 전 → 로그인하고 돌아오기 · 미리보기(여행 이름·소유자 닉네임만) · 닉네임이 비었으면 먼저 받기 · 참여/거절 · 오류 화면.
 */
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CloudOff, Hourglass, Link2Off, LogIn, TimerOff, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NICKNAME_MAX, type CollabResult, cleanNickname, useCollabActions, useMyNickname, usePreferences, useTripAccess } from '@/data/hooks';
import { isInviteToken } from '@/domain/collab';
import type { InvitePreview } from '@/data/supabase/membersApi';
import { Button, Card, Chip, Cover, Icon, LinkButton, Note, PageHeader, Skeleton, TextField } from '@/ui';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { carryToast } from './CollabNoticeHost';
import { COLLAB_MESSAGES, type CollabFailure, useAuthState, useLazyCloudStatus, withKeepNote } from './env';
import { COLLAB_COPY } from './model';
import { NICKNAME_REQUIRED, NICKNAME_SAVE_FAILED, useProfileName } from './NicknameField';
import styles from './collab.module.css';

const ERROR_VIEW: Partial<Record<CollabFailure, { icon: LucideIcon; title: string }>> = {
  invalid: { icon: Link2Off, title: '열 수 없는 초대예요' },
  expired: { icon: TimerOff, title: '끝난 초대예요' },
  member_limit: { icon: Users, title: '자리가 다 찼어요' },
  rate_limited: { icon: Hourglass, title: '잠시 뒤 다시 해 주세요' },
  network: { icon: CloudOff, title: '초대를 불러오지 못했어요' },
  auth: { icon: LogIn, title: '다시 로그인해 주세요' },
};

function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export default function JoinPage() {
  const { token = '' } = useParams<{ token: string }>();
  return (
    <div className={styles.joinPage}>
      <PageHeader title="함께 편집 초대" />
      <JoinContent token={token} />
    </div>
  );
}

function Home() {
  return (
    <LinkButton to="/" variant="quiet">
      홈으로
    </LinkButton>
  );
}

/** 초대를 열 수 없을 때의 카드. 제목을 제목 요소(h2)로 둬서 화면 읽기 프로그램이 제목으로 건너뛸 수 있어요. */
function JoinState({ icon, title, body, actions }: { icon?: LucideIcon; title: string; body?: ReactNode; actions?: ReactNode }) {
  return (
    <Card variant="strong" className={styles.joinCard}>
      <div className={styles.joinState}>
        {icon ? <Icon icon={icon} size={22} /> : null}
        <h2 className={styles.joinStateTitle}>{title}</h2>
        {body ? <p className={styles.noticeText}>{body}</p> : null}
        {actions ? <div className={styles.joinActions}>{actions}</div> : null}
      </div>
    </Card>
  );
}

function JoinError({ reason, message, token, onRetry }: { reason: CollabFailure; message: string; token: string; onRetry: () => void }) {
  const view = ERROR_VIEW[reason] ?? ERROR_VIEW.invalid;
  const returnTo = `/join/${token}`;
  return (
    <JoinState
      icon={view?.icon}
      title={view?.title ?? '열 수 없는 초대예요'}
      body={withKeepNote(message)}
      actions={
        reason === 'network' ? (
          <>
            <Button variant="primary" onClick={onRetry}>
              다시 시도
            </Button>
            <Home />
          </>
        ) : reason === 'auth' ? (
          <LoginLinkButton returnTo={returnTo} />
        ) : (
          <Home />
        )
      }
    />
  );
}

function JoinContent({ token }: { token: string }) {
  const auth = useAuthState();
  const preferences = usePreferences();
  const cloud = useLazyCloudStatus();
  const me = useTripAccess(null).ownerId;
  const valid = isInviteToken(token);
  const online = useOnline();

  if (auth.status === 'disabled') {
    return <JoinState icon={Users} title="이 버전에서는 함께 편집을 쓸 수 없어요" body="기록은 이 기기에 그대로예요." actions={<Home />} />;
  }
  if (!valid) return <JoinError reason="invalid" message={COLLAB_MESSAGES.invalid} token={token} onRetry={() => undefined} />;
  if (auth.status === 'loading') return <Skeleton height={220} className={styles.joinCard} />;
  if (auth.status === 'signed-out') {
    return (
      <Card variant="strong" className={styles.joinCard}>
        <div className={styles.joinBody}>
          <h2 className={styles.joinTitle}>함께 편집 초대를 받았어요</h2>
          <p className={styles.noticeText}>초대를 열려면 로그인해 주세요. 로그인하면 이 화면으로 돌아와요.</p>
          <div className={styles.joinActions}>
            <LoginLinkButton returnTo={`/join/${token}`}>로그인하고 초대 보기</LoginLinkButton>
            <LinkButton to="/" variant="quiet">
              나중에 할게요
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }
  if (!online) return <Note tone="warn">지금은 오프라인이에요. 연결되면 초대를 열 수 있어요.</Note>;
  if (preferences.cloudSyncOff) {
    return (
      <JoinState
        icon={Users}
        title="클라우드 동기화를 켜야 함께 편집할 수 있어요"
        body="이 기기의 기록은 그대로예요."
        actions={
          <LinkButton variant="primary" to="/settings?tab=security">
            동기화 설정 열기
          </LinkButton>
        }
      />
    );
  }
  if (cloud?.issue === 'account-switch') {
    return (
      <Card variant="strong" className={styles.joinCard}>
        <div className={styles.joinBody}>
          <Note tone="warn">다른 계정으로 로그인했어요. 설정에서 먼저 골라 주세요.</Note>
          <div className={styles.joinActions}>
            <LinkButton to="/settings?tab=security" variant="primary">
              설정 열기
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }
  // 같이 편집이 켜질 때(로그인 뒤 동기화 준비)까지 기다려요
  if (!me) return <PreviewSkeleton />;
  return <JoinPreview token={token} />;
}

function PreviewSkeleton() {
  return (
    <Card variant="strong" className={styles.joinCard}>
      <div className={styles.joinBody} aria-busy="true">
        <Skeleton height={120} />
        <Skeleton height={24} width="60%" />
        <Skeleton height={16} />
        <Skeleton height={16} />
      </div>
    </Card>
  );
}

function JoinPreview({ token }: { token: string }) {
  const actions = useCollabActions();
  const nickname = useMyNickname();
  const profileName = useProfileName();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<CollabResult<InvitePreview> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState(profileName);
  const [nameError, setNameError] = useState('');
  const [joining, setJoining] = useState(false);
  const [status, setStatus] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [joinFailure, setJoinFailure] = useState<{ reason: CollabFailure; message: string } | null>(null);

  useEffect(() => {
    let live = true;
    setPreview(null);
    void actions.previewInvite(token).then((result) => {
      if (live) setPreview(result);
    });
    return () => {
      live = false;
    };
  }, [actions, token, attempt]);

  const retry = useCallback(() => {
    setJoinFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  if (joinFailure) return <JoinError reason={joinFailure.reason} message={joinFailure.message} token={token} onRetry={retry} />;
  if (!preview) return <PreviewSkeleton />;
  if (!preview.ok) return <JoinError reason={preview.reason} message={preview.error} token={token} onRetry={retry} />;
  const info = preview.data;
  const askName = nickname.needsNickname;

  const join = async () => {
    if (joining) return;
    setNameError('');
    setStatus(null);
    if (askName) {
      const clean = cleanNickname(name);
      if (!clean) {
        setNameError(NICKNAME_REQUIRED);
        return;
      }
      setJoining(true);
      setStatus({ tone: 'info', text: '참여하는 중이에요…' });
      const saved = await nickname.save(clean);
      if (!saved.ok) {
        setJoining(false);
        setStatus({ tone: 'error', text: saved.reason === 'invalid-nickname' ? saved.error : NICKNAME_SAVE_FAILED });
        return;
      }
    } else {
      setJoining(true);
      setStatus({ tone: 'info', text: '참여하는 중이에요…' });
    }
    const result = await actions.acceptInvite(token);
    setJoining(false);
    if (!result.ok) {
      setStatus(null);
      setJoinFailure({ reason: result.reason, message: result.error });
      return;
    }
    if (!result.data.localId) {
      setStatus({ tone: 'warn', text: COLLAB_COPY.clashAfterJoin });
      return;
    }
    navigate(`/plan?trip=${encodeURIComponent(result.data.localId)}`, { replace: true, state: result.data.alreadyMember ? undefined : carryToast(`'${info.tripTitle}'에 참여했어요.`) });
  };

  const cover = (
    <div className={styles.joinCover} aria-hidden="true">
      <Cover seed={info.tripTitle} />
    </div>
  );

  if (info.alreadyMember || info.full) {
    return (
      <Card variant="strong" className={styles.joinCard}>
        {cover}
        <div className={styles.joinBody}>
          <h2 className={`display ${styles.joinTitle}`}>{info.tripTitle}</h2>
          {info.alreadyMember ? (
            <>
              <p className={styles.noticeText}>이미 함께 편집하고 있는 여행이에요.</p>
              <div className={styles.joinActions}>
                <Button variant="primary" onClick={() => void join()} disabled={joining}>
                  {joining ? '여는 중…' : '여행 열기'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Note tone="warn">{COLLAB_MESSAGES.member_limit} 소유자에게 자리를 만들어 달라고 해 주세요.</Note>
              <div className={styles.joinActions}>
                <Home />
              </div>
            </>
          )}
          <JoinStatus status={status} />
        </div>
      </Card>
    );
  }

  return (
    <Card variant="strong" className={styles.joinCard}>
      {cover}
      <div className={styles.joinBody}>
        <h2 className={`display ${styles.joinTitle}`}>{info.tripTitle}</h2>
        <p className={styles.joinOwner}>{info.ownerName}님이 함께 편집하자고 초대했어요.</p>
        <div>
          <Chip>편집자로 참여</Chip>
        </div>
        <ul className={styles.joinList}>
          <li>참여하면 일정·장소·방문 기록·감상·경비·준비물을 함께 고쳐요.</li>
          <li>사진은 나누지 않아요. 넣은 사람만 볼 수 있어요.</li>
          <li>멤버에게는 내 닉네임만 보여요. 이메일은 보이지 않아요.</li>
        </ul>
        {askName ? (
          <TextField
            label="멤버에게 보일 닉네임"
            value={name}
            onChange={(value) => {
              setName(value);
              if (nameError) setNameError('');
            }}
            maxLength={NICKNAME_MAX}
            placeholder={profileName || undefined}
            error={nameError || undefined}
            required
            autoComplete="nickname"
          />
        ) : null}
        <div className={styles.joinActions}>
          <Button variant="primary" onClick={() => void join()} disabled={joining} className={styles.joinPrimary}>
            {joining ? '참여하는 중…' : '참여하기'}
          </Button>
          <LinkButton to="/" variant="quiet" className={styles.joinSecondary}>
            지금은 안 할게요
          </LinkButton>
        </div>
        <JoinStatus status={status} />
      </div>
    </Card>
  );
}

function JoinStatus({ status }: { status: { tone: 'info' | 'warn' | 'error'; text: string } | null }) {
  return (
    <div aria-live="polite">
      {status ? (
        <Note tone={status.tone}>
          {status.text}
          {status.tone === 'warn' ? (
            <>
              {' '}
              <LinkButton size="sm" to="/settings?tab=security">
                설정에서 확인하기
              </LinkButton>
            </>
          ) : null}
        </Note>
      ) : null}
    </div>
  );
}
