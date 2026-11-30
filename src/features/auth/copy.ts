/** /auth 화면 문구와 문구를 고르는 순수 함수 (docs/design/login-external.md 3-3·3-4·4장). */
import { type AuthProvider, PROVIDER_LABELS } from '@/data/supabase/authState';

export const AUTH_COPY = {
  welcome: { title: '어느 기기에서든 여행을 이어 써요', sub: '로그인하면 휴대폰과 컴퓨터에서 같은 기록을 봐요. 로그인하지 않아도 모든 기능을 쓸 수 있어요.' },
  normal: { title: '로그인', sub: '쓰던 계정으로 바로 시작해요. 따로 가입하지 않아도 돼요.' },
  signedIn: { title: '로그인했어요', sub: '이 기기와 클라우드에 기록을 함께 둘 수 있어요.' },
  legacySignup: '이제 이메일 가입 없이, 쓰던 계정으로 바로 시작해요.',
  legacyPassword: '이메일·비밀번호 로그인은 이제 쓰지 않아요. 아래 계정으로 로그인해 주세요. 이 기기의 기록은 그대로예요.',
  finishing: '로그인을 마무리하는 중이에요…',
  offline: '지금은 오프라인이에요. 연결되면 로그인할 수 있어요. 기록은 그대로 이 기기에 있어요.',
  later: '나중에 할게요',
  help: '나중에 설정 › 계정·보안에서 로그인할 수 있어요.',
  /** Apple 버튼이 보일 때만(웹·아이폰). 이메일 가리기 주소는 다른 제공자의 이메일과 달라 계정이 합쳐지지 않아요. */
  appleRelay: "Apple '이메일 가리기'로 로그인하면 다른 로그인 방법과 계정이 따로 생겨요.",
} as const;

/** "카카오 로그인 화면을 여는 중이에요…" */
export function openingMessage(provider: AuthProvider): string {
  return `${PROVIDER_LABELS[provider]} 로그인 화면을 여는 중이에요…`;
}

/** 예전 이메일 링크·북마크(?mode=signup|reset|update, 만료된 메일 링크)로 들어왔을 때의 한 줄 안내. 아니면 null. */
export function legacyNotice(search: URLSearchParams, hash: URLSearchParams): string | null {
  const mode = search.get('mode');
  if (mode === 'signup') return AUTH_COPY.legacySignup;
  const errorCode = search.get('error_code') ?? hash.get('error_code');
  if (mode === 'reset' || mode === 'update' || errorCode === 'otp_expired') return AUTH_COPY.legacyPassword;
  return null;
}
