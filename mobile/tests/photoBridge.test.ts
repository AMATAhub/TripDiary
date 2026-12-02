import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appInfoFor, replyScript } from '../src/authBridge.ts';
import {
  CHUNK_MAX_BYTES,
  PHOTOS_CHUNK,
  PHOTOS_PICK,
  PHOTOS_READ,
  PHOTOS_RESULT,
  PICK_MAX,
  REF_RE,
  RefTable,
  cleanLocation,
  cleanPhotoName,
  makeRef,
  parsePhotoMessage,
  photoCapabilitiesFor,
  photoFailReply,
  photoMime,
  readWindow,
  toBase64,
} from '../src/photoBridge.ts';

const REF = `p${'ab'.repeat(16)}`;
const msg = (value: unknown) => JSON.stringify(value);

test('사진 기능은 iOS만 알리고, 로그인 기능 뒤에 붙어요', () => {
  assert.deepEqual(photoCapabilitiesFor('ios'), ['photos.pick_v1', 'photos.read_v1']);
  assert.deepEqual(photoCapabilitiesFor('android'), []);
  assert.deepEqual(appInfoFor('ios', 'tripdiary://auth', photoCapabilitiesFor('ios')).capabilities, [
    'auth.openExternal_v1',
    'auth.appleNative_v1',
    'photos.pick_v1',
    'photos.read_v1',
  ]);
  // 안드로이드 앱 정보는 그대로예요
  assert.deepEqual(appInfoFor('android', 'tripdiary://auth', photoCapabilitiesFor('android')).capabilities, ['auth.openExternal_v1']);
  // 같은 이름은 한 번만
  assert.deepEqual(appInfoFor('android', 'tripdiary://auth', ['auth.openExternal_v1']).capabilities, ['auth.openExternal_v1']);
});

test('pick_v1: 1~500장만 받아요', () => {
  assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_PICK, id: 'a1', max: 500 }), 'ios'), { type: PHOTOS_PICK, id: 'a1', max: 500 });
  assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_PICK, id: 'a1', max: 1 }), 'ios'), { type: PHOTOS_PICK, id: 'a1', max: 1 });
  for (const max of [0, PICK_MAX + 1, 1.5, '3', null, undefined]) {
    assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_PICK, id: 'a1', max }), 'ios'), { type: 'invalid', replyType: PHOTOS_RESULT, id: 'a1' }, String(max));
  }
});

test('안드로이드에 온 사진 메시지는 invalid로 답해요(기능을 알리지 않았어요)', () => {
  assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_PICK, id: 'a1', max: 3 }), 'android'), { type: 'invalid', replyType: PHOTOS_RESULT, id: 'a1' });
  assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_READ, id: 'a1', ref: REF, offset: 0, length: 10 }), 'android'), {
    type: 'invalid',
    replyType: PHOTOS_CHUNK,
    id: 'a1',
  });
});

test('read_v1: ref 모양·offset·length를 확인해요', () => {
  assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_READ, id: 'r', ref: REF, offset: 1024, length: CHUNK_MAX_BYTES }), 'ios'), {
    type: PHOTOS_READ,
    id: 'r',
    ref: REF,
    offset: 1024,
    length: CHUNK_MAX_BYTES,
  });
  const bad = [
    { ref: '/var/mobile/a.jpg', offset: 0, length: 10 },
    { ref: 'file:///etc/passwd', offset: 0, length: 10 },
    { ref: `${REF}0`, offset: 0, length: 10 },
    { ref: REF.toUpperCase(), offset: 0, length: 10 },
    { ref: REF, offset: -1, length: 10 },
    { ref: REF, offset: 0.5, length: 10 },
    { ref: REF, offset: 0, length: 0 },
    { ref: REF, offset: 0, length: CHUNK_MAX_BYTES + 1 },
    { ref: REF, offset: '0', length: 10 },
  ];
  for (const body of bad) {
    assert.deepEqual(parsePhotoMessage(msg({ type: PHOTOS_READ, id: 'r', ...body }), 'ios'), { type: 'invalid', replyType: PHOTOS_CHUNK, id: 'r' }, JSON.stringify(body));
  }
});

test('모르는 이름·로그인 메시지·id 없음·깨진 JSON은 무시(null)해요', () => {
  assert.equal(parsePhotoMessage(msg({ type: 'auth.openExternal_v1', id: 'a', url: 'https://x' }), 'ios'), null);
  assert.equal(parsePhotoMessage(msg({ type: 'photos.pick_v2', id: 'a', max: 1 }), 'ios'), null);
  assert.equal(parsePhotoMessage(msg({ type: PHOTOS_PICK, max: 1 }), 'ios'), null);
  assert.equal(parsePhotoMessage(msg({ type: PHOTOS_PICK, id: 'a b', max: 1 }), 'ios'), null);
  assert.equal(parsePhotoMessage('{', 'ios'), null);
  assert.equal(parsePhotoMessage(msg([PHOTOS_PICK]), 'ios'), null);
  assert.equal(parsePhotoMessage(42, 'ios'), null);
  assert.equal(parsePhotoMessage('x'.repeat(64 * 1024 + 1), 'ios'), null);
});

test('makeRef: p + 16진수 32자리', () => {
  const ref = makeRef(new Uint8Array(16).fill(255));
  assert.equal(ref, `p${'ff'.repeat(16)}`);
  assert.equal(REF_RE.test(ref), true);
  let threw = false;
  try {
    makeRef(new Uint8Array(4));
  } catch {
    threw = true;
  }
  assert.equal(threw, true);
});

test('cleanPhotoName: 경로·제어 문자를 빼고 확장자를 지켜요', () => {
  assert.equal(cleanPhotoName('IMG_0001.jpg', 'file:///x/abc.jpg', 0), 'IMG_0001.jpg');
  assert.equal(cleanPhotoName(null, 'file:///var/Caches/ImagePicker/ABC-123.jpg', 0), 'ABC-123.jpg');
  assert.equal(cleanPhotoName('../../a\u202e.jpg', '', 0), '....a.jpg');
  assert.equal(cleanPhotoName('', '', 2), 'photo-3.jpg');
  assert.equal(cleanPhotoName('..', undefined, 0), 'photo-1.jpg');
  const long = cleanPhotoName(`${'가'.repeat(300)}.jpeg`, '', 0);
  assert.equal(long.length, 120);
  assert.equal(long.endsWith('.jpeg'), true);
  assert.equal(cleanPhotoName(null, 'file:///x/%ED%95%9C.jpg', 0), '한.jpg');
});

test('photoMime: image/* 모양이면 그대로, 아니면 확장자로', () => {
  assert.equal(photoMime('image/jpeg', 'a.jpg'), 'image/jpeg');
  assert.equal(photoMime('IMAGE/PNG', 'a.png'), 'image/png');
  assert.equal(photoMime(undefined, 'a.PNG'), 'image/png');
  assert.equal(photoMime('text/html', 'a.heic'), 'image/heic');
  assert.equal(photoMime(null, 'noext'), 'image/jpeg');
});

test('cleanLocation: 범위 밖·0,0·숫자 아님은 버리고 소수 6자리로', () => {
  assert.deepEqual(cleanLocation({ latitude: 37.5665351, longitude: 126.9779692 }), { lat: 37.566535, lng: 126.977969 });
  assert.deepEqual(cleanLocation({ latitude: -33.8688, longitude: 151.2093 }), { lat: -33.8688, lng: 151.2093 });
  assert.equal(cleanLocation(null), undefined);
  assert.equal(cleanLocation({ latitude: 0, longitude: 0 }), undefined);
  assert.equal(cleanLocation({ latitude: 91, longitude: 0 }), undefined);
  assert.equal(cleanLocation({ latitude: 10, longitude: 181 }), undefined);
  assert.equal(cleanLocation({ latitude: Number.NaN, longitude: 1 }), undefined);
  assert.equal(cleanLocation({ latitude: '37', longitude: '127' }), undefined);
});

test('toBase64: 표준 base64와 같아요(길이 0~3의 나머지, 긴 입력)', () => {
  const samples = [[], [0], [0, 1], [0, 1, 2], [255, 254, 253, 252], Array.from({ length: 70000 }, (_, i) => (i * 7919) % 256)];
  for (const sample of samples) {
    const bytes = new Uint8Array(sample);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    assert.equal(toBase64(bytes), btoa(binary), `length ${bytes.length}`);
  }
});

test('RefTable: 한도를 넘으면 오래된 것부터 잊고 그 파일 uri를 돌려줘요', () => {
  const table = new RefTable(2);
  assert.deepEqual(table.add('p1', 'file:///1', 1), []);
  assert.deepEqual(table.add('p2', 'file:///2', 2), []);
  assert.deepEqual(table.add('p3', 'file:///3', 3), ['file:///1']);
  assert.equal(table.get('p1'), undefined);
  assert.deepEqual(table.get('p3'), { uri: 'file:///3', size: 3 });
  assert.equal(table.size, 2);
});

test('readWindow: 파일 끝을 넘지 않게 줄여요', () => {
  assert.deepEqual(readWindow(0, 10, 100), { offset: 0, length: 10 });
  assert.deepEqual(readWindow(95, 10, 100), { offset: 95, length: 5 });
  assert.deepEqual(readWindow(100, 10, 100), { offset: 100, length: 0 });
  assert.equal(readWindow(101, 10, 100), null);
});

test('사진 응답도 앱 host 화면에서만 받는 곳으로 건네요', () => {
  const calls: unknown[] = [];
  const reply = { type: PHOTOS_CHUNK, id: 'r', ok: true, offset: 0, data: 'AAEC', eof: true } as const;
  const run = (href: string) => {
    const [protocol, rest] = href.split('//');
    const host = rest.split('/')[0];
    const window = { TripDiaryBridge: { receive: (value: unknown) => calls.push(value) } };
    new Function('window', 'location', replyScript(reply, 'tripdiary-ashy.vercel.app'))(window, { protocol, host });
  };
  run('https://tripdiary-ashy.vercel.app/flow');
  run('https://evil.example/');
  assert.deepEqual(calls, [reply]);
  assert.deepEqual(photoFailReply(PHOTOS_RESULT, 'x', 'cancel'), { type: PHOTOS_RESULT, id: 'x', ok: false, reason: 'cancel' });
});
