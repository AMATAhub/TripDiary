/**
 * Supabase 쪽 여행 저장소 (trips 테이블 + push_trip RPC).
 * CloudSync는 이 인터페이스(RemoteTrips)만 알아요. 테스트는 메모리 구현을 써요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { type Trip, tripSchema } from '@/domain/types';

export interface RemoteTripRecord {
  id: string;
  /** 서버 쓰기 횟수 (trips.rev) — 클라이언트 Trip.rev와 다른 값이에요 */
  rev: number;
  updatedAt: string;
  deleted: boolean;
  /** 묘비면 null. 검증에 실패한 payload도 null + invalid=true */
  trip: Trip | null;
  invalid?: boolean;
}

export type PushResult = { ok: true; rev: number } | { ok: false; current: RemoteTripRecord | null };

export interface PushInput {
  id: string;
  /** null이면 묘비(삭제)를 남겨요 */
  trip: Trip | null;
  /** 마지막으로 본 서버 rev. 서버에 없다고 믿으면 null */
  expectedRev: number | null;
  updatedAt: string;
}

export interface RemoteTrips {
  list(): Promise<RemoteTripRecord[]>;
  push(input: PushInput): Promise<PushResult>;
}

interface TripRow {
  id: string;
  rev: number;
  updated_at: string;
  deleted_at: string | null;
  payload: unknown;
}

/** 서버에서 읽은 행은 신뢰하지 않고 스키마로 검증해요. */
export function rowToRecord(row: TripRow): RemoteTripRecord {
  const deleted = row.deleted_at !== null;
  if (deleted) return { id: row.id, rev: row.rev, updatedAt: row.updated_at, deleted, trip: null };
  const parsed = tripSchema.safeParse(row.payload);
  const valid = parsed.success && parsed.data.id === row.id;
  return { id: row.id, rev: row.rev, updatedAt: row.updated_at, deleted, trip: valid ? parsed.data : null, invalid: !valid };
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
      const { data, error } = await this.client
        .from('trips')
        .select('id, rev, updated_at, deleted_at, payload')
        .eq('owner_id', this.userId)
        .order('id')
        .range(from, from + page - 1);
      if (error) throw error;
      rows.push(...(data as TripRow[]));
      if (data.length < page) break;
    }
    return rows.map(rowToRecord);
  }

  async push(input: PushInput): Promise<PushResult> {
    const { data, error } = await this.client.rpc('push_trip', {
      p_id: input.id,
      p_payload: input.trip,
      p_expected_rev: input.expectedRev,
      p_updated_at: input.updatedAt,
      p_deleted: input.trip === null,
    });
    if (error) throw error;
    const result = data as { ok: boolean; rev?: number; current?: TripRow | null };
    if (result.ok && typeof result.rev === 'number') return { ok: true, rev: result.rev };
    return { ok: false, current: result.current ? rowToRecord(result.current) : null };
  }
}
