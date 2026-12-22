import { useState } from 'react';
import { Database, Monitor, Trash2 } from 'lucide-react';
import { useAppState, usePreferences, useStore, useTrips } from '@/data/hooks';
import { THEME_OPTIONS, isSignedIn, persistThemeChoice, useThemeChoice } from '@/features/profile/theme';
import { Button, Card, CardHead, Dialog, Note, useToast } from '@/ui';
import { inNativeWebView } from '@/platform/native/bridge';
import { AppBackupNote } from './BackupCard';
import { downloadBackupOf } from './backupBridge';
import { PhotoWipeRow } from './PhotoWipeCard';
import { DEFAULT_TEXT_SIZE, TEXT_SIZE_OPTIONS } from '@/app/textSize';
import { DisplayFontPicker } from './DisplayFontPicker';
import { WidgetSettingsCard } from '@/features/widget/WidgetSettingsCard';
import { Row, Segmented } from './parts';
import styles from './settings.module.css';

/** 화면 테마. 상단 바의 테마 버튼과 같은 값이에요(손님은 이번 방문에만 적용, profile/theme.ts). */
function DisplayCard() {
  const theme = useThemeChoice();
  const store = useStore();
  const textSize = usePreferences().textSize ?? DEFAULT_TEXT_SIZE;
  return (
    <Card labelledBy="set-display">
      <CardHead icon={Monitor} title="화면" id="set-display" />
      <div className={styles.stack}>
        <Row wrap title="화면 테마" desc="고르면 바로 바뀌어요. 기기 설정 따르기는 휴대폰·컴퓨터의 라이트/다크를 따라가요. 위쪽 바의 테마 버튼으로도 바꿀 수 있어요. 로그인하지 않으면 다음 방문 때 기기 설정으로 돌아가요.">
          <Segmented label="화면 테마" items={THEME_OPTIONS} value={theme} onChange={(next) => persistThemeChoice(isSignedIn(), next, store)} />
        </Row>
        <Row wrap title="이름 서체" desc="도시·나라·여행 이름처럼 크게 보이는 이름의 글꼴이에요. 이 기기에만 저장돼요. 글자가 헷갈리면 ‘본문과 같게’를 골라 보세요." />
        <DisplayFontPicker />
        <Row wrap title="글자 크기" desc="앱의 모든 글자 크기를 바꿔요. 고르면 바로 바뀌고, 이 기기에만 저장돼요.">
          <Segmented label="글자 크기" items={TEXT_SIZE_OPTIONS} value={textSize} onChange={(next) => store.updatePreferences((p) => ({ ...p, textSize: next }))} />
        </Row>
      </div>
    </Card>
  );
}

function SampleRow() {
  const trips = useTrips();
  const store = useStore();
  const toast = useToast();
  const samples = trips.filter((trip) => trip.isSample);

  const removeSamples = () => {
    const undos = samples.map((trip) => store.removeTrip(trip.id));
    const before = store.getState().preferences.sampleDismissed;
    store.updatePreferences((p) => ({ ...p, sampleDismissed: true }));
    toast.undo('샘플 여행을 지웠어요.', () => {
      undos.forEach((undo) => undo());
      store.updatePreferences((p) => ({ ...p, sampleDismissed: before }));
    });
  };

  return (
    <Row
      wrap
      title="샘플 여행"
      desc={
        samples.length ? `체험용 여행 ${samples.map((trip) => `‘${trip.name}’`).join(', ')}이 있어요. 통계·지도·공유에는 들어가지 않아요.` : '체험용 샘플 여행이 없어요. 내가 만든 여행만 남아 있어요.'
      }
    >
      {samples.length ? (
        <Button icon={Trash2} onClick={removeSamples}>
          샘플 여행 지우기
        </Button>
      ) : null}
    </Row>
  );
}

function ResetRow() {
  const state = useAppState();
  const store = useStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const inApp = inNativeWebView();
  const placeCount = state.trips.reduce((sum, trip) => sum + trip.places.length, 0);
  const visitCount = state.trips.reduce((sum, trip) => sum + trip.visits.length + trip.notes.length, 0);

  const close = () => {
    if (busy) return;
    setOpen(false);
    setError('');
  };

  const download = () => {
    try {
      downloadBackupOf(store.getState());
    } catch {
      setError('백업 파일을 만들지 못했어요. 기록은 그대로예요.');
    }
  };

  const reset = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await store.clearAll();
      setOpen(false);
      toast.show({ message: '빈 여행장으로 시작해요.' });
    } catch {
      setError('초기화하지 못했어요. 기록은 그대로예요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row wrap title="빈 여행장으로 초기화" desc="이 기기에 저장한 모든 여행·사진·설정을 지우고 처음 상태로 돌아가요. 되돌릴 수 없어요.">
        <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
          빈 여행장으로 초기화
        </Button>
      </Row>
      <Dialog
        open={open}
        onClose={close}
        title="빈 여행장으로 초기화할까요?"
        actions={
          <>
            <Button onClick={close} disabled={busy}>
              취소
            </Button>
            <Button variant="danger" onClick={() => void reset()} disabled={busy}>
              {busy ? '지우는 중…' : '모두 지우고 시작'}
            </Button>
          </>
        }
      >
        <div className={styles.stack}>
          <p>이 기기에서 아래 기록이 모두 지워지고 되돌릴 수 없어요.</p>
          <ul className={styles.dialogList}>
            <li>
              여행 {state.trips.length}개 (장소 {placeCount}곳, 방문 기록·메모 {visitCount}개, 샘플 여행 포함)
            </li>
            <li>사진 {state.photos.length}장 (프로필 사진 포함)</li>
            <li>저장한 공유 일정 {state.shared.length}개</li>
            <li>이름·테마·알림·차단 목록 같은 설정</li>
          </ul>
          <p className={styles.desc}>휴대폰·컴퓨터에 있는 원본 사진은 지워지지 않아요.{inApp ? '' : ' 먼저 기록을 내려받아 두면 나중에 다시 가져올 수 있어요.'}</p>
          {inApp ? (
            <AppBackupNote />
          ) : (
            <div className={styles.actions}>
              <Button size="sm" onClick={download} disabled={busy}>
                기록 내려받기
              </Button>
            </div>
          )}
          {error ? <Note tone="error">{error}</Note> : null}
        </div>
      </Dialog>
    </>
  );
}

/** 화면 테마 + 이 기기의 데이터 관리 (예전 프로필 화면에 있던 것) */
export function GeneralTab() {
  return (
    <>
      <DisplayCard />
      <WidgetSettingsCard />
      <Card labelledBy="set-data">
        <CardHead icon={Database} title="데이터" id="set-data" />
        <div className={styles.stack}>
          <SampleRow />
          <hr className={styles.divider} />
          <PhotoWipeRow />
          <hr className={styles.divider} />
          <ResetRow />
        </div>
      </Card>
    </>
  );
}
