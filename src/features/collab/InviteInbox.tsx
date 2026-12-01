/**
 * 받은 이메일 초대 (6장). 알림 화면 맨 위 카드와 설정 › 계정·보안 카드가 같이 써요.
 * - 알림 화면: 초대가 0개면 카드를 그리지 않아요.
 * - 설정: 로그인했으면 늘 보여요(빈 상태 포함).
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import { type EmailInvite, useCollabActions, useMyEmailInvites, useMyNickname } from '@/data/hooks';
import { Button, Card, CardHead, Chip, EmptyState, Note, Skeleton, useToast } from '@/ui';
import { isHiddenAppleEmail } from '@/features/auth/account';
import { monthDayOf, useAuthState } from './env';
import { COLLAB_COPY } from './model';
import { carryToast } from './CollabNoticeHost';
import { NicknameDialog } from './NicknameField';
import styles from './collab.module.css';

export function InviteInbox({ variant }: { variant: 'notifications' | 'settings' }) {
  const auth = useAuthState();
  if (auth.status !== 'signed-in') return null;
  return <InviteInboxCard variant={variant} />;
}

/** 지금 계정의 이메일이 가려졌거나 없는지 (이메일 초대를 받을 수 없어요) */
function hiddenEmailText(user: ReturnType<typeof useAuthState>['user']): string | null {
  if (!user) return null;
  if (!user.email) return user.provider === 'kakao' ? '카카오 · 이메일 없음' : '이메일 없음';
  if (isHiddenAppleEmail(user.email)) return 'Apple · 이메일 가림';
  return null;
}

function InviteInboxCard({ variant }: { variant: 'notifications' | 'settings' }) {
  const auth = useAuthState();
  const { status, invites, refresh } = useMyEmailInvites();
  if (variant === 'notifications' && invites.length === 0) return null;
  const hidden = hiddenEmailText(auth.user);
  const headId = `collab-inbox-${variant}`;

  return (
    <Card labelledBy={headId}>
      <CardHead icon={Users} title={variant === 'notifications' ? '함께 편집 초대' : '받은 초대'} id={headId} right={invites.length ? <Chip variant="lime">{invites.length}개</Chip> : undefined} />
      {status === 'error' ? (
        <Note tone="warn">
          초대를 불러오지 못했어요. 이 기기의 기록은 그대로예요.{' '}
          <Button size="sm" onClick={refresh}>
            다시 불러오기
          </Button>
        </Note>
      ) : null}
      {invites.length === 0 ? (
        status === 'loading' || status === 'idle' ? (
          <Skeleton height={64} />
        ) : status === 'ready' ? (
          <EmptyState
            title="받은 초대가 없어요"
            body={
              hidden
                ? `지금 계정은 ${hidden}이라 이메일 초대를 받을 수 없어요. 초대한 사람에게 편집 링크를 받아 주세요.`
                : '초대받은 이메일 계정으로 로그인하면 여기에 보여요. 이메일이 없거나 가려진 계정이라면 편집 링크를 받아 주세요.'
            }
          />
        ) : null
      ) : (
        <ul className={styles.inbox}>
          {invites.map((invite) => (
            <InviteRow key={invite.inviteId} invite={invite} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function InviteRow({ invite }: { invite: EmailInvite }) {
  const actions = useCollabActions();
  const nickname = useMyNickname();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<{ tone: 'warn' | 'error'; text: string } | null>(null);

  const accept = async (nicknameSaved = false) => {
    if (busy) return;
    if (nickname.needsNickname && !nicknameSaved) {
      setAsking(true);
      return;
    }
    setBusy('accept');
    setNote(null);
    const result = await actions.acceptEmailInvite(invite.inviteId);
    setBusy(null);
    if (!result.ok) {
      setNote({ tone: 'error', text: result.error });
      return;
    }
    if (!result.data.localId) {
      setNote({ tone: 'warn', text: COLLAB_COPY.clashAfterJoin });
      return;
    }
    navigate(`/plan?trip=${encodeURIComponent(result.data.localId)}`, { state: carryToast(`'${invite.tripTitle}'에 참여했어요.`) });
  };

  const decline = async () => {
    if (busy) return;
    setBusy('decline');
    setNote(null);
    const result = await actions.declineEmailInvite(invite.inviteId);
    setBusy(null);
    if (!result.ok) setNote({ tone: 'error', text: result.error });
    else toast.show({ message: '초대를 거절했어요.' });
  };

  return (
    <li className={styles.inboxRow}>
      <div className={styles.memberText}>
        <p className={`display ${styles.inboxTitle}`}>{invite.tripTitle}</p>
        <p className={styles.fine}>
          {invite.ownerName}님이 초대했어요 · {monthDayOf(invite.createdAt)}
        </p>
      </div>
      <div className={styles.row}>
        <Button variant="primary" size="sm" onClick={() => void accept()} disabled={busy !== null} aria-label={`${invite.tripTitle} 참여하기`}>
          {busy === 'accept' ? '참여하는 중…' : '참여하기'}
        </Button>
        <Button variant="quiet" size="sm" onClick={() => void decline()} disabled={busy !== null} aria-label={`${invite.tripTitle} 초대 거절`}>
          거절
        </Button>
      </div>
      {note ? (
        <Note tone={note.tone} className={styles.inboxNote}>
          {note.text}
        </Note>
      ) : null}
      <NicknameDialog
        open={asking}
        onClose={() => setAsking(false)}
        onSaved={() => {
          setAsking(false);
          void accept(true);
        }}
      />
    </li>
  );
}
