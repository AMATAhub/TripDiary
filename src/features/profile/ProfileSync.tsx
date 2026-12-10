import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useMyNickname, usePreferences, useStore } from '@/data/hooks';
import type { AppStore } from '@/data/store';
import { getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { decideAvatarSync, decideNameSync, loadAvatarApi, readAvatarMarker, writeAvatarMarker } from './profileSync';

/** 화면으로 돌아올 때 사진을 다시 확인하는 최소 간격 */
const RECHECK_MS = 60_000;

/** 이 기기의 직접 고른 프로필 사진 id (기본 사진이면 null) */
export function profilePhotoId(avatar: string | undefined): string | null {
  return avatar?.startsWith('photo:') ? avatar.slice(6) : null;
}

async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap !== 'function') return { width: 0, height: 0 };
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: 0, height: 0 };
  }
}

/** 서버 사진·이 기기 사진을 맞춰요. 실패하면 조용히 다음 기회에 다시 해요 */
export async function syncAvatar(store: AppStore, uid: string): Promise<void> {
  const api = await loadAvatarApi();
  const remote = await api.getRemoteAvatar(uid);
  const localId = profilePhotoId(store.getState().preferences.avatar);
  const action = decideAvatarSync(remote?.version ?? null, readAvatarMarker(uid), localId !== null);
  if (action === 'download' && remote) {
    const blobs = await api.downloadAvatar(uid);
    const { width, height } = await imageSize(blobs.full);
    const meta: PhotoMeta = {
      id: newId('ph'),
      tripId: PROFILE_PHOTO_TRIP_ID,
      fileName: 'profile.jpg',
      width,
      height,
      size: blobs.full.size,
      hash: '',
      linkSource: 'none',
      createdAt: getNow().toISOString(),
    };
    await store.addPhoto(meta, blobs);
    // 받는 사이에 이 기기에서 바뀌었으면 그 사진도 정리해요
    const before = profilePhotoId(store.getState().preferences.avatar);
    store.updatePreferences((p) => ({ ...p, avatar: `photo:${meta.id}` }));
    if (before) store.removePhotos([before], 0);
    writeAvatarMarker(uid, remote.version);
  } else if (action === 'clear-local') {
    if (localId) {
      store.updatePreferences((p) => ({ ...p, avatar: undefined }));
      store.removePhotos([localId], 0);
    }
    writeAvatarMarker(uid, null);
  } else if (action === 'upload' && localId) {
    const [full, thumb] = await Promise.all([store.getPhotoBlob(localId, 'full'), store.getPhotoBlob(localId, 'thumb')]);
    if (!full) return;
    const uploaded = await api.uploadAvatar(uid, { full, thumb: thumb ?? full });
    writeAvatarMarker(uid, uploaded.version);
  }
}

/**
 * 로그인했을 때 프로필 이름·사진을 계정과 맞춰요(화면에는 아무것도 그리지 않아요).
 * 다른 기기(앱·웹)에서 바꾼 프로필이 이 기기에도 보이게 해요. 규칙은 profileSync.ts.
 * - 이름: 계정 닉네임(profiles.display_name)
 * - 사진: Storage photos/<uid>/profile/ (이 기기에서 클라우드 동기화를 껐으면 사진은 쉬어요)
 */
export function ProfileSync(): null {
  const { nickname, save } = useMyNickname();
  const preferences = usePreferences();
  const local = preferences.name;
  const store = useStore();
  const seen = useRef<string | null>(null);
  const auth = useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
  const uid = auth.status === 'signed-in' && auth.user && !preferences.cloudSyncOff ? auth.user.id : null;

  useEffect(() => {
    const action = decideNameSync(nickname, seen.current, local);
    // 로그아웃하면(null) 잊어요. 다른 계정으로 들어오면 처음부터 맞춰요
    seen.current = nickname;
    if (action.kind === 'adopt') store.updatePreferences((p) => ({ ...p, name: action.name }));
    else if (action.kind === 'push') void save(action.name);
  }, [nickname, local, save, store]);

  useEffect(() => {
    if (!uid) return;
    let running = false;
    let last = 0;
    const run = () => {
      if (running || Date.now() - last < RECHECK_MS) return;
      running = true;
      last = Date.now();
      syncAvatar(store, uid)
        .catch((error: unknown) => console.warn('[profile] 프로필 사진을 맞추지 못했어요', error))
        .finally(() => {
          running = false;
        });
    };
    run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [uid, store]);

  return null;
}
