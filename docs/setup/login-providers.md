# 외부 계정 로그인 등록 안내 (구글·카카오·Apple) — 소유자용

> 2026-11-30. 로그인 개편(`feat/login-external`)에 필요한 바깥 설정이에요. 코드는 제가 만들고, 아래 사이트 등록은 소유자 계정으로만 할 수 있어요.
> **키·비밀 값은 채팅에 붙여 넣지 마세요.** 값은 바로 Supabase 대시보드 입력란에 넣어요.
> 근거: Supabase 공식 문서 [Kakao](https://supabase.com/docs/guides/auth/social-login/auth-kakao) · [Apple](https://supabase.com/docs/guides/auth/social-login/auth-apple) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## 공통 값

| 이름 | 값 |
|---|---|
| Supabase 프로젝트 | `tripdiary` (ref `qseagikryciqrebujcfw`, 서울) |
| Supabase 콜백 주소 (각 제공자에 등록) | `https://qseagikryciqrebujcfw.supabase.co/auth/v1/callback` |
| 웹 주소 | `https://tripdiary-ashy.vercel.app` |
| 앱 복귀 주소 | `tripdiary://auth` (운영 앱), `tripdiary-test://auth` (GitHub 테스트 앱) |
| 앱 번들·패키지 | `com.amatacompany.tripdiary` (테스트 앱 `com.amatacompany.tripdiary.test`) |

## 1. Supabase (먼저)

대시보드 › 프로젝트 `tripdiary` › Authentication

1. **URL Configuration › Redirect URLs**에 두 줄을 **추가**해요(기존 줄은 지우지 않아요).
   - `tripdiary://auth`
   - `tripdiary-test://auth`
2. **Sign In / Providers**
   - **Google**: 이미 켜져 있어요. 그대로 둬요.
   - **Kakao**, **Apple**: 아래 2·3번에서 만든 값으로 켜요.
   - **Email**: 운영에 이메일 가입자가 0명이에요(2026-11-30 확인). 새 화면이 운영에 나간 뒤 꺼요(그전에는 켜 둬도 화면에서 쓰지 않아요).

## 2. 카카오 (Kakao Developers, https://developers.kakao.com)

1. **내 애플리케이션 › 애플리케이션 추가하기**: 앱 이름 `TripDiary`, 회사명(개인이면 본인 이름).
2. **앱 설정 › 앱 › 일반 › 비즈니스 정보**를 채워 **비즈 앱으로 전환**해요(개인은 본인 인증). 이메일(`account_email`) 동의항목은 비즈 앱에서만 열려요.
3. **앱 설정 › 앱 › 플랫폼 키**(또는 앱 키)에서 **REST API 키**를 확인해요 → Supabase Kakao의 **Client ID**.
4. 같은 화면의 **카카오 로그인 Redirect URI**에 공통 값의 Supabase 콜백 주소를 넣어요.
5. **플랫폼 › Web**: 사이트 도메인에 `https://tripdiary-ashy.vercel.app` 추가.
6. **제품 설정 › 카카오 로그인**: 사용 설정 ON.
7. **카카오 로그인 › 보안 › Client Secret**: 코드 생성 → **활성화 상태: 사용함** → Supabase Kakao의 **Client Secret**.
8. **카카오 로그인 › 동의항목**: 닉네임(`profile_nickname`) 필수, 프로필 사진(`profile_image`) 선택, 카카오계정(이메일, `account_email`) 필수(비즈 앱 전환 뒤).
9. Supabase › Providers › **Kakao** 켜기 → Client ID·Client Secret 넣고 저장.

- 동의항목이 Supabase가 요청하는 범위와 다르면 카카오 화면에 `KOE205` 오류가 나요. 그때 동의항목을 다시 확인해요.
- 안드로이드·iOS 플랫폼 등록과 키 해시는 지금 필요 없어요(앱도 브라우저 로그인 창을 써요).

## 3. Apple (웹 + 아이폰, 안드로이드는 쓰지 않음)

Apple Developer (https://developer.apple.com/account) › Certificates, Identifiers & Profiles

1. **Team ID** 확인(오른쪽 위, 10자리).
2. **Identifiers › App IDs › `com.amatacompany.tripdiary`** → Capabilities에서 **Sign In with Apple** 체크 → 저장. (아이폰 앱 안의 Apple 로그인 시트용. 다음 iOS 빌드 때 EAS가 프로필을 새로 받아요.)
3. **Identifiers › ⊕ › Services IDs**: 설명 `TripDiary Web`, 식별자 예 `com.amatacompany.tripdiary.web` → 만든 뒤 **Sign In with Apple › Configure**
   - Primary App ID: `com.amatacompany.tripdiary`
   - Domains: `qseagikryciqrebujcfw.supabase.co`
   - Return URLs: 공통 값의 Supabase 콜백 주소
4. **Keys › ⊕**: 이름 `TripDiary Sign in with Apple`, **Sign in with Apple** 체크 → Configure에서 Primary App ID 선택 → 등록 → **.p8 파일 내려받기(한 번만 받을 수 있어요)**. Key ID를 적어 둬요.
5. Supabase › Providers › **Apple**
   - **Client IDs**: `com.amatacompany.tripdiary.web,com.amatacompany.tripdiary` (웹 Services ID와 아이폰 번들 ID를 쉼표로)
   - **Secret Key (for OAuth)**: Team ID·Key ID·Services ID·.p8로 만든 비밀 값. Supabase Apple 문서의 생성 도구로 만들어요. .p8 내용은 채팅에 붙이지 마세요.
6. **6개월마다 5번의 비밀 값을 다시 만들어야 해요.** 놓치면 웹 Apple 로그인이 멈춰요(아이폰 앱의 네이티브 로그인은 계속 돼요). 달력에 반복 알림을 넣어 주세요.

## 4. 구글 (이미 운영 중)

Google Cloud Console 프로젝트 `tripdiary-515908` › API 및 서비스 › 사용자 인증 정보 › 웹 클라이언트 "TripDiary Web"

- **승인된 리디렉션 URI**에 공통 값의 Supabase 콜백 주소가 있는지만 확인해요. 바꿀 것은 없어요.
- 안드로이드·iOS용 OAuth 클라이언트와 SHA-1 지문은 **지금 필요 없어요.** 앱은 시스템 로그인 창(브라우저)으로 구글 로그인을 해서 웹 클라이언트를 그대로 써요. 나중에 네이티브 구글 로그인으로 바꿀 때 지문을 뽑아 드릴게요.

## 5. 끝나면 알려 주세요

- "카카오 등록 끝", "Apple 등록 끝"처럼 알려 주시면 미리보기에서 실제 계정으로 로그인 시험을 해요.
- 막히는 화면이 있으면 그 화면을 찍어 보내 주세요(키 값이 보이면 가려 주세요).
