import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_ENTRIES,
  PHOTO_MAX_BYTES,
  WIDGET_PHOTO,
  WIDGET_SNAPSHOT,
  base64Bytes,
  isWidgetPath,
  missingPhotos,
  parseWidgetDeepLink,
  parseWidgetMessage,
  parseWidgetSnapshot,
  photosToRemove,
  placeholderWidgetProps,
  timelineFor,
  widgetCapabilitiesFor,
  widgetDeepLink,
  widgetFailReply,
  widgetOkReply,
  widgetSchemeFor,
  widgetPageUrl,
} from '../src/widgetBridge.ts';

const ID = 'ab'.repeat(16);
const AT = Date.parse('2026-11-20T00:00:00Z');

function entry(over: Record<string, unknown> = {}) {
  return { at: AT, kind: 'trip', path: '/plan?trip=tokyo&date=2026-11-20', badge: '1일 차', title: '도쿄 가을 여행', place: '도쿄, 일본', dateLabel: '11월 20일 (금)', now: { time: '9:00 – 11:00', name: '아사쿠사' }, ...over };
}

function snapshot(over: Record<string, unknown> = {}) {
  return { v: 1, generatedAt: AT, entries: [entry()], photoIds: [], ...over };
}

test('capabilities: iOS only', () => {
  assert.deepEqual(widgetCapabilitiesFor('ios'), [WIDGET_SNAPSHOT, WIDGET_PHOTO]);
  assert.deepEqual(widgetCapabilitiesFor('android'), []);
});

test('isWidgetPath allows only plan, diary and shared explore paths', () => {
  for (const ok of ['/plan?trip=tokyo', '/plan?trip=a%26b%3Dc&date=2026-11-20', '/diary?trip=kyoto&date=2026-10-01', '/explore?tab=shared']) {
    assert.equal(isWidgetPath(ok), true, ok);
  }
  for (const bad of ['/settings', '/plan', '/plan?trip=', '/plan?trip=a&x=1', '/plan?trip=a#x', 'https://evil.example/plan?trip=a', '//evil.example/plan?trip=a', '/plan?trip=a&date=tomorrow', '/explore?tab=shared&x=1', '/diary?trip=%E0%A4%A', `/plan?trip=${'a'.repeat(81)}`, '/plan?trip=a b', 1]) {
    assert.equal(isWidgetPath(bad), false, String(bad));
  }
});

test('parseWidgetSnapshot accepts a valid timeline', () => {
  const parsed = parseWidgetSnapshot(snapshot({ entries: [entry(), entry({ at: AT + 60_000, kind: 'memory', path: '/diary?trip=k', now: undefined, photoId: 'ph_1', caption: '노을' })], photoIds: ['ph_1'] }));
  assert.ok(parsed);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[1]?.photoId, 'ph_1');
});

test('parseWidgetSnapshot rejects bad shapes', () => {
  const bad: unknown[] = [
    null,
    snapshot({ v: 2 }),
    snapshot({ entries: [] }),
    snapshot({ entries: Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => entry({ at: AT + i })) }),
    snapshot({ entries: [entry(), entry()] }), // 같은 시각
    snapshot({ entries: [entry({ path: '/settings' })] }),
    snapshot({ entries: [entry({ kind: 'weird' })] }),
    snapshot({ entries: [entry({ title: '가'.repeat(61) })] }),
    snapshot({ entries: [entry({ photoId: 'ph_1' })] }), // photoIds에 없는 사진
    snapshot({ photoIds: ['../x'] }),
    snapshot({ entries: [entry({ now: { time: '9:00' } })] }),
    snapshot({ entries: [entry({ at: 1 })] }),
  ];
  for (const raw of bad) assert.equal(parseWidgetSnapshot(raw), null, JSON.stringify(raw)?.slice(0, 80));
});

test('parseWidgetSnapshot: 제어 문자는 공백으로, 보이지 않는 글자·방향 글자는 지우고 이모지 이음 글자는 둬요', () => {
  const parsed = parseWidgetSnapshot(snapshot({ entries: [entry({ title: 'a\u202eb\u0007c\u200b', place: '👩\u200d💻\u00ad' })] }));
  assert.equal(parsed?.entries[0]?.title, 'ab c');
  assert.equal(parsed?.entries[0]?.place, '👩\u200d💻');
  // 보이지 않는 글자뿐인 제목은 받지 않아요(웹은 이런 제목을 '여행'으로 바꿔 보내요)
  assert.equal(parseWidgetSnapshot(snapshot({ entries: [entry({ title: '\u200b\u2066' })] })), null);
});

test('parseWidgetMessage reads snapshot and photo messages on iOS only', () => {
  const snap = parseWidgetMessage(JSON.stringify({ type: WIDGET_SNAPSHOT, id: ID, snapshot: snapshot() }), 'ios');
  assert.equal(snap?.type, WIDGET_SNAPSHOT);
  assert.equal(parseWidgetMessage(JSON.stringify({ type: WIDGET_SNAPSHOT, id: ID, snapshot: snapshot() }), 'android'), null);
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_SNAPSHOT, id: ID, snapshot: { v: 9 } }, 'ios'), { type: 'invalid', id: ID });
  // 다른 연결의 메시지·id가 틀린 메시지는 무시
  assert.equal(parseWidgetMessage({ type: 'photos.pick_v1', id: ID }, 'ios'), null);
  assert.equal(parseWidgetMessage({ type: WIDGET_SNAPSHOT, id: 'x' }, 'ios'), null);
  assert.equal(parseWidgetMessage('not json', 'ios'), null);
});

test('parseWidgetMessage accepts only small JPEG photos', () => {
  const jpeg = '/9j/4AAQSkZJRgABAQ==';
  const ok = parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', mime: 'image/jpeg', data: jpeg }, 'ios');
  assert.deepEqual(ok, { type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', data: jpeg });
  const invalid = { type: 'invalid', id: ID };
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', mime: 'image/png', data: jpeg }, 'ios'), invalid);
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: '../x', mime: 'image/jpeg', data: jpeg }, 'ios'), invalid);
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', mime: 'image/jpeg', data: 'iVBORw0KGgo=' }, 'ios'), invalid);
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', mime: 'image/jpeg', data: '/9j/!!!!' }, 'ios'), invalid);
  const big = `/9j/${'A'.repeat(Math.ceil((PHOTO_MAX_BYTES + 10) / 3) * 4)}`.slice(0, Math.ceil((PHOTO_MAX_BYTES + 10) / 3) * 4);
  assert.ok(base64Bytes(big) > PHOTO_MAX_BYTES);
  assert.deepEqual(parseWidgetMessage({ type: WIDGET_PHOTO, id: ID, photoId: 'ph_1', mime: 'image/jpeg', data: big }, 'ios'), invalid);
});

test('photo files: remove the ones not in the timeline, report the missing ones', () => {
  assert.deepEqual(photosToRemove(['a.jpg', 'b.jpg', 'notes.txt', '.hidden.jpg'], ['a']), ['b.jpg']);
  assert.deepEqual(photosToRemove(['a.jpg'], []), ['a.jpg']);
  assert.deepEqual(missingPhotos({ photoIds: ['a', 'b'] }, ['a.jpg']), ['b']);
});

test('deep links round-trip for this app scheme only', () => {
  const link = widgetDeepLink('tripdiary', '/plan?trip=a%26b&date=2026-11-20');
  assert.equal(link, 'tripdiary://widget?path=%2Fplan%3Ftrip%3Da%2526b%26date%3D2026-11-20');
  assert.equal(parseWidgetDeepLink(link, ['tripdiary']), '/plan?trip=a%26b&date=2026-11-20');
  assert.equal(parseWidgetDeepLink(link, ['tripdiary-test']), null);
  assert.equal(parseWidgetDeepLink('tripdiary://widget?path=%2Fsettings', ['tripdiary']), null);
  assert.equal(parseWidgetDeepLink('tripdiary://auth?code=x', ['tripdiary']), null);
  assert.equal(parseWidgetDeepLink('tripdiary://widget?path=%2Fexplore%3Ftab%3Dshared&x=1', ['tripdiary']), null);
  assert.equal(widgetPageUrl('tripdiary-ashy.vercel.app', '/explore?tab=shared'), 'https://tripdiary-ashy.vercel.app/explore?tab=shared');
  assert.equal(widgetPageUrl('tripdiary-ashy.vercel.app', '//evil.example'), null);
});

test('timelineFor adds tap links and photo files that exist', () => {
  const parsed = parseWidgetSnapshot(snapshot({ entries: [entry(), entry({ at: AT + 1, kind: 'memory', path: '/diary?trip=k', photoId: 'ph_1' })], photoIds: ['ph_1'] }));
  assert.ok(parsed);
  const without = timelineFor(parsed, 'tripdiary', 'file:///group/widgets/trip-photos', []);
  assert.equal(without[1]?.props.photoUri, undefined);
  const withPhoto = timelineFor(parsed, 'tripdiary', 'file:///group/widgets/trip-photos', ['ph_1.jpg']);
  assert.equal(withPhoto[1]?.props.photoUri, 'file:///group/widgets/trip-photos/ph_1.jpg');
  assert.equal(withPhoto[0]?.props.url, 'tripdiary://widget?path=%2Fplan%3Ftrip%3Dtokyo%26date%3D2026-11-20');
  assert.equal(withPhoto[0]?.date.getTime(), AT);
  assert.equal('path' in (withPhoto[0]?.props ?? {}), false);
});

test('replies', () => {
  assert.deepEqual(widgetOkReply(ID, ['a']), { type: 'widget.result_v1', id: ID, ok: true, missing: ['a'] });
  assert.deepEqual(widgetFailReply(ID, 'invalid'), { type: 'widget.result_v1', id: ID, ok: false, reason: 'invalid' });
});

test('widgetSchemeFor: 테스트·개발 앱은 tripdiary-test, 그 밖에는 운영 scheme', () => {
  assert.equal(widgetSchemeFor(['tripdiary-test', 'com.amatacompany.tripdiary.dev']), 'tripdiary-test');
  assert.equal(widgetSchemeFor(['TRIPDIARY-TEST']), 'tripdiary-test');
  assert.equal(widgetSchemeFor(['tripdiary', 'com.amatacompany.tripdiary']), 'tripdiary');
  assert.equal(widgetSchemeFor([]), 'tripdiary');
});

test('placeholderWidgetProps: 누르면 경로 없이 앱만 열어요(딥링크로 화면을 바꾸지 않아요)', () => {
  const props = placeholderWidgetProps('tripdiary');
  assert.equal(props.kind, 'empty');
  assert.equal(props.url, 'tripdiary://widget');
  assert.equal(parseWidgetDeepLink(props.url, ['tripdiary']), null);
  assert.equal(props.photoUri, undefined);
});
