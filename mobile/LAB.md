# 사진 위치 실험 빌드 (app/photo-location-lab)

**이 브랜치는 main에 합치지 않아요.** 실기기 Android에서 사진 GPS를 지키는 경로를 비교하려고 만든 진단용 개발 빌드예요. `docs/PLATFORMS.md` §1(지금 앱은 WebView 하이브리드, 새 RN 화면 금지)을 일부러 벗어나서, `App.tsx` 한 화면을 React Native로 그려요. 결과를 보고 하이브리드 전략(웹 파일 입력을 그대로 쓸지, 네이티브 사진 연결을 붙일지)을 정한 뒤 이 브랜치는 버려요.

- 고른 사진 정보는 화면과 클립보드("결과 복사")에만 있어요. 업로드·분석 도구는 없어요.
- 번들 ID·EAS projectId·scheme은 main과 같아요. 빌드: `eas build --profile development --platform android` (소유자가 실행).

## 비교하는 방법

| 카드 | 경로 |
|---|---|
| 1 | `expo-image-picker` `launchImageLibraryAsync({ exif: true })` — Android 13+는 시스템 Photo Picker |
| 2 | 같은 함수 + `legacy: true` — `ACTION_GET_CONTENT`(갤러리·파일 앱) |
| 3a | `expo-media-library` 새 API: 권한(사진 + `ACCESS_MEDIA_LOCATION`) → 최근 20장 `Query` → `getLocation()`·`getExif()`·`getUri()` 바이트 |
| 3b | `expo-media-library/legacy`: `getAssetsAsync` → `getAssetInfoAsync()`의 `location`·`exif` |
| 4a·4b | `expo-document-picker`(`image/*`) → `expo-file-system` `File.bytes()` → exifr. 4a는 캐시 복사본, 4b는 `content://` 직접 |
| 5a·5b | `react-native-webview` 인라인 HTML의 `<input type=file>` (`accept="image/*"`, `accept="*/*"`) → 바이트를 postMessage로 받아 exifr |

1·2번은 피커가 준 EXIF와, 돌려받은 파일 바이트를 exifr로 다시 읽은 값을 같이 보여 줘요.

## 해석할 때 주의

- **사진 위치 권한이 다른 결과를 바꿀 수 있어요.** Android 10+는 `ACCESS_MEDIA_LOCATION`이 없으면 미디어 저장소 사진의 GPS를 지워서 줘요. 3번을 실행해 이 권한을 허용하면 다른 방법 결과도 달라질 수 있으니, 권한 전(앱 처음 설치)과 후로 한 번씩 해 보세요. 화면 맨 위에 지금 권한 상태가 나와요.
- 웹 앱과 같은 exifr를 쓰지만, 기본 묶음은 Hermes가 컴파일하지 못해서 `exifr/dist/lite.umd.js`(JPEG·HEIC)를 쓰고 `pick` 옵션은 빼요(`src/lab/exif.ts`).
- `app.json`의 `expo-media-library` 플러그인이 `READ_MEDIA_IMAGES`·`ACCESS_MEDIA_LOCATION` 등 넓은 사진 권한을 넣어요. Google Play 정책상 정식 앱에 그대로 쓰면 안 돼요(실험 전용).
