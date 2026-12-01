/**
 * 같이 편집 알림 (9-1, 6-1).
 * - CollabNoticeHost(셸에 한 번): 같이 쓰던 여행이 내 사본으로 바뀌면 토스트를 한 번 띄우고, 그 여행을 보던 화면은 주소를 사본으로 바꿔요.
 *   로그인 직후 받은 초대가 있으면 세션마다 한 번 "함께 편집 초대가 n개 있어요" 토스트.
 * - CollabNoticeNote: 지금 화면이 사본이면 맨 위에 제목·본문·행동을 보여요.
 * - CollabNoticeCard: 알림 화면의 "함께 편집" 카드(확인을 누를 때까지 남아요).
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import { type CollabNotice, useCollabActions, useCollabNotices, useMyEmailInvites } from '@/data/hooks';
import { Button, Card, CardHead, Note, useToast } from '@/ui';
import { useAuthState } from './authHook';
import styles from './collab.module.css';

/** 주소가 그 여행을 보고 있으면 사본 id로 바꾼 주소. 아니면 null */
export function redirectFor(pathname: string, search: string, fromId: string, toId: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get('trip') === fromId) {
    params.set('trip', toId);
    return `${pathname}?${params.toString()}`;
  }
  const edit = /^\/trips\/([^/]+)\/edit$/.exec(pathname);
  if (edit && decodeURIComponent(edit[1] ?? '') === fromId) return `/trips/${encodeURIComponent(toId)}/edit${search}`;
  return null;
}

const COLLAB_INBOX_TOAST = 'tripdiary:collab-invite-toast';

export function CollabNoticeHost() {
  const { notices } = useCollabNotices();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const seen = useRef(new Set<string>());
  const auth = useAuthState();

  useEffect(() => {
    for (const notice of notices) {
      if (seen.current.has(notice.id)) continue;
      seen.current.add(notice.id);
      const target = redirectFor(location.pathname, location.search, notice.fromId, notice.tripId);
      // 그 여행을 보던 화면은 사본으로 주소를 바꾸고(뒤로 가기에 남기지 않아요), 옮긴 뒤 토스트를 띄워요
      if (target) navigate(target, { replace: true, state: carryToast(notice.title) });
      else toast.show({ message: notice.title, actionLabel: '사본 열기', onAction: () => navigate(`/plan?trip=${encodeURIComponent(notice.tripId)}`), durationMs: 6000, key: notice.id });
    }
  }, [notices, location.pathname, location.search, navigate, toast]);

  // 다른 화면으로 옮기면서 남긴 알림(참여했어요 등)은 옮긴 뒤에 띄워요(화면을 옮기면 토스트를 걷어요)
  const shownKey = useRef<string | null>(null);
  const carried = (location.state as { collabToast?: unknown } | null)?.collabToast;
  useEffect(() => {
    if (typeof carried !== 'string' || shownKey.current === location.key) return;
    shownKey.current = location.key;
    toast.show({ message: carried });
  }, [carried, location.key, toast]);

  return auth.status === 'signed-in' && auth.user ? <InviteToast userId={auth.user.id} /> : null;
}

/** navigate의 state로 넘기면 옮긴 화면에서 토스트를 한 번 띄워요 */
export function carryToast(message: string): { collabToast: string } {
  return { collabToast: message };
}

/** 로그인 뒤 받은 초대가 있으면 세션마다 한 번 알려요 (6-1) */
function InviteToast({ userId }: { userId: string }) {
  const { status, invites } = useMyEmailInvites();
  const toast = useToast();
  const navigate = useNavigate();
  useEffect(() => {
    if (status !== 'ready' || invites.length === 0) return;
    try {
      if (sessionStorage.getItem(COLLAB_INBOX_TOAST) === userId) return;
      sessionStorage.setItem(COLLAB_INBOX_TOAST, userId);
    } catch {
      // 저장을 못 하면 이번만 알려요
    }
    toast.show({ message: `함께 편집 초대가 ${invites.length}개 있어요.`, actionLabel: '보기', onAction: () => navigate('/notifications'), durationMs: 6000 });
  }, [status, invites.length, userId, toast, navigate]);
  return null;
}

function NoticeActions({ notice, onDone }: { notice: CollabNotice; onDone?: () => void }) {
  const { dismiss } = useCollabNotices();
  const actions = useCollabActions();
  const auth = useAuthState();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // 올리기는 오프라인이거나 동기화가 실패해도 예외를 던지지 않아요 → 서버에 올라갔는지 확인한 뒤에만 알려요
      const uploaded = await actions.uploadLocalCopy(notice.tripId);
      if (!uploaded) {
        setError('아직 올리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 사본은 이 기기에 그대로예요.');
        return;
      }
      dismiss(notice.id);
      toast.show({ message: `'${notice.copyName}'을 내 계정에 올렸어요. 이제 내 여행이에요.` });
      onDone?.();
    } catch {
      setError('올리지 못했어요. 사본은 이 기기에 그대로예요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.row}>
        {auth.status === 'signed-in' ? (
          <Button size="sm" onClick={() => void upload()} disabled={busy}>
            {busy ? '올리는 중…' : '내 계정에 올리기'}
          </Button>
        ) : null}
        <Button size="sm" variant="quiet" onClick={() => dismiss(notice.id)} disabled={busy} aria-label={`${notice.title} 확인`}>
          확인
        </Button>
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
    </>
  );
}

function NoticeBody({ notice }: { notice: CollabNotice }) {
  return (
    <div className={styles.stack}>
      <p className={styles.noticeTitle}>{notice.title}</p>
      <p className={styles.noticeText}>{notice.message}</p>
      <NoticeActions notice={notice} />
    </div>
  );
}

/** 지금 화면(?trip= 또는 /trips/:id/edit)이 사본이면 맨 위 안내 */
export function CollabNoticeNote() {
  const { notices } = useCollabNotices();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const edit = /^\/trips\/([^/]+)\/edit$/.exec(location.pathname);
  const current = params.get('trip') ?? (edit ? decodeURIComponent(edit[1] ?? '') : null);
  const notice = current ? notices.find((item) => item.tripId === current) : undefined;
  if (!notice || location.pathname === '/notifications') return null;
  return (
    <Note className={styles.noticeNote}>
      <NoticeBody notice={notice} />
    </Note>
  );
}

/** 알림 화면의 "함께 편집" 카드 (사본 알림) */
export function CollabNoticeCard() {
  const { notices } = useCollabNotices();
  if (notices.length === 0) return null;
  return (
    <Card labelledBy="collab-notices">
      <CardHead icon={Users} title="함께 편집" id="collab-notices" />
      <ul className={styles.inbox}>
        {notices.map((notice) => (
          <li key={notice.id} className={styles.inboxRow}>
            <NoticeBody notice={notice} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
