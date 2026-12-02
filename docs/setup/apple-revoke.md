# 회원탈퇴 때 Apple 연결 끊기 설정 안내 — 소유자용

> 2026-12-02. `feat/apple-revoke`에 필요한 바깥 설정이에요. 코드는 만들어 두었고, 아래 값은 소유자 계정으로만 넣을 수 있어요.
> **키·비밀 값(.p8 내용, Key ID, Team ID)은 채팅에 붙여 넣지 마세요.** 값은 바로 Vercel 입력란에 넣어요.

## 왜 필요한가요

- App Store 심사 지침 [5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/#5.1.1): 계정을 만들 수 있는 앱은 앱 안에서 계정을 지울 수 있어야 하고, Sign in with Apple을 쓰면 탈퇴 때 [Sign in with Apple REST API](https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens)로 토큰을 철회해야 해요([계정 삭제 안내](https://developer.apple.com/support/offering-account-deletion-in-your-app/), [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)).
- 철회에는 Apple이 준 refresh token(또는 access token)이 필요해요. TripDiary는 토큰을 서버에 보관하지 않고, **탈퇴 직전에 Apple로 한 번 더 확인**해서 그때 받은 값으로 바로 철회해요.
- Apple 토큰은 서버에 보관하지 않아요. 웹 확인 중에는 Supabase가 `provider_refresh_token`을 이 기기의 로그인 정보(localStorage `ttotteona:auth`)에 잠깐 같이 두고, 확인이 끝나면(철회 성공·실패, 탈퇴 창 닫기, 30분 지남) 세션을 다시 받아(`refreshSession`) 토큰이 빠진 세션으로 덮어요.

## 어떻게 동작하나요

| 어디서 | 한 번 더 확인하는 방법 | 서버에 넘기는 값 | Apple `client_id` |
|---|---|---|---|
| 아이폰 앱(이 기능이 들어간 새 빌드) | 앱의 Apple 로그인 창 | `authorizationCode`(5분, 한 번만) | 번들 ID `com.amatacompany.tripdiary` |
| 웹 브라우저, 안드로이드 앱, 옛 아이폰 앱 | Supabase Apple 로그인(페이지 이동 또는 시스템 인증 창) | 세션의 `provider_refresh_token` | Services ID `com.amatacompany.tripdiary.web` |

1. 설정 › 계정·보안 › 회원탈퇴 → Apple로 가입한 계정이면 "Apple로 확인하고 탈퇴".
2. 서버 함수 `POST /api/apple-revoke`(Vercel Edge, `api/apple-revoke.ts`)가 사용자 JWT로 Supabase `/auth/v1/user`를 불러 이 사람이 로그인한 사용자이고 Apple과 연결돼 있는지 봐요.
3. 서버가 .p8 키로 client_secret(ES256 JWT, 5분)을 만들어 Apple `/auth/token`으로 값을 확인하고, Apple이 돌려준 id_token의 `sub`가 이 사용자의 Apple 계정과 같을 때만 `/auth/revoke`로 철회해요.
4. 그다음 기존 순서대로 사진 → `delete_my_account`로 지워요. **철회가 실패해도 탈퇴는 이어가고**, 화면에 "Apple 연결은 끊지 못했어요"와 직접 끊는 방법(아이폰 설정 › 내 이름 › 로그인 및 보안 › Apple로 로그인, 또는 appleid.apple.com › 로그인 및 보안 › Apple로 로그인)을 보여 줘요. "Apple 확인 없이 탈퇴"도 고를 수 있어요. 값을 받지 못했거나 철회가 실패하면 "Apple로 다시 확인"으로 한 번 더 할 수 있어요.
5. 서버 설정이 없으면(아래 2번 전) 설정 화면이 `GET /api/apple-revoke`로 `{ configured: false }`를 받아 Apple 확인 단계를 숨기고, 바로 탈퇴 + 직접 끊는 안내만 보여 줘요(헛걸음 막기). 확인 요청이 실패하면(네트워크 등) 단계를 그대로 보여요.
6. 웹 확인은 시작할 때의 세션 표지(access token 해시 앞 16자리)를 남겨, Apple 로그인으로 **새로 받은 세션**일 때만 확인한 것으로 봐요. Apple 화면에서 취소하고 `/auth?error=…`로 돌아오면 확인 표시와 돌아갈 경로를 지워요.

## 1. Apple Developer에서 확인할 값 (새로 만들 것은 없어요)

Apple Developer (https://developer.apple.com/account) › Certificates, Identifiers & Profiles. 로그인 설정 때(`docs/setup/login-providers.md` 3번) 만든 것을 그대로 써요.

1. **Team ID**: 오른쪽 위 10자리.
2. **Keys › `TripDiary Sign in with Apple`**: Key ID(10자리)를 확인해요. Sign in with Apple이 켜져 있고 Primary App ID가 `com.amatacompany.tripdiary`인지 봐요.
   - .p8 파일은 처음 만들 때 한 번만 받을 수 있어요. 잃어버렸으면 같은 설정으로 새 키를 만들고, Supabase Apple 비밀 값(로그인 안내 5번)도 새 키로 다시 만들어요.
3. **Identifiers › Services IDs › `com.amatacompany.tripdiary.web`**: Primary App ID가 `com.amatacompany.tripdiary`인지 봐요(같은 그룹이라 앱과 웹의 Apple 사용자 ID가 같아요).
4. **웹 재확인에 추가할 Return URL·도메인은 없어요.** 웹은 Supabase Apple 로그인을 그대로 쓰고, 그 콜백(`https://qseagikryciqrebujcfw.supabase.co/auth/v1/callback`)은 이미 등록돼 있어요.

Supabase › Authentication › Providers › Apple의 **Client IDs 첫 번째 값이 Services ID**(`com.amatacompany.tripdiary.web`)여야 해요. Supabase가 웹 로그인 때 첫 번째 값으로 Apple과 code를 바꾸기 때문이에요([supabase/auth provider/apple.go](https://github.com/supabase/auth/blob/master/internal/api/provider/apple.go)). 지금 값(`com.amatacompany.tripdiary.web,com.amatacompany.tripdiary`)이 맞아요.

## 2. Vercel 환경 변수 (Project › Settings › Environment Variables)

> **순서: 환경 변수를 먼저 넣고 → 다시 배포해요.** 값이 없는 동안에는 서버 함수가 `{ configured: false }`라고 답해서 화면이 Apple 확인 단계를 숨겨요. 값을 넣은 뒤 배포해야 단계가 나타나요.

서버 함수만 읽어요. 브라우저 번들에는 들어가지 않아요(`VITE_`로 시작하지 않아요). **Production**에만 넣어요.

| 이름 | 값 | Sensitive |
|---|---|---|
| `APPLE_TEAM_ID` | Team ID 10자리 | 켜요 |
| `APPLE_KEY_ID` | `TripDiary Sign in with Apple` 키의 Key ID 10자리 | 켜요 |
| `APPLE_PRIVATE_KEY` | .p8 파일 내용 전체(`-----BEGIN PRIVATE KEY-----`부터 `-----END PRIVATE KEY-----`까지). 여러 줄 그대로 붙여 넣어요. 한 줄로 넣어야 하면 줄바꿈을 `\n` 글자로 바꿔도 돼요 | 켜요 |
| `APPLE_SERVICES_ID` | `com.amatacompany.tripdiary.web` | 꺼도 돼요(공개 값) |
| `APPLE_BUNDLE_ID` | `com.amatacompany.tripdiary` | 꺼도 돼요(공개 값) |
| `SUPABASE_URL` | `https://qseagikryciqrebujcfw.supabase.co` (`VITE_SUPABASE_URL`과 같은 값) | 꺼도 돼요 |
| `SUPABASE_ANON_KEY` | Supabase 공개(anon/publishable) 키 (`VITE_SUPABASE_ANON_KEY`와 같은 값). service_role 키를 넣지 마세요 | 꺼도 돼요 |

- Sensitive로 저장하면 대시보드에서 다시 볼 수 없어요. 바꿀 때는 새 값으로 덮어써요.
- 값을 넣거나 바꾼 뒤에는 **다시 배포**해야 서버 함수가 새 값을 읽어요.
- 값이 하나라도 없으면 `GET /api/apple-revoke`가 `{ configured: false }`(어떤 값이 빠졌는지는 말하지 않아요)라서 화면은 Apple 확인 단계를 숨기고 바로 탈퇴 + 직접 끊는 안내를 보여요. POST는 `503 not_configured`로 답해요.
- 배포 뒤 확인: 브라우저에서 `https://tripdiary-ashy.vercel.app/api/apple-revoke`를 열면 `{"configured":true}`가 보여야 해요.
- Supabase secrets에는 넣을 것이 없어요(Supabase Edge Function을 쓰지 않아요).

## 3. Vercel Firewall rate limit

`/api/apple-revoke`는 부를 때마다 Supabase와 Apple을 불러요. 같은 곳에서 너무 많이 부르지 못하게 막아 두세요.

1. Vercel › Project › **Firewall** › Configure › **New Rule**.
2. 이름: `apple-revoke rate limit`. 조건 **Request Path** `equals` `/api/apple-revoke`.
3. 동작 **Rate Limit**: 기준 **IP Address**, **10분에 10회**(예시 값이에요. 정상 사용자는 탈퇴 때 한두 번만 불러요), 넘으면 **Deny**(429).
4. Save → Publish. 규칙은 다시 배포하지 않아도 바로 적용돼요.

서버 함수도 본문이 8KB를 넘으면 읽기 전에 `413 too_large`로 끊어요(Content-Length가 없으면 읽은 뒤 검사해요).

## 4. 배포와 확인

- 서버 함수 `api/apple-revoke.ts`(+ `api/_lib/`)가 `api/flight.ts`처럼 Vercel에 올라가야 해요(`.vercelignore`가 `/api`를 허용해요). `api/_lib/`는 밑줄로 시작해서 따로 주소가 생기지 않아요.
- 받는 출처는 운영 웹 `https://tripdiary-ashy.vercel.app`뿐이에요. 미리보기 주소·로컬 개발 서버에서는 철회가 실패하고(탈퇴는 됨) 안내 문구가 떠요.
- 아이폰 앱에서 code로 끊으려면 이 기능이 들어간 **새 iOS 빌드**가 필요해요(기능 이름 `auth.appleCode_v1`). 옛 빌드는 시스템 인증 창으로 Supabase Apple 로그인을 열어 같은 결과를 내요.
- 실제 확인(소유자 Apple 계정, TestFlight·운영 웹): Apple로 가입한 시험 계정으로 탈퇴 → 화면에 "Apple 연결도 끊었어요" → 아이폰 설정 › 내 이름 › 로그인 및 보안 › Apple로 로그인 목록에서 TripDiary가 사라졌는지 봐요. 다시 Apple로 가입하면 이름·이메일 공유 화면이 처음처럼 떠야 해요.
- 문제가 있으면 Vercel › Functions 로그에서 상태 코드만 봐요(서버는 토큰·Apple 응답 원문을 기록하지 않아요). 오류 이름: `origin`, `not_configured`, `unauthorized`, `invalid`, `too_large`, `not_apple`, `apple_mismatch`, `apple_failed`, `upstream`.

## 근거

- Apple: [Revoke tokens](https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens), [Generate and validate tokens](https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens)(code는 5분·한 번만, refresh token 확인도 id_token을 돌려줘요), [Creating a client secret](https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret), [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)(토큰이 없어도 탈퇴는 처리하고 수동 철회 안내).
- Supabase: PKCE 로그인 교환 응답에 `provider_refresh_token`을 담아요 — [external.go](https://github.com/supabase/auth/blob/master/internal/api/external.go)(flow state에 저장), [token.go](https://github.com/supabase/auth/blob/master/internal/api/token.go)(교환 때 돌려줌), [auth-js Session 타입](https://github.com/supabase/auth-js/blob/master/src/lib/types.ts).
- Expo: [expo-apple-authentication](https://docs.expo.dev/versions/latest/sdk/apple-authentication/) `AppleAuthenticationCredential.authorizationCode`.
- id_token을 토큰 주소에서 TLS로 직접 받으면 서명 대신 TLS 서버 확인을 쓸 수 있어요: [OpenID Connect Core 3.1.3.7](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation).
