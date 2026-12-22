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

// ───────────── 프로필 사진 ─────────────

export type AvatarSyncAction = 'download' | 'upload' | 'clear-local' | 'none';

/**
 * @param remote 서버 사진의 판 (없으면 null)
 * @param marker 이 기기가 마지막으로 맞춘 서버 판 (맞춘 적 없으면 null)
 * @param localHasPhoto 이 기기에 직접 고른 프로필 사진이 있는지
 *
 * - 서버 사진이 이 기기가 맞춘 판과 다르면 → 받아요(다른 기기에서 바꿨어요)
 * - 서버 사진이 없는데 전에 맞춘 적이 있으면 → 다른 기기에서 기본 사진으로 되돌렸어요 → 이 기기도 되돌려요
 * - 서버도 맞춘 기록도 없고 이 기기에 사진이 있으면 → 처음으로 올려요
 * 이 기기에서 사진을 바꾸면 프로필 화면이 바로 올리고 판을 적어 둬요.
 */
export function decideAvatarSync(remote: string | null, marker: string | null, localHasPhoto: boolean): AvatarSyncAction {
  if (remote) return remote === marker ? 'none' : 'download';
  if (marker) return 'clear-local';
  return localHasPhoto ? 'upload' : 'none';
}

const markerKey = (uid: string) => `tripdiary:profile-avatar:${uid}`;

/** 이 기기가 마지막으로 맞춘 서버 사진 판 */
export function readAvatarMarker(uid: string): string | null {
  try {
    return localStorage.getItem(markerKey(uid));
  } catch {
    return null;
  }
}

export function writeAvatarMarker(uid: string, version: string | null): void {
  try {
    if (version) localStorage.setItem(markerKey(uid), version);
    else localStorage.removeItem(markerKey(uid));
  } catch {
    // 저장소를 못 쓰면 다음에 다시 맞춰요
  }
}

export const loadAvatarApi = () => import('@/data/supabase/profileAvatar');
