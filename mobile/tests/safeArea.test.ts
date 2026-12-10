import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_BOTTOM_GAP_SCRIPT } from '../src/safeArea.ts';

test('웹 문서 루트의 --safe-bottom을 0으로 덮어쓰는 코드예요', () => {
  assert.equal(
    NO_BOTTOM_GAP_SCRIPT,
    "(function(){try{document.documentElement.style.setProperty('--safe-bottom','0px');}catch(e){}})();true;",
  );
  assert.equal(NO_BOTTOM_GAP_SCRIPT.endsWith('true;'), true);
});
