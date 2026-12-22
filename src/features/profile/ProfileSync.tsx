import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useMyNickname, usePreferences, useStore } from '@/data/hooks';
import { getCollab, subscribeCollab } from '@/data/supabase/collabState';
import type { AppStore } from '@/data/store';
import { getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { useToast } from '@/ui';
import { decideAvatarSync, decideNameSync, loadAvatarApi, nameBelongsToOther, readProfileOwner, writeProfileOwner } from './profileSync';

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

export interface AvatarSyncOptions {
  /** 기다리는 사이에 로그아웃하거나 계정을 바꿨으면 false: 그때는 아무것도 바꾸지 않고 멈춰요 */
  still?: () => boolean;
  /** 아직 어느 계정에도 올린 적 없는 이 기기 사진이 계정 사진으로 바뀌었을 때(되돌리기를 보여 주는 데 써요) */
  onReplaced?: (undo: () => void) => void;
}

/** 되돌리기를 보여 주는 동안 앞 사진을 지우지 않아요 */
const UNDO_MS = 8_000;

/** 서버 사진·이 기기 사진을 맞춰요. 실패하면 조용히 다음 기회에 다시 해요 */
export async function syncAvatar(store: AppStore, uid: string, { still = () => true, onReplaced }: AvatarSyncOptions = {}): Promise<void> {
  const api = await loadAvatarApi();
  const remote = await api.getRemoteAvatar(uid);
  if (!still()) return;
  const localId = profilePhotoId(store.getState().preferences.avatar);
  const owner = readProfileOwner().photo;
  const action = decideAvatarSync(remote?.version ?? null, owner, uid, localId);
  if (action === 'download' && remote) {
    const blobs = await api.downloadAvatar(uid);
    const { width, height } = await imageSize(blobs.full);
    if (!still()) return;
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
    writeProfileOwner({ photo: { uid, version: remote.version, id: meta.id } });
    if (!before) return;
    // 계정에 올린 적 없는 사진이면 그냥 지우지 않고 되돌릴 수 있게 해요
    const unsaved = before !== owner?.id;
    const restore = store.removePhotos([before], unsaved && onReplaced ? UNDO_MS : 0);
    if (unsaved && onReplaced) {
      onReplaced(() => {
        restore();
        store.updatePreferences((p) => ({ ...p, avatar: `photo:${before}` }));
        store.removePhotos([meta.id], 0);
      });
    }
  } else if (action === 'clear-local' && localId) {
    store.updatePreferences((p) => ({ ...p, avatar: undefined }));
    store.removePhotos([localId], 0);
    writeProfileOwner({ photo: { uid, version: null, id: null } });
  } else if (action === 'upload' && localId) {
    const [full, thumb] = await Promise.all([store.getPhotoBlob(localId, 'full'), store.getPhotoBlob(localId, 'thumb')]);
    if (!full || !still()) return;
    const uploaded = await api.uploadAvatar(uid, { full, thumb: thumb ?? full });
    writeProfileOwner({ photo: { uid, version: uploaded.version, id: localId } });
  }
}

/**
 * 로그인했을 때 프로필 이름·사진을 계정과 맞춰요(화면에는 아무것도 그리지 않아요).
 * 다른 기기(앱·웹)에서 바꾼 프로필이 이 기기에도 보이게 해요. 규칙은 profileSync.ts.
 * - 이름: 계정 닉네임(profiles.display_name)
 * - 사진: Storage photos/<uid>/profile/ (이 기기에서 클라우드 동기화를 껐으면 사진은 쉬어요)
 * - 이 기기가 다른 계정과 동기화했었으면, 설정에서 "지금 계정에 합치기"를 고르기 전에는 아무것도 하지 않아요.
 */
export function ProfileSync(): null {
  const { nickname, save } = useMyNickname();
  const preferences = usePreferences();
  const local = preferences.name;
  const store = useStore();
  const toast = useToast();
  const seen = useRef<string | null>(null);
  const auth = useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
  // 같이 편집 세션의 me는 이 기기를 이 계정이 쓰기로 정해진 뒤에만 채워져요(계정이 바뀌어 물어보는 동안은 null)
  const me = useSyncExternalStore(subscribeCollab, () => getCollab().me, () => getCollab().me);
  const signedIn = auth.status === 'signed-in' && auth.user && !preferences.cloudSyncOff ? auth.user.id : null;
  const uid = signedIn !== null && signedIn === me ? signedIn : null;

  useEffect(() => {
    const action = decideNameSync(nickname, seen.current, local);
    // 로그아웃하면(null) 잊어요. 다른 계정으로 들어오면 처음부터 맞춰요
    seen.current = nickname;
    if (action.kind === 'adopt') store.updatePreferences((p) => ({ ...p, name: action.name }));
    // 앞 계정에서 받은 이름은 새 계정에 올리지 않아요
    else if (action.kind === 'push' && uid && !nameBelongsToOther(readProfileOwner().name, uid, local)) void save(action.name);
    if (uid && nickname && nickname === local.trim()) writeProfileOwner({ name: { uid, value: nickname } });
  }, [nickname, local, save, store, uid]);

  useEffect(() => {
    if (!uid) return;
    let running = false;
    let last = 0;
    const run = () => {
      if (running || Date.now() - last < RECHECK_MS) return;
      running = true;
      last = Date.now();
      syncAvatar(store, uid, {
        still: () => getCollab().me === uid && getAuthState().user?.id === uid,
        onReplaced: (undo) => toast.undo('계정에 저장된 프로필 사진으로 바꿨어요.', undo),
      })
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
  }, [uid, store, toast]);

  // 여행 사진도 계정과 맞춰요 (로그인한 뒤에만 코드를 받아요)
  useEffect(() => {
    if (!uid) return;
    let stop: (() => void) | null = null;
    let left = false;
    void import('@/data/supabase/photoSync').then(
      ({ startPhotoSync }) => {
        if (!left) stop = startPhotoSync(store, uid);
      },
      (error: unknown) => console.warn('[photos] 사진 동기화를 켜지 못했어요', error),
    );
    return () => {
      left = true;
      stop?.();
    };
  }, [uid, store]);

  return null;
}
