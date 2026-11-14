import { type DragEvent, useEffect, useRef, useState } from 'react';
import { Cloud, Download, HardDrive, ShieldCheck, Upload } from 'lucide-react';
import { useAppState, useStore, usePreferences } from '@/data/hooks';
import { getNow } from '@/platform/clock';
import { LIMITS } from '@/domain/types';
import { Button, Card, CardHead, Chip, EmptyState, Icon, LinkButton, Note, useToast } from '@/ui';
import { type ImportPreview, type ParsedBackup, applyBackup, describeApplied, describeParsed, downloadBackupOf, parseBackupFile } from './backupBridge';
import { Row, Switch } from './parts';
import styles from './settings.module.css';

const BACKEND_READY = Boolean(import.meta.env.VITE_SUPABASE_URL);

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
  | { step: 'preview'; parsed: ParsedBackup; preview: ImportPreview; fileName: string }
  | { step: 'applying'; parsed: ParsedBackup; preview: ImportPreview; fileName: string }
  | { step: 'done'; added: number; skipped: number };

function readError(error: unknown): string {
  if (error instanceof Error && error.message && /[가-힣]/.test(error.message)) return error.message;
  return '파일을 읽지 못했어요. 또떠나에서 내려받은 JSON 파일인지 확인해 주세요. 지금 기록은 그대로예요.';
}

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
      setState({ step: 'preview', parsed, preview: describeParsed(parsed), fileName: file.name });
    } catch (caught) {
      setState({ step: 'idle' });
      setError(readError(caught));
    } finally {
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const apply = async () => {
    if (state.step !== 'preview') return;
    const { parsed, preview, fileName } = state;
    setState({ step: 'applying', parsed, preview, fileName });
    try {
      const result = describeApplied(await applyBackup(store, parsed, 'append'));
      setState({ step: 'done', ...result });
    } catch {
      setState({ step: 'preview', parsed, preview, fileName });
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
              <p className={styles.desc}>{state.fileName}</p>
              <div className={styles.summary}>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.preview.trips}</span>
                  <span className={styles.label}>여행</span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.preview.photos}</span>
                  <span className={styles.label}>사진 정보</span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>{state.preview.skipped.length}</span>
                  <span className={styles.label}>건너뜀</span>
                </div>
              </div>
              {state.preview.skipped.length ? (
                <Note tone="warn">
                  <ul className={styles.dialogList}>
                    {state.preview.skipped.slice(0, 5).map((item, index) => (
                      <li key={`${item.label}-${index}`}>
                        {item.label}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </Note>
              ) : null}
              <Note>기존 여행은 덮어쓰지 않아요. 같은 여행이 이미 있으면 건너뛰어요.</Note>
              <div className={styles.actions}>
                <Button variant="primary" onClick={() => void apply()} disabled={state.step === 'applying' || state.preview.trips === 0}>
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
                여행 {state.added}개를 추가했어요{state.skipped ? ` (${state.skipped}개는 이미 있어서 건너뛰었어요)` : ''}.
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

function AccountCard() {
  const preferences = usePreferences();
  const store = useStore();
  return (
    <Card labelledBy="set-account">
      <CardHead icon={Cloud} title="이메일 로그인" id="set-account" right={<Chip variant="light">로그인 전</Chip>} />
      <div className={styles.stack}>
        <p className={styles.desc}>로그인하지 않아도 모든 기능을 쓸 수 있어요. 기록은 이 기기에 저장돼요.</p>
        <div className={styles.actions}>
          <LinkButton to="/auth" variant="primary">
            이메일 로그인
          </LinkButton>
        </div>
        <hr className={styles.divider} />
        <Row
          title="클라우드 동기화"
          desc={BACKEND_READY ? '켜면 로그인한 뒤 여러 기기에서 기록을 이어 볼 수 있어요. 기본은 꺼짐이에요.' : '이 앱에는 아직 서버가 연결되어 있지 않아서 켤 수 없어요. 기록은 이 기기에만 저장돼요.'}
        >
          <Switch label="클라우드 동기화" checked={preferences.cloudSync && BACKEND_READY} disabled={!BACKEND_READY} onChange={(cloudSync) => store.updatePreferences((p) => ({ ...p, cloudSync }))} />
        </Row>
        <hr className={styles.divider} />
        <Row title="회원탈퇴" desc="로그인한 계정이 있을 때만 쓸 수 있어요. 지금은 계정이 없고, 기록은 이 기기에만 있어요. 지우려면 프로필의 ‘빈 여행장으로 초기화’를 쓰세요." />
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
      <BackupCard />
      <BlockedCard />
    </>
  );
}
