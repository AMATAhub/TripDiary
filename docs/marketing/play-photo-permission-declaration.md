# Google Play — 사진 및 동영상 권한 신고서 초안 (안드로이드 1.0.0)

> 초안이에요. Play Console › 앱 콘텐츠 › "사진 및 동영상 권한"에 붙여 넣기 전에 소유자가 확인해요.
> 심사는 영어 문구를 함께 내면 더 빨리 읽혀서, 칸마다 영어 원문과 한국어 뜻을 같이 둬요.
> 근거: 실기기 시험(2026-11-29, Galaxy S24·Android 17, 브랜치 `app/photo-location-lab`), 코드(`mobile/app.json`, `mobile/src/photoPermission.tsx`, `src/platform/exif.ts`, `src/data/supabase/sync.ts`), 정책 https://support.google.com/googleplay/android-developer/answer/16558241

## 0. 앱이 요청하는 권한 (매니페스트, `npx expo config --type introspect` 기준)

| 권한 | 쓰는 곳 |
|---|---|
| `READ_MEDIA_IMAGES` | 안드로이드 13 이상에서 사진 접근. 사용자가 "일부 사진만 허용"을 고를 수 있어요 |
| `READ_MEDIA_VISUAL_USER_SELECTED` | 안드로이드 14 이상 "일부 사진만 허용" |
| `ACCESS_MEDIA_LOCATION` | 고른 사진에 담긴 촬영 위치(EXIF GPS)를 지우지 않고 읽기 |
| `READ_EXTERNAL_STORAGE` (maxSdk 32) | 안드로이드 12 이하 사진 접근 |

요청하지 않는 권한: `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, 카메라, 마이크, 현재 위치(FINE·COARSE·BACKGROUND). 매니페스트에서 빼 두었어요.

## 1. 앱의 핵심 기능 (Core functionality)

**영어 (제출용)**

> TripDiary is a travel planner and diary. Its core feature, "Build a trip from photos", turns the photos a user took on a trip into a day-by-day travel route: the app reads each selected photo's capture time and capture location (EXIF date/time and GPS) on the device, groups the photos into the places the user stayed, orders them on the trip's days, and draws the route on an illustrated trip map and in the diary. Without the capture location, the app cannot tell which place a photo belongs to, so the route and place grouping — the main value of the diary — cannot be built.

**한국어 뜻**

> TripDiary는 여행 계획·다이어리 앱이에요. 핵심 기능 "사진으로 여행 만들기"는 사용자가 여행에서 찍은 사진으로 날짜별 여행 길을 만들어요. 고른 사진마다 촬영 시각과 촬영 위치(EXIF 날짜·시간, GPS)를 기기 안에서 읽어, 머문 장소별로 묶고 여행 날짜에 맞춰 순서를 정한 뒤 손그림 여행 지도와 다이어리에 길을 그려요. 촬영 위치가 없으면 사진이 어느 장소의 것인지 알 수 없어서, 다이어리의 핵심인 길과 장소 묶음을 만들 수 없어요.

## 2. 시스템 사진 선택 창으로는 부족한 이유 (Why the photo picker is not sufficient)

**영어 (제출용)**

> We tested the Android Photo Picker on a Galaxy S24 (Android 17). Photos returned by the Photo Picker always have their GPS location metadata removed (the GPS tags are present but zeroed), even when our app holds ACCESS_MEDIA_LOCATION. The capture location is required for our core feature, so the Photo Picker alone cannot provide it. With READ_MEDIA_IMAGES (or the user-selected partial access READ_MEDIA_VISUAL_USER_SELECTED) together with ACCESS_MEDIA_LOCATION, the same photos keep their original GPS data, and the feature works.
>
> We keep access to a minimum:
> - The app only reads photos the user explicitly selects in the file chooser when adding photos to a trip. It does not scan, index or upload the photo library in the background.
> - Users can choose "Allow limited access" (selected photos only); the feature still works with that choice.
> - The permission is requested only after an in-app explanation, and the app remains fully usable if the user declines (photos can still be added without location; the user picks the places manually).
> - Photos are analysed on the device. If the user signs in, a downscaled copy of each trip photo and its details (including the location in the photo) are stored in private account storage that only the user can read, so their diary looks the same on all their devices. The user can turn this off in Settings.

**한국어 뜻**

> Galaxy S24(Android 17)에서 안드로이드 사진 선택 창(Photo Picker)을 시험했어요. 사진 선택 창이 넘겨주는 사진은 앱에 ACCESS_MEDIA_LOCATION이 있어도 GPS 위치 정보가 항상 지워졌어요(GPS 칸은 있지만 값이 0). 핵심 기능에 촬영 위치가 꼭 필요해서 사진 선택 창만으로는 할 수 없어요. READ_MEDIA_IMAGES(또는 일부 사진만 허용하는 READ_MEDIA_VISUAL_USER_SELECTED)와 ACCESS_MEDIA_LOCATION을 함께 받으면 같은 사진의 원래 GPS가 남아서 기능이 동작해요.
>
> 접근은 최소로 해요.
> - 여행에 사진을 넣을 때 사용자가 파일 선택 창에서 직접 고른 사진만 읽어요. 사진 보관함을 백그라운드에서 훑거나 색인하거나 올리지 않아요.
> - 사용자는 "일부 사진만 허용"을 고를 수 있고, 그래도 기능이 동작해요.
> - 앱 안에서 먼저 설명한 뒤에만 권한을 요청하고, 거절해도 앱을 그대로 쓸 수 있어요(사진은 위치 없이 넣고 장소는 직접 골라요).
> - 사진 분석은 기기 안에서 해요. 로그인하면 줄인 여행 사진과 사진 정보(촬영 위치 포함)를 본인만 볼 수 있는 계정 저장소에 저장하고, 설정에서 끌 수 있어요.

## 3. 자주 쓰는 기능인지 (frequency)

Play 정책은 "가끔·한 번만 쓰는 사진 접근"이면 사진 선택 창을 쓰라고 해요. 신고서에 이렇게 적어요.

> Adding trip photos is a repeated, central activity: users add photos during every trip (daily, from the "Today" card) and after the trip to fill the diary. It is not a one-time action such as setting a profile picture.

뜻: 여행 사진 넣기는 반복되는 핵심 활동이에요. 여행마다(여행 중에는 '오늘' 카드에서 매일, 다녀온 뒤에는 다이어리를 채우려고) 사진을 넣어요. 프로필 사진처럼 한 번 쓰는 기능이 아니에요.

## 4. 심사용 영상 (요구되면)

1분 안쪽 화면 녹화를 준비해요.
1. 앱 첫 실행 → 사진 권한 안내 "사진 위치로 여행 길을 그려요" → 허용하기 → "일부 사진만 허용"
2. 다이어리 › 지난 여행 기록하기 › 사진으로 여행 만들기 → 사진 고르기 → 위치가 있는 사진 여러 장
3. 미리보기에서 장소별로 묶인 흐름과 지도 → 저장 → 다이어리에 길이 그려진 화면

## 5. 데이터 보안 양식에 맞춰야 할 사실 (같이 확인)

- 사진 분석은 기기 안에서 해요. 로그인했을 때만(2026-12-23부터, 설정에서 끌 수 있어요) 줄인 여행 사진과 촬영 시각·위치(GPS)·기종·메모를 본인만 읽는 계정 저장소에 저장해요(`src/data/supabase/photoSync.ts`). 프로필 사진 1장은 위치 정보를 지우고 저장해요. 데이터 보안 양식에는 "사진"과 "정확한 위치"를 수집으로 적어요.
- 로그인해서 동기화를 켜면, 여행 기록(일정, 방문 기록의 장소 이름·날짜·시간, 다이어리 글)이 서버(Supabase)에 저장돼요. 사진으로 만든 **방문 기록의 장소 이름**도 여기에 들어가요. 좌표 자체는 올리지 않지만, 데이터 보안 양식에서 "위치 — 대략적인 위치"나 "앱 활동/사용자 콘텐츠"에 해당하는지 소유자가 판단해야 해요(보수적으로는 신고 권장).
- 현재 위치는 앱이 요청하지 않아요(권한 없음). 웹 화면의 "지금 위치"는 앱 안에서는 쓰지 않아요.

## 6. 거절됐을 때 대안

1. 넓은 권한(`READ_MEDIA_IMAGES`)을 빼고 사진 선택 창만 쓰는 판을 내요. 이때 앱에서도 사진 위치가 빠져서, 웹과 같이 "장소는 직접 골라 주세요" 안내로 돌아가요.
2. 사진 선택 창의 새 "위치 포함" 옵션(`MediaStore.EXTRA_REQUEST_LOCATION_METADATA_ACCESS`, 2026-08 안드로이드 업데이트 보도)을 Expo가 지원하면 그쪽으로 옮겨요. 지금 Expo SDK 58에는 없어요.
