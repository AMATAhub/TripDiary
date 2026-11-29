# Google Play 사진 및 동영상 권한 신고서 (초안)

확인일: 2026-11-29. **아직 제출하지 않았어요.** 제출 전에 아래 "먼저 정할 것"부터 읽어 주세요.

## 먼저 정할 것: 이 신고서는 거절될 가능성이 커 보여요

아래는 정책 원문을 읽고 내린 판단이에요. Google의 답변은 아니에요.

| 이유 | 근거 |
|---|---|
| 허용 대상은 갤러리 앱처럼 폭넓은 접근이 핵심인 앱, 또는 사진 선택 도구가 기술적으로 부족한 앱이에요. TripDiary는 사용자가 고른 사진만 읽어요 | [고객센터](https://support.google.com/googleplay/android-developer/answer/16935362?hl=ko) |
| 권한을 거절해도 사진은 올라가고 위치만 빠져요. "핵심 기능에 꼭 필요하다"는 주장이 약해져요 | `mobile/src/photoPermission.tsx` |
| 새 기기에서는 사진 선택 도구도 위치를 요청할 수 있어요(SDK 확장 23 이상, 사용자가 거절할 수 있음) | [안드로이드 문서](https://developer.android.com/reference/kotlin/androidx/photopicker/activity/PickVisualMediaRequest.Builder) |

심사에는 몇 주가 걸릴 수 있고, 그동안 새 앱이나 업데이트가 게시 대기에 머물러요([권한 선언 안내](https://support.google.com/googleplay/android-developer/answer/9214102?hl=ko)). 내부·비공개 테스트 트랙도 신고 대상이라 **비공개 테스트 14일의 시작이 밀릴 수 있어요.**

| 안 | 내용 | 얻는 것 | 잃는 것 |
|---|---|---|---|
| A | 권한을 두고 신고서 제출 | 지금 시험한 위치 읽기 그대로 | 거절·지연 위험 |
| B | `READ_MEDIA_IMAGES`를 빼고 사진 선택 도구 + 위치 요청 | 신고서가 필요 없어요 | `mobile/` 네이티브 개발과 웹↔앱 연결 메시지 추가. 지원하지 않는 기기는 위치 없음. Jetpack 라이브러리는 알파(1.0.0-alpha03) |
| C | 첫 출시는 권한만 빼기 | 테스트를 바로 시작 | Android에서 사진 위치가 빠질 수 있어요 |

추천: **C로 비공개 테스트를 시작하고 B를 따로 만들어요.**
`ACCESS_MEDIA_LOCATION`만 남겨도 위치가 유지되는지는 확인하지 못했어요. 실기기 시험이 필요해요.

## 신고서 여는 방법

1. <https://play.google.com/console> 에 개발자 계정으로 로그인해요.
2. TripDiary 앱을 골라요.
3. 권한이 든 App Bundle(`.aab`)을 테스트 트랙에 올려요. 올리기 전에는 신고 항목이 안 보일 수 있어요.
4. 왼쪽 메뉴 **모니터링 및 개선 > 정책 및 프로그램 > 앱 콘텐츠**로 가요(영어: Monitor and improve > Policy and programs > App content).
5. **확인 필요** 탭에서 **사진 및 동영상 권한** 항목의 **선언 시작**을 눌러요.
6. 아래 문안을 붙여 넣고 저장한 뒤, **게시 개요**에서 검토를 위해 보내요.

## 양식에 대해 확인한 것과 못 한 것

- 내려받는 공식 양식 파일은 찾지 못했어요. 신고서는 Play Console 안의 입력 화면이에요.
- 로그인해야 보이는 화면이라 칸 이름과 글자 수 제한은 직접 확인하지 못했어요.
- 제3자 안내에는 [읽기 권한별 입력 칸](https://help.kajabi.com/en/articles/17175458-google-photo-and-video-permissions-declaration-instructions)이 있다고 나와요. 검색 결과의 다른 제3자 안내(Passion.io)는 250자 이하라고 해요. 그래서 짧은 문안은 250자 안으로 맞췄어요.
- `READ_MEDIA_VIDEO`는 `mobile/app.json`에서 막아 뒀어요. 동영상 칸이 보이면 올린 번들의 권한을 확인해요.

## 1. READ_MEDIA_IMAGES 칸 (250자 이내)

**영어 (이쪽을 제출하는 것을 권해요)**

```text
Users pick trip photos; the app reads their GPS to draw the travel route. The Android Photo Picker removes GPS by default and its location opt-in needs SDK extension 23+, so other devices lose it. We never scan the library or upload photo files.
```

**한국어**

```text
사용자가 고른 여행 사진의 촬영 위치(GPS)로 여행 길을 그려요. Android 사진 선택 도구는 기본으로 위치를 지우고, 위치 요청 기능은 SDK 확장 23 이상에서만 돼서 다른 기기는 위치가 빠져요. 사진 보관함을 훑거나 사진 파일을 업로드하지 않아요.
```

## 2. 추가 설명 (긴 칸, 이의 신청, 심사 답장용)

**English**

```text
App: TripDiary, a travel planner and diary.

Feature that needs the permission: when users add photos from a trip, TripDiary reads the capture time and GPS location stored in the photos they selected, and rebuilds the route and the places they visited.

Why the system picker is not sufficient today: the Android Photo Picker redacts location metadata by default. The option to request location metadata is available only on devices with SDK extension 23 or higher, and is ignored elsewhere. In our test on a Galaxy S24 (Android 17), photos chosen through the in-app file input kept GPS when the app held READ_MEDIA_IMAGES and ACCESS_MEDIA_LOCATION.

How we limit access:
- We explain the purpose in the app before showing the system permission dialog.
- We read only the photos the user selects. We never list or scan the photo library.
- Photo location and capture time are read on the device. Photo files are not uploaded to our servers.
- We do not request video or audio access.
- If the user declines, photos can still be added; only the location is missing.
```

**한국어**

```text
앱: TripDiary, 여행 계획·기록 앱이에요.

권한이 필요한 기능: 사용자가 여행 사진을 넣으면, 고른 사진에 담긴 촬영 시각과 위치(GPS)를 읽어 다녀온 길과 머문 곳을 다시 그려요.

지금 시스템 선택 도구로 부족한 이유: Android 사진 선택 도구는 기본으로 위치 정보를 지워요. 위치 정보 요청은 SDK 확장 23 이상 기기에서만 되고, 그 밖의 기기에서는 무시돼요. Galaxy S24(Android 17) 시험에서는 READ_MEDIA_IMAGES와 ACCESS_MEDIA_LOCATION 권한이 있을 때 앱 안 파일 선택으로 고른 사진에 위치가 남았어요.

접근을 줄이는 방법:
- 시스템 권한 창을 띄우기 전에 앱에서 목적을 설명해요.
- 사용자가 고른 사진만 읽어요. 사진 보관함을 목록으로 읽거나 훑지 않아요.
- 촬영 위치와 시각은 기기에서 읽어요. 사진 파일은 서버에 올리지 않아요.
- 동영상·오디오 권한은 요청하지 않아요.
- 거절해도 사진은 넣을 수 있고 위치만 빠져요.
```

## 3. 스토어 설명에 넣을 문장

정책상 권한을 쓰는 기능은 스토어 등록정보에 드러나 있어야 해요. 설명 앞부분에 넣어요.

- 영어: `Add your trip photos and TripDiary uses the location saved in them to rebuild your travel route and the places you visited.`
- 한국어: `여행 사진을 넣으면 사진에 담긴 촬영 위치로 다녀온 길과 머문 곳을 다시 그려 줘요.`

## 4. 시연 영상 순서 (요청받으면)

1. 앱을 열고 사진 권한 안내를 보여 준 뒤 **허용하기**를 눌러요.
2. 위치가 담긴 사진 3~5장을 골라 넣어요.
3. 사진 위치로 그린 길과 머문 곳을 보여 줘요.
4. 권한을 거절한 상태에서도 사진이 들어가고 위치만 빠지는 것을 보여 줘요.

YouTube 일부 공개 링크로 준비해요. 실제 개인 사진 대신 시험용 사진을 써요.

## 5. 제출 전에 고칠 것

- [ ] **권한을 묻는 때**: 지금은 첫 화면이 열린 직후에 물어요. 정책은 사용하는 순간(맥락 안)에 묻도록 해요. 사진 넣기를 누를 때 묻게 바꾸는 게 좋아요.
- [ ] **개인정보처리방침**: 운영 `/privacy`는 아직 "서버 수집이 없어요" 문구예요. 로그인·클라우드 동기화(`supabase/README.md`)에 맞춘 문구는 브랜치 `feat/privacy-account-deletion-2026-11-29`의 `src/features/legal/index.tsx`에 있어요. main에 합쳐 배포하고 문의 경로 같은 빈 값을 채워야 해요. 이용약관 §1의 "계정과 서버 없이" 문장은 그대로예요.
- [ ] 문안의 "서버에 올리지 않아요", "훑지 않아요"가 제출하는 빌드에서도 맞는지 다시 확인해요.
- [ ] 제출하는 `.aab`의 최종 권한 목록을 확인해요.

## 출처

- [사진 및 동영상 권한 고객센터](https://support.google.com/googleplay/android-developer/answer/16935362?hl=ko) · [영어](https://support.google.com/googleplay/android-developer/answer/16935362?hl=en)
- [민감한 정보에 액세스하는 권한 정책](https://support.google.com/googleplay/android-developer/answer/16558241?hl=ko)
- [앱 사용 권한 선언하기](https://support.google.com/googleplay/android-developer/answer/9214102?hl=ko)
- [앱 콘텐츠 페이지](https://support.google.com/googleplay/android-developer/answer/9859455?hl=ko)
- [MediaStore.EXTRA_REQUEST_LOCATION_METADATA_ACCESS](https://developer.android.com/reference/android/provider/MediaStore#EXTRA_REQUEST_LOCATION_METADATA_ACCESS)
- [photopicker 릴리스 노트](https://developer.android.com/jetpack/androidx/releases/photopicker)
