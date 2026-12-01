import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decideNavigation, gateTopFrame, type NavigationDecision, type NavigationRequest, type TopFrameGate } from '../src/navigation.ts';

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

  // 로그인 화면(구글·카카오·Apple) → 안내 (옛 웹 번들이 직접 이동할 때만)
  ['Supabase 구글 로그인 시작', { url: 'https://abcd.supabase.co/auth/v1/authorize?provider=google&redirect_to=x' }, { action: 'signInNotice' }],
  ['구글 계정', { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1' }, { action: 'signInNotice' }],
  ['구글 계정 새 창', { url: 'https://accounts.google.com/', newWindow: true }, { action: 'signInNotice' }],
  ['Supabase 카카오 로그인 시작', { url: 'https://abcd.supabase.co/auth/v1/authorize?provider=kakao&redirect_to=x' }, { action: 'signInNotice' }],
  ['카카오 로그인', { url: 'https://kauth.kakao.com/oauth/authorize?client_id=1' }, { action: 'signInNotice' }],
  ['카카오 로그인 새 창', { url: 'https://kauth.kakao.com/oauth/authorize', newWindow: true }, { action: 'signInNotice' }],
  ['Apple 로그인', { url: 'https://appleid.apple.com/auth/authorize?client_id=1' }, { action: 'signInNotice' }],
  ['Apple 로그인 대문자 host', { url: 'https://AppleID.Apple.com/auth/authorize' }, { action: 'signInNotice' }],
  ['iframe Apple 로그인은 조용히 막음', { url: 'https://appleid.apple.com/auth/authorize', isTopFrame: false }, { action: 'block' }],
  ['kakao.com 다른 곳은 바깥', { url: 'https://www.kakao.com/' }, { action: 'openBrowser', url: 'https://www.kakao.com/' }],
  ['카카오와 비슷한 host는 바깥', { url: 'https://kauth.kakao.com.evil.example/' }, { action: 'openBrowser', url: 'https://kauth.kakao.com.evil.example/' }],
  ['apple.com 다른 곳은 바깥', { url: 'https://www.apple.com/legal/' }, { action: 'openBrowser', url: 'https://www.apple.com/legal/' }],
  ['iframe 구글 계정은 조용히 막음', { url: 'https://accounts.google.com/gsi/iframe', isTopFrame: false }, { action: 'block' }],
  ['iframe Supabase 로그인 시작은 조용히 막음', { url: 'https://abcd.supabase.co/auth/v1/authorize?provider=google', isTopFrame: false }, { action: 'block' }],
  ['supabase.co 자체는 구글 아님', { url: 'https://supabase.co/auth/v1/authorize' }, { action: 'openBrowser', url: 'https://supabase.co/auth/v1/authorize' }],
  ['google.com 다른 곳은 바깥', { url: 'https://translate.google.com/?sl=auto' }, { action: 'openBrowser', url: 'https://translate.google.com/?sl=auto' }],

  // 맨 위 화면: about:blank와 앱 웹이 만든 blob만
  ['about:blank', { url: 'about:blank' }, { action: 'allow' }],
  ['맨 위 about:srcdoc은 막음', { url: 'about:srcdoc' }, { action: 'block' }],
  ['앱 웹 blob', { url: 'blob:https://tripdiary-ashy.vercel.app/1b2c' }, { action: 'allow' }],
  ['iOS 맨 위 앱 웹 blob', { url: 'blob:https://tripdiary-ashy.vercel.app/1b2c', isTopFrame: true }, { action: 'allow' }],
  ['맨 위 남의 blob은 막음', { url: 'blob:https://evil.example/1b2c' }, { action: 'block' }],
  ['맨 위 http blob은 막음', { url: 'blob:http://tripdiary-ashy.vercel.app/1b2c' }, { action: 'block' }],
  ['맨 위 data는 막음', { url: 'data:text/html,<h1>x</h1>' }, { action: 'block' }],
  ['맨 위 data 그림도 막음', { url: 'data:image/png;base64,AAAA' }, { action: 'block' }],
  ['새 창 blob은 막음', { url: 'blob:https://tripdiary-ashy.vercel.app/1b2c', newWindow: true }, { action: 'block' }],
  ['새 창 data는 막음', { url: 'data:text/html,x', newWindow: true }, { action: 'block' }],

  // iframe 안은 지금처럼
  ['about:srcdoc iframe', { url: 'about:srcdoc', isTopFrame: false }, { action: 'allow' }],
  ['iframe data', { url: 'data:text/html,x', isTopFrame: false }, { action: 'allow' }],
  ['iframe 남의 blob', { url: 'blob:https://www.youtube.com/abc', isTopFrame: false }, { action: 'allow' }],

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

// 두 번째 문(이미 시작된 맨 위 화면 이동)
const gateRows: [name: string, url: string, alreadyHandled: boolean, expected: TopFrameGate][] = [
  ['주소 없음', '', false, { stop: false }],
  ['앱 화면', 'https://tripdiary-ashy.vercel.app/trips/1', false, { stop: false }],
  ['about:blank', 'about:blank', false, { stop: false }],
  ['앱 웹 blob', 'blob:https://tripdiary-ashy.vercel.app/1b2c', false, { stop: false }],
  ['다른 사이트 → 멈추고 브라우저', 'https://evil.example/x', false, { stop: true, external: { action: 'openBrowser', url: 'https://evil.example/x' } }],
  ['다른 사이트, 첫 문이 이미 열었음 → 멈추기만', 'https://evil.example/x', true, { stop: true, external: null }],
  ['구글 로그인 → 멈추고 안내', 'https://accounts.google.com/o/oauth2/auth', false, { stop: true, external: { action: 'signInNotice' } }],
  ['구글 로그인, 이미 안내함', 'https://abc.supabase.co/auth/v1/authorize?provider=google', true, { stop: true, external: null }],
  ['카카오 로그인 → 멈추고 안내', 'https://kauth.kakao.com/oauth/authorize', false, { stop: true, external: { action: 'signInNotice' } }],
  ['메일 → 멈추고 시스템', 'mailto:a@b.c', false, { stop: true, external: { action: 'openSystem', url: 'mailto:a@b.c' } }],
  ['data → 멈추기만', 'data:text/html,x', false, { stop: true, external: null }],
  ['남의 blob → 멈추기만', 'blob:https://evil.example/1', false, { stop: true, external: null }],
  ['http 앱 host → 멈추고 브라우저', 'http://tripdiary-ashy.vercel.app/', false, { stop: true, external: { action: 'openBrowser', url: 'http://tripdiary-ashy.vercel.app/' } }],
  ['javascript → 멈추기만', 'javascript:alert(1)', false, { stop: true, external: null }],
];

for (const [name, url, alreadyHandled, expected] of gateRows) {
  test(`두 번째 문: ${name}`, () => {
    assert.deepEqual(gateTopFrame({ url, appHost: APP, alreadyHandled }), expected);
  });
}
