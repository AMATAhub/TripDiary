import { useEffect, useRef, useState } from 'react';
import { Cloud, HardDrive, RefreshCw, Trash2, Users } from 'lucide-react';
import { useAppState, useStore, usePreferences, useSharedTripCounts, useSharedTripIds, useTripAccess, useTripMembers } from '@/data/hooks';
import { inNativeWebView } from '@/platform/native/bridge';
import { getNow } from '@/platform/clock';
import { appleConfirmState, appleRevokeAvailable, cancelAppleConfirm, confirmAppleForDeletion, deleteAccount, hasAppleLogin, signOut, useAuth } from '@/data/supabase/auth';
import { isCloudConfigured } from '@/data/supabase/config';
import { VERSION_COPY } from '@/features/auth/copy';
import { type PhotoSyncStatus, usePhotoSyncStatus } from '@/data/supabase/photoSyncState';
import type { Preferences } from '@/domain/types';
import { useSharedApi } from '@/data/supabase/sharedApi';
import { type CloudStatus, type SyncConflict, dismissConflicts, resolveAccountSwitch, resolveConflict, syncNow, useCloudStatus } from '@/data/supabase/sync';
import { Button, Card, CardHead, Chip, Dialog, EmptyState, Note, useToast } from '@/ui';
import { accountLine } from '@/features/auth/account';
import { LoginLinkButton } from '@/features/auth/LoginLink';
import { ProviderMark } from '@/features/auth/ProviderMark';
import { ClashCard } from '@/features/collab/ClashCard';
import { InviteInbox } from '@/features/collab/InviteInbox';
import { conflictWording, deleteWarningLines } from '@/features/collab/model';
import { useOfflineReady } from '@/features/offline/useOfflineUi';
import { forgetProfileAccount } from '@/features/profile/profileSync';
import { BackupCard } from './BackupCard';
import { Row, Switch } from './parts';
import styles from './settings.module.css';

function StorageCard() {
  const state = useAppState();
  const cloud = useCloudStatus();
  const [persisted, setPersisted] = useState<boolean | null>(state.storage.persisted);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const wasSaving = useRef(false);
  const offline = useOfflineReady();

  useEffect(() => setPersisted(state.storage.persisted), [state.storage.persisted]);
  useEffect(() => {
    if (state.save === 'saving') wasSaving.current = true;
    if (state.save === 'idle' && wasSaving.current) {
      wasSaving.current = false;
      setSavedAt(getNow().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }));
    }
  }, [state.save]);

  const durable = state.storage.kind === 'indexeddb';
  const requestPersist = async () => {
    setAsking(true);
    try {
      const granted = Boolean(await navigator.storage?.persist?.());
      setPersisted(granted);
      setRefused(!granted);
    } catch {
      setPersisted(false);
      setRefused(true);
    } finally {
      setAsking(false);
    }
  };

  const saveLine =
    state.failedWrites > 0
      ? `저장하지 못한 변경이 ${state.failedWrites}건 있어요. ${inNativeWebView() ? '휴대폰 저장 공간을 확인한 뒤 앱을 다시 열어 주세요.' : '기록 내려받기로 먼저 보관해 두세요.'}`
      : state.save === 'saving'
        ? '저장하고 있어요…'
        : savedAt
          ? `모두 저장됐어요 · ${savedAt}`
          : '모두 저장됐어요';

  return (
    <Card labelledBy="set-storage">
      <CardHead icon={HardDrive} title="저장 상태" id="set-storage" right={<Chip variant={durable ? 'light' : 'warn'}>{durable ? '이 기기에 저장' : '임시 저장'}</Chip>} />
      <div className={styles.stack}>
        <Row title="저장소" desc={durable ? (cloud.enabled ? '이 브라우저의 기기 저장소(IndexedDB)에 저장해요. 로그인해서 여행 기록은 클라우드에도 저절로 올려요. 여행 사진은 줄인 사본을 내 계정에 저장해요(아래에서 끌 수 있어요). 설정은 이 기기에만 있어요.' : '이 브라우저의 기기 저장소(IndexedDB)에 저장해요. 서버로 보내지 않아요.') : inNativeWebView() ? '기기 저장소를 쓸 수 없어서 앱을 닫으면 기록이 사라져요. 휴대폰 저장 공간을 확인해 주세요.' : '기기 저장소를 쓸 수 없어서 이 탭을 닫으면 기록이 사라져요. 기록 내려받기로 보관해 두세요.'} />
        <hr className={styles.divider} />
        <Row
          title="오래 보관"
          desc={persisted === true ? '브라우저가 이 기록을 오래 보관하도록 설정됐어요.' : refused ? `브라우저가 지금은 요청을 받아들이지 않았어요. 사이트를 자주 쓰면 나중에 허용될 수 있어요.${inNativeWebView() ? '' : ' 그동안 기록 내려받기로 보관해 두세요.'}` : persisted === false ? '저장 공간이 부족하면 브라우저가 이 기록을 정리할 수 있어요. 오래 보관해 달라고 요청해 볼게요.' : '브라우저가 이 기록을 오래 보관하도록 요청해 볼게요.'}
        >
          {persisted === true || !durable ? null : (
            <Button size="sm" onClick={() => void requestPersist()} disabled={asking}>
              {asking ? '요청 중…' : refused ? '다시 요청하기' : '요청하기'}
            </Button>
          )}
        </Row>
        <hr className={styles.divider} />
        <Row title="마지막 저장" desc={saveLine} />
        {offline === null || !durable ? null : (
          <>
            <hr className={styles.divider} />
            <Row
              title="인터넷 없이 열기"
              desc={offline ? '준비됐어요. 인터넷이 없어도 이 브라우저에서 앱이 열리고 일정·메모·경비·준비물을 볼 수 있어요. 지도 그림과 공유 일정은 연결되면 보여요.' : '아직 준비되지 않았어요. 인터넷에 연결된 채로 앱을 잠시 켜 두면 저절로 준비돼요.'}
            />
          </>
        )}
      </div>
    </Card>
  );
}

function describeValue(kind: SyncConflict['kind'], value: unknown): string {
  if (value === null || value === undefined) return '지웠어요';
  if (typeof value !== 'object') return String(value);
  const record = value as Record<string, unknown>;
  const text = (key: string) => (typeof record[key] === 'string' && record[key] ? (record[key] as string) : '');
  if (kind === 'place') return [text('name'), text('reservedDate') && `예약 ${text('reservedDate')}`].filter(Boolean).join(' · ') || '장소';
  if (kind === 'schedule') return [text('date'), text('start') && `${text('start')}~${text('end')}`].filter(Boolean).join(' ') || '일정';
  if (kind === 'visit') return [text('date'), text('memo') || text('note')].filter(Boolean).join(' · ') || '방문 기록';
  if (kind === 'note') {
    const body = text('text') || text('body');
    return body ? (Array.from(body).length > 40 ? `${Array.from(body).slice(0, 40).join('')}…` : body) : '감상 메모';
  }
  if (kind === 'expense') return [text('title'), typeof record.amount === 'number' ? `${record.amount.toLocaleString('ko-KR')} ${text('currency')}` : ''].filter(Boolean).join(' · ') || '경비';
  if (kind === 'packing') return [text('text') || '준비물', record.done === true ? '챙김' : '안 챙김'].join(' · ');
  return [text('name'), text('startDate') && `${text('startDate')} ~ ${text('endDate')}`].filter(Boolean).join(' · ') || '여행 정보';
}

const KIND_LABEL: Record<SyncConflict['kind'], string> = {
  trip: '여행 정보',
  place: '장소',
  schedule: '일정',
  visit: '방문 기록',
  note: '감상',
  expense: '경비',
  packing: '준비물',
  deleted: '삭제된 여행',
};

function formatSynced(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function SyncStatusLine({ status }: { status: CloudStatus }) {
  const synced = formatSynced(status.lastSyncedAt);
  if (status.state === 'syncing') return <>동기화 중이에요…</>;
  if (status.state === 'offline') return <>오프라인이에요. 기기에는 저장돼 있어요. 연결되면 이어서 올려요.</>;
  if (status.state === 'error') {
    // 옛 앱 번들이 같이 쓰는 여행을 올리려 했어요(TD001): 새로 고치면 새 번들로 올려요 (docs/design/collab.md 9-3)
    const needsReload = status.message?.includes('앱을 새로 고쳐야') ?? false;
    return (
      <>
        동기화하지 못했어요. {status.message ?? '기기에는 저장돼 있어요. 잠시 뒤 다시 시도해 주세요.'}
        {needsReload ? (
          <>
            {' '}
            <Button size="sm" onClick={() => window.location.reload()}>
              새로 고침
            </Button>
          </>
        ) : null}
      </>
    );
  }
  return <>{synced ? `동기화됨 · ${synced}` : '아직 동기화한 적이 없어요.'}</>;
}

/**
 * ask: 아직 Apple로 확인 전 · ready: 확인함(탈퇴하면 Apple 연결도 끊어요) · missing: 확인했지만 끊을 값을 못 받음(다시 확인할 수 있어요)
 * revoked: Apple 연결은 이미 끊었고 삭제만 다시 하면 돼요
 */
type AppleStep = 'ask' | 'ready' | 'missing' | 'revoked';

/** Apple 연결을 직접 끊는 곳 */
const APPLE_MANUAL_STEPS = '아이폰 설정 › 내 이름 › 로그인 및 보안 › Apple로 로그인, 또는 appleid.apple.com › 로그인 및 보안 › Apple로 로그인에서 TripDiary를 골라 직접 끊을 수 있어요.';
const APPLE_MANUAL_NOTICE = `Apple 연결은 끊지 못했어요. ${APPLE_MANUAL_STEPS}`;
const APPLE_KEPT_NOTICE = `Apple 연결은 그대로예요. ${APPLE_MANUAL_STEPS}`;

function photoCloudLine(sync: PhotoSyncStatus, choice: Preferences['photoCloud']): string {
  if (choice === 'off') return '꺼져 있어요. 사진을 이 기기에만 두고, 다른 기기에서 넣은 사진도 받지 않아요.';
  if (sync.uploading > 0) return `사진을 올리고 있어요. ${sync.uploading}장 남았어요.`;
  if (sync.failed) return '사진을 계정에 저장하지 못했어요. 이 기기 사진은 그대로이고, 잠시 뒤 다시 시도해요.';
  if (!sync.active) return '사진을 확인하고 있어요.';
  if (sync.waiting > 0) return `새로 넣는 사진은 저절로 저장돼요. 전에 넣은 사진 ${sync.waiting}장은 다이어리에서 저장할지 골라 주세요.`;
  return '새로 넣는 사진은 저절로 저장돼서 다른 기기에서도 똑같이 보여요. 나만 볼 수 있어요.';
}

function AccountCard() {
  const auth = useAuth();
  const cloud = useCloudStatus();
  const photoSync = usePhotoSyncStatus();
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const configured = isCloudConfigured();
  const signedIn = auth.status === 'signed-in';
  const [signingOut, setSigningOut] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deletedMessage, setDeletedMessage] = useState('');
  /** Apple로 가입한 계정: 탈퇴 전에 Apple로 한 번 더 확인해서 Apple 연결도 끊어요 (심사 지침 5.1.1(v)) */
  const appleAccount = hasAppleLogin(auth.user);
  const [appleStep, setAppleStep] = useState<AppleStep>('ask');
  const [appleNotice, setAppleNotice] = useState('');
  /** 서버에 Apple 철회 설정이 있는지. false면 Apple 확인 단계를 숨겨요(헛걸음 막기). null(모름)이면 단계를 보여요. */
  const [revokeReady, setRevokeReady] = useState<boolean | null>(null);
  const appleFlow = appleAccount && revokeReady !== false;
  const sharedCounts = useSharedTripCounts();
  const warning = deleteWarningLines(sharedCounts.owned, sharedCounts.joined, sharedCounts.status === 'ready');

  const chip =
    auth.status === 'disabled' ? '이 기기만 사용' : auth.status === 'loading' ? '확인 중' : signedIn ? '로그인됨' : '로그인 전';

  const doSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    const result = await signOut();
    setSigningOut(false);
    if (result.ok) toast.show({ message: result.message });
    else toast.error(result.error);
  };

  const doSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncNow();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!signedIn || !appleAccount) return undefined;
    let live = true;
    void appleRevokeAvailable().then((value) => {
      if (live) setRevokeReady(value);
    });
    return () => {
      live = false;
    };
  }, [signedIn, appleAccount]);

  // Apple 확인 화면에서 돌아왔으면 탈퇴 창을 다시 열어 마무리하게 해요
  const userId = auth.user?.id ?? null;
  useEffect(() => {
    if (!signedIn || !userId) return undefined;
    let live = true;
    void appleConfirmState().then((state) => {
      if (!live || state === 'none') return;
      if (state === 'mismatch') {
        setAppleNotice('확인한 Apple 계정이 탈퇴하려던 계정과 달라서 탈퇴하지 않았어요. 지금은 방금 확인한 계정으로 로그인돼 있어요. 방금 새로 만들어진 계정일 수 있어요. 로그아웃한 뒤 원래 계정으로 다시 로그인해 주세요.');
        return;
      }
      setAppleStep(state);
      setDeleteError('');
      setConfirmOpen(true);
    });
    return () => {
      live = false;
    };
  }, [signedIn, userId]);

  const closeConfirm = () => {
    if (deleting) return;
    setConfirmOpen(false);
    if (appleStep !== 'ask') {
      cancelAppleConfirm();
      setAppleStep('ask');
    }
  };

  const doDelete = async (revokeApple: boolean) => {
    setDeleting(true);
    setDeleteError('');
    setAppleNotice('');
    const result = await deleteAccount(revokeApple ? { revokeApple: true } : {});
    setDeleting(false);
    if (result.ok) {
      forgetProfileAccount();
      setAppleStep('ask');
      setConfirmOpen(false);
      setDeletedMessage(result.message);
      if (result.appleRevoke === 'failed') setAppleNotice(APPLE_MANUAL_NOTICE);
      else if (appleAccount && !revokeApple) setAppleNotice(APPLE_KEPT_NOTICE);
    } else {
      setDeleteError(result.error);
      // 철회를 마쳤으면 다시 누를 때 Apple 확인 없이 이어가고, 철회도 못 했으면 Apple로 다시 확인할 수 있게 해요
      setAppleStep(result.appleRevoke === 'revoked' ? 'revoked' : result.appleRevoke === 'failed' ? 'missing' : 'ask');
    }
  };

  const startDelete = () => {
    if (deleting) return;
    void doDelete(appleStep === 'ready' || appleStep === 'revoked');
  };

  /** Apple로 한 번 더 확인 → 아이폰 앱은 곧바로 탈퇴, 브라우저는 Apple 화면으로 이동했다가 돌아와요 */
  const confirmApple = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    const result = await confirmAppleForDeletion();
    if (!result.ok) {
      setDeleting(false);
      setDeleteError(result.error);
      return;
    }
    // 페이지를 떠나요. 돌아오면 이 창이 다시 열려요.
    if (result.redirecting) return;
    setAppleStep('ready');
    await doDelete(true);
  };

  const syncReason = !configured
    ? '동기화는 이 버전에서 제공하지 않아요. 기록은 이 기기에만 저장돼요.'
    : signedIn
      ? '로그인하면 저절로 동기화해서 여러 기기에서 기록을 이어 볼 수 있어요. 끄면 이 기기에서는 클라우드에 올린 기록을 그대로 두고 더 주고받지 않아요.'
      : '로그인하면 저절로 켜져요. 기록은 지금 이 기기에만 저장돼요.';

  return (
    <Card labelledBy="set-account">
      <CardHead icon={Cloud} title="계정·동기화" id="set-account" right={<Chip variant={signedIn ? 'pink' : 'light'}>{chip}</Chip>} />
      <div className={styles.stack}>
        {auth.status === 'disabled' ? (
          <p className={styles.desc}>
            {VERSION_COPY.local} {VERSION_COPY.localMove}
          </p>
        ) : auth.status === 'loading' ? (
          <p className={styles.desc}>로그인 상태를 확인하고 있어요. 기록은 이 기기에 저장돼 있어요.</p>
        ) : signedIn ? (
          <>
            <Row
              title="로그인한 계정"
              desc={
                <span className={styles.accountLine}>
                  {auth.user?.provider ? <ProviderMark provider={auth.user.provider} size={20} /> : null}
                  <span>{accountLine(auth.user)}</span>
                </span>
              }
            >
              <Button size="sm" onClick={() => void doSignOut()} disabled={signingOut}>
                {signingOut ? '로그아웃 중…' : '로그아웃'}
              </Button>
            </Row>
            <p className={styles.desc}>로그아웃해도 이 기기의 여행 기록은 그대로 남아요.</p>
          </>
        ) : (
          <>
            <p className={styles.desc}>{VERSION_COPY.cloud} 기록은 이 기기에 저장돼요.</p>
            {auth.linkError ? <Note tone="warn">{auth.linkError}</Note> : null}
            <div className={styles.actions}>
              <LoginLinkButton returnTo="/settings?tab=security" />
            </div>
          </>
        )}
        {deletedMessage ? <Note>{deletedMessage}</Note> : null}
        {appleNotice ? <Note tone="warn">{appleNotice}</Note> : null}
        <hr className={styles.divider} />
        <Row title="클라우드 동기화" desc={syncReason}>
          <Switch
            label="클라우드 동기화"
            checked={!preferences.cloudSyncOff && configured && signedIn}
            disabled={!configured || !signedIn}
            onChange={(on) => store.updatePreferences((p) => ({ ...p, cloudSyncOff: !on }))}
          />
        </Row>
        {cloud.enabled ? (
          <>
            <Row title="여행 사진 계정에 저장" desc={photoCloudLine(photoSync, preferences.photoCloud)}>
              <Switch label="여행 사진 계정에 저장" checked={preferences.photoCloud !== 'off'} onChange={(on) => store.updatePreferences((p) => ({ ...p, photoCloud: on ? 'on' : 'off' }))} />
            </Row>
            <Row
              title="동기화 상태"
              desc={
                <>
                  <SyncStatusLine status={cloud} />
                  {cloud.pending > 0 ? ` · 아직 올리지 않은 변경 ${cloud.pending}건` : ''}
                </>
              }
            >
              <Button size="sm" icon={RefreshCw} onClick={() => void doSync()} disabled={syncing || cloud.state === 'syncing'}>
                지금 동기화
              </Button>
            </Row>
          </>
        ) : null}
        {signedIn ? (
          <>
            <hr className={styles.divider} />
            <Row title="회원탈퇴" desc={`클라우드의 계정과 기록을 모두 지워요. 되돌릴 수 없어요. 이 기기의 기록은 지워지지 않아요.${sharedCounts.owned >= 1 ? ` 같이 쓰는 여행 ${sharedCounts.owned}개도 함께 사라져요.` : ''}`}>
              <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirmOpen(true)}>
                회원탈퇴
              </Button>
            </Row>
          </>
        ) : null}
      </div>
      <Dialog
        open={confirmOpen}
        onClose={closeConfirm}
        title="회원탈퇴할까요?"
        actions={
          <>
            <Button onClick={closeConfirm} disabled={deleting}>
              취소
            </Button>
            {appleFlow && appleStep === 'ask' ? (
              <>
                <Button variant="quiet" onClick={startDelete} disabled={deleting}>
                  Apple 확인 없이 탈퇴
                </Button>
                <Button variant="danger" onClick={() => void confirmApple()} disabled={deleting}>
                  {deleting ? '확인하는 중…' : 'Apple로 확인하고 탈퇴'}
                </Button>
              </>
            ) : (
              <>
                {appleFlow && appleStep === 'missing' ? (
                  <Button variant="quiet" onClick={() => void confirmApple()} disabled={deleting}>
                    Apple로 다시 확인
                  </Button>
                ) : null}
                <Button variant="danger" onClick={startDelete} disabled={deleting}>
                  {deleting ? '지우는 중…' : '탈퇴하고 클라우드 기록 지우기'}
                </Button>
              </>
            )}
          </>
        }
      >
        <div className={styles.stack}>
          <p>아래 내용이 지워지고 되돌릴 수 없어요.</p>
          <ul className={styles.dialogList}>
            {warning.owned ? (
              <li>
                <Users size={16} aria-hidden="true" /> <strong>{warning.owned}</strong>
              </li>
            ) : null}
            {warning.joined ? (
              <li>
                <Users size={16} aria-hidden="true" /> {warning.joined}
              </li>
            ) : null}
            <li>클라우드에 올린 여행·장소·일정·방문 기록·메모</li>
            <li>클라우드에 올린 사진 파일</li>
            <li>공유한 일정, 차단·신고 기록, 프로필</li>
            <li>로그인 계정({accountLine(auth.user)})</li>
          </ul>
          <p className={styles.desc}>이 기기에 저장된 여행 기록과 사진은 지워지지 않아요. 계속 이 기기에서 쓸 수 있어요.</p>
          <p className={styles.desc}>카카오·구글·Apple 계정 자체는 지워지지 않아요.</p>
          {appleFlow && appleStep === 'ask' ? <Note>Apple로 가입한 계정이에요. Apple 연결도 끊으려면 Apple로 한 번 더 확인해요.</Note> : null}
          {appleAccount && !appleFlow ? <Note>Apple로 가입한 계정이에요. 탈퇴한 뒤 Apple 연결은 {APPLE_MANUAL_STEPS}</Note> : null}
          {appleStep === 'ready' ? <Note>Apple로 확인했어요. 탈퇴하면 Apple 연결도 함께 끊어요.</Note> : null}
          {appleStep === 'revoked' ? <Note>Apple 연결은 이미 끊었어요. 탈퇴를 다시 시도해 주세요.</Note> : null}
          {appleStep === 'missing' ? <Note tone="warn">Apple에서 연결을 끊는 데 필요한 값을 받지 못했어요. Apple로 다시 확인하거나 그대로 탈퇴할 수 있어요. Apple 연결은 {APPLE_MANUAL_STEPS}</Note> : null}
          {deleteError ? <Note tone="error">{deleteError}</Note> : null}
        </div>
      </Dialog>
    </Card>
  );
}

/** 충돌 한 줄: 같이 쓰는 여행이면 "내 값 / {닉네임}의 값" (docs/design/collab.md 8-1) */
function ConflictRow({ conflict }: { conflict: SyncConflict }) {
  const access = useTripAccess(conflict.tripId);
  const me = useTripAccess(null).ownerId;
  const { members } = useTripMembers(access.shared ? conflict.tripId : null);
  const wording = conflictWording(access.shared, conflict.remoteBy ?? remoteActor(conflict.remote), me, (userId) => members.find((member) => member.userId.toLowerCase() === userId)?.nickname ?? null);
  const subject = `${conflict.tripName} ${KIND_LABEL[conflict.kind]}`;
  const applied = <span className={styles.desc}> 지금 적용됨</span>;
  return (
    <li>
      <div className={styles.stack}>
        <p className={styles.rowTitle}>
          {conflict.tripName} · {KIND_LABEL[conflict.kind]}
        </p>
        <p className={styles.desc}>
          {wording.localLabel}: {describeValue(conflict.kind, conflict.local)}
        </p>
        <p className={styles.desc}>
          {wording.remoteLabel}: {describeValue(conflict.kind, conflict.remote)}
        </p>
        <div className={styles.actions}>
          <span>
            <Button size="sm" onClick={() => resolveConflict(conflict.key, 'local')} aria-label={`${subject}, ${wording.localButton}`}>
              {wording.localButton}
            </Button>
            {wording.shared && conflict.chosen === 'local' ? applied : null}
          </span>
          <span>
            <Button size="sm" onClick={() => resolveConflict(conflict.key, 'remote')} aria-label={`${subject}, ${wording.remoteButton}`}>
              {wording.remoteButton}
            </Button>
            {wording.shared && conflict.chosen === 'remote' ? applied : null}
          </span>
        </div>
      </div>
    </li>
  );
}

/** 서버 값의 updatedBy (데이터 층이 remoteBy를 주지 않았을 때) */
function remoteActor(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const by = (value as Record<string, unknown>).updatedBy;
  return typeof by === 'string' && by ? by.toLowerCase() : undefined;
}

function ConflictCard() {
  const cloud = useCloudStatus();
  const [busy, setBusy] = useState(false);
  const accountSwitch = cloud.issue === 'account-switch';
  const sharedTrips = useSharedTripIdsOf(cloud.conflicts.map((conflict) => conflict.tripId));
  if (!accountSwitch && cloud.conflicts.length === 0) return null;
  const heldBack = cloud.heldBack;

  const switchTo = async (choice: 'merge' | 'local-only') => {
    if (busy) return;
    setBusy(true);
    try {
      await resolveAccountSwitch(choice);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card labelledBy="set-conflicts" className={styles.span2}>
      <CardHead title={accountSwitch ? '다른 계정으로 로그인했어요' : '내용이 다른 항목'} id="set-conflicts" right={accountSwitch ? undefined : <Chip variant="warn">{cloud.conflicts.length}건</Chip>} />
      <div className={styles.stack}>
        {accountSwitch ? (
          <>
            <p className={styles.desc}>이 기기의 기록은 이전에 쓰던 계정의 것이에요. 지금 계정에 합칠지, 클라우드 없이 이 기기에서만 쓸지 골라 주세요. 어느 쪽이든 아무것도 지우지 않아요.</p>
            {heldBack > 0 ? (
              <Note>
                함께 편집으로 참여한 여행 {heldBack}개는 합치지 않아요. 그 여행은 초대받은 이전 계정에 묶여 있어서, 이전 계정으로 다시 로그인하면 이어서 함께 쓸 수 있어요. 그동안 이 기기에는 그대로 남지만, 고친 내용은 올라가지 않아요.
              </Note>
            ) : null}
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => void switchTo('merge')} disabled={busy}>
                {heldBack > 0 ? '내 여행만 합치기' : '지금 계정에 합치기'}
              </Button>
              <Button onClick={() => void switchTo('local-only')} disabled={busy}>
                이 기기에서만 쓰기
              </Button>
            </div>
          </>
        ) : null}
        {cloud.conflicts.length > 0 ? (
          <>
            <p className={styles.desc}>
              {sharedTrips
                ? '같은 항목을 멤버와 동시에 다르게 고쳤어요. 남길 값을 골라 주세요. 고르기 전까지는 나중에 고친 값이 적용돼 있어요.'
                : '같은 항목을 두 곳에서 다르게 고쳤어요. 남길 쪽을 골라 주세요. 고르기 전까지 자동으로 맞춘 내용이 적용돼 있어요.'}
            </p>
            <ul className={styles.list}>
              {cloud.conflicts.map((conflict) => (
                <ConflictRow key={conflict.key} conflict={conflict} />
              ))}
            </ul>
            <div className={styles.actions}>
              <Button size="sm" variant="quiet" onClick={() => dismissConflicts()}>
                자동으로 맞춘 대로 두기
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Card>
  );
}

/** 여행 id 중 같이 쓰는 여행이 하나라도 있는지 */
function useSharedTripIdsOf(tripIds: readonly string[]): boolean {
  const shared = useSharedTripIds();
  return tripIds.some((id) => shared.has(id));
}

/** 이 기기에 같은 id가 있어 받지 못한 같이 쓰는 여행 (docs/design/collab.md 9-5) */
function SkippedClashCard() {
  const cloud = useCloudStatus();
  return <ClashCard clashes={cloud.clashes} className={styles.span2} />;
}

function BlockedCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const auth = useAuth();
  const api = useSharedApi();
  const server = isCloudConfigured() && auth.status === 'signed-in';
  const [remote, setRemote] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!server) {
      setRemote([]);
      setLoadError(null);
      return undefined;
    }
    let live = true;
    setLoading(true);
    void api.listBlocks().then((result) => {
      if (!live) return;
      setLoading(false);
      if (result.ok) {
        setRemote(result.data);
        setLoadError(null);
      } else setLoadError(result.error);
    });
    return () => {
      live = false;
    };
  }, [server, auth.kept, api, reloads]);

  // 로그인했으면 서버 차단 + 이 기기 차단을 합쳐서 보여요 (같은 작성자는 한 번만)
  const blocked = server ? [...remote, ...preferences.blockedAuthors.filter((author) => !remote.some((entry) => entry.id === author.id))] : preferences.blockedAuthors;

  const unblock = (id: string, name: string) => {
    if (server) {
      void api.unblock(id).then((result) => {
        if (!result.ok) toast.error(result.error);
        else toast.undo(`${name}님 차단을 풀었어요.`, () => void api.block({ id, name }).then(() => setReloads((n) => n + 1)));
        setReloads((n) => n + 1);
      });
      return;
    }
    const before = store.getState().preferences.blockedAuthors;
    store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((author) => author.id !== id) }));
    toast.undo(`${name}님 차단을 풀었어요.`, () => store.updatePreferences((p) => ({ ...p, blockedAuthors: before })));
  };

  return (
    <Card labelledBy="set-blocked">
      <CardHead title="차단한 작성자" id="set-blocked" right={<Chip>{blocked.length}명</Chip>} />
      {server && loadError ? (
        <Note tone="warn">
          서버의 차단 목록을 불러오지 못했어요. 이 기기의 목록만 보여요.{' '}
          <Button size="sm" onClick={() => setReloads((n) => n + 1)}>
            다시 불러오기
          </Button>
        </Note>
      ) : null}
      {server && loading && blocked.length === 0 ? (
        <p role="status">차단 목록을 불러오고 있어요.</p>
      ) : blocked.length === 0 ? (
        <EmptyState title="차단한 작성자가 없어요" body="공유 일정에서 작성자를 차단하면 여기에 나타나요." />
      ) : (
        <ul className={styles.list}>
          {blocked.map((author) => (
            <li key={author.id}>
              <Row title={author.name || '이름 없음'}>
                <Button size="sm" onClick={() => unblock(author.id, author.name || '작성자')}>
                  차단 해제
                </Button>
              </Row>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SecurityTab() {
  return (
    <>
      <StorageCard />
      <AccountCard />
      <InviteInbox variant="settings" />
      <SkippedClashCard />
      <ConflictCard />
      <BackupCard />
      <BlockedCard />
    </>
  );
}
