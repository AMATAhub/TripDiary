/**
 * 여행 사진의 계정 저장소. 0001·0003에 이미 있는 것만 써요(DB 변경 없음).
 * - 파일: Storage 비공개 버킷 photos, `<uid>/<여행 id>/<사진 id>.jpg` · `…-thumb.jpg` (본인 폴더만 읽고 써요)
 * - 정보: public.photos 한 행 = 사진 한 장(본인 행만). storage_path가 비어 있으면 "지운 사진" 표식이에요.
 * 탈퇴하면 auth.ts deleteAccount가 파일과 행을 모두 지워요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { type PhotoMeta, photoMetaSchema } from '@/domain/types';
import type { PhotoBlobs, PhotoVariant } from '../repository';

const BUCKET = 'photos';
const PAGE = 1000;
const CHUNK = 100;

export interface RemotePhotoHead {
  id: string;
  tripId: string;
  /** 서버가 정한 마지막 수정 시각 (판 비교용, 받은 글자 그대로) */
  at: string;
  /** 파일 경로. 지운 사진이면 null */
  path: string | null;
}

export interface RemotePhotos {
  /** 내 사진 전부(지운 표식 포함), 내용은 빼고 */
  heads(): Promise<RemotePhotoHead[]>;
  /** 사진 정보. 형식이 틀린 행은 빠져요 */
  metas(ids: readonly string[]): Promise<Map<string, PhotoMeta>>;
  /** 파일을 올린 뒤 행을 써요 (지운 표식이 있으면 되살려요) */
  add(photo: PhotoMeta, blobs: PhotoBlobs): Promise<{ at: string; path: string }>;
  /** 정보만 고쳐요. 서버가 그사이 바뀌었으면 null */
  update(photo: PhotoMeta, expectedAt: string): Promise<string | null>;
  /** 파일을 지우고 지운 표식을 남겨요 */
  bury(photo: { id: string; tripId: string; path: string }): Promise<string>;
  /** 여행이 지워진 사진: 표식 없이 파일과 행을 지워요 */
  purge(photos: readonly { id: string; path: string }[]): Promise<void>;
  /** 이 중 내가 지운 여행 id */
  deletedTrips(ids: readonly string[]): Promise<Set<string>>;
  download(path: string, variant: PhotoVariant): Promise<Blob | undefined>;
}

/** Storage 경로에 쓸 수 없는 글자(가져온 옛 기록의 id)는 글자 번호로 바꿔요 */
const safe = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, (char) => `=${(char.codePointAt(0) ?? 0).toString(16)}`);
export const photoPath = (uid: string, photo: Pick<PhotoMeta, 'id' | 'tripId'>) => `${uid}/${safe(photo.tripId)}/${safe(photo.id)}.jpg`;
export const thumbPath = (path: string) => path.replace(/\.jpg$/, '-thumb.jpg');

const chunks = <T>(items: readonly T[]): T[][] => Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, index) => items.slice(index * CHUNK, (index + 1) * CHUNK));

export class SupabaseRemotePhotos implements RemotePhotos {
  constructor(
    private client: SupabaseClient,
    private uid: string,
  ) {}

  private get table() {
    return this.client.from('photos');
  }
  private get bucket() {
    return this.client.storage.from(BUCKET);
  }

  async heads(): Promise<RemotePhotoHead[]> {
    const out: RemotePhotoHead[] = [];
    for (let after = ''; ; ) {
      const { data, error } = await this.table.select('id, trip_id, updated_at, storage_path').eq('owner_id', this.uid).gt('id', after).order('id').limit(PAGE);
      if (error) throw error;
      const rows = data as { id: string; trip_id: string; updated_at: string; storage_path: string | null }[];
      out.push(...rows.map((row) => ({ id: row.id, tripId: row.trip_id, at: row.updated_at, path: row.storage_path })));
      const last = rows.at(-1);
      if (!last || rows.length < PAGE) return out;
      after = last.id;
    }
  }

  async metas(ids: readonly string[]): Promise<Map<string, PhotoMeta>> {
    const out = new Map<string, PhotoMeta>();
    for (const part of chunks(ids)) {
      const { data, error } = await this.table.select('id, meta').eq('owner_id', this.uid).in('id', part);
      if (error) throw error;
      for (const row of data as { id: string; meta: unknown }[]) {
        const parsed = photoMetaSchema.safeParse(row.meta);
        if (parsed.success && parsed.data.id === row.id) out.set(row.id, parsed.data);
      }
    }
    return out;
  }

  async add(photo: PhotoMeta, blobs: PhotoBlobs): Promise<{ at: string; path: string }> {
    const path = photoPath(this.uid, photo);
    const options = { upsert: true, contentType: 'image/jpeg', cacheControl: '31536000' };
    // 파일을 먼저: 행이 보이면 파일도 있어요
    for (const [name, blob] of [[path, blobs.full], [thumbPath(path), blobs.thumb]] as const) {
      const { error } = await this.bucket.upload(name, blob, options);
      if (error) throw error;
    }
    const { data, error } = await this.table.upsert({ owner_id: this.uid, id: photo.id, trip_id: photo.tripId, storage_path: path, meta: photo }, { onConflict: 'owner_id,id' }).select('updated_at').single();
    if (error) throw error;
    return { at: (data as { updated_at: string }).updated_at, path };
  }

  async update(photo: PhotoMeta, expectedAt: string): Promise<string | null> {
    const { data, error } = await this.table
      .update({ trip_id: photo.tripId, meta: photo })
      .eq('owner_id', this.uid)
      .eq('id', photo.id)
      .eq('updated_at', expectedAt)
      .select('updated_at')
      .maybeSingle();
    if (error) throw error;
    return (data as { updated_at: string } | null)?.updated_at ?? null;
  }

  async bury({ id, tripId, path }: { id: string; tripId: string; path: string }): Promise<string> {
    // 파일을 먼저: 여기서 실패하면 다음에 처음부터 다시 해요
    await this.removeFiles([path]);
    const { data, error } = await this.table.upsert({ owner_id: this.uid, id, trip_id: tripId, storage_path: null, meta: { deleted: true } }, { onConflict: 'owner_id,id' }).select('updated_at').single();
    if (error) throw error;
    return (data as { updated_at: string }).updated_at;
  }

  async purge(photos: readonly { id: string; path: string }[]): Promise<void> {
    for (const part of chunks(photos)) {
      await this.removeFiles(part.map((photo) => photo.path));
      const { error } = await this.table.delete().eq('owner_id', this.uid).in('id', part.map((photo) => photo.id));
      if (error) throw error;
    }
  }

  private async removeFiles(paths: readonly string[]): Promise<void> {
    const { error } = await this.bucket.remove(paths.flatMap((path) => [path, thumbPath(path)]));
    if (error) throw error;
  }

  async deletedTrips(ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const part of chunks(ids)) {
      const { data, error } = await this.client.from('trips').select('id').eq('owner_id', this.uid).not('deleted_at', 'is', null).in('id', part);
      if (error) throw error;
      for (const row of data as { id: string }[]) out.add(row.id);
    }
    return out;
  }

  async download(path: string, variant: PhotoVariant): Promise<Blob | undefined> {
    const { data, error } = await this.bucket.download(variant === 'thumb' ? thumbPath(path) : path);
    if (error) throw error;
    return data ?? undefined;
  }
}
