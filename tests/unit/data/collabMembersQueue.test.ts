/**
 * 같이 편집 — 멤버 목록 대기열 (collab.ts refreshMembersQueued).
 *  - 목록 화면에 참여한 여행이 많아도 list_trip_members를 동시에 2개까지만 불러요.
 *  - 기다리는 여행을 다시 넣어도 한 번만 불러요. 모두 끝나면 모든 여행의 목록이 채워져요.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { MEMBERS_FETCH_LIMIT, refreshMembersQueued, startCollab } from '@/data/supabase/collab';
import { getCollab, resetCollab, setCollabAccess } from '@/data/supabase/collabState';
import { CloudSync, storeLocalTrips, storeSyncMeta } from '@/data/supabase/sync';
import { makeTrip } from '../helpers/factories';

const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'cccccccc-0000-4000-8000-000000000003';
const TRIPS = ['t1', 't2', 't3', 't4', 't5'];

/** list_trip_members를 손으로 풀어 주는 가짜 클라이언트 (동시에 열린 요청 수를 세요) */
function slowClient() {
  const pending: Array<{ tripId: string; release: () => void }> = [];
  const calls: string[] = [];
  let open = 0;
  let maxOpen = 0;
  const builder: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'neq', 'maybeSingle']) builder[op] = () => builder;
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
  return {
    pending,
    calls,
    maxOpen: () => maxOpen,
    from: () => builder,
    rpc: (fn: string, args: Record<string, unknown>) => {
      if (fn !== 'list_trip_members') return Promise.resolve({ data: null, error: null });
      const tripId = String(args.p_trip_id);
      calls.push(tripId);
      open += 1;
      maxOpen = Math.max(maxOpen, open);
      return new Promise((resolve) => {
        pending.push({
          tripId,
          release: () => {
            open -= 1;
            resolve({ data: [{ user_id: OWNER, display_name: '하나', role: 'owner', is_me: false }], error: null });
          },
        });
      });
    },
  };
}

let stopCollab: () => void = () => undefined;
afterEach(() => {
  stopCollab();
  resetCollab(null);
});

describe('collab — 멤버 목록 대기열', () => {
  it(`참여한 여행 5개를 한꺼번에 넣어도 동시에 ${MEMBERS_FETCH_LIMIT}개까지만 부르고, 모두 받아요`, async () => {
    expect(MEMBERS_FETCH_LIMIT).toBe(2);
    const store = new AppStore(new MemoryRepository());
    await store.init();
    for (const id of TRIPS) store.putTrip(makeTrip({ id, name: `여행 ${id}` }));
    await store.flush();
    const sync = new CloudSync({ local: storeLocalTrips(store), remote: { list: async () => [], push: async () => ({ ok: true, rev: 1 }) }, meta: storeSyncMeta(store), userId: ME, now: () => new Date('2026-11-30T00:00:00.000Z') });
    const client = slowClient();
    resetCollab(ME);
    setCollabAccess(Object.fromEntries(TRIPS.map((id) => [id, { ownerId: OWNER, role: 'editor' as const }])));
    stopCollab = startCollab({ store, sync, client, userId: ME });

    const done = TRIPS.map((id) => refreshMembersQueued(id));
    // 기다리는 여행을 다시 넣어도 하나로 묶여요
    const again = refreshMembersQueued('t5');
    await vi.waitFor(() => expect(client.pending).toHaveLength(MEMBERS_FETCH_LIMIT));

    // 하나씩 풀면서 열린 요청이 한도를 넘지 않는지 봐요
    while (client.pending.length > 0) {
      expect(client.pending.length).toBeLessThanOrEqual(MEMBERS_FETCH_LIMIT);
      client.pending.shift()?.release();
      await vi.waitFor(() => expect(client.pending.length > 0 || client.calls.length === TRIPS.length).toBe(true));
      await Promise.resolve();
    }
    await Promise.all([...done, again]);

    expect(client.maxOpen()).toBe(MEMBERS_FETCH_LIMIT);
    expect([...client.calls].sort()).toEqual(TRIPS);
    for (const id of TRIPS) expect(getCollab().members[id]).toMatchObject({ status: 'ready', list: [{ nickname: '하나', role: 'owner' }] });
  });
});
