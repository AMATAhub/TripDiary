/**
 * 프로필 이름을 계정(서버 닉네임 profiles.display_name)과 맞추는 규칙.
 * 프로필 이름(preferences.name)은 기기 저장소에만 있어서, 같은 계정이어도 앱과 웹에서 따로 보였어요.
 * 로그인하면 서버 닉네임을 계정의 이름으로 보고 기기들이 같은 이름을 쓰게 해요.
 */
import { cleanNickname } from '@/domain/collab';

/** preferencesSchema.name의 최대 길이와 같아요 */
const PROFILE_NAME_MAX = 20;

export type NameSyncAction = { kind: 'adopt'; name: string } | { kind: 'push'; name: string } | { kind: 'none' };

/**
 * @param server 받아 온 서버 닉네임 (아직 못 받았으면 null)
 * @param previous 지난번에 본 서버 닉네임 (처음이면 null)
 * @param local 이 기기의 프로필 이름
 *
 * 서버 값이 새로 들어오거나 바뀌었을 때만 판단해요(이 기기에서 고친 이름은 프로필 화면이 직접 올려요).
 * - 서버에 이름이 있고 이 기기와 다르면 → 서버 이름을 이 기기에 저장(adopt)
 * - 서버가 비었고 이 기기에 이름이 있으면 → 이 기기 이름을 서버에 올림(push)
 */
export function decideNameSync(server: string | null, previous: string | null, local: string): NameSyncAction {
  if (server === null || server === previous) return { kind: 'none' };
  const mine = local.trim();
  if (server) {
    if (server === mine) return { kind: 'none' };
    // 프로필 이름 칸(UTF-16 20자)에 못 담는 값은 받지 않아요(닉네임은 글자 수로 세서 이모지면 더 길 수 있어요)
    return server.length <= PROFILE_NAME_MAX ? { kind: 'adopt', name: server } : { kind: 'none' };
  }
  const clean = cleanNickname(mine);
  return clean ? { kind: 'push', name: clean } : { kind: 'none' };
}

// ───────────── 이 기기의 프로필이 누구 것인지 ─────────────

/**
 * 이 기기의 프로필 사진·이름을 마지막으로 맞춘 계정. 로그아웃해도 사진과 이름은 기기에 남아서,
 * 다른 계정으로 로그인했을 때 앞 사람 것이 새 계정에 올라가지 않게 적어 둬요. 사진과 이름은 따로 바뀌어서 주인도 따로 적어요.
 */
export interface ProfileOwner {
  /** 맞춘 계정, 서버 사진의 판, 그때 이 기기 사진의 id (서버에 사진이 없으면 version은 null) */
  photo: { uid: string; version: string | null; id: string | null } | null;
  /** 그 계정의 이름으로 확인한 이 기기 프로필 이름 */
  name: { uid: string; value: string } | null;
}

const OWNER_KEY = 'tripdiary:profile-owner';
/** 탈퇴한 계정 자리: 계정 id는 남기지 않고 "다른 사람 것"이라는 사실만 남겨요 */
const FORGOTTEN = 'deleted-account';

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

export function readProfileOwner(): ProfileOwner {
  try {
    const raw = JSON.parse(localStorage.getItem(OWNER_KEY) ?? 'null') as { photo?: Record<string, unknown>; name?: Record<string, unknown> } | null;
    const photoUid = text(raw?.photo?.uid);
    const nameUid = text(raw?.name?.uid);
    const value = text(raw?.name?.value);
    return {
      photo: photoUid ? { uid: photoUid, version: text(raw?.photo?.version), id: text(raw?.photo?.id) } : null,
      name: nameUid && value ? { uid: nameUid, value } : null,
    };
  } catch {
    return { photo: null, name: null };
  }
}

export function writeProfileOwner(patch: Partial<ProfileOwner>): void {
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify({ ...readProfileOwner(), ...patch }));
  } catch {
    // 저장소를 못 쓰면 다음에 다시 맞춰요
  }
}

/** 탈퇴한 뒤: 기기에 계정 id를 남기지 않아요. 남은 사진·이름은 다음 계정에 저절로 올라가지 않아요 */
export function forgetProfileAccount(): void {
  const { photo, name } = readProfileOwner();
  writeProfileOwner({ photo: photo ? { ...photo, uid: FORGOTTEN, version: null } : null, name: name ? { ...name, uid: FORGOTTEN } : null });
}

/** 이 기기의 프로필 이름이 다른 계정에서 온 것인지 (그러면 지금 계정에 올리지 않아요) */
export function nameBelongsToOther(owner: ProfileOwner['name'], uid: string, local: string): boolean {
  return owner !== null && owner.uid !== uid && owner.value === local.trim();
}

// ───────────── 프로필 사진 ─────────────

export type AvatarSyncAction = 'download' | 'upload' | 'clear-local' | 'none';

/**
 * @param remote 서버 사진의 판 (없으면 null)
 * @param owner 이 기기 사진을 마지막으로 맞춘 계정과 판
 * @param uid 지금 로그인한 계정
 * @param localId 이 기기에 직접 고른 프로필 사진의 id (기본 사진이면 null)
 *
 * - 서버 사진이 이 계정과 맞춘 판과 다르면 → 받아요(다른 기기에서 바꿨거나, 이 기기에서 처음 로그인했어요)
 * - 서버 사진이 없는데 이 계정과 맞춘 그 사진이 그대로면 → 다른 기기에서 기본 사진으로 되돌렸어요 → 이 기기도 되돌려요
 * - 이 기기 사진이 다른 계정과 맞춘 사진이면 → 지금 계정에 올리지 않아요(앞 사람 사진일 수 있어요)
 * - 그 밖에 이 기기에 사진이 있으면 → 처음으로 올려요
 * 이 기기에서 사진을 바꾸면 프로필 화면이 바로 올리고 판을 적어 둬요.
 */
export function decideAvatarSync(remote: string | null, owner: ProfileOwner['photo'], uid: string, localId: string | null): AvatarSyncAction {
  const mine = owner?.uid === uid ? owner : null;
  if (remote) return remote === mine?.version ? 'none' : 'download';
  if (localId === null) return 'none';
  if (owner?.id === localId) return mine ? 'clear-local' : 'none';
  return 'upload';
}

export const loadAvatarApi = () => import('@/data/supabase/profileAvatar');
