/**
 * Supabase 쪽 여행 저장소 (list_trips_v2 · push_trip_v2 RPC, 0005).
 * CloudSync는 이 인터페이스(RemoteTrips)만 알아요. 테스트는 메모리 구현을 써요.
 *
 * 같이 편집: 내 여행과 내가 멤버인 여행을 함께 받아요. 행마다 소유자(ownerId)와 내 역할(role)이 붙어요.
 * 소유자·역할은 Trip payload에 넣지 않고 동기화 메타에만 둬요(옛 앱과 payload 모양이 같아요).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { TRIP_ROLES, type TripRole, type Trip, tripSchema } from '@/domain/types';
import { COLLAB_ERRORS, errorCode } from './collabErrors';

export interface RemoteTripRecord {
  id: string;
  /** 여행 주인 (없으면 나 — 옛 서버·테스트 가짜) */
  ownerId?: string;
  /** 이 여행에서 내 역할 (없으면 owner) */
  role?: TripRole;
  /** 서버 쓰기 횟수 (trips.rev) — 클라이언트 Trip.rev와 다른 값이에요 */
  rev: number;
  updatedAt: string;
  /** 마지막으로 쓴 사용자 (없으면 모름) */
  updatedBy?: string | null;
  deleted: boolean;
  /** 묘비면 null. 검증에 실패한 payload도 null + invalid=true */
  trip: Trip | null;
  invalid?: boolean;
}

/**
 * 올리기 결과.
 * - ok:false + current: rev가 달라요(다시 받아 합쳐요)
 * - ok:false + denied: 'no-access'(TD002 — 빠졌거나 여행이 없어요) | 'forbidden'(TD003 — 역할로 못 해요)
 */
export type PushResult = { ok: true; rev: number } | { ok: false; current: RemoteTripRecord | null } | { ok: false; denied: 'no-access' | 'forbidden' };

export interface PushInput {
  id: string;
  /** 여행 주인 (없으면 나) */
  ownerId?: string;
  /** null이면 묘비(삭제)를 남겨요 */
  trip: Trip | null;
  /** 마지막으로 본 서버 rev. 서버에 없다고 믿으면 null */
  expectedRev: number | null;
  updatedAt: string;
}

export interface RemoteTrips {
  /** 내 여행 + 내가 멤버인 여행 전부 (빠진 여행을 알아채려고 늘 전체를 받아요) */
  list(): Promise<RemoteTripRecord[]>;
  push(input: PushInput): Promise<PushResult>;
  /** 여행 하나만 받아요 (실시간 신호를 받았을 때). 보이지 않으면 undefined — 없으면 list로 대신해요 */
  get?(ownerId: string, id: string): Promise<RemoteTripRecord | undefined>;
  /** 멤버로 들어간 여행에서 나가요 (편집자가 기기에서 지웠을 때). 이미 빠졌으면 false */
  leave?(ownerId: string, id: string): Promise<boolean>;
}

interface TripRow {
  owner_id?: string | null;
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  payload: unknown;
  updated_by?: string | null;
  role?: string | null;
}

const isRole = (value: unknown): value is TripRole => typeof value === 'string' && (TRIP_ROLES as readonly string[]).includes(value);

/** 서버에서 읽은 행은 신뢰하지 않고 스키마로 검증해요. */
export function rowToRecord(row: TripRow): RemoteTripRecord {
  const deleted = row.deleted_at !== null;
  const extra: Pick<RemoteTripRecord, 'ownerId' | 'role' | 'updatedBy'> = {};
  if (typeof row.owner_id === 'string' && row.owner_id) extra.ownerId = row.owner_id.toLowerCase();
  if (isRole(row.role)) extra.role = row.role;
  if (row.updated_by !== undefined) extra.updatedBy = typeof row.updated_by === 'string' ? row.updated_by : null;
  if (deleted) return { id: row.id, rev: row.rev, updatedAt: row.updated_at, deleted, trip: null, ...extra };
  const parsed = tripSchema.safeParse(row.payload);
  const valid = parsed.success && parsed.data.id === row.id;
  return { id: row.id, rev: row.rev, updatedAt: row.updated_at, deleted, trip: valid ? parsed.data : null, invalid: !valid, ...extra };
}

export class SupabaseRemoteTrips implements RemoteTrips {
  constructor(
    private client: SupabaseClient,
    private userId: string,
  ) {}

  async list(): Promise<RemoteTripRecord[]> {
    const rows: TripRow[] = [];
    const page = 200;
    for (let from = 0; ; from += page) {
      // 정렬(owner_id, id)이 서버에서 정해져 있어 range로 나눠 받아요
      const { data, error } = await this.client.rpc('list_trips_v2', { p_since: null }).range(from, from + page - 1);
      if (error) throw error;
      const batch = (Array.isArray(data) ? data : []) as TripRow[];
      rows.push(...batch);
      if (batch.length < page) break;
    }
    return rows.map((row) => rowToRecord({ ...row, owner_id: row.owner_id ?? this.userId }));
  }

  async get(ownerId: string, id: string): Promise<RemoteTripRecord | undefined> {
    // 멤버 읽기 RLS(trips_select_member)가 소유자·멤버만 보여 줘요. 빠졌으면 빈 결과예요.
    const { data, error } = await this.client
      .from('trips')
      .select('owner_id, id, rev, updated_at, deleted_at, payload, updated_by')
      .eq('owner_id', ownerId)
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return undefined;
    const row = data as TripRow;
    return rowToRecord({ ...row, role: ownerId === this.userId ? 'owner' : undefined });
  }

  async push(input: PushInput): Promise<PushResult> {
    const { data, error } = await this.client.rpc('push_trip_v2', {
      p_owner_id: input.ownerId && input.ownerId !== this.userId ? input.ownerId : null,
      p_id: input.id,
      p_payload: input.trip,
      p_expected_rev: input.expectedRev,
      p_updated_at: input.updatedAt,
      p_deleted: input.trip === null,
    });
    if (error) {
      const code = errorCode(error);
      if (code === COLLAB_ERRORS.noAccess) return { ok: false, denied: 'no-access' };
      if (code === COLLAB_ERRORS.forbidden) return { ok: false, denied: 'forbidden' };
      throw error;
    }
    const result = data as { ok: boolean; rev?: number; current?: TripRow | null };
    if (result.ok && typeof result.rev === 'number') return { ok: true, rev: result.rev };
    return { ok: false, current: result.current ? rowToRecord(result.current) : null };
  }

  async leave(ownerId: string, id: string): Promise<boolean> {
    const { data, error } = await this.client.rpc('leave_trip', { p_owner_id: ownerId, p_trip_id: id });
    if (error) {
      if (errorCode(error) === COLLAB_ERRORS.noAccess) return false;
      throw error;
    }
    return data === true;
  }
}
