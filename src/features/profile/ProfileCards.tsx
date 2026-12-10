import { type ChangeEvent, type DragEvent, useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Undo2 } from 'lucide-react';
import { useAppState, usePreferences, useStore, useTrips } from '@/data/hooks';
import { getNow } from '@/platform/clock';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, newId } from '@/domain/types';
import { Button, Card, Cover, Dialog, Icon, Note, TextField, cx, useToast } from '@/ui';
import { ProfileImageError, resizeProfileImage } from '@/features/settings/imageResize';
import { useGuestName } from '@/features/auth/guestName';
import styles from './profile.module.css';

const DEFAULT_COVER = 'asset:/img/kyoto-a.webp';

/** 아직 적용하지 않은 사진 변경: 새로 고른 사진(줄인 파일 + 미리보기 주소) 또는 기본 사진 */
type PendingPhoto = { kind: 'new'; full: Blob; thumb: Blob; width: number; height: number; size: number; url: string } | { kind: 'default' };

/**
 * 프로필: 배경 사진 + 이름을 한 장의 카드에. 화면 테마·데이터 관리는 설정(화면·데이터)에 있어요.
 * 이름과 사진은 고쳐도 바로 저장하지 않고, "변경 적용"을 눌러야 저장돼요("취소"는 되돌려요).
 * 사진을 누르면 팝업에서 "새 사진 고르기"·"기본 사진으로"를 골라요.
 * 로그인 전이고 이름을 정하지 않았으면 이름 칸에 게스트 이름("게스트-4821")이 보여요(표시만, 저장하지 않아요).
 */
export function ProfileCard() {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const trips = useTrips();
  const photos = useAppState().photos;
  const guestName = useGuestName();
  const placeholder = guestName ?? '여행자';

  const [name, setName] = useState(preferences.name);
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState<PendingPhoto | null>(null);
  const avatar = preferences.avatar;
  const photoId = avatar?.startsWith('photo:') ? avatar.slice(6) : null;

  // 다른 기기·탭에서 이름이 바뀌면, 고치던 중이 아닐 때만 따라가요
  const savedName = preferences.name;
  const lastSaved = useRef(savedName);
  useEffect(() => {
    if (lastSaved.current === savedName) return;
    setName((current) => (current.trim() === lastSaved.current ? savedName : current));
    lastSaved.current = savedName;
  }, [savedName]);

  // 미리보기 주소는 바뀌거나 화면을 떠날 때 놓아요
  const pendingUrl = pending?.kind === 'new' ? pending.url : null;
  useEffect(() => () => {
    if (pendingUrl) URL.revokeObjectURL(pendingUrl);
  }, [pendingUrl]);

  const nameChanged = name.trim() !== savedName;
  const photoChanged = pending !== null && !(pending.kind === 'default' && !photoId);
  const dirty = nameChanged || photoChanged;
  // 지금 보이는 사진이 직접 고른 사진인지 (기본 사진으로 되돌릴 게 있는지)
  const showsCustom = pending ? pending.kind === 'new' : Boolean(photoId);

  const pick = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const { full, thumb, width, height } = await resizeProfileImage(file);
      setPending({ kind: 'new', full, thumb, width, height, size: full.size, url: URL.createObjectURL(full) });
    } catch (caught) {
      setError(caught instanceof ProfileImageError ? caught.message : '사진을 읽지 못했어요. 지금 사진은 그대로예요.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const choosePhoto = () => {
    setMenuOpen(false);
    inputRef.current?.click();
  };

  const chooseDefault = () => {
    setMenuOpen(false);
    setError('');
    setPending({ kind: 'default' });
  };

  const cancel = () => {
    setName(savedName);
    setPending(null);
    setError('');
  };

  const apply = async () => {
    if (busy) return;
    if (!dirty) {
      toast.show({ message: '이미 저장된 상태예요.' });
      return;
    }
    if (composing.current) return;
    setBusy(true);
    setError('');
    try {
      if (photoChanged && pending) {
        if (pending.kind === 'new') {
          const meta: PhotoMeta = {
            id: newId('ph'),
            tripId: PROFILE_PHOTO_TRIP_ID,
            fileName: 'profile.jpg',
            width: pending.width,
            height: pending.height,
            size: pending.size,
            hash: '',
            linkSource: 'none',
            createdAt: getNow().toISOString(),
          };
          await store.addPhoto(meta, { full: pending.full, thumb: pending.thumb });
          store.updatePreferences((p) => ({ ...p, avatar: `photo:${meta.id}` }));
        } else {
          store.updatePreferences((p) => ({ ...p, avatar: undefined }));
        }
        if (photoId) store.removePhotos([photoId], 0);
      }
      if (nameChanged) {
        const next = name.trim();
        lastSaved.current = next;
        store.updatePreferences((p) => ({ ...p, name: next }));
        setName(next);
      }
      setPending(null);
      toast.show({ message: '프로필을 저장했어요.' });
    } catch {
      setError('사진을 저장하지 못했어요. 이전 사진은 그대로예요.');
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void pick(event.dataTransfer.files[0]);
  };

  const ownTrips = trips.filter((trip) => !trip.isSample);
  const ownPhotos = photos.filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID).length;

  return (
    <Card labelledBy="profile-card">
      <h2 id="profile-card" className="sr-only">
        내 프로필
      </h2>
      <div className={styles.head}>
        {/* 누르면 사진 팝업, 끌어다 놓으면 바로 새 사진으로 (적용 전 미리보기) */}
        <button
          type="button"
          className={cx(styles.avatar, dragging && styles.avatarDrop)}
          aria-label="프로필 사진 바꾸기"
          aria-haspopup="dialog"
          disabled={busy}
          onClick={() => setMenuOpen(true)}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          {pending?.kind === 'new' ? (
            <img src={pending.url} alt="" className={styles.avatarImg} />
          ) : (
            <Cover src={pending?.kind === 'default' ? DEFAULT_COVER : (avatar ?? DEFAULT_COVER)} seed={name.trim() || placeholder} />
          )}
          <span className={styles.avatarBadge} aria-hidden="true">
            <Icon icon={Camera} size={15} />
          </span>
        </button>
        <div className={styles.fields}>
          <TextField
            label="이름"
            value={name}
            maxLength={20}
            placeholder={placeholder}
            autoComplete="nickname"
            hint={`${name.length}/20 · 홈 계정 카드에 표시돼요`}
            onChange={setName}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onEnter={() => void apply()}
          />
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className={styles.hiddenInput}
            tabIndex={-1}
            aria-label="프로필 배경 사진 파일 선택"
            onChange={(event: ChangeEvent<HTMLInputElement>) => void pick(event.target.files?.[0])}
          />
          <div className={styles.actions}>
            <Button onClick={cancel} disabled={busy}>
              취소
            </Button>
            <Button variant="primary" icon={Check} onClick={() => void apply()} disabled={busy}>
              {busy ? '잠시만요…' : '변경 적용'}
            </Button>
          </div>
          <p className={styles.meta} role="status">
            {dirty ? '바꾼 내용은 "변경 적용"을 눌러야 저장돼요.' : '저장된 상태예요.'}
          </p>
        </div>
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
      <p className={cx(styles.meta, styles.summary)}>
        여행 {ownTrips.length}개 · 사진 {ownPhotos}장 · 화면 테마와 기록 관리는 설정에서 바꿔요
      </p>
      <Dialog
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="프로필 사진"
        actions={<Button onClick={() => setMenuOpen(false)}>닫기</Button>}
      >
        <p className={styles.meta}>홈 계정 카드의 배경 사진이에요 · JPEG · PNG · WebP, 20MB 이하 · 이 기기에만 저장</p>
        <div className={styles.photoMenu}>
          <Button variant="primary" icon={ImagePlus} block onClick={choosePhoto}>
            새 사진 고르기
          </Button>
          {showsCustom ? (
            <Button icon={Undo2} block onClick={chooseDefault}>
              기본 사진으로
            </Button>
          ) : null}
        </div>
      </Dialog>
    </Card>
  );
}
