import { useEffect, useRef } from 'react';

/**
 * 잠깐 뒤 저장하는(디바운스) 입력이 쓰는 도우미: 탭을 숨기거나(visibilitychange → hidden) 닫거나 새로고침할 때(pagehide),
 * 그리고 화면에서 사라질 때(언마운트) 남은 입력을 바로 저장해요.
 * flush는 store 메서드(updateTrip·updatePhoto·updatePreferences)를 부르면 되고, store가 그 순간 동기로
 * "아직 저장 안 된 변경" 기록을 남겨서 IndexedDB 쓰기가 끝나기 전에 탭이 닫혀도 다음 실행 때 들어가요.
 * 언제나 마지막으로 넘긴 flush를 불러요. 저장할 것이 없으면 flush가 아무것도 하지 않아야 해요(여러 번 불려요).
 */
export function useSaveOnLeave(flush: () => void): void {
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  }, [flush]);

  useEffect(() => {
    const onPageHide = () => latest.current();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') latest.current();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      latest.current();
    };
  }, []);
}
