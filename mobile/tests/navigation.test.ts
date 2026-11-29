import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decideNavigation, type NavigationDecision, type NavigationRequest } from '../src/navigation.ts';

const APP = 'tripdiary-ashy.vercel.app';

type Row = [name: string, request: Omit<NavigationRequest, 'appHost'> & { appHost?: string }, expected: NavigationDecision];

const rows: Row[] = [
  // 같은 웹 → 앱 안
  ['같은 host 첫 화면', { url: 'https://tripdiary-ashy.vercel.app/' }, { action: 'allow' }],
  ['같은 host 하위 경로', { url: 'https://tripdiary-ashy.vercel.app/trips/1?tab=plan#x' }, { action: 'allow' }],
  ['같은 host 대문자', { url: 'https://TripDiary-Ashy.Vercel.App/auth' }, { action: 'allow' }],
  ['같은 host iOS 맨 위', { url: 'https://tripdiary-ashy.vercel.app/a', isTopFrame: true }, { action: 'allow' }],
  ['미리보기 host', { url: 'https://preview-abc.vercel.app/x', appHost: 'preview-abc.vercel.app' }, { action: 'allow' }],
  ['미리보기 앱에서 운영 host는 바깥', { url: 'https://tripdiary-ashy.vercel.app/', appHost: 'preview-abc.vercel.app' }, { action: 'openBrowser', url: 'https://tripdiary-ashy.vercel.app/' }],
  ['같은 host라도 http는 바깥', { url: 'http://tripdiary-ashy.vercel.app/' }, { action: 'openBrowser', url: 'http://tripdiary-ashy.vercel.app/' }],
  ['비슷한 host는 바깥', { url: 'https://tripdiary-ashy.vercel.app.evil.example/' }, { action: 'openBrowser', url: 'https://tripdiary-ashy.vercel.app.evil.example/' }],
  ['하위 host는 바깥', { url: 'https://x.tripdiary-ashy.vercel.app/' }, { action: 'openBrowser', url: 'https://x.tripdiary-ashy.vercel.app/' }],
  ['다른 포트는 바깥', { url: 'https://tripdiary-ashy.vercel.app:8443/' }, { action: 'openBrowser', url: 'https://tripdiary-ashy.vercel.app:8443/' }],

  // 다른 사이트 → 시스템 브라우저
  ['다른 https', { url: 'https://www.openstreetmap.org/copyright' }, { action: 'openBrowser', url: 'https://www.openstreetmap.org/copyright' }],
  ['다른 http', { url: 'http://example.com/a' }, { action: 'openBrowser', url: 'http://example.com/a' }],
  ['_blank 다른 사이트', { url: 'https://papago.naver.com/?sk=ko', newWindow: true }, { action: 'openBrowser', url: 'https://papago.naver.com/?sk=ko' }],
  ['_blank 같은 웹은 앱 안', { url: 'https://tripdiary-ashy.vercel.app/shared/1', newWindow: true }, { action: 'loadInApp', url: 'https://tripdiary-ashy.vercel.app/shared/1' }],
  ['Supabase 다른 경로는 바깥', { url: 'https://abc.supabase.co/auth/v1/verify?token=1' }, { action: 'openBrowser', url: 'https://abc.supabase.co/auth/v1/verify?token=1' }],

  // 시스템 앱
  ['메일', { url: 'mailto:help@example.com' }, { action: 'openSystem', url: 'mailto:help@example.com' }],
  ['전화', { url: 'tel:+821012345678' }, { action: 'openSystem', url: 'tel:+821012345678' }],
  ['지도', { url: 'geo:37.5,127.0?q=Seoul' }, { action: 'openSystem', url: 'geo:37.5,127.0?q=Seoul' }],
  ['intent', { url: 'intent://maps#Intent;scheme=https;end' }, { action: 'openSystem', url: 'intent://maps#Intent;scheme=https;end' }],
  ['새 창 메일', { url: 'mailto:a@b.c', newWindow: true }, { action: 'openSystem', url: 'mailto:a@b.c' }],
  ['iframe 전화는 막음', { url: 'tel:123', isTopFrame: false }, { action: 'block' }],

  // 구글 로그인 → 안내
  ['Supabase 구글 로그인 시작', { url: 'https://abcd.supabase.co/auth/v1/authorize?provider=google&redirect_to=x' }, { action: 'googleNotice' }],
  ['구글 계정', { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1' }, { action: 'googleNotice' }],
  ['구글 계정 새 창', { url: 'https://accounts.google.com/', newWindow: true }, { action: 'googleNotice' }],
  ['iframe 구글 계정', { url: 'https://accounts.google.com/gsi/iframe', isTopFrame: false }, { action: 'googleNotice' }],
  ['supabase.co 자체는 구글 아님', { url: 'https://supabase.co/auth/v1/authorize' }, { action: 'openBrowser', url: 'https://supabase.co/auth/v1/authorize' }],
  ['google.com 다른 곳은 바깥', { url: 'https://translate.google.com/?sl=auto' }, { action: 'openBrowser', url: 'https://translate.google.com/?sl=auto' }],

  // 웹 안에서 쓰는 주소 → 허용
  ['about:blank', { url: 'about:blank' }, { action: 'allow' }],
  ['about:srcdoc iframe', { url: 'about:srcdoc', isTopFrame: false }, { action: 'allow' }],
  ['blob', { url: 'blob:https://tripdiary-ashy.vercel.app/1b2c' }, { action: 'allow' }],
  ['data', { url: 'data:image/png;base64,AAAA' }, { action: 'allow' }],
  ['새 창 blob은 막음', { url: 'blob:https://tripdiary-ashy.vercel.app/1b2c', newWindow: true }, { action: 'block' }],

  // iframe 안의 http(s)는 웹이 정한 대로
  ['iframe 다른 사이트', { url: 'https://www.youtube.com/embed/x', isTopFrame: false }, { action: 'allow' }],

  // 그 밖은 막음
  ['javascript', { url: 'javascript:alert(1)' }, { action: 'block' }],
  ['file', { url: 'file:///etc/hosts' }, { action: 'block' }],
  ['앱 scheme', { url: 'tripdiary://auth' }, { action: 'block' }],
  ['모르는 scheme', { url: 'market://details?id=x' }, { action: 'block' }],
  ['읽을 수 없는 주소', { url: 'not a url' }, { action: 'block' }],
  ['빈 주소', { url: '' }, { action: 'block' }],
];

for (const [name, request, expected] of rows) {
  test(name, () => {
    assert.deepEqual(decideNavigation({ appHost: APP, ...request }), expected);
  });
}
