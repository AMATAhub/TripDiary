/**
 * 함께 편집 시트 (docs/design/collab.md 3장).
 * - 먼저 가르는 상태(로그인 전·동기화 끔·계정 확인·불러오는 중·오류·접근 잃음) 하나만 보여요.
 * - 소유자: 편집 링크 · 이메일로 추가 · 멤버 · 대기 중 초대 · 사진 안내. 편집자: 멤버 · 나가기.
 * - 시트가 열린 동안의 결과는 토스트 대신 행동 줄 위 상태 줄에 보여요(모달 위로 토스트가 겹치지 않게).
 */
import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Copy, Link2, LogOut, Share, UserPlus, Users } from 'lucide-react';
import { type CollabMember, type PresenceView, presenceColor, useCollabActions, useMyNickname, usePreferences, useTripAccess, useTripMembers, useTripPresence } from '@/data/hooks';
import { normalizeInviteEmail } from '@/domain/collab';
import type { LinkInviteView } from '@/data/supabase/collab';
import type { TripInvite } from '@/data/supabase/membersApi';
import type { Trip } from '@/domain/types';
import { Button, Dialog, EmptyState, IconButton, LinkButton, Note, Skeleton, TextField, cx } from '@/ui';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { copyText } from '@/features/shared/clipboard';
import { PhotoShareNote, RealtimeOffNote } from './chips';
import { COLLAB_MESSAGES, dateTimeOf, monthDayOf, useAuthState, useLazyCloudStatus, withKeepNote } from './env';
import { LeaveTripDialog } from './LeaveTripDialog';
import { MemberList } from './MemberList';
import { COLLAB_COPY, MAX_TRIP_MEMBERS } from './model';
import { NicknameSection } from './NicknameField';
import styles from './collab.module.css';

interface StatusLine {
  message: string;
  undo?: () => void;
}

/** 상태 줄(3-6): 4초 뒤 지워요. 되돌리기가 있으면 조금 더 둬요 */
function useStatusLine(): [StatusLine | null, (line: StatusLine | null) => void] {
  const [line, setLine] = useState<StatusLine | null>(null);
  useEffect(() => {
    if (!line) return undefined;
    const timer = setTimeout(() => setLine(null), line.undo ? 6_000 : 4_000);
    return () => clearTimeout(timer);
  }, [line]);
  return [line, setLine];
}

export function CollabSheet({ trip, open, onClose }: { trip: Pick<Trip, 'id' | 'name'>; open: boolean; onClose: () => void }) {
  const access = useTripAccess(trip.id);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState(false);
  const editor = access.role === 'editor';
  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="함께 편집"
        wide
        actions={
          <>
            {editor ? (
              <Button variant="quiet" icon={LogOut} onClick={() => setLeaving(true)} className={styles.leaveAction}>
                이 여행에서 나가기
              </Button>
            ) : null}
            <Button ref={closeRef} onClick={onClose}>
              닫기
            </Button>
          </>
        }
      >
        <SheetBody trip={trip} closeRef={closeRef} onClose={onClose} />
      </Dialog>
      {editor ? (
        <LeaveTripDialog
          trip={trip}
          open={leaving}
          onClose={() => setLeaving(false)}
          onLeft={() => {
            setLeaving(false);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

/** 다이얼로그가 열린 다음(showModal 뒤)에 포커스를 옮겨요 */
function focusLater(ref: RefObject<HTMLElement | null>) {
  setTimeout(() => ref.current?.focus(), 0);
}

function SheetBody({ trip, closeRef, onClose }: { trip: Pick<Trip, 'id' | 'name'>; closeRef: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const auth = useAuthState();
  const preferences = usePreferences();
  const cloud = useLazyCloudStatus();
  const access = useTripAccess(trip.id);
  const me = useTripAccess(null).ownerId;
  const location = useLocation();
  const members = useTripMembers(trip.id);
  const presence = useTripPresence(trip.id);
  const editor = access.role === 'editor';

  // 편집자·상태 화면은 "닫기"에 먼저 포커스 (빼기·나가기가 첫 포커스가 되지 않게)
  const ownerReady = !editor && auth.status === 'signed-in' && !!me;
  useEffect(() => {
    if (!ownerReady) focusLater(closeRef);
  }, [ownerReady, closeRef]);

  if (auth.status === 'loading') return <Skeleton height={120} />;
  if (auth.status !== 'signed-in') {
    return (
      <EmptyState
        icon={Users}
        title="로그인하면 함께 편집할 수 있어요"
        body="친구를 초대해 이 여행을 같이 고쳐요. 로그인하지 않아도 혼자 쓰는 데는 문제없어요."
        actions={<LoginLinkButton returnTo={`${location.pathname}${location.search}`} />}
      />
    );
  }
  if (preferences.cloudSyncOff) {
    return (
      <EmptyState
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
      <div className={styles.stack}>
        <Note tone="warn">다른 계정으로 로그인했어요. 설정에서 먼저 골라 주세요.</Note>
        <div className={styles.row}>
          <LinkButton to="/settings?tab=security">설정 열기</LinkButton>
        </div>
      </div>
    );
  }
  if (members.status === 'error' && members.error === COLLAB_MESSAGES['no-access']) {
    return (
      <div className={styles.stack}>
        <Note tone="warn">{COLLAB_MESSAGES['no-access']}</Note>
        <div className={styles.row}>
          <Button onClick={onClose}>닫기</Button>
        </div>
      </div>
    );
  }
  if (members.status === 'error' && members.members.length === 0) {
    return (
      <Note tone="error">
        멤버를 불러오지 못했어요. 여행 기록은 그대로예요.{' '}
        <Button size="sm" onClick={members.refresh}>
          다시 불러오기
        </Button>
      </Note>
    );
  }
  if (!me || ((members.status === 'idle' || members.status === 'loading') && members.members.length === 0)) {
    return (
      <div className={styles.stack} aria-busy="true">
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={44} />
      </div>
    );
  }
  return editor ? (
    <EditorView members={members.members} others={presence.others} status={presence.status} />
  ) : (
    <OwnerView trip={trip} me={me} members={members.members} others={presence.others} status={presence.status} />
  );
}

/** 아직 올리지 않은 내 여행은 멤버 목록이 비어 있어요 → 내 줄을 만들어 보여요 */
function withMe(members: readonly CollabMember[], me: string, nickname: string | null): CollabMember[] {
  if (members.some((member) => member.isMe)) return [...members];
  return [{ userId: me, nickname: nickname || '멤버', role: 'owner', isMe: true, color: presenceColor(me) }, ...members];
}

function EditorView({ members, others, status }: { members: CollabMember[]; others: PresenceView[]; status: ReturnType<typeof useTripPresence>['status'] }) {
  const headId = useId();
  const owner = members.find((member) => member.role === 'owner');
  return (
    <div className={styles.stack}>
      <RealtimeOffNote status={status} />
      <section className={styles.section}>
        <h3 className={styles.h3} id={headId}>
          멤버 {members.length}/{MAX_TRIP_MEMBERS}
        </h3>
        <MemberList members={members} others={others} labelledBy={headId} />
      </section>
      <p className={styles.fine}>초대와 멤버 관리는 {owner ? `소유자 ${owner.nickname}님이` : '소유자가'} 해요.</p>
      <NicknameSection />
      <PhotoShareNote full />
    </div>
  );
}

type Load<T> = { status: 'loading' | 'ready' | 'error'; value: T; error?: string };

function OwnerView({ trip, me, members: rawMembers, others, status }: { trip: Pick<Trip, 'id' | 'name'>; me: string; members: CollabMember[]; others: PresenceView[]; status: ReturnType<typeof useTripPresence>['status'] }) {
  const actions = useCollabActions();
  const nickname = useMyNickname();
  const members = withMe(rawMembers, me, nickname.nickname);
  const [line, setLine] = useStatusLine();
  const [link, setLink] = useState<Load<LinkInviteView | null>>({ status: 'loading', value: null });
  const [invites, setInvites] = useState<Load<TripInvite[]>>({ status: 'loading', value: [] });
  const [busy, setBusy] = useState<'create' | 'revoke' | null>(null);
  const [linkError, setLinkError] = useState('');
  const [copyFailed, setCopyFailed] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [removing, setRemoving] = useState<CollabMember | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState('');
  // 빼기 확인 창의 "편집 링크도 끄기" (살아 있는 링크가 있을 때만 보여요, 기본은 켬 — 뺀 사람이 같은 링크로 돌아오지 못하게)
  const [revokeWithRemove, setRevokeWithRemove] = useState(true);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailNote, setEmailNote] = useState('');
  const [adding, setAdding] = useState(false);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  const linkFieldId = useId();
  const linkHeadId = useId();
  const emailHeadId = useId();
  const membersHeadId = useId();
  const pendingHeadId = useId();
  const full = members.length >= MAX_TRIP_MEMBERS;

  const loadInvites = useCallback(async () => {
    setInvites((current) => ({ ...current, status: current.value.length ? current.status : 'loading' }));
    const result = await actions.listInvites(trip.id);
    // 아직 올리지 않은 여행은 초대가 없어요(no-access)
    if (result.ok) setInvites({ status: 'ready', value: result.data });
    else if (result.reason === 'no-access') setInvites({ status: 'ready', value: [] });
    else setInvites((current) => ({ status: 'error', value: current.value, error: result.error }));
  }, [actions, trip.id]);

  useEffect(() => {
    let live = true;
    void actions.getLinkInvite(trip.id).then((result) => {
      if (!live) return;
      setLink(result.ok ? { status: 'ready', value: result.data } : { status: 'error', value: null, error: result.error });
    });
    void loadInvites();
    return () => {
      live = false;
    };
  }, [actions, trip.id, loadInvites]);

  // 열릴 때 포커스: 링크 복사(없으면 편집 링크 만들기)
  useEffect(() => {
    if (focused.current || link.status === 'loading') return;
    focused.current = true;
    focusLater(primaryRef);
  }, [link.status]);

  const otherDeviceLink = !link.value ? invites.value.find((invite) => invite.kind === 'link' && invite.usable) ?? null : null;
  const liveLinkId = link.value?.inviteId ?? otherDeviceLink?.id ?? null;
  const pending = invites.value.filter((invite) => invite.kind === 'email' && invite.usable);
  const linkUses = link.value ? invites.value.find((invite) => invite.id === link.value?.inviteId)?.uses : undefined;

  const failText = (error: string, reason: string) => (reason === 'network' ? withKeepNote(error) : error);

  const createLink = async () => {
    if (busy) return;
    setConfirmNew(false);
    setBusy('create');
    setLinkError('');
    setCopyFailed(false);
    const result = await actions.createLinkInvite(trip.id);
    setBusy(null);
    if (!result.ok) {
      setLinkError(failText(result.error, result.reason));
      return;
    }
    setLink({ status: 'ready', value: result.data });
    void loadInvites();
    focusLater(primaryRef);
  };

  const revokeLink = async () => {
    const inviteId = link.value?.inviteId ?? otherDeviceLink?.id;
    if (busy || !inviteId) return;
    setBusy('revoke');
    setLinkError('');
    const result = await actions.revokeInvite(trip.id, inviteId);
    setBusy(null);
    if (!result.ok) {
      setLinkError(failText(result.error, result.reason));
      return;
    }
    setLink({ status: 'ready', value: null });
    setLine({ message: '편집 링크를 껐어요. 이미 참여한 사람은 그대로예요.' });
    void loadInvites();
  };

  const copyLink = async () => {
    if (!link.value) return;
    const ok = await copyText(link.value.url);
    if (ok) {
      setCopyFailed(false);
      setLine({ message: '편집 링크를 복사했어요. 받은 사람이 로그인하면 편집자로 참여해요.' });
      return;
    }
    setCopyFailed(true);
    const field = document.getElementById(linkFieldId);
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  };

  const shareLink = async () => {
    if (!link.value || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({ text: `${trip.name} 여행을 TripDiary에서 함께 편집해요.`, url: link.value.url });
    } catch {
      // 사용자가 닫았어요
    }
  };

  const addEmail = async (value = email) => {
    if (adding) return;
    const normalized = normalizeInviteEmail(value);
    if (!normalized) {
      setEmailError(COLLAB_MESSAGES['invalid-email']);
      return;
    }
    setAdding(true);
    setEmailError('');
    setEmailNote('');
    const result = await actions.inviteByEmail(trip.id, normalized);
    setAdding(false);
    if (!result.ok) {
      if (result.reason === 'invalid-email') setEmailError(result.error);
      else setEmailNote(failText(result.error, result.reason));
      return;
    }
    setEmail('');
    setLine({ message: `${normalized}로 초대해 뒀어요. 그 계정으로 로그인하면 초대가 보여요.` });
    void loadInvites();
  };

  const cancelInvite = async (invite: TripInvite) => {
    const result = await actions.revokeInvite(trip.id, invite.id);
    if (!result.ok) {
      setLine({ message: result.error });
      return;
    }
    const address = invite.email ?? '';
    setInvites((current) => ({ ...current, value: current.value.filter((item) => item.id !== invite.id) }));
    setLine({ message: `${address} 초대를 취소했어요.`, undo: address ? () => void addEmail(address) : undefined });
    void loadInvites();
  };

  const remove = async () => {
    if (!removing || removeBusy) return;
    setRemoveBusy(true);
    setRemoveError('');
    const result = await actions.removeMember(trip.id, removing.userId);
    if (!result.ok) {
      setRemoveBusy(false);
      setRemoveError(result.error);
      return;
    }
    let message = `${removing.nickname}님을 뺐어요.`;
    if (liveLinkId && revokeWithRemove) {
      const revoked = await actions.revokeInvite(trip.id, liveLinkId);
      if (revoked.ok) {
        setLink({ status: 'ready', value: null });
        message = `${removing.nickname}님을 빼고 편집 링크도 껐어요.`;
      } else {
        message = `${removing.nickname}님을 뺐어요. 편집 링크는 끄지 못했어요. 링크 끄기를 다시 눌러 주세요.`;
      }
      void loadInvites();
    }
    setRemoveBusy(false);
    setLine({ message });
    setRemoving(null);
  };

  const askRemove = (member: CollabMember) => {
    setRemoveError('');
    setRevokeWithRemove(true);
    setRemoving(member);
  };

  const createLabel = busy === 'create' ? '링크를 만드는 중이에요…' : null;

  return (
    <div className={styles.stack}>
      <RealtimeOffNote status={status} />
      <NicknameSection onSaved={(message) => setLine({ message })} />
      <div className={styles.columns}>
        <div className={styles.column}>
          <section className={styles.section} aria-labelledby={linkHeadId}>
            <h3 className={styles.h3} id={linkHeadId}>
              편집 링크
            </h3>
            <p className={styles.fine}>{COLLAB_COPY.linkIntro}</p>
            {full ? (
              <Note>{COLLAB_COPY.full}</Note>
            ) : link.status === 'loading' ? (
              <div className={styles.stack} aria-busy="true">
                <Skeleton height={44} />
                <Skeleton height={44} />
              </div>
            ) : link.value ? (
              <>
                <TextField id={linkFieldId} label="편집 링크" hideLabel value={link.value.url} onChange={() => undefined} readOnly className={styles.linkField} />
                <div className={styles.row}>
                  <Button ref={primaryRef} variant="primary" icon={Copy} onClick={() => void copyLink()} className={styles.grow}>
                    링크 복사
                  </Button>
                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? <IconButton icon={Share} label="편집 링크 보내기" onClick={() => void shareLink()} /> : null}
                </div>
                <p className={styles.fine}>
                  {dateTimeOf(link.value.expiresAt)}까지{linkUses !== undefined ? ` · ${linkUses}/${link.value.maxUses}번 사용` : ''}
                </p>
                <div className={styles.row}>
                  <Button variant="quiet" size="sm" onClick={() => setConfirmNew(true)} disabled={busy !== null}>
                    {createLabel ?? '새 링크 만들기'}
                  </Button>
                  <Button variant="quiet" size="sm" onClick={() => void revokeLink()} disabled={busy !== null}>
                    {busy === 'revoke' ? '끄는 중…' : '링크 끄기'}
                  </Button>
                </div>
                {copyFailed ? <Note tone="warn">복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.</Note> : null}
              </>
            ) : otherDeviceLink ? (
              <>
                <Note>{COLLAB_COPY.linkOtherDevice}</Note>
                <div className={styles.row}>
                  <Button ref={primaryRef} variant="primary" icon={Link2} onClick={() => setConfirmNew(true)} disabled={busy !== null}>
                    {createLabel ?? '새 링크 만들기'}
                  </Button>
                  <Button variant="quiet" size="sm" onClick={() => void revokeLink()} disabled={busy !== null}>
                    {busy === 'revoke' ? '끄는 중…' : '링크 끄기'}
                  </Button>
                </div>
              </>
            ) : (
              <div className={styles.row}>
                <Button ref={primaryRef} variant="primary" icon={Link2} onClick={() => void createLink()} disabled={busy !== null}>
                  {createLabel ?? '편집 링크 만들기'}
                </Button>
              </div>
            )}
            {linkError ? <Note tone="error">{linkError}</Note> : null}
          </section>

          {full ? null : (
            <section className={styles.section} aria-labelledby={emailHeadId}>
              <h3 className={styles.h3} id={emailHeadId}>
                이메일로 추가
              </h3>
              <div className={styles.inline}>
                <TextField
                  label="이메일"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={email}
                  onChange={(value) => {
                    setEmail(value);
                    if (emailError) setEmailError('');
                  }}
                  onEnter={() => void addEmail()}
                  hint={COLLAB_COPY.emailHint}
                  error={emailError || undefined}
                  className={styles.grow}
                />
                <Button size="sm" icon={UserPlus} onClick={() => void addEmail()} disabled={adding} className={styles.inlineButton}>
                  {adding ? '추가하는 중…' : '추가'}
                </Button>
              </div>
              <p className={styles.fine}>{COLLAB_COPY.emailApple}</p>
              {emailNote ? <Note tone="error">{emailNote}</Note> : null}
            </section>
          )}
        </div>

        <div className={styles.column}>
          <section className={styles.section} aria-labelledby={membersHeadId}>
            <h3 className={styles.h3} id={membersHeadId}>
              멤버 {members.length}/{MAX_TRIP_MEMBERS}
            </h3>
            <MemberList
              members={members}
              others={others}
              labelledBy={membersHeadId}
              onRemove={askRemove}
            />
            {members.length <= 1 ? <p className={styles.fine}>아직 함께하는 사람이 없어요. 위에서 편집 링크를 보내거나 이메일로 추가해 보세요.</p> : null}
          </section>

          {invites.status === 'loading' && invites.value.length === 0 ? (
            <Skeleton height={44} />
          ) : invites.status === 'error' ? (
            <p className={styles.fine}>
              대기 중 초대를 불러오지 못했어요.{' '}
              <Button size="sm" variant="quiet" onClick={() => void loadInvites()}>
                다시 불러오기
              </Button>
            </p>
          ) : pending.length > 0 ? (
            <section className={styles.section} aria-labelledby={pendingHeadId}>
              <h3 className={styles.h3} id={pendingHeadId}>
                대기 중 {pending.length}
              </h3>
              <ul className={styles.members} aria-labelledby={pendingHeadId}>
                {pending.map((invite) => (
                  <li key={invite.id} className={styles.member}>
                    <div className={styles.memberText}>
                      <p className={cx(styles.memberName, styles.email)}>{invite.email}</p>
                      <p className={styles.fine}>{monthDayOf(invite.createdAt)} 초대</p>
                    </div>
                    <Button variant="quiet" size="sm" onClick={() => void cancelInvite(invite)} aria-label={`${invite.email ?? ''} 초대 취소`}>
                      취소
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <PhotoShareNote full />
          <p className={styles.fine}>{COLLAB_COPY.publicNote}</p>
        </div>
      </div>

      <div className={styles.statusLine} role="status" aria-live="polite">
        {line ? (
          <>
            <span>{line.message}</span>
            {line.undo ? (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  const undo = line.undo;
                  setLine(null);
                  undo?.();
                }}
              >
                되돌리기
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      <Dialog
        open={confirmNew}
        onClose={() => setConfirmNew(false)}
        title="새 링크를 만들까요?"
        actions={
          <>
            <Button onClick={() => setConfirmNew(false)}>취소</Button>
            <Button variant="primary" onClick={() => void createLink()}>
              새 링크 만들기
            </Button>
          </>
        }
      >
        <p>지금 링크는 바로 꺼져요. 이미 참여한 사람은 그대로예요.</p>
      </Dialog>

      <Dialog
        open={removing !== null}
        onClose={() => !removeBusy && setRemoving(null)}
        title={`${removing?.nickname ?? ''}님을 뺄까요?`}
        actions={
          <>
            <Button onClick={() => setRemoving(null)} disabled={removeBusy}>
              취소
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={removeBusy}>
              {removeBusy ? '빼는 중…' : '빼기'}
            </Button>
          </>
        }
      >
        <p>
          {removing?.nickname}님은 더 이상 이 여행을 고칠 수 없어요. {removing?.nickname}님 기기에는 지금까지의 내용이 사본으로 남아요. 다시 초대하면 돌아올 수 있어요.
        </p>
        {liveLinkId ? (
          <label className={styles.checkRow}>
            <input type="checkbox" checked={revokeWithRemove} onChange={(event) => setRevokeWithRemove(event.target.checked)} disabled={removeBusy} />
            <span>
              편집 링크도 끄기
              <span className={styles.fine}>켜 두면 링크를 가진 {removing?.nickname}님이 다시 들어올 수 있어요. 이미 참여한 다른 사람은 그대로예요.</span>
            </span>
          </label>
        ) : null}
        {removeError ? <Note tone="error">{removeError}</Note> : null}
      </Dialog>
    </div>
  );
}
