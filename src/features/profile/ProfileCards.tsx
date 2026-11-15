import { type ChangeEvent, type DragEvent, useRef, useState } from 'react';
import { Camera, Undo2, Upload } from 'lucide-react';
import { useAppState, usePreferences, useStore, useTrips } from '@/data/hooks';
import { useSaveOnLeave } from '@/data/useSaveOnLeave';
import { getNow } from '@/platform/clock';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, newId } from '@/domain/types';
import { Button, Card, Cover, Icon, Note, TextField, cx, useToast } from '@/ui';
import { ProfileImageError, resizeProfileImage } from '@/features/settings/imageResize';
import styles from './profile.module.css';

/** 프로필: 배경 사진 + 이름을 한 장의 카드에. 화면 테마·데이터 관리는 설정(화면·데이터)에 있어요. */
export function ProfileCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const trips = useTrips();
  const photos = useAppState().photos;

  const [name, setName] = useState(preferences.name);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const latest = useRef(name);
  latest.current = name;

  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const avatar = preferences.avatar;
  const photoId = avatar?.startsWith('photo:') ? avatar.slice(6) : null;

  const commit = (value: string) => {
    clearTimeout(timer.current);
    const next = value.trim();
    if (next === store.getState().preferences.name) return;
    store.updatePreferences((p) => ({ ...p, name: next }));
  };
  // 화면을 떠날 때, 탭을 숨기거나 닫을 때 마지막 입력을 저장해요 (600ms를 기다리지 않아요)
  useSaveOnLeave(() => commit(latest.current));

  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const { full, thumb, width, height } = await resizeProfileImage(file);
      const meta: PhotoMeta = {
        id: newId('ph'),
        tripId: PROFILE_PHOTO_TRIP_ID,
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

  const useDefault = () => {
    if (!photoId) return;
    const previousAvatar = avatar;
    store.updatePreferences((p) => ({ ...p, avatar: undefined }));
    const undoPhoto = store.removePhotos([photoId]);
    toast.undo('기본 사진으로 되돌렸어요.', () => {
      undoPhoto();
      store.updatePreferences((p) => ({ ...p, avatar: previousAvatar }));
    });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files[0]);
  };

  const ownTrips = trips.filter((trip) => !trip.isSample);
  const ownPhotos = photos.filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID).length;

  return (
    <Card labelledBy="profile-card">
      <h2 id="profile-card" className="sr-only">
        내 프로필
      </h2>
      <div className={styles.head}>
        {/* 눌러도, 끌어다 놓아도 바꿀 수 있어요. 키보드는 아래 "사진 바꾸기" 버튼을 써요. */}
        <div
          className={cx(styles.avatar, dragging && styles.avatarDrop)}
          onClick={() => !busy && inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <Cover src={avatar ?? 'asset:/img/kyoto-a.webp'} seed={name.trim() || '여행자'} />
          <span className={styles.avatarBadge} aria-hidden="true">
            <Icon icon={Camera} size={15} />
          </span>
        </div>
        <div className={styles.fields}>
          <TextField
            label="이름"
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
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className={styles.hiddenInput}
            tabIndex={-1}
            aria-label="프로필 배경 사진 파일 선택"
            onChange={(event: ChangeEvent<HTMLInputElement>) => void upload(event.target.files?.[0])}
          />
          <div className={styles.actions}>
            <Button size="sm" icon={Upload} onClick={() => inputRef.current?.click()} disabled={busy}>
              {busy ? '사진을 줄이는 중이에요…' : '사진 바꾸기'}
            </Button>
            {photoId ? (
              <Button size="sm" variant="quiet" icon={Undo2} onClick={useDefault} disabled={busy}>
                기본 사진으로
              </Button>
            ) : null}
          </div>
          <p className={styles.meta}>홈 계정 카드의 배경 사진이에요 · JPEG · PNG · WebP, 20MB 이하 · 이 기기에만 저장</p>
        </div>
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
      <p className={cx(styles.meta, styles.summary)}>
        여행 {ownTrips.length}개 · 사진 {ownPhotos}장 · 화면 테마와 기록 관리는 설정에서 바꿔요
      </p>
    </Card>
  );
}
