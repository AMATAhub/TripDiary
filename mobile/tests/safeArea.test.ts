import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeBottomPx, safeBottomScript } from '../src/safeArea.ts';

test('안전 영역 값은 0~200 정수 px로 넘겨요', () => {
  assert.equal(safeBottomPx(24.4), 24);
  assert.equal(safeBottomPx(0), 0);
  assert.equal(safeBottomPx(-3), 0);
  assert.equal(safeBottomPx(Number.NaN), 0);
  assert.equal(safeBottomPx(999), 200);
});

test('웹 문서 루트에 --app-safe-bottom을 적는 코드를 만들어요', () => {
  assert.equal(
    safeBottomScript(48),
    "(function(){try{document.documentElement.style.setProperty('--app-safe-bottom','48px');}catch(e){}})();true;",
  );
  assert.equal(safeBottomScript(Number.POSITIVE_INFINITY).includes("'0px'"), true);
});
