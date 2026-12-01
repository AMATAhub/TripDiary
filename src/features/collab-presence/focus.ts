/**
 * 같이 편집 — 내가 편집 중인 칸(경로)을 여행마다 하나로 모아 보내요 (docs/design/collab.md 7-2).
 * React 없이 상태만 둬요. 보내는 함수(sender)는 PresenceScope가 useTripPresence의 setEditingField를 붙여요.
 *
 * - 칸에 들어가면 바로 보내요. 칸에서 나가면 BLUR_DELAY 뒤에 보내서, Tab으로 옆 칸에 옮길 때 null이 끼지 않아요.
 * - 대화상자가 열린 동안(경비 한 건 등)은 기본 경로(base)를 두고, 칸에서 나가면 그 경로로 돌아가요.
 * - 같은 여행의 PresenceScope가 여럿일 때 하나가 닫히면 useTripPresence가 표시를 지워요. 남은 scope가 있으면 다시 보내요.
 */

export type PresenceSender = (field: string | null) => void;

export const BLUR_DELAY = 150;

interface TripFocus {
  senders: Set<PresenceSender>;
  focused: string | null;
  base: string | null;
  sent: string | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const trips = new Map<string, TripFocus>();

function entry(tripId: string): TripFocus {
  let found = trips.get(tripId);
  if (!found) {
    found = { senders: new Set(), focused: null, base: null, sent: null, timer: undefined };
    trips.set(tripId, found);
  }
  return found;
}

/** 보내는 곳도 들어가 있는 칸도 없는 여행은 지워요 (같이 쓰지 않는 여행에 항목이 남지 않게) */
function prune(tripId: string, state: TripFocus): void {
  if (state.senders.size === 0 && state.focused === null && state.base === null && trips.get(tripId) === state) {
    clearTimeout(state.timer);
    trips.delete(tripId);
  }
}

function flush(state: TripFocus, force = false): void {
  const wanted = state.focused ?? state.base;
  const sender = state.senders.values().next().value;
  if (!sender) return;
  if (!force && wanted === state.sent) return;
  state.sent = wanted;
  sender(wanted);
}

/** 보내는 함수를 붙여요. 돌려주는 함수로 떼요. */
export function attachSender(tripId: string, sender: PresenceSender): () => void {
  const state = entry(tripId);
  state.senders.add(sender);
  flush(state); // 붙기 전에 들어간 칸(autoFocus)도 보내요
  return () => {
    state.senders.delete(sender);
    if (state.senders.size === 0) {
      clearTimeout(state.timer);
      if (trips.get(tripId) === state) trips.delete(tripId);
      return;
    }
    // 떨어진 scope의 useTripPresence가 표시를 지웠을 수 있어요 → 정리가 끝난 뒤 남은 scope로 다시 보내요
    setTimeout(() => {
      if (trips.get(tripId) === state && state.sent !== null) flush(state, true);
    }, 0);
  };
}

/** 칸에 들어갔어요 */
export function focusField(tripId: string, path: string): void {
  const state = entry(tripId);
  clearTimeout(state.timer);
  state.timer = undefined;
  state.focused = path;
  flush(state);
}

/** 칸에서 나갔어요 (잠깐 뒤 보내요) */
export function blurField(tripId: string, path: string): void {
  const state = trips.get(tripId);
  if (!state || state.focused !== path) return;
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = undefined;
    if (state.focused !== path) return;
    state.focused = null;
    flush(state);
    prune(tripId, state);
  }, BLUR_DELAY);
}

/** 칸이 화면에서 사라졌어요 (들어가 있던 칸이면 바로 보내요) */
export function releaseField(tripId: string, path: string): void {
  const state = trips.get(tripId);
  if (!state || state.focused !== path) return;
  clearTimeout(state.timer);
  state.timer = undefined;
  state.focused = null;
  flush(state);
  prune(tripId, state);
}

/** 대화상자처럼 열린 동안 편집 중으로 둘 경로. 돌려주는 함수로 풀어요. */
export function holdBase(tripId: string, path: string): () => void {
  const state = entry(tripId);
  state.base = path;
  flush(state);
  return () => {
    const current = trips.get(tripId);
    if (!current || current.base !== path) return;
    current.base = null;
    flush(current);
    prune(tripId, current);
  };
}

/** 테스트용: 모든 여행의 상태를 지워요 */
export function resetPresenceFocus(): void {
  for (const state of trips.values()) clearTimeout(state.timer);
  trips.clear();
}
