/**
 * 화면 아래 안전 영역을 웹에 넘겨요. 순수 함수라 tests/safeArea.test.ts로 확인해요.
 * 앱은 WebView를 화면 맨 아래(안드로이드 내비게이션 바·iOS 홈 표시줄 뒤)까지 늘리고, 웹이 그 높이만큼 하단 메뉴 안쪽을 띄워요.
 * 웹은 env(safe-area-inset-bottom)과 이 값 중 큰 쪽을 써요(src/ui/global.css --safe-bottom). 소유자 피드백 2026-12-10.
 */

/** 넘길 값: 0~200 사이 정수 px. 이상한 값은 0이에요. */
export function safeBottomPx(bottom: number): number {
  if (!Number.isFinite(bottom) || bottom <= 0) return 0;
  return Math.min(200, Math.round(bottom));
}

/** injectJavaScript로 보낼 코드: 문서 루트에 --app-safe-bottom을 적어요. */
export function safeBottomScript(bottom: number): string {
  const px = safeBottomPx(bottom);
  return `(function(){try{document.documentElement.style.setProperty('--app-safe-bottom','${px}px');}catch(e){}})();true;`;
}
