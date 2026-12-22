import { useEffect, useLayoutEffect, useRef } from 'react';
import { newId } from '@/domain/types';

/**
 * 창이 열려 있을 때 뒤로가기(브라우저·밀어서 뒤로·안드로이드 뒤로 버튼)는 화면을 나가지 않고 맨 위 창만 닫아요.
 *
 * 창이 하나라도 열리면 지금 주소와 똑같은 기록 한 칸(가드)을 쌓아요. 창이 여러 개여도 가드는 하나예요.
 * - 뒤로가기: 가드만 빠져요. 맨 위 창의 onBack을 부르고, 창이 남아 있으면(쓰던 내용 확인 등) 가드를 다시 쌓아요.
 * - 버튼으로 닫기: 남은 가드를 조용히 거둬요. 그래서 다음 뒤로가기는 원래대로 이전 화면으로 가요.
 * - 창 안의 링크로 다른 화면에 갔으면: 나중에 뒤로 와서 가드를 만나면 한 칸 더 가요(같은 화면이 두 번 나오지 않게).
 * 확인창이 뜬 뒤 화면을 한 번도 누르지 않고 또 뒤로 가면, 크롬은 새로 쌓은 가드를 건너뛰고 이전 화면으로 나가요(뒤로가기 가두기를 막는 브라우저 규칙).
 * 가드를 오가는 popstate는 라우터에 넘기지 않아요(주소가 같아서 라우터가 할 일이 없어요).
 */
const BASE = 'tripiBackBase';
const GUARD = 'tripiBackGuard';

interface Layer {
  onBack: () => void;
}

const layers: Layer[] = [];
/** 지금 쌓아 둔 가드의 이름과, 그때의 라우터 기록 번호 */
let armed: { id: string; idx: unknown } | null = null;
/** 우리가 부른 history.back()을 기다리는 중 */
let removing = false;
let queued = false;
let restoration: ScrollRestoration = 'auto';
/** 가드가 replace로 다른 화면이 된 칸: 그 아래 칸은 이미 바뀐 옛 화면이라 건너뛰어요 */
const covered = new Set<string>();
/** 창이 열린 동안 가드 칸의 주소가 바뀌었으면(replace) 그 주소: 뒤로 와도 화면과 주소가 같게 바닥 칸에 옮겨 적어요 */
let swapped: { id: string; state: unknown; href: string } | null = null;
let idle: (() => void)[] = [];

type Entry = Record<string, unknown> | null;
const entry = (): Entry => window.history.state as Entry;
const mark = (state: Entry, key: string): string | null => (typeof state?.[key] === 'string' ? (state[key] as string) : null);

/** 표시를 뺀 기록 칸의 state (가드·바닥 표시가 다른 칸으로 번지지 않게) */
export function plainHistoryState(): unknown {
  const state = entry();
  if (!state || typeof state !== 'object') return state;
  const rest = { ...state };
  delete rest[BASE];
  delete rest[GUARD];
  return rest;
}

/** 같은 화면 갱신에서 열리고 닫힌 창을 모아 한 번에, 그래도 다음 입력보다는 먼저 맞춰요 */
function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(sync);
}

/** 가드 칸이 replace로 바뀌었는지 (새 화면을 쌓은 push는 라우터 번호가 늘어요) */
function noticeReplace() {
  const state = entry();
  if (!armed || removing || state?.idx !== armed.idx || mark(state, GUARD) || mark(state, BASE)) return;
  swapped = { id: armed.id, state, href: window.location.href };
}

function sync() {
  queued = false;
  if (removing) return;
  const state = entry();
  const onGuard = armed !== null && mark(state, GUARD) === armed.id;
  // 창이 열린 채, 또는 닫으면서 주소를 바꿔 쓴(replace) 경우. 새 화면으로 간(push) 경우는 번호가 늘어요
  if (armed && !onGuard && state?.idx === armed.idx && mark(state, BASE) !== armed.id) covered.add(armed.id);

  if (layers.length > 0) {
    if (onGuard) return;
    const id = newId('bk');
    const plain = plainHistoryState() as Entry;
    restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    window.history.replaceState({ ...plain, [BASE]: id }, '');
    window.history.pushState({ ...plain, [GUARD]: id }, '');
    armed = { id, idx: plain?.idx };
    return;
  }
  if (onGuard) {
    removing = true;
    window.history.back();
    return;
  }
  armed = null;
  flushIdle();
}

function flushIdle() {
  const run = idle;
  idle = [];
  for (const task of run) task();
}

/** 가드 아래 칸으로 돌아왔어요 */
function disarm() {
  armed = null;
  window.history.scrollRestoration = restoration;
}

function onPop(event: PopStateEvent) {
  const state = event.state as Entry;
  if (removing) {
    removing = false;
    if (armed && mark(state, GUARD) === armed.id) {
      // 거두는 사이에 새 화면이 쌓였어요 → 그 화면으로 되돌아가요
      armed = null;
      event.stopImmediatePropagation();
      window.history.forward();
      schedule();
      return;
    }
    disarm();
    event.stopImmediatePropagation();
    schedule();
    return;
  }
  if (armed && layers.length > 0) {
    if (mark(state, BASE) === armed.id) {
      event.stopImmediatePropagation();
      if (swapped?.id === armed.id) window.history.replaceState(swapped.state, '', swapped.href);
      disarm();
      layers.at(-1)?.onBack();
      schedule();
      return;
    }
    armed = null; // 여러 칸을 한 번에 건너뛰었어요: 라우터가 화면을 바꿔요
  }
  if (mark(state, GUARD)) {
    event.stopImmediatePropagation();
    window.history.back();
    return;
  }
  const base = mark(state, BASE);
  if (base && covered.has(base)) window.history.back();
}

if (typeof window !== 'undefined') {
  // 라우터보다 먼저 받아야 해요
  window.addEventListener('popstate', onPop, true);
  // 창이 열린 채 새로고침한 가드 칸은 보통 화면으로 쓰고, 그 아래 똑같은 칸은 건너뛰어요
  const left = mark(entry(), GUARD);
  if (left) {
    covered.add(left);
    window.history.replaceState(plainHistoryState(), '');
  }
}

/** open인 동안 뒤로가기를 onBack으로 받아요 (공용 Dialog는 이미 써요. 직접 만든 전체 화면 창에서만 불러요) */
export function useBackClose(open: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
    if (open) noticeReplace();
  });
  // 창이 보이는 순간부터 받도록 화면이 그려지기 전에 걸어요
  useLayoutEffect(() => {
    if (!open) return;
    const layer: Layer = { onBack: () => latest.current() };
    layers.push(layer);
    schedule();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      schedule();
    };
  }, [open]);
}

/** 열린 창과 가드가 모두 정리된 뒤에 실행해요 (다른 뒤로가기 처리와 기록 칸이 섞이지 않게) */
export function whenNoBackGuard(task: () => void) {
  if (layers.length === 0 && !armed && !removing) task();
  else idle.push(task);
}

/** 창 안에서 이전 화면으로 직접 돌아갈 때 갈 칸 수 (가드가 있으면 가드까지 두 칸) */
export function stepsBack(): number {
  return armed && mark(entry(), GUARD) === armed.id ? -2 : -1;
}
