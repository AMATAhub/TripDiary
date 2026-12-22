/**
 * 공유 일정 링크 미리보기 서버 함수 (Vercel Edge): GET /api/shared-preview?token=<공유 토큰>
 * vercel.json 다시쓰기가 메신저 봇의 /shared/:token 요청만 여기로 보내요. 규칙은 api/_lib/sharedPreview.ts.
 * 읽는 값은 공개 키와 공개 RPC(get_shared_by_token)뿐이에요. 화면이 쓰는 VITE_SUPABASE_*(공개 값)를 먼저 써서 같은 서버를 보고, 없으면 SUPABASE_*를 써요.
 * 끄기: Vercel 환경 변수 SHARE_PREVIEW=off (늘 기본 미리보기).
 */
import { handleSharedPreview } from './_lib/sharedPreview';

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleSharedPreview(request, {
    env: {
      SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY,
      SHARE_PREVIEW: process.env.SHARE_PREVIEW,
    },
    fetch: (input, init) => fetch(input, init),
  });
}
