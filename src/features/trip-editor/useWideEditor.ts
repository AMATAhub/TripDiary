import { useSyncExternalStore } from 'react';

/** 새 여행을 두 칸(입력 | 미리보기·만들기)으로 펼치는 너비 */
const WIDE = '(min-width: 1024px)';

const media = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null);

function subscribe(onChange: () => void): () => void {
  const list = media();
  list?.addEventListener('change', onChange);
  // 일부 웹뷰·창 크기 흉내에서는 change가 오지 않아요: 창 크기 바뀜도 함께 봐요(값이 같으면 다시 그리지 않아요)
  window.addEventListener('resize', onChange);
  return () => {
    list?.removeEventListener('change', onChange);
    window.removeEventListener('resize', onChange);
  };
}

/** 지금 넓은 화면(1024px 이상)인지. 창 크기를 바꾸면 따라 바뀌어요. */
export function useWideEditor(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
