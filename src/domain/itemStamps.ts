/**
 * 항목 고침 표시 (같이 편집, 순수 함수).
 * 저장 직전에 이전 여행과 비교해 바뀐 항목에 "누가·언제"를 붙여요.
 * - 경비·준비물: 내용이 바뀌었는데 updatedAt이 그대로(또는 없음)면 지금 시각으로 올려요 → 항목 단위 병합에서 나중 것이 이겨요.
 *   (준비물 화면은 항목 시각을 따로 적지 않아요)
 * - 모든 항목(장소·일정·방문·메모·경비·준비물): 로그인했으면 updatedBy를 내 id로 적어요(멤버에게 "누가 고쳤는지"를 닉네임으로 보여 줄 때 써요).
 * 새 여행(이전 모습 없음)과 바뀌지 않은 항목은 그대로 둬요. 항목을 더하거나 빼지 않아요.
 */
import { stableStringify } from './merge';
import { laterThan } from './tombstones';
import type { Trip } from './types';

type ListKey = 'places' | 'schedule' | 'visits' | 'notes' | 'expenses' | 'packing';
const LISTS: readonly ListKey[] = ['places', 'schedule', 'visits', 'notes', 'expenses', 'packing'];
/** 내용이 바뀌면 updatedAt도 올려 주는 목록 */
const BUMP_TIME: ReadonlySet<ListKey> = new Set(['expenses', 'packing']);

type Item = { updatedAt?: string; updatedBy?: string } & Record<string, unknown>;

function keyOf(kind: ListKey, item: Item): string | undefined {
  const value = item[kind === 'notes' ? 'date' : 'id'];
  return typeof value === 'string' ? value : undefined;
}

/** updatedAt·updatedBy를 뺀 내용 */
function contentOf(item: Item): string {
  const { updatedAt: _a, updatedBy: _b, ...rest } = item;
  void [_a, _b];
  return stableStringify(rest);
}

export function stampItemEdits(before: Trip | undefined, after: Trip, nowIso: string, actor: string | null): Trip {
  if (!before) return after;
  let out: Trip | null = null;
  for (const kind of LISTS) {
    const list = after[kind] as unknown;
    if (!Array.isArray(list)) continue;
    const previous = new Map<string, Item>();
    for (const item of (before[kind] ?? []) as Item[]) {
      const key = keyOf(kind, item);
      if (key !== undefined) previous.set(key, item);
    }
    let changed = false;
    const next = (list as unknown[]).map((raw) => {
      if (!raw || typeof raw !== 'object') return raw;
      const item = raw as Item;
      const key = keyOf(kind, item);
      const old = key === undefined ? undefined : previous.get(key);
      if (old === item) return item; // 같은 객체면 고치지 않았어요 (화면은 안 바뀐 항목을 그대로 넘겨요)
      if (old && contentOf(old) === contentOf(item)) return item;
      const bump = BUMP_TIME.has(kind) && (item.updatedAt === undefined || (old !== undefined && item.updatedAt === old.updatedAt));
      const by = actor && item.updatedBy !== actor;
      if (!bump && !by) return item;
      changed = true;
      return { ...item, ...(bump ? { updatedAt: old?.updatedAt ? laterThan(old.updatedAt, nowIso) : nowIso } : {}), ...(by ? { updatedBy: actor } : {}) };
    });
    if (changed) out = { ...(out ?? after), [kind]: next } as Trip;
  }
  return out ?? after;
}
