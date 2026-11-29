import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyLoadError, isServerError, type LoadFailure } from '../src/loadError.ts';

const rows: [name: string, error: { code?: number; domain?: string; description?: string }, expected: LoadFailure][] = [
  ['Android 인터넷 없음', { code: -2, description: 'net::ERR_INTERNET_DISCONNECTED' }, 'offline'],
  ['Android 이름 못 찾음', { code: -2, description: 'net::ERR_NAME_NOT_RESOLVED' }, 'offline'],
  ['Android 연결 실패', { code: -6, description: 'net::ERR_CONNECTION_REFUSED' }, 'offline'],
  ['Android 시간 초과', { code: -8, description: 'net::ERR_TIMED_OUT' }, 'offline'],
  ['Android 알 수 없음 + 네트워크 바뀜', { code: -1, description: 'net::ERR_NETWORK_CHANGED' }, 'offline'],
  ['Android SSL', { code: -11, description: 'net::ERR_SSL_PROTOCOL_ERROR' }, 'error'],
  ['Android 알 수 없음', { code: -1, description: 'net::ERR_FAILED' }, 'error'],
  ['iOS 인터넷 없음', { code: -1009, domain: 'NSURLErrorDomain', description: '인터넷 연결이 오프라인 상태입니다.' }, 'offline'],
  ['iOS 시간 초과', { code: -1001, domain: 'NSURLErrorDomain' }, 'offline'],
  ['iOS 연결 끊김', { code: -1005, domain: 'NSURLErrorDomain' }, 'offline'],
  ['iOS 인증서 오류', { code: -1202, domain: 'NSURLErrorDomain' }, 'error'],
  ['iOS WebKit 오류', { code: 204, domain: 'WebKitErrorDomain' }, 'error'],
  ['정보 없음', {}, 'error'],
];

for (const [name, error, expected] of rows) {
  test(name, () => {
    assert.equal(classifyLoadError(error), expected);
  });
}

test('5xx만 서버 오류', () => {
  for (const code of [500, 502, 503, 504, 599]) assert.equal(isServerError(code), true, String(code));
  for (const code of [200, 301, 404, 429, 499, 600]) assert.equal(isServerError(code), false, String(code));
});
