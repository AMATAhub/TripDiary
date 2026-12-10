/**
 * 앱에서는 웹 하단 메뉴 아래 여백을 두지 않아요(소유자 피드백 2026-12-10: "하단바 여백을 지워 버려").
 * 앱은 WebView를 화면 맨 아래까지 늘리고, 웹의 --safe-bottom(src/ui/global.css)을 0으로 덮어써서
 * 웹이 env(safe-area-inset-bottom)을 줘도 하단 메뉴 버튼이 화면 아래 끝에 붙어요. 순수 문자열이라 tests/safeArea.test.ts로 확인해요.
 */
export const NO_BOTTOM_GAP_SCRIPT =
  "(function(){try{document.documentElement.style.setProperty('--safe-bottom','0px');}catch(e){}})();true;";
