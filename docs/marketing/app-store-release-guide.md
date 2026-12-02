# App Store 출시 방법 (iOS 1.0.0, 아이폰 전용)

> 2026-11-29 기준. 앱은 `mobile/`의 Expo 앱(운영 웹을 띄우는 WebView 껍데기 v1)이에요.
> 이미 있는 것: Apple 개발자 계정, App Store Connect 앱(ascAppId `6840331660`, `mobile/eas.json` submit), 번들 ID `com.amatacompany.tripdiary`, EAS에 저장된 iOS 서명(2026-11-28 iOS production 빌드 성공).
> 준비 파일: 등록 문구 `app-store-listing.md`, 개인정보 답변 `app-store-privacy.md`, 스크린샷 `app-store-assets/`.

## 0. 먼저 정할 것 (심사 위험)

1. **최소 기능(지침 4.2)**: 웹사이트를 감싸기만 한 앱은 거절될 수 있어요. iOS v1에서 앱만의 기능은 안전 영역 화면, 오프라인·오류 복구, 외부 링크 처리, 시작 오류 화면 정도예요. 안드로이드처럼 사진 위치 권한 같은 네이티브 기능이 아직 iOS에 없어요. **거절되면** 사진 보관함 연결(위치 포함)이나 알림 같은 네이티브 기능을 붙여 다시 내요.
2. **로그인 서비스(지침 4.8)**: 웹 화면에 "구글로 로그인" 버튼이 보이면 "Apple로 로그인"도 요구될 수 있어요. 앱에서는 구글 버튼을 눌러도 안내만 나오지만 버튼 자체는 보여요. **권장**: 앱 안에서는 구글 버튼을 숨겨요(웹·앱 연결 약속이 필요해서 `docs/PLATFORMS.md` §5에 먼저 적고 해요).
3. **사진 위치(iOS)**: iOS는 웹 화면의 사진 고르기에서 GPS를 뺄 수 있어요(확인 안 됨). 그래서 iOS 문구에는 "위치로 자동 정리"를 약속하지 않았어요.
4. **계정 삭제(지침 5.1.1(v))**: 설정 › 계정·보안 › 회원탈퇴로 충족해요.

## 1. 빌드 (제가 할 수 있어요)

```bash
eas build --platform ios --profile production --non-interactive
```

- main 커밋으로만 만들어요(`docs/PLATFORMS.md` §4). 버전 번호(buildNumber)는 EAS가 올려요(`appVersionSource: remote`, `autoIncrement`).
- 출시 태그(예: `app-v1.0.0-beta.2`)는 이 환경에서 푸시가 막혀서 GitHub Releases나 노트북에서 달아요.

## 2. TestFlight에 올리기

```bash
eas submit --platform ios --profile production --latest
```

- **App Store Connect API 키**가 EAS에 있어야 해요. 없으면 소유자가 한 번 등록해요: App Store Connect › 사용자 및 액세스 › 통합 › App Store Connect API › 키 만들기(권한 "App Manager") → .p8 파일을 expo.dev › 프로젝트 › Credentials › iOS › App Store Connect API Key에 올려요. 키 파일과 값은 채팅에 붙여 넣지 않아요.
- 올라가면 10~30분 처리 뒤 TestFlight에 보여요. **내부 테스터**(App Store Connect 사용자, 최대 100명)는 심사 없이 바로 설치해요. 외부 테스터는 베타 심사가 필요해요.
- 수출 규정 질문은 `ITSAppUsesNonExemptEncryption: false`로 이미 답해 두어 다시 묻지 않아요.

## 3. App Store Connect 채우기

| 화면 | 넣을 것 | 파일 |
|---|---|---|
| 앱 정보 | 이름, 부제, 카테고리(여행 / 보조: 라이프스타일), 콘텐츠 권한, 연령 등급 설문 | `app-store-listing.md` §1·§6·§7 |
| 앱 정보 › 개인정보 처리방침 URL | https://tripdiary-ashy.vercel.app/privacy | 수정판 운영 반영 뒤 |
| 가격 및 사용 가능 여부 | 무료, 출시 국가(대한민국부터) | — |
| 앱 개인정보 보호 | 데이터 유형 답변 | `app-store-privacy.md` |
| 버전 페이지 › 스크린샷 | 6.9인치(1320×2868) 필수. 6.5인치(1284×2778)는 선택 | `app-store-assets/` |
| 버전 페이지 › 문구 | 프로모션 텍스트, 설명, 키워드, 지원 URL, 마케팅 URL, 저작권(예: "2026 AMATA company") | `app-store-listing.md` §2~§5·§9 |
| 버전 페이지 › 빌드 | TestFlight에 올라간 빌드 선택 | — |
| 앱 심사 정보 | 연락처(이름·전화·이메일), 심사 메모, 데모 계정(로그인 기능을 보여 주려면) | `app-store-listing.md` §8 |
| 버전 출시 | "수동으로 출시" 권장(승인 뒤 직접 출시) | — |

## 4. 심사 제출

1. 버전 페이지 오른쪽 위 **심사에 추가** → **심사에 제출**.
2. 보통 1~3일. 거절되면 해결 센터 메시지에 답하거나 고쳐서 다시 내요. 거절 사유는 그대로 공유해 주시면 대응안을 만들게요.

## 5. 소유자만 할 수 있는 것

- 정해진 값: 지원 URL https://tripdiary-ashy.vercel.app/support, 문의 이메일 amatacop@gmail.com. 데모 계정은 필요 없어요(심사자가 Apple로 로그인).
- App Store Connect API 키 등록(위 2번), 심사 연락처, 문의 이메일(처리방침 §5와 같게), 출시 태그.
- 개인정보 처리방침 수정판 운영 반영 허락("main 반영").
