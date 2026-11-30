/**
 * 같이 편집 실시간 (Supabase Realtime 비공개 채널, supabase/README.md §8-5).
 *
 * - 화면에 열린 "같이 쓰는 여행"마다 채널 `trip:<소유자>:<여행>` 하나를 열어요(private: true, presence key = 내 user_id).
 * - 서버 신호 `trip_changed` → 그 여행을 다시 받아요(잠깐 모아서 한 번, debounce).
 *   `members_changed` → 멤버 목록을 다시 받아요(내가 빠졌으면 그 여행을 다시 받아 기기 사본으로 남겨요).
 * - presence: 내가 편집 중인 칸을 `track({ user_id, field, at })`으로 알려요. 이름·색은 presence에 넣지 않고
 *   멤버 목록(list_trip_members)으로 정해요(남이 이름을 꾸며 보내도 보이지 않게).
 * - 끊기면 다시 연결해요(점점 늘어나는 간격). 끊긴 동안에만 20초마다 그 여행을 받아요. 다시 연결되면 한 번 받아요.
 * - 닫기·로그아웃 때 채널을 모두 정리해요.
 * SDK 타입을 직접 쓰지 않고 작은 인터페이스(RealtimeClientLike)로 받아서 테스트는 가짜 채널을 써요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanField, tripTopic } from '@/domain/collab';
import { getNow } from '@/platform/clock';
import type { PresencePeer, RealtimeStatus } from './collabState';

export interface TripRef {
  ownerId: string;
  id: string;
}

export interface TripChangedPayload {
  ownerId: string;
  tripId: string;
  rev: number;
  updatedBy: string | null;
  deleted: boolean;
}

export interface MembersChangedPayload {
  ownerId: string;
  tripId: string;
  userId: string;
  change: 'joined' | 'left';
}

type Status = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR';

export interface RealtimeChannelLike {
  on(type: 'broadcast', filter: { event: string }, callback: (message: { payload?: unknown }) => void): RealtimeChannelLike;
  on(type: 'presence', filter: { event: 'sync' }, callback: () => void): RealtimeChannelLike;
  subscribe(callback: (status: Status, error?: Error) => void): RealtimeChannelLike;
  track(payload: Record<string, unknown>): Promise<unknown>;
  presenceState(): Record<string, readonly Record<string, unknown>[]>;
}

export interface RealtimeClientLike {
  channel(topic: string, options: { config: { private: boolean; presence: { key: string } } }): RealtimeChannelLike;
  removeChannel(channel: RealtimeChannelLike): Promise<unknown>;
}

/** SupabaseClient → 작은 인터페이스. 실시간을 쓸 수 없는 클라이언트면 null */
export function realtimeClientOf(client: SupabaseClient | Record<string, unknown> | null): RealtimeClientLike | null {
  const candidate = client as { channel?: unknown; removeChannel?: unknown } | null;
  if (!candidate || typeof candidate.channel !== 'function' || typeof candidate.removeChannel !== 'function') return null;
  return candidate as unknown as RealtimeClientLike;
}

export interface TripRealtimeDeps {
  client: RealtimeClientLike;
  me: string;
  /** trip_changed (잠깐 모아서 한 번) */
  onTripChanged: (localId: string, ref: TripRef, payload: TripChangedPayload) => void;
  onMembersChanged: (localId: string, ref: TripRef, payload: MembersChangedPayload) => void;
  /** 끊긴 동안 주기적으로·다시 연결된 직후 한 번: 그 여행을 받아요 */
  onPull: (localId: string, ref: TripRef) => void;
  onPresence: (localId: string, peers: PresencePeer[]) => void;
  onStatus: (localId: string, status: RealtimeStatus) => void;
  debounceMs?: number;
  /** 끊긴 동안 받기 간격 (기본 20초) */
  fallbackMs?: number;
  /** n번째 다시 연결까지 기다리는 시간 */
  retryDelayMs?: (attempt: number) => number;
}

interface Entry {
  localId: string;
  ref: TripRef;
  channel: RealtimeChannelLike | null;
  status: RealtimeStatus;
  /** 한 번이라도 연결됐는지 (다시 연결됐을 때만 한 번 받아요) */
  wasLive: boolean;
  attempts: number;
  field: string | null;
  debounce: ReturnType<typeof setTimeout> | null;
  pending: TripChangedPayload | null;
  fallback: ReturnType<typeof setInterval> | null;
  retry: ReturnType<typeof setTimeout> | null;
  /** 채널을 만들 때마다 올라가요 (닫은 채널의 늦은 콜백을 무시해요) */
  generation: number;
}

const DEFAULT_RETRY = (attempt: number) => Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt - 1));

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null;
}

export function parseTripChanged(payload: unknown): TripChangedPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const ownerId = asString(p.owner_id);
  const tripId = asString(p.trip_id);
  if (!ownerId || !tripId || typeof p.rev !== 'number') return null;
  return { ownerId: ownerId.toLowerCase(), tripId, rev: p.rev, updatedBy: asString(p.updated_by), deleted: p.deleted === true };
}

export function parseMembersChanged(payload: unknown): MembersChangedPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const ownerId = asString(p.owner_id);
  const tripId = asString(p.trip_id);
  const userId = asString(p.user_id);
  if (!ownerId || !tripId || !userId || (p.change !== 'joined' && p.change !== 'left')) return null;
  return { ownerId: ownerId.toLowerCase(), tripId, userId: userId.toLowerCase(), change: p.change };
}

/** presenceState() → 나를 뺀 멤버별 마지막 표시. key와 user_id가 다르면 버려요(남을 흉내 낸 값). */
export function peersFromPresence(state: Record<string, readonly Record<string, unknown>[]>, me: string): PresencePeer[] {
  const out: PresencePeer[] = [];
  for (const [key, metas] of Object.entries(state)) {
    const userId = key.toLowerCase();
    if (userId === me.toLowerCase()) continue;
    let best: PresencePeer | null = null;
    for (const meta of metas ?? []) {
      if (asString(meta.user_id)?.toLowerCase() !== userId) continue;
      const at = asString(meta.at) ?? '';
      if (best && best.at > at) continue;
      best = { userId, field: cleanField(meta.field), at };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

export class TripRealtime {
  private entries = new Map<string, Entry>();
  private closed = false;

  constructor(private deps: TripRealtimeDeps) {}

  /** 열려 있는 여행 id */
  openIds(): string[] {
    return [...this.entries.keys()];
  }

  statusOf(localId: string): RealtimeStatus {
    return this.entries.get(localId)?.status ?? 'off';
  }

  /** 같이 쓰는 여행 채널을 열어요 (이미 열려 있으면 그대로) */
  open(localId: string, ref: TripRef): void {
    if (this.closed) return;
    const existing = this.entries.get(localId);
    if (existing && existing.ref.ownerId === ref.ownerId && existing.ref.id === ref.id) return;
    if (existing) this.close(localId);
    const entry: Entry = {
      localId,
      ref: { ownerId: ref.ownerId.toLowerCase(), id: ref.id },
      channel: null,
      status: 'connecting',
      wasLive: false,
      attempts: 0,
      field: null,
      debounce: null,
      pending: null,
      fallback: null,
      retry: null,
      generation: 0,
    };
    this.entries.set(localId, entry);
    this.connect(entry);
  }

  close(localId: string): void {
    const entry = this.entries.get(localId);
    if (!entry) return;
    this.entries.delete(localId);
    this.clearTimers(entry);
    entry.generation += 1;
    if (entry.channel) void this.deps.client.removeChannel(entry.channel).catch(() => undefined);
    entry.channel = null;
    this.deps.onPresence(localId, []);
    this.deps.onStatus(localId, 'off');
  }

  /** 모두 닫아요 (로그아웃·동기화 끔) */
  closeAll(): void {
    for (const id of [...this.entries.keys()]) this.close(id);
    this.closed = true;
  }

  /** 내가 편집 중인 칸 (null이면 보기만) */
  setField(localId: string, field: string | null): void {
    const entry = this.entries.get(localId);
    if (!entry) return;
    const clean = field === null ? null : cleanField(field);
    if (entry.field === clean) return;
    entry.field = clean;
    if (entry.status === 'live') this.track(entry);
  }

  private track(entry: Entry): void {
    entry.channel?.track({ user_id: this.deps.me, field: entry.field, at: getNow().toISOString() }).catch(() => undefined);
  }

  private setStatus(entry: Entry, status: RealtimeStatus): void {
    if (entry.status === status) return;
    entry.status = status;
    this.deps.onStatus(entry.localId, status);
  }

  private clearTimers(entry: Entry): void {
    if (entry.debounce) clearTimeout(entry.debounce);
    if (entry.fallback) clearInterval(entry.fallback);
    if (entry.retry) clearTimeout(entry.retry);
    entry.debounce = null;
    entry.fallback = null;
    entry.retry = null;
    entry.pending = null;
  }

  private connect(entry: Entry): void {
    entry.generation += 1;
    const generation = entry.generation;
    const alive = () => !this.closed && this.entries.get(entry.localId) === entry && entry.generation === generation;
    const me = this.deps.me;
    this.deps.onStatus(entry.localId, entry.status);
    const channel = this.deps.client.channel(tripTopic(entry.ref.ownerId, entry.ref.id), { config: { private: true, presence: { key: me } } });
    entry.channel = channel;
    channel
      .on('broadcast', { event: 'trip_changed' }, (message) => {
        if (!alive()) return;
        const payload = parseTripChanged(message.payload);
        if (!payload || payload.ownerId !== entry.ref.ownerId || payload.tripId !== entry.ref.id) return;
        this.queueChange(entry, payload);
      })
      .on('broadcast', { event: 'members_changed' }, (message) => {
        if (!alive()) return;
        const payload = parseMembersChanged(message.payload);
        if (!payload || payload.ownerId !== entry.ref.ownerId || payload.tripId !== entry.ref.id) return;
        this.deps.onMembersChanged(entry.localId, entry.ref, payload);
      })
      .on('presence', { event: 'sync' }, () => {
        if (!alive()) return;
        this.deps.onPresence(entry.localId, peersFromPresence(channel.presenceState(), me));
      })
      .subscribe((status) => {
        if (!alive()) return;
        if (status === 'SUBSCRIBED') {
          const reconnected = entry.wasLive || entry.attempts > 0;
          entry.wasLive = true;
          entry.attempts = 0;
          if (entry.fallback) clearInterval(entry.fallback);
          if (entry.retry) clearTimeout(entry.retry);
          entry.fallback = null;
          entry.retry = null;
          this.setStatus(entry, 'live');
          this.track(entry);
          // 끊긴 사이에 놓친 신호가 있을 수 있어요 → 한 번 받아요
          if (reconnected) this.deps.onPull(entry.localId, entry.ref);
          return;
        }
        this.disconnected(entry);
      });
  }

  /** 끊겼어요: 20초마다 받기를 켜고, 잠시 뒤 채널을 새로 열어요 */
  private disconnected(entry: Entry): void {
    this.setStatus(entry, 'offline');
    this.deps.onPresence(entry.localId, []);
    if (!entry.fallback) {
      entry.fallback = setInterval(() => this.deps.onPull(entry.localId, entry.ref), this.deps.fallbackMs ?? 20_000);
    }
    if (entry.retry) return;
    entry.attempts += 1;
    const delay = (this.deps.retryDelayMs ?? DEFAULT_RETRY)(entry.attempts);
    const old = entry.channel;
    entry.retry = setTimeout(() => {
      entry.retry = null;
      if (this.closed || this.entries.get(entry.localId) !== entry) return;
      if (old) void this.deps.client.removeChannel(old).catch(() => undefined);
      this.connect(entry);
    }, delay);
  }

  private queueChange(entry: Entry, payload: TripChangedPayload): void {
    entry.pending = payload;
    if (entry.debounce) clearTimeout(entry.debounce);
    entry.debounce = setTimeout(() => {
      entry.debounce = null;
      const latest = entry.pending;
      entry.pending = null;
      if (latest && this.entries.get(entry.localId) === entry) this.deps.onTripChanged(entry.localId, entry.ref, latest);
    }, this.deps.debounceMs ?? 600);
  }
}
