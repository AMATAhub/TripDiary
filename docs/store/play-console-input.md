# Play Console 입력표

확인일: 2026-11-29. **아직 아무것도 입력하거나 제출하지 않았어요.**

원본: GitHub 브랜치 `docs/play-store-2026-11-29`(커밋 `a0ed3d4`)의 `docs/marketing/`. 이 표는 원본을 코드·운영 사이트·공식 안내와 맞춰 보고 고칠 곳을 적은 거예요.

## 0. 검토 요청 전에 막힌 것

| 항목 | 지금 상태 | 필요한 일 |
|---|---|---|
| 개인정보처리방침 주소 | 운영 `/privacy`가 아직 "지금은 서버 수집이 없어요"예요 | 고친 문구는 브랜치 `feat/privacy-account-deletion-2026-11-29`에 있어요. main에 합쳐 배포해야 해요 |
| 계정 삭제 웹 주소 | 원본의 `/settings?tab=security`는 로그인 전에 **회원탈퇴가 안 보여요**. 새 `/account-deletion` 페이지는 만들었지만 브랜치 `feat/privacy-account-deletion-2026-11-29`에만 있어요 | main에 합쳐 배포한 뒤 그 주소를 써요 |
| 문의 이메일 | 없어요 | 소유자가 정해요(처리방침, 삭제 페이지, 스토어 연락처 공통) |
| 삭제 페이지의 빈 값 | 요청 처리 기간, 접속 기록·백업 보관 기간 | 소유자가 정해요 |
| 법률 검토 | 처리방침에 "초안" 표시가 있어요 | 소유자가 정해요 |

## 1. 데이터 보안

| 질문 | 답 |
|---|---|
| 필수 사용자 데이터를 수집·공유하나요 | 예 |
| 전송 중 암호화 | 예 |
| 계정 생성 방법 | **사용자 이름 및 비밀번호**만 |
| 데이터 삭제 요청 가능 | 예 |
| 계정 삭제 주소 | 배포 뒤 `https://tripdiary-ashy.vercel.app/account-deletion` |

데이터 유형은 모두 "공유 아니요", 로그인이나 직접 동작할 때만 생기므로 "선택"이에요.

| 데이터 유형 | 수집 | 목적 | 원본과 다른 점 |
|---|---|---|---|
| 개인 정보 › 이메일 주소 | 예 | 계정 관리 | |
| 개인 정보 › 이름 | 예 | 앱 기능, 계정 관리 | |
| 개인 정보 › 사용자 ID | **예** | 계정 관리, 앱 기능 | **원본에 빠졌어요.** 계정 ID가 해당해요 |
| 위치 › 대략적인 위치 | 예(보수적) | 앱 기능 | |
| 위치 › 정확한 위치 | 아니요 | | 사진 GPS와 현재 위치는 보내지 않아요 |
| 앱 활동 › 기타 사용자 제작 콘텐츠 | 예 | 앱 기능 | |
| 금융 정보 › 기타 금융 정보 | **판단 필요**(신고 권장) | 앱 기능 | 원본은 아니요. 경비·정산이 동기화되고, 공식 예시에 "채무"가 있어요 |
| 앱 활동 › 인앱 검색 기록 | **판단 필요**(신고 권장) | 앱 기능 | 검색어가 Google 또는 OpenStreetMap으로 가요. 일시 처리여도 양식에는 답해야 해요 |
| 사진 및 동영상 › 사진 | 예(프로필 동기화가 운영에 올라간 뒤) | 앱 기능 | 로그인하고 고른 프로필 사진 1장만이에요. 여행 사진은 보내지 않아요 |
| 앱 상호작용, 진단, 기기 ID | 아니요 | | |

## 2. 정부·금융·건강 앱

해당 없음.

## 3. 사진 및 동영상 권한

칸이 250자 이내면(제3자 안내 기준) 이 문구를 써요.

```text
Users pick trip photos; the app reads their GPS to draw the travel route. The Android Photo Picker removes GPS by default and its location opt-in needs SDK extension 23+, so other devices lose it. We never scan the library or upload photo files.
```

긴 칸이면 원본(`play-photo-permission-declaration.md`)에 아래 세 곳을 바꿔 넣어요.

**핵심 기능** (원본의 "cannot tell"을 "cannot automatically tell"로)

```text
TripDiary is a travel planner and diary. Its core feature, "Build a trip from photos", turns the photos a user took on a trip into a day-by-day travel route: the app reads each selected photo's capture time and capture location (EXIF date/time and GPS) on the device, groups the photos into the places the user stayed, orders them on the trip's days, and draws the route on an illustrated trip map and in the diary. Without the capture location, the app cannot automatically tell which place a photo belongs to, so the route and place grouping — the main value of the diary — cannot be built.
```

**선택 창이 부족한 이유** (원본의 "always removed"는 새 위치 요청 옵션이 있어 사실과 달라요)

```text
We tested the Android Photo Picker on a Galaxy S24 (Android 17). With our test request, the returned photos had their GPS location metadata removed (the GPS tags were present but zeroed), even when our app held ACCESS_MEDIA_LOCATION. The newer picker option to request location metadata is available only on devices with SDK extension 23 or higher, and our current version does not use it. The capture location is required for our core feature, and on devices without that option the Photo Picker cannot provide it. With READ_MEDIA_IMAGES (or the user-selected partial access READ_MEDIA_VISUAL_USER_SELECTED) together with ACCESS_MEDIA_LOCATION, the same photos keep their original GPS data, and the feature works.

We keep access to a minimum:
- The app only reads photos the user explicitly selects in the file chooser when adding photos to a trip. It does not scan, index or upload the photo library in the background.
- Users can choose "Allow limited access" (selected photos only); the feature still works with that choice.
- The permission is requested only after an in-app explanation, and the app remains fully usable if the user declines (photos can still be added without location; the user picks the places manually).
- Photo files and GPS coordinates are processed on the device and are not sent to our servers.
```

**사용 빈도** (출시 전이라 사용자의 행동처럼 쓰지 않아요)

```text
Adding trip photos is a repeated, central activity by design: users can add photos every day during a trip (from the "Today" card) and again after the trip to fill the diary. It is not a one-time action such as setting a profile picture.
```

거절될 위험은 [신고서 초안](play-photo-permission.md)에 적었어요.

## 4. 스토어 등록정보

| 칸 | 넣을 것 |
|---|---|
| 앱 이름 | A안 `TripDiary: 여행 계획·사진 기록` |
| 간단한 설명 | 1번 `여행 일정은 가볍게 짜고, 사진은 모아서 여행 지도로 남겨요` |
| 자세한 설명 | `play-store-listing.md` §3. 아래 한 줄은 빼요 |
| 카테고리 | 여행 및 지역정보 |
| 새로운 기능 | 원본 §7 |
| 아이콘 | `play-assets/app-icon-512.png` (512×512 확인) |
| 대표 그래픽 | `play-assets/feature-graphic-1024x500.png` (크기 확인) |
| 휴대전화 스크린샷 | `screenshot-01` ~ `08` (모두 1080×1920 확인) |

자세한 설명에서 뺄 줄이에요. 앱 코드에서 `blob:` 내려받기를 처리하는 부분을 찾지 못했어요. 실기기에서 되면 다시 넣어요.

```text
- 설정에서 기록을 JSON으로, 사진까지 ZIP으로 내려받고 다시 가져올 수 있어요.
```

그래픽에 대해 만든 세션이 남긴 확인 사항이에요.

- 아이콘과 로고는 확정 전이에요.
- 1번 화면의 루브르 사진은 출처 표기가 필요한 라이선스인데 화면에 출처가 없어요.
- 웹에서 찍은 화면이라 6번에 "마우스를 올리거나"라는 문구가 보여요.

## 입력 원칙

임시 저장까지만 하고, **게시 개요의 "검토를 위해 보내기"는 소유자 확인 뒤에** 눌러요.
