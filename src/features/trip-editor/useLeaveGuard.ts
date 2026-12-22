import { useCallback, useEffect, useRef, useState } from 'react';
import { plainHistoryState, whenNoBackGuard } from '@/ui/backClose';

/** 대화상자를 연 까닭: 휴대폰·브라우저 뒤로가기(history) 또는 화면 위 ‹ 버튼(button) */
export type LeaveAsk = 'history' | 'button' | null;

/**
 * 새 여행을 쓰는 동안 뒤로가기 막기(플래그 editor.leaveGuard, 폰).
 *
 * 쓰던 내용이 있으면 지금 주소와 똑같은 기록 한 칸(가드)을 하나 더 쌓아 둬요.
 * - 첫 번째 뒤로가기: 가드 칸만 빠지고 화면은 그대로 → "저장하지 않고 나갈까요?" 창을 열어요.
 * - 두 번째 뒤로가기(창이 열린 채로): 원래대로 이전 화면으로 나가요.
 * - "계속 쓰기"는 가드를 다시 쌓고, "나가기"는 한 칸 더 뒤로 가요.
 * 쓰던 내용을 모두 지우면 가드를 조용히 거둬서 뒤로가기 한 번에 나가요.
 * 기록 칸의 state는 라우터 것을 그대로 복사해서, 라우터는 같은 화면으로 봐요.
 */
export function useLeaveGuard(active: boolean) {
  const pushedRef = useRef(false);
  const ignoreRef = useRef(false);
  const [ask, setAsk] = useState<LeaveAsk>(null);

  const push = useCallback(() => {
    if (pushedRef.current) return;
    window.history.pushState(plainHistoryState(), '', window.location.href);
    pushedRef.current = true;
  }, []);

  // 창이 열려 있는 동안에는 창의 뒤로가기 처리(ui/backClose)가 기록 칸을 써요 → 창이 닫힌 뒤에 쌓거나 거둬요
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
    let live = true;
    whenNoBackGuard(() => {
      if (!live) return;
      if (activeRef.current) push();
      // 쓰던 내용이 없어졌으면 가드를 거둬요(다음 뒤로가기가 바로 나가게). 이때 생기는 popstate는 무시해요
      else if (pushedRef.current) {
        pushedRef.current = false;
        ignoreRef.current = true;
        window.history.back();
      }
    });
    return () => {
      live = false;
    };
  }, [active, push]);

  useEffect(() => {
    const onPop = () => {
      if (ignoreRef.current) {
        ignoreRef.current = false;
        return;
      }
      if (!pushedRef.current) return;
      // 가드 칸이 빠졌어요: 아직 같은 화면이에요. 한 번 더 뒤로 가면 원래대로 나가요
      pushedRef.current = false;
      setAsk('history');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /** "계속 쓰기": 창을 닫고 가드를 다시 쌓아요 */
  const stay = useCallback(() => {
    setAsk(null);
    if (active) push();
  }, [active, push]);

  /** 화면 위 ‹ 버튼: 쓰던 내용이 있으면 같은 창을 열어요. 열었으면 true */
  const askFromButton = useCallback((): boolean => {
    if (!active) return false;
    setAsk('button');
    return true;
  }, [active]);

  /** 저장·취소로 떠날 때: 가드 칸이 지금 칸이면 그 칸을 다음 화면으로 바꿔 써야(replace) 뒤로가기가 두 번 걸리지 않아요 */
  const takeGuard = useCallback((): boolean => {
    const pushed = pushedRef.current;
    pushedRef.current = false;
    return pushed;
  }, []);

  return { ask, setAsk, stay, askFromButton, takeGuard };
}
