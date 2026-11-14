import { type DragEvent, useEffect, useRef, useState } from 'react';
import { Cloud, Download, HardDrive, RefreshCw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useAppState, useStore, usePreferences } from '@/data/hooks';
import { getNow } from '@/platform/clock';
import { LIMITS } from '@/domain/types';
import { deleteAccount, signOut, useAuth } from '@/data/supabase/auth';
import { isCloudConfigured } from '@/data/supabase/config';
import { type CloudStatus, type SyncConflict, dismissConflicts, resolveAccountSwitch, resolveConflict, syncNow, useCloudStatus } from '@/data/supabase/sync';
import { Button, Card, CardHead, Chip, Dialog, EmptyState, Icon, LinkButton, Note, useToast } from '@/ui';
import { type ApplyResult, type ParsedBackupOk, applyBackup, downloadBackupOf, parseBackupFile } from './backupBridge';
import { Row, Switch } from './parts';
import styles from './settings.module.css';

function StorageCard() {
  const state = useAppState();
  const [persisted, setPersisted] = useState<boolean | null>(state.storage.persisted);
  const [asking, setAsking] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const wasSaving = useRef(false);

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
      setPersisted(Boolean(await navigator.storage?.persist?.()));
    } catch {
      setPersisted(false);
    } finally {
      setAsking(false);
    }
  };

  const saveLine =
    state.failedWrites > 0
      ? `저장하지 못한 변경이 ${state.failedWrites}건 있어요. 기록 내려받기로 먼저 보관해 두세요.`
      : state.save === 'saving'
        ? '저장하고 있어요…'
        : savedAt
          ? `모두 저장됐어요 · ${savedAt}`
          : '모두 저장됐어요';

  return (
    <Card labelledBy="set-storage">
      <CardHead icon={HardDrive} title="저장 상태" id="set-storage" right={<Chip variant={durable ? 'light' : 'warn'}>{durable ? '이 기기에 저장' : '임시 저장'}</Chip>} />
      <div className={styles.stack}>
        <Row title="저장소" desc={durable ? '이 브라우저의 기기 저장소(IndexedDB)에 저장해요. 서버로 보내지 않아요.' : '기기 저장소를 쓸 수 없어서 이 탭을 닫으면 기록이 사라져요. 기록 내려받기로 보관해 두세요.'} />
        <hr className={styles.divider} />
        <Row
          title="오래 보관"
          desc={persisted === true ? '브라우저가 이 기록을 오래 보관하도록 설정됐어요.' : persisted === false ? '저장 공간이 부족하면 브라우저가 이 기록을 정리할 수 있어요. 오래 보관해 달라고 요청해 볼게요.' : '브라우저가 이 기록을 오래 보관하도록 요청해 볼게요.'}
        >
          {persisted === true || !durable ? null : (
            <Button size="sm" onClick={() => void requestPersist()} disabled={asking}>
              {asking ? '요청 중…' : '요청하기'}
            </Button>
          )}
        </Row>
        <hr className={styles.divider} />
        <Row title="마지막 저장" desc={saveLine} />
      </div>
    </Card>
  );
}

type ImportState =
  | { step: 'idle' }
  | { step: 'reading' }
  | { step: 'preview'; parsed: ParsedBackupOk }
  | { step: 'applying'; parsed: ParsedBackupOk }
  | { step: 'done'; result: ApplyResult };

function BackupCard() {
  const store = useStore();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ImportState>({ step: 'idle' });
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const mb = Math.round(LIMITS.maxImportBytes / (1024 * 1024));

  const download = () => {
    try {
      downloadBackupOf(store.getState());
      toast.show({ message: '기록 파일을 내려받았어요. 숙소·메모 같은 개인 기록이 들어 있으니 보관할 곳을 확인해 주세요.' });
    } catch {
      toast.error('기록 파일을 만들지 못했어요. 기록은 그대로예요.');
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file || state.step === 'reading' || state.step === 'applying') return;
    setError('');
    if (file.size > LIMITS.maxImportBytes) {
      setError(`파일이 ${mb}MB보다 커요. 또떠나에서 내려받은 기록 파일만 가져올 수 있어요.`);
      return;
    }
    setState({ step: 'reading' });
    try {
      const parsed = await parseBackupFile(file);
      if (parsed.ok) {
        setState({ step: 'preview', parsed });
      } else {
        setState({ step: 'idle' });
        setError(parsed.message);
      }
    } catch {
      setState({ step: 'idle' });
      setError('파일을 읽지 못했어요. 지금 기록은 그대로예요.');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const apply = async () => {
    if (state.step !== 'preview') return;
    const { parsed } = state;
    setState({ step: 'applying', parsed });
    try {
      const result = await applyBackup(store, parsed, 'append');
      if (result.ok) setState({ step: 'done', result });
      else {
        setState({ step: 'preview', parsed });
        setError(result.message);
      }
    } catch {
      setState({ step: 'preview', parsed });
      setError('가져오지 못했어요. 지금 기록은 그대로예요.');
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void pick(event.dataTransfer.files[0]);
  };

  const busy = state.step === 'reading' || state.step === 'applying';

  return (
    <Card labelledBy="set-backup" className={styles.span2}>
      <CardHead icon={ShieldCheck} title="기록 백업" id="set-backup" />
      <div className={styles.panel}>
        <div className={styles.stack}>
          <p className={styles.rowTitle}>기록 내려받기</p>
          <p className={styles.desc}>여행·장소·일정·방문 기록·메모와 사진 정보를 JSON 파일 하나로 보관해요. 숙소·메모 같은 개인 기록이 들어 있으니 보관할 곳을 확인해 주세요.</p>
          <div className={styles.actions}>
            <Button variant="primary" icon={Download} onClick={download}>
              기록 내려받기
            </Button>
          </div>
        </div>
        <div className={styles.stack}>
          <p className={styles.rowTitle}>기록 가져오기</p>
          <input ref={inputRef} type="file" accept="application/json,.json" className={styles.hiddenInput} tabIndex={-1} aria-label="기록 파일 선택" onChange={(event) => void pick(event.target.files?.[0])} />
          {state.step === 'idle' || state.step === 'reading' ? (
            <button
              type="button"
              className={`${styles.drop} ${dragging ? styles.dropActive : ''}`}
              onClick={() => inputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              disabled={busy}
            >
              <Icon icon={Upload} size={22} />
              <span>{state.step === 'reading' ? '파일을 확인하는 중이에요…' : '기록 파일을 끌어다 놓거나 눌러서 고르기'}</span>
              <span className={styles.desc}>JSON 파일, {mb}MB 이하 · 확인한 뒤에 가져와요</span>
            </button>
          ) : null}
          {state.step === 'preview' || state.step === 'applying' ? (
            <div className={styles.stack}>
              <p className={styles.desc}>{state.parsed.fileName} · {state.parsed.summary}</p>
              <div className={styles.summary}>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.parsed.counts.trips}</span>
                  <span className={styles.label}>여행</span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.parsed.counts.photos}</span>
                  <span className={styles.label}>사진 정보</span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.parsed.skipped.length}</span>
                  <span className={styles.label}>건너뜀</span>
                </div>
              </div>
              {state.parsed.skipped.length ? (
                <Note tone="warn">
                  <ul className={styles.dialogList}>
                    {state.parsed.skipped.slice(0, 5).map((item, index) => (
                      <li key={`${item.what}-${index}`}>
                        {item.what}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </Note>
              ) : null}
              <Note>기존 여행은 덮어쓰지 않아요. 같은 여행이 이미 있으면 건너뛰어요.</Note>
              <div className={styles.actions}>
                <Button variant="primary" onClick={() => void apply()} disabled={state.step === 'applying' || state.parsed.counts.trips === 0}>
                  {state.step === 'applying' ? '가져오는 중…' : '가져오기'}
                </Button>
                <Button onClick={() => setState({ step: 'idle' })} disabled={state.step === 'applying'}>
                  취소
                </Button>
              </div>
            </div>
          ) : null}
          {state.step === 'done' ? (
            <div className={styles.stack}>
              <Note>
                {state.result.message}
              </Note>
              <div className={styles.actions}>
                <LinkButton to="/trips" variant="primary">
                  내 여행에서 확인
                </LinkButton>
                <Button onClick={() => setState({ step: 'idle' })}>다른 파일 가져오기</Button>
              </div>
            </div>
          ) : null}
          {error ? <Note tone="error">{error}</Note> : null}
        </div>
      </div>
    </Card>
  );
}

function describeValue(kind: SyncConflict['kind'], value: unknown): string {
  if (value === null || value === undefined) return '삭제됨';
  if (typeof value !== 'object') return String(value);
  const record = value as Record<string, unknown>;
  const text = (key: string) => (typeof record[key] === 'string' && record[key] ? (record[key] as string) : '');
  if (kind === 'place') return [text('name'), text('reservedDate') && `예약 ${text('reservedDate')}`].filter(Boolean).join(' · ') || '장소';
  if (kind === 'schedule') return [text('date'), text('start') && `${text('start')}~${text('end')}`].filter(Boolean).join(' ') || '일정';
  if (kind === 'visit') return [text('date'), text('memo') || text('note')].filter(Boolean).join(' · ') || '방문 기록';
  if (kind === 'note') return text('text') || text('body') || '감상 메모';
  return [text('name'), text('startDate') && `${text('startDate')} ~ ${text('endDate')}`].filter(Boolean).join(' · ') || '여행 정보';
}

const KIND_LABEL: Record<SyncConflict['kind'], string> = {
  trip: '여행 정보',
  place: '장소',
  schedule: '일정',
  visit: '방문 기록',
  note: '날짜별 메모',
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
  if (status.state === 'error') return <>동기화하지 못했어요. {status.message ?? '기기에는 저장돼 있어요. 잠시 뒤 다시 시도해 주세요.'}</>;
  return <>{synced ? `동기화됨 · ${synced}` : '아직 동기화한 적이 없어요.'}</>;
}

function AccountCard() {
  const auth = useAuth();
  const cloud = useCloudStatus();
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

  const closeConfirm = () => {
    if (!deleting) setConfirmOpen(false);
  };

  const doDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    const result = await deleteAccount();
    setDeleting(false);
    if (result.ok) {
      setConfirmOpen(false);
      setDeletedMessage(result.message);
    } else {
      setDeleteError(result.error);
    }
  };

  const syncReason = !configured
    ? '이 앱에는 아직 서버가 연결되어 있지 않아서 켤 수 없어요. 기록은 이 기기에만 저장돼요.'
    : signedIn
      ? '켜면 여러 기기에서 기록을 이어 볼 수 있어요. 기본은 꺼짐이에요. 끄면 클라우드에 올린 기록은 그대로 두고 더 올리지 않아요.'
      : '로그인한 뒤에 켤 수 있어요. 기록은 지금 이 기기에만 저장돼요.';

  return (
    <Card labelledBy="set-account">
      <CardHead icon={Cloud} title="계정·동기화" id="set-account" right={<Chip variant={signedIn ? 'pink' : 'light'}>{chip}</Chip>} />
      <div className={styles.stack}>
        {auth.status === 'disabled' ? (
          <p className={styles.desc}>이 버전은 로그인 없이 쓰도록 만들어졌어요. 모든 기능을 그대로 쓸 수 있고, 기록은 이 기기에 저장돼요.</p>
        ) : auth.status === 'loading' ? (
          <p className={styles.desc}>로그인 상태를 확인하고 있어요. 기록은 이 기기에 저장돼 있어요.</p>
        ) : signedIn ? (
          <>
            <Row title="로그인한 계정" desc={auth.user?.email ?? '이메일 없음'}>
              <Button size="sm" onClick={() => void doSignOut()} disabled={signingOut}>
                {signingOut ? '로그아웃 중…' : '로그아웃'}
              </Button>
            </Row>
            <p className={styles.desc}>로그아웃해도 이 기기의 여행 기록은 그대로 남아요.</p>
          </>
        ) : (
          <>
            <p className={styles.desc}>로그인하지 않아도 모든 기능을 쓸 수 있어요. 기록은 이 기기에 저장돼요.</p>
            {auth.linkError ? <Note tone="warn">{auth.linkError}</Note> : null}
            <div className={styles.actions}>
              <LinkButton to="/auth" variant="primary">
                이메일 로그인
              </LinkButton>
            </div>
          </>
        )}
        {deletedMessage ? <Note>{deletedMessage}</Note> : null}
        <hr className={styles.divider} />
        <Row title="클라우드 동기화" desc={syncReason}>
          <Switch
            label="클라우드 동기화"
            checked={preferences.cloudSync && configured && signedIn}
            disabled={!configured || !signedIn}
            onChange={(cloudSync) => store.updatePreferences((p) => ({ ...p, cloudSync }))}
          />
        </Row>
        {cloud.enabled ? (
          <>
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
            <Row title="회원탈퇴" desc="클라우드의 계정과 기록을 모두 지워요. 되돌릴 수 없어요. 이 기기의 기록은 지워지지 않아요.">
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
            <Button variant="danger" onClick={() => void doDelete()} disabled={deleting}>
              {deleting ? '지우는 중…' : '탈퇴하고 클라우드 기록 지우기'}
            </Button>
          </>
        }
      >
        <div className={styles.stack}>
          <p>아래 내용이 지워지고 되돌릴 수 없어요.</p>
          <ul className={styles.dialogList}>
            <li>클라우드에 올린 여행·장소·일정·방문 기록·메모</li>
            <li>클라우드에 올린 사진 파일</li>
            <li>공유한 일정, 차단·신고 기록, 프로필</li>
            <li>로그인 계정({auth.user?.email ?? '이메일 없음'})</li>
          </ul>
          <p className={styles.desc}>이 기기에 저장된 여행 기록과 사진은 지워지지 않아요. 계속 이 기기에서 쓸 수 있어요.</p>
          {deleteError ? <Note tone="error">{deleteError}</Note> : null}
        </div>
      </Dialog>
    </Card>
  );
}

function ConflictCard() {
  const cloud = useCloudStatus();
  const [busy, setBusy] = useState(false);
  const accountSwitch = cloud.issue === 'account-switch';
  if (!accountSwitch && cloud.conflicts.length === 0) return null;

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
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => void switchTo('merge')} disabled={busy}>
                지금 계정에 합치기
              </Button>
              <Button onClick={() => void switchTo('local-only')} disabled={busy}>
                이 기기에서만 쓰기
              </Button>
            </div>
          </>
        ) : null}
        {cloud.conflicts.length > 0 ? (
          <>
            <p className={styles.desc}>같은 항목을 두 곳에서 다르게 고쳤어요. 남길 쪽을 골라 주세요. 고르기 전까지 자동으로 맞춘 내용이 적용돼 있어요.</p>
            <ul className={styles.list}>
              {cloud.conflicts.map((conflict) => (
                <li key={conflict.key}>
                  <div className={styles.stack}>
                    <p className={styles.rowTitle}>
                      {conflict.tripName} · {KIND_LABEL[conflict.kind]}
                    </p>
                    <p className={styles.desc}>이 기기: {describeValue(conflict.kind, conflict.local)}</p>
                    <p className={styles.desc}>클라우드: {describeValue(conflict.kind, conflict.remote)}</p>
                    <div className={styles.actions}>
                      <Button size="sm" onClick={() => resolveConflict(conflict.key, 'local')}>
                        이 기기 내용
                      </Button>
                      <Button size="sm" onClick={() => resolveConflict(conflict.key, 'remote')}>
                        클라우드 내용
                      </Button>
                    </div>
                  </div>
                </li>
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

function BlockedCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const blocked = preferences.blockedAuthors;

  const unblock = (id: string, name: string) => {
    const before = store.getState().preferences.blockedAuthors;
    store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((author) => author.id !== id) }));
    toast.undo(`${name}님 차단을 풀었어요.`, () => store.updatePreferences((p) => ({ ...p, blockedAuthors: before })));
  };

  return (
    <Card labelledBy="set-blocked">
      <CardHead title="차단한 작성자" id="set-blocked" right={<Chip>{blocked.length}명</Chip>} />
      {blocked.length === 0 ? (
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
      <ConflictCard />
      <BackupCard />
      <BlockedCard />
    </>
  );
}
