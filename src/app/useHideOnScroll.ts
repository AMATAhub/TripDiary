import { useEffect, useState } from 'react';

/** 이만큼(px) 이어서 움직여야 방향이 바뀐 걸로 봐요 (손가락 떨림·관성 끝에 깜빡이지 않게) */
const TURN_PX = 12;
/** 맨 위 근처에서는 늘 보여요 */
const TOP_PX = 56;

/**
 * 폰 하단 메뉴: 아래로 읽어 내려가면(위로 스와이프) 숨기고, 조금이라도 위로 올리면 다시 보여요.
 * 맨 위 근처와 iOS 끝 튕김(바운스) 구간에서는 숨기지 않아요. 주소(화면)가 바뀌면 다시 보여요.
 */
export function useHideOnScroll(resetKey: string): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setHidden(false);
    let last = window.scrollY;
    // 한 방향으로 이어서 움직인 거리 (방향이 바뀌면 0부터 다시)
    let run = 0;
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      // iOS 바운스: 맨 위보다 위, 맨 아래보다 아래로 튕기는 값은 버려요
      const y = Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));
      const delta = y - last;
      last = y;
      if (y <= TOP_PX) {
        run = 0;
        setHidden(false);
        return;
      }
      if (delta === 0) return;
      run = Math.sign(delta) === Math.sign(run) ? run + delta : delta;
      if (run > TURN_PX) setHidden(true);
      else if (run < -TURN_PX) setHidden(false);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [resetKey]);

  return hidden;
}
