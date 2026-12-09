import { useSyncExternalStore } from 'react';

/** 폰 너비(CSS의 max-width: 767px와 같은 기준) */
const PHONE = '(max-width: 767px)';

const media = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null);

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

/** 지금 폰 너비인지. 화면을 돌리거나 창 크기를 바꾸면 따라 바뀌어요. */
export function usePhoneWidth(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
