/**
 * 로그인 오류 → 화면 문구 (해요체). 순수 함수예요.
 * 서버·제공자의 원문(error.message, error_description)은 화면에 보여 주지 않고 코드만 봐요.
 * 첫 번들을 가볍게 두려고 상태 저장소(authState.ts)와 따로 뒀어요(로그인 화면·auth.ts만 불러요).
 */
import type { BridgeFailureReason } from '@/platform/native/bridge';
import { type AuthProvider, PROVIDER_LABELS } from './authState';

export interface AuthErrorInput {
  /** Supabase AuthError.code, 또는 복귀 주소의 error_code / error */
  code?: string | null;
  /** HTTP 상태 (AuthError.status). 0은 서버에 닿지 못함 */
  status?: number | null;
  /** 앱 연결 실패 이유 */
  reason?: BridgeFailureReason | null;
  /** navigator.onLine === false */
  offline?: boolean;
}

export interface AuthErrorOptions {
  provider?: AuthProvider;
  /** 모르는 오류일 때 쓸 문구 */
  fallback?: string;
}

const PROVIDER_WITH_RO: Readonly<Record<AuthProvider, string>> = { kakao: '카카오로', google: '구글로', apple: 'Apple로' };

const SERVER = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요. 기기에 저장된 기록은 그대로예요.';
const RATE = '요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.';
const STALE_FLOW = '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.';
const LINKED_ELSEWHERE = '이 이메일은 다른 로그인 방법으로 이미 가입돼 있어요. 처음 가입한 방법으로 로그인해 주세요.';
const EXPIRED = '로그인 시간이 지났어요. 다시 로그인해 주세요.';
export const AUTH_CANCELLED_MESSAGE = '로그인을 취소했어요. 기기에 저장된 기록은 그대로예요.';

/** 사용자가 스스로 멈춘 것(앱의 인증 창 닫기, 제공자 화면에서 거부)인지. 화면은 오류 대신 차분한 안내로 보여 줘요. */
export function isCancelError(input: AuthErrorInput): boolean {
  return input.reason === 'cancel' || input.code === 'access_denied';
}

export function authErrorMessage(input: AuthErrorInput, options: AuthErrorOptions = {}): string {
  const { provider } = options;
  const via = provider ? PROVIDER_WITH_RO[provider] : '이 방법으로';
  const name = provider ? PROVIDER_LABELS[provider] : '';

  if (input.offline) return '인터넷에 연결되어 있지 않아요. 연결한 뒤 다시 시도해 주세요. 기기에 저장된 기록은 그대로예요.';
  if (isCancelError(input)) return AUTH_CANCELLED_MESSAGE;

  switch (input.reason) {
    case 'busy':
      return '로그인 창이 이미 열려 있어요. 열린 창에서 마무리해 주세요.';
    case 'timeout':
      return '로그인이 끝나지 않아 멈췄어요. 다시 시도해 주세요.';
    case 'unavailable':
      return '이 앱 버전에서는 이 방법으로 로그인할 수 없어요. 앱을 업데이트해 주세요.';
    case 'invalid':
    case 'error':
      return `${name ? `${name} ` : ''}로그인 화면을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.`;
    default:
      break;
  }

  switch (input.code) {
    case 'provider_disabled':
      return `지금은 ${via} 로그인할 수 없어요. 다른 방법으로 로그인해 주세요.`;
    case 'bad_oauth_state':
    case 'bad_oauth_callback':
    case 'flow_state_not_found':
    case 'flow_state_expired':
    case 'bad_code_verifier':
      return STALE_FLOW;
    case 'email_exists':
    case 'identity_already_exists':
    case 'user_already_exists':
      return LINKED_ELSEWHERE;
    case 'signup_disabled':
      return '지금은 새로 가입할 수 없어요. 이미 가입했다면 처음 쓴 방법으로 로그인해 주세요.';
    case 'user_banned':
      return '이 계정은 지금 로그인할 수 없어요. 도움말의 문의로 알려 주세요.';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return RATE;
    case 'session_not_found':
    case 'session_expired':
    case 'refresh_token_not_found':
    case 'refresh_token_already_used':
      return EXPIRED;
    case 'bad_jwt':
    case 'invalid_credentials':
      return `${name || '계정'} 로그인을 확인하지 못했어요. 다시 시도해 주세요.`;
    case 'server_error':
    case 'temporarily_unavailable':
    case 'unexpected_failure':
      return SERVER;
    default:
      break;
  }

  const status = input.status;
  if (status === 429) return RATE;
  if (typeof status === 'number' && (status === 0 || status >= 500)) return SERVER;
  if (options.fallback) return options.fallback;
  return provider ? `${via} 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.` : '로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}
