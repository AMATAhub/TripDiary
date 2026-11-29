import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRODUCTION_WEB_URL, resolveWebUrl, type WebTarget } from '../src/webUrl.ts';

const PROD: WebTarget = { url: PRODUCTION_WEB_URL, host: 'tripdiary-ashy.vercel.app', isPreview: false };

const rows: [name: string, raw: string | undefined | null, expected: WebTarget][] = [
  ['값 없음', undefined, PROD],
  ['null', null, PROD],
  ['빈 문자열', '', PROD],
  ['공백만', '   ', PROD],
  ['운영 주소를 그대로 준 경우', 'https://tripdiary-ashy.vercel.app', PROD],
  ['미리보기 https', 'https://tripdiary-git-app-amata.vercel.app', { url: 'https://tripdiary-git-app-amata.vercel.app/', host: 'tripdiary-git-app-amata.vercel.app', isPreview: true }],
  ['앞뒤 공백·경로·해시', '  https://preview.example.com/start?x=1#top  ', { url: 'https://preview.example.com/start?x=1', host: 'preview.example.com', isPreview: true }],
  ['대문자 host', 'https://Preview.Example.com', { url: 'https://preview.example.com/', host: 'preview.example.com', isPreview: true }],
  ['포트', 'https://preview.example.com:8443', { url: 'https://preview.example.com:8443/', host: 'preview.example.com:8443', isPreview: true }],
  ['http는 무시', 'http://preview.example.com', PROD],
  ['localhost http는 무시', 'http://localhost:5173', PROD],
  ['다른 scheme은 무시', 'tripdiary://auth', PROD],
  ['javascript는 무시', 'javascript:alert(1)', PROD],
  ['읽을 수 없는 값은 무시', 'preview.example.com', PROD],
  ['계정 정보가 든 주소는 무시', 'https://user:pass@preview.example.com', PROD],
];

for (const [name, raw, expected] of rows) {
  test(name, () => {
    assert.deepEqual(resolveWebUrl(raw), expected);
  });
}
