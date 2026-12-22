/**
 * 프로필 사진을 계정에 저장해요 (Storage 비공개 버킷 photos, 경로 `<uid>/profile/…`).
 * 버킷과 RLS(본인 폴더만)는 0003 마이그레이션에 이미 있어서 DB 변경은 없어요.
 * 탈퇴하면 auth.ts → deleteAccount가 `<uid>/` 아래를 모두 지우므로 여기도 함께 지워져요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from './client';

const BUCKET = 'photos';
const FULL = 'avatar.jpg';
const THUMB = 'avatar-thumb.jpg';
const folder = (uid: string) => `${uid}/profile`;

/** 서버에 있는 프로필 사진의 판(같은 사진인지 알아보는 값) */
export interface RemoteAvatar {
  version: string;
}

async function client(): Promise<SupabaseClient> {
  const supabase = await getSupabase();
  if (!supabase) throw new Error('cloud-disabled');
  return supabase;
}

/** 서버의 프로필 사진 판. 없으면 null */
export async function getRemoteAvatar(uid: string): Promise<RemoteAvatar | null> {
  const supabase = await client();
  // 접속 표가 지난 채로 물으면 오류가 아니라 빈 목록이 와요 → "사진을 지웠다"로 잘못 읽지 않게 여기서 멈춰요
  if (!(await supabase.auth.getSession()).data.session) throw new Error('no-session');
  const { data, error } = await supabase.storage.from(BUCKET).list(folder(uid), { limit: 10, search: 'avatar' });
  if (error) throw error;
  const full = data.find((entry) => entry.name === FULL && entry.id !== null);
  if (!full) return null;
  return { version: `${full.id}:${full.updated_at ?? ''}` };
}

/** 서버의 프로필 사진(원본·썸네일)을 받아요 */
export async function downloadAvatar(uid: string): Promise<{ full: Blob; thumb: Blob }> {
  const bucket = (await client()).storage.from(BUCKET);
  const [full, thumb] = await Promise.all([bucket.download(`${folder(uid)}/${FULL}`), bucket.download(`${folder(uid)}/${THUMB}`)]);
  if (full.error) throw full.error;
  // 썸네일이 없으면 원본을 대신 써요
  return { full: full.data, thumb: thumb.error ? full.data : thumb.data };
}

/** 프로필 사진을 올려요(있으면 덮어써요). 올린 뒤의 판을 돌려줘요 */
export async function uploadAvatar(uid: string, blobs: { full: Blob; thumb: Blob }): Promise<RemoteAvatar> {
  const bucket = (await client()).storage.from(BUCKET);
  const options = { upsert: true, contentType: 'image/jpeg', cacheControl: '0' };
  // 원본을 먼저: 여기서 실패하면 서버는 하나도 바뀌지 않아요("지금 사진은 그대로예요"가 사실이게)
  const full = await bucket.upload(`${folder(uid)}/${FULL}`, blobs.full, options);
  if (full.error) throw full.error;
  // 썸네일만 실패하면 옛 썸네일이 새 원본과 섞이지 않게 지워요. 썸네일이 없으면 받을 때 원본을 대신 써요
  const thumb = await bucket.upload(`${folder(uid)}/${THUMB}`, blobs.thumb, options);
  if (thumb.error) await bucket.remove([`${folder(uid)}/${THUMB}`]);
  const remote = await getRemoteAvatar(uid);
  if (!remote) throw new Error('avatar-missing-after-upload');
  return remote;
}

/** 서버의 프로필 사진을 지워요(기본 사진으로 되돌릴 때) */
export async function removeAvatar(uid: string): Promise<void> {
  const { error } = await (await client()).storage.from(BUCKET).remove([`${folder(uid)}/${FULL}`, `${folder(uid)}/${THUMB}`]);
  if (error) throw error;
}
