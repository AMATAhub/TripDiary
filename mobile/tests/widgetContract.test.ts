/**
 * 웹이 만드는 대표 위젯 시간표(fixtures/widget-snapshots.json, npm test는 mobile/에서 돌아요. 웹 tests/unit/platform/widgetContract.test.ts가 고정)를
 * 앱 확인 규칙이 모두 받는지. 웹·앱 한도가 어긋나면 위젯이 조용히 안 바뀌어서 여기서 막아요.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parseWidgetSnapshot } from '../src/widgetBridge.ts';

const fixtures = JSON.parse(readFileSync('tests/fixtures/widget-snapshots.json', 'utf8')) as Record<string, unknown>;

test('the app accepts every snapshot state the web builds', () => {
  const names = Object.keys(fixtures);
  assert.deepEqual(names.sort(), ['countdown', 'empty', 'memory', 'memory-hidden', 'memory-only', 'trip', 'trip-before-midnight']);
  for (const name of names) {
    const parsed = parseWidgetSnapshot(fixtures[name]);
    assert.ok(parsed, name);
    assert.equal(parsed.entries.length, (fixtures[name] as { entries: unknown[] }).entries.length, name);
  }
});
