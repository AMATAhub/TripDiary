import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRODUCTION_WEB_URL, resolveWebUrl, type WebTarget } from '../src/webUrl.ts';

const PROD: WebTarget = { url: PRODUCTION_WEB_URL, host: 'tripdiary-ashy.vercel.app', isPreview: false };

const preview = (host: string, path = '/'): WebTarget => ({ url: `https://${host}${path}`, host, isPreview: true });

const rows: [name: string, raw: string | undefined | null, expected: WebTarget][] = [
  ['값 없음', undefined, PROD],
  ['null', null, PROD],
  ['빈 문자열', '', PROD],
  ['공백만', '   ', PROD],
  ['운영 주소를 그대로 준 경우', 'https://tripdiary-ashy.vercel.app', PROD],
  ['운영 주소 경로·해시', 'https://tripdiary-ashy.vercel.app/trips?x=1#top', { url: 'https://tripdiary-ashy.vercel.app/trips?x=1', host: 'tripdiary-ashy.vercel.app', isPreview: false }],
  ['배포 해시 미리보기', 'https://tripdiary-a1b2c3d4e-amatacop-8457.vercel.app', preview('tripdiary-a1b2c3d4e-amatacop-8457.vercel.app')],
  ['브랜치 미리보기', 'https://tripdiary-git-app-webview-shell-amatacop-8457.vercel.app', preview('tripdiary-git-app-webview-shell-amatacop-8457.vercel.app')],
  ['앞뒤 공백·경로·해시', '  https://tripdiary-git-main-amatacop-8457.vercel.app/start?x=1#top  ', preview('tripdiary-git-main-amatacop-8457.vercel.app', '/start?x=1')],
  ['대문자 host', 'https://TripDiary-Git-Main-Amatacop-8457.Vercel.App', preview('tripdiary-git-main-amatacop-8457.vercel.app')],
  ['다른 팀 미리보기는 무시', 'https://tripdiary-git-main-someone-1234.vercel.app', PROD],
  ['다른 프로젝트는 무시', 'https://other-git-main-amatacop-8457.vercel.app', PROD],
  ['뒤에 붙인 host는 무시', 'https://tripdiary-x-amatacop-8457.vercel.app.evil.example', PROD],
  ['앞에 붙인 host는 무시', 'https://evil.tripdiary-x-amatacop-8457.vercel.app', PROD],
  ['아무 https 주소는 무시', 'https://preview.example.com', PROD],
  ['vercel.app 아무 주소는 무시', 'https://evil.vercel.app', PROD],
  ['포트는 무시', 'https://tripdiary-x-amatacop-8457.vercel.app:8443', PROD],
  ['http는 무시', 'http://tripdiary-git-main-amatacop-8457.vercel.app', PROD],
  ['localhost http는 무시', 'http://localhost:5173', PROD],
  ['다른 scheme은 무시', 'tripdiary://auth', PROD],
  ['javascript는 무시', 'javascript:alert(1)', PROD],
  ['읽을 수 없는 값은 무시', 'tripdiary-git-main-amatacop-8457.vercel.app', PROD],
  ['계정 정보가 든 주소는 무시', 'https://user:pass@tripdiary-git-main-amatacop-8457.vercel.app', PROD],
];

for (const [name, raw, expected] of rows) {
  test(name, () => {
    assert.deepEqual(resolveWebUrl(raw), expected);
  });
}
