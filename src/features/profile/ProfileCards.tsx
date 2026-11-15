import { PROFILE_PHOTO_TRIP_ID } from '@/domain/types';
import { type ChangeEvent, type DragEvent, useRef, useState } from 'react';
import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { useAppState, usePreferences, useStore, useTrips } from '@/data/hooks';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { getNow } from '@/platform/clock';
import { type PhotoMeta, newId } from '@/domain/types';
import { Button, Card, CardHead, Chip, Cover, Dialog, Icon, Note, TextField, useToast } from '@/ui';
import { downloadBackupOf } from '@/features/settings/backupBridge';
import { ProfileImageError, resizeProfileImage } from '@/features/settings/imageResize';
import { Segmented } from '@/features/settings/parts';
import { PhotoWipeCard } from '@/features/settings/PhotoWipeCard';
import styles from '@/features/settings/settings.module.css';
import { THEME_OPTIONS } from './theme';

const PROFILE_TRIP_ID = PROFILE_PHOTO_TRIP_ID;

function NameCard() {
  const preferences = usePreferences();
  const store = useStore();
  const [name, setName] = useState(preferences.name);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const latest = useRef(name);
  latest.current = name;

  const commit = (value: string) => {
    clearTimeout(timer.current);
    const next = value.trim();
    if (next === store.getState().preferences.name) return;
    store.updatePreferences((p) => ({ ...p, name: next }));
  };
  // 화면을 떠날 때, 탭을 숨기거나 닫을 때 마지막 입력을 저장해요 (600ms를 기다리지 않아요)
  useSaveOnLeave(() => commit(latest.current));

  return (
    <Card labelledBy="set-name">
      <CardHead title="이름" id="set-name" />
      <div className={styles.stack}>
        <TextField
          label="이름"
          hideLabel
          value={name}
          maxLength={20}
          placeholder="여행자"
          autoComplete="nickname"
          hint={`${name.length}/20 · 홈 계정 카드에 표시돼요`}
          onChange={(value) => {
            setName(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
              // 한글 조합 중에는 낱자("김ㅈ")를 저장하지 않고 조합이 끝날 때 저장해요
              if (!composing.current) commit(value);
            }, 600);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
            // 음절마다 조합이 끝나므로 바로 저장하지 않고, 멈춘 뒤 완성된 이름으로 한 번만 저장해요
            clearTimeout(timer.current);
            const value = latest.current;
            timer.current = setTimeout(() => commit(value), 600);
          }}
          onBlur={() => commit(name)}
          onEnter={() => commit(name)}
        />
        <p className={styles.label}>미리보기</p>
        <p className={`display ${styles.nameLine}`}>{name.trim() || '여행자'}</p>
      </div>
    </Card>
  );
}

function AvatarCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const avatar = preferences.avatar;
  const photoId = avatar?.startsWith('photo:') ? avatar.slice(6) : null;

  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const { full, thumb, width, height } = await resizeProfileImage(file);
      const meta: PhotoMeta = {
        id: newId('ph'),
        tripId: PROFILE_TRIP_ID,
        fileName: 'profile.jpg',
        width,
        height,
        size: full.size,
        hash: '',
        linkSource: 'none',
        createdAt: getNow().toISOString(),
      };
      await store.addPhoto(meta, { full, thumb });
      const previous = photoId;
      store.updatePreferences((p) => ({ ...p, avatar: `photo:${meta.id}` }));
      if (previous) store.removePhotos([previous], 0);
      toast.show({ message: '프로필 배경 사진을 바꿨어요.' });
    } catch (caught) {
      setError(caught instanceof ProfileImageError ? caught.message : '사진을 저장하지 못했어요. 이전 사진은 그대로예요.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = () => {
    if (!photoId) return;
    const previousAvatar = avatar;
    store.updatePreferences((p) => ({ ...p, avatar: undefined }));
    const undoPhoto = store.removePhotos([photoId]);
    toast.undo('프로필 배경 사진을 지웠어요.', () => {
      undoPhoto();
      store.updatePreferences((p) => ({ ...p, avatar: previousAvatar }));
    });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files[0]);
  };

  return (
    <Card labelledBy="set-avatar">
      <CardHead title="프로필 배경 사진" id="set-avatar" />
      <div className={styles.stack}>
        <div className={styles.avatarRow}>
          <div className={styles.avatar}>
            <Cover src={avatar ?? 'asset:/img/kyoto-a.webp'} seed={preferences.name || '여행자'} />
          </div>
          <div className={styles.rowText}>
            <p className={styles.rowTitle}>{photoId ? '내 사진을 쓰고 있어요' : '기본 사진을 쓰고 있어요'}</p>
            <p className={styles.desc}>홈의 내 계정 카드 배경이 돼요. 사진은 이 기기에만 저장하고, 1200px로 줄여요.</p>
          </div>
        </div>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className={styles.hiddenInput} tabIndex={-1} aria-label="프로필 배경 사진 파일 선택" onChange={(event: ChangeEvent<HTMLInputElement>) => void upload(event.target.files?.[0])} />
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
          <Icon icon={ImagePlus} size={22} />
          <span>{busy ? '사진을 줄이는 중이에요…' : '사진을 끌어다 놓거나 눌러서 고르기'}</span>
          <span className={styles.desc}>JPEG · PNG · WebP, 20MB 이하</span>
        </button>
        {error ? <Note tone="error">{error}</Note> : null}
        <div className={styles.actions}>
          <Button variant="primary" icon={Upload} onClick={() => inputRef.current?.click()} disabled={busy}>
            {photoId ? '사진 바꾸기' : '사진 올리기'}
          </Button>
          {photoId ? (
            <Button icon={Trash2} onClick={remove} disabled={busy}>
              사진 지우기
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function ThemeCard() {
  const preferences = usePreferences();
  const store = useStore();
  return (
    <Card labelledBy="set-theme">
      <CardHead title="화면 테마" id="set-theme" />
      <div className={styles.stack}>
        <Segmented label="화면 테마" items={THEME_OPTIONS} value={preferences.theme} onChange={(theme) => store.updatePreferences((p) => ({ ...p, theme }))} />
        <p className={styles.desc}>고르면 바로 바뀌어요. 기기 설정 따르기는 휴대폰·컴퓨터의 라이트/다크를 따라가요. 화면 위쪽의 테마 버튼과 같은 설정이에요.</p>
      </div>
    </Card>
  );
}

function SampleCard() {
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
    <Card labelledBy="set-sample">
      <CardHead title="샘플 여행" id="set-sample" right={<Chip variant={samples.length ? 'lime' : 'light'}>{samples.length ? '샘플 있음' : '샘플 없음'}</Chip>} />
      <div className={styles.stack}>
        <p className={styles.desc}>
          {samples.length
            ? `체험용 여행 ${samples.map((trip) => `‘${trip.name}’`).join(', ')}이 있어요. 통계·지도·공유에는 들어가지 않아요.`
            : '체험용 샘플 여행이 없어요. 내가 만든 여행만 남아 있어요.'}
        </p>
        {samples.length ? (
          <div className={styles.actions}>
            <Button icon={Trash2} onClick={removeSamples}>
              샘플 여행 지우기
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function ResetCard() {
  const state = useAppState();
  const store = useStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
    <Card labelledBy="set-reset">
      <CardHead title="빈 여행장으로 초기화" id="set-reset" />
      <div className={styles.stack}>
        <p className={styles.desc}>이 기기에 저장한 모든 여행·사진·설정을 지우고 처음 상태로 돌아가요. 되돌릴 수 없어요.</p>
        <div className={styles.actions}>
          <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
            빈 여행장으로 초기화
          </Button>
        </div>
      </div>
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
            <li>여행 {state.trips.length}개 (장소 {placeCount}곳, 방문 기록·메모 {visitCount}개, 샘플 여행 포함)</li>
            <li>사진 {state.photos.length}장 (프로필 사진 포함)</li>
            <li>저장한 공유 일정 {state.shared.length}개</li>
            <li>이름·테마·알림·차단 목록 같은 설정</li>
          </ul>
          <p className={styles.desc}>휴대폰·컴퓨터에 있는 원본 사진은 지워지지 않아요. 먼저 기록을 내려받아 두면 나중에 다시 가져올 수 있어요.</p>
          <div className={styles.actions}>
            <Button size="sm" onClick={download} disabled={busy}>
              기록 내려받기
            </Button>
          </div>
          {error ? <Note tone="error">{error}</Note> : null}
        </div>
      </Dialog>
    </Card>
  );
}

/** 프로필 화면의 카드들 (예전 설정 › 프로필 탭의 내용 그대로) */
export function ProfileCards() {
  return (
    <>
      <NameCard />
      <AvatarCard />
      <ThemeCard />
      <SampleCard />
      <PhotoWipeCard />
      <div className={styles.span2}>
        <ResetCard />
      </div>
    </>
  );
}
