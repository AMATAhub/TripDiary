/**
 * 회원탈퇴 때 Apple 연결 끊기 서버 함수 (Vercel Edge): POST /api/apple-revoke
 * GET /api/apple-revoke 는 설정이 다 있는지만 { configured } 로 알려 줘요(화면이 Apple 확인 단계를 보여 줄지 정해요).
 * Authorization: Bearer <Supabase 사용자 JWT>, 본문 { authorizationCode } (아이폰 앱) 또는 { refreshToken } (웹).
 * 규칙은 api/_lib/appleRevoke.ts, 설정은 docs/setup/apple-revoke.md.
 * Edge 런타임의 Web Crypto로 ES256을 서명할 수 있어서 Node 런타임이나 JWT 라이브러리가 필요 없어요.
 * 비밀 값은 서버 환경 변수(APPLE_TEAM_ID·APPLE_KEY_ID·APPLE_PRIVATE_KEY·APPLE_SERVICES_ID·APPLE_BUNDLE_ID·SUPABASE_URL·SUPABASE_ANON_KEY)에만 있어요.
 */
import { getNow } from '../src/platform/clock';
import { handleAppleRevoke } from './_lib/appleRevoke';

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleAppleRevoke(request, {
    env: {
      APPLE_TEAM_ID: process.env.APPLE_TEAM_ID,
      APPLE_KEY_ID: process.env.APPLE_KEY_ID,
      APPLE_PRIVATE_KEY: process.env.APPLE_PRIVATE_KEY,
      APPLE_SERVICES_ID: process.env.APPLE_SERVICES_ID,
      APPLE_BUNDLE_ID: process.env.APPLE_BUNDLE_ID,
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    },
    fetch: (input, init) => fetch(input, init),
    nowSeconds: () => Math.floor(getNow().getTime() / 1000),
  });
}
