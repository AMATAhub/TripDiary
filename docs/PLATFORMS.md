# 웹·앱 함께 개발하기 (2026-11-26)

웹(Vercel)과 앱(스토어 출시용 네이티브 앱)을 여러 세션이 동시에 만들 때 서로 깨뜨리지 않기 위한 규칙이에요. 웹·앱을 건드리는 모든 세션(로컬·클라우드·담당 에이전트)이 **작업 시작 전에** 읽어요. 코드 규칙은 `docs/AGENT_GUIDE.md`, 실행 예산·테스트 규칙은 `docs/PROCESS.md`를 따라요.

## 1. 구조: 코드베이스는 하나

- 앱은 따로 만들지 않고 **같은 웹 코드를 Capacitor로 감싸요** (PRD V2-08). 화면·도메인·데이터 코드는 웹과 앱이 같이 써요. 방식을 바꾸려면 이 문서를 먼저 고치고 소유자 확인을 받아요.
- 플랫폼마다 달라야 하는 것(사진 보관함, 알림, 위치, 딥링크, 로그인 복귀 주소 등)은 **`src/platform/`의 어댑터 뒤에만** 둬요. 화면 코드에 `if (isNative)` 같은 갈래를 흩뿌리지 않아요.
- 앱만의 파일은 `android/`, `ios/`, `capacitor.config.ts`, `src/platform/native/`에 둬요. 웹만의 파일은 `vercel.json`, `.vercelignore`예요.

## 2. 파일 영역과 누가 고치나

| 영역 | 파일 | 규칙 |
|---|---|---|
| **공용 계약** (양쪽이 기대는 것) | `src/domain/types.ts`(데이터 스키마), `src/data/**`(저장·동기화·Supabase), `supabase/migrations/**`, `package.json`·`package-lock.json`, `vite.config.ts`, `tsconfig.json`, `src/app/routes.tsx`, `src/ui/tokens.css` | 고치기 전에 §5 "진행 중 작업"에 적고, 한 번에 한 세션만 고쳐요. 바꾼 계약은 커밋 메시지와 §6 변경 기록에 남겨요 |
| 화면 기능 | `src/features/<기능>/**` | 기능 단위로 한 세션이 맡아요. 웹·앱 공통 화면이에요 |
| 플랫폼 어댑터 | `src/platform/**` | 인터페이스(웹 구현과 같이 쓰는 함수 모양)를 바꾸면 공용 계약으로 봐요. 앱 구현 추가만이면 앱 세션이 자유롭게 |
| 웹 전용 | `vercel.json`, `.vercelignore`, `public/` 헤더 | 웹 세션 |
| 앱 전용 | `android/`, `ios/`, `capacitor.config.ts`, `src/platform/native/` | 앱 세션 |

## 3. 앱은 웹보다 늦게 업데이트돼요 → 서버·데이터는 뒤로 호환

스토어 앱은 사용자가 업데이트하기 전까지 옛 버전이 계속 돌아요. 웹은 배포 즉시 바뀌어요. 그래서 **서버와 데이터 모양은 옛 앱이 깨지지 않게** 바꿔요.

- **스키마(`types.ts`)**: 필드는 기본값을 붙여 **추가만** 해요. 이름 바꾸기·지우기·뜻 바꾸기는 옛 값을 읽어 옮기는 단계를 두고(`docs/DATA_MIGRATIONS.md`), 옛 앱이 새 필드를 몰라도 지우지 않는지 확인해요(동기화는 모르는 필드를 보존해야 해요).
- **Supabase 마이그레이션**: 컬럼·테이블은 추가만, 지우기는 모든 앱 버전이 안 쓰게 된 뒤에. **RPC(`push_trip`, `publish_shared` 등)는 인자·반환 모양을 바꾸지 않고** 새 이름(`push_trip_v2`)을 만들어 나란히 둬요. RLS를 좁히는 변경은 옛 앱이 쓰는 경로를 확인한 뒤에.
- 마이그레이션 번호는 **main의 마지막 번호 + 1**을 쓰고, 만들기 직전에 main을 받아 번호가 겹치지 않는지 봐요. 운영 DB에는 **main에 합친 뒤에만** 적용하고 `supabase/README.md` 연결 상태 표를 고쳐요.
- 인증 설정: 앱 딥링크 복귀 주소(예: `tripdiary://auth`)를 Supabase Redirect URLs에 **추가**만 하고 웹 주소(`https://tripdiary-ashy.vercel.app/auth**`, `localhost`)는 지우지 않아요. 구글 로그인도 앱용 OAuth 클라이언트를 따로 만들어 웹 클라이언트를 바꾸지 않아요.

## 4. 브랜치·합치기·배포

1. **시작**: 최신 main에서 새 브랜치를 만들어요. 오래된 브랜치를 이어 쓰지 않아요.
2. **작게, 자주 합치기**: 한 브랜치는 한 영역(§2)만. 하루를 넘기면 main을 받아 합쳐(`git merge origin/main`) 충돌을 일찍 풀어요.
3. **합치기 전**: main을 받아 합친 결과에서 `npm run verify`(+ 바꾼 화면의 E2E)를 통과시켜요. 앱 쪽 변경이면 `npx cap sync`까지.
4. **커밋 메시지 머리말**: `웹:` / `앱:` / `공용:`(공용 계약) + 기존처럼 기능 이름. 예: `공용: 동기화 — 사진 메타 필드 추가`.
5. **배포는 main에서만**: 웹 운영 배포(`vercel deploy --prod`든 API 업로드든)는 main에 합친 커밋으로만 해요. 앱 스토어 빌드도 main의 태그(`app-v1.0.0`)에서 만들어요. 브랜치 상태로 운영에 올리지 않아요.
6. push·main 반영·운영 배포·스토어 제출은 소유자가 요청했을 때만 해요.

## 5. 진행 중 작업 (시작할 때 한 줄 추가, main에 합치면 지우기)

이 표가 세션끼리 공유하는 작업판이에요. 공용 계약을 건드리는 작업은 **시작 전에** 여기 적고 main에 먼저 올려서 다른 세션이 볼 수 있게 해요. 이 표에서 충돌이 나면 양쪽 줄을 모두 남겨요.

| 영역 | 브랜치 | 고치는 공용 파일 | 상태 |
|---|---|---|---|
| 사진으로 여행 흐름 복원 (웹 1차) | `feat/photo-flow-web1` | `src/domain/types.ts`(`PhotoMeta`에 선택 칸 추가만: 정확한 순간·시각 근거·기기·GPS 시각·머문 곳 묶음), `src/platform/exif.ts`(`readPhotoFacts` 결과·`PhotoFacts`에 선택 칸 `gpsUtc`·`device` 추가만), `src/domain/countries.ts`(읽기만) · `src/data/hooks.tsx`(`useImageUrl`: 못 읽은 사진을 쓰기가 끝나면 다시 읽기, 최대 5번 — 함수 모양 그대로, `IMAGE_RETRY_MAX` 내보내기 추가) · 엔진 입력 `FlowPhotoInput.saved`(선택 칸) · `src/ui/tokens.css`(그림 여행 지도 `--board-*` 34개, 라이트·다크 추가만) · **기록할 사실(리뷰 요청)**: `PhotoMeta` 선택 칸 6개 `gpsUtc`·`device`·`instant`·`timeSource`·`localTimezone`·`stopId`(모두 `.optional().catch(undefined)`, `device`는 제어·서식 문자 `\p{Cc}\p{Cf}` 제거)와 `PHOTO_TIME_SOURCES`(`exif-offset`·`gps-utc`·`place-timezone`·`assumed-trip-tz`·`none`, 엔진 `TimeSource`와 컴파일 때 같은지 확인) · `PhotoFacts.gpsUtc?`·`device?`(`readPhotoFacts`가 EXIF `GPSDateStamp`·`GPSTimeStamp`·`Make`·`Model`도 읽어요 — 사진 안내·설정 문구에 기기 이름을 적었어요) · `hooks.tsx`의 `IMAGE_RETRY_MAX`(=5) 내보내기 · `--board-*` 토큰: 라이트 34개(스티커 테두리·그림자, 빈 사진 칸, 테이프 줄무늬 4개 추가), 다크 30개(새 4개는 라이트 값을 그대로 물려받아요) · **§3 주의**: `photoMetaSchema`는 그냥 `z.object`(모르는 칸을 버려요)라서, 새 칸을 모르는 옛 번들이 `updatePhoto`(메모·장소 바꾸기 등)를 부르면 그 사진의 새 칸 6개가 지워져요. `instant`·`timeSource`·`localTimezone`·`stopId`는 흐름을 다시 돌리면 되살릴 수 있지만 `gpsUtc`·`device`는 원본 파일 없이는 되살릴 수 없어요(흐름은 저장한 날짜·EXIF 벽시계로 다시 그려요). 앱 스토어 첫 출시 전이라 지금은 웹 번들만 해당 | 진행 중 (2026-11-28) |

## 6. 공용 계약 변경 기록 (최근 것이 위)

| 날짜 | 커밋 | 바뀐 것 | 다른 쪽이 할 일 |
|---|---|---|---|
| 2026-11-28 | `645bdda` (PR [#4](https://github.com/AMATAhub/TripDiary/pull/4)) | 항공편 조회 키를 서버 함수로(`api/flight`, 서버 전용 `FLIGHT_API_KEY`). 바뀐 공용 설정: `vercel.json`(rewrites에서 `api/` 제외, CSP에서 aerodatabox 제거), `vite.config.ts`(개발·미리보기 서버에 `/api/flight`), `tsconfig.json`(include `api`), `.vercelignore`(`!/api` 허용 — 서버 함수가 Vercel에 올라가게) | 네이티브 앱은 `VITE_FLIGHT_ENDPOINT`에 전체 주소(`https://<배포 주소>/api/flight`)를 넣어요. 키는 앱에 넣지 않아요 |
| 2026-11-28 | `7fb95a5` | `Trip.packing?`·`Trip.expenses?`·`Trip.expenseRates?`, `Preferences.packingTemplates?`(최대 5개), `packingItemSchema`·`expenseSchema`·`packingTemplateSchema`·`EXPENSE_CATEGORIES`, `LIMITS` 준비물 한도 — 모두 선택 칸(`.optional().catch(undefined)`), 공유 일정에는 안 들어가요. 경비는 지금 여행 단위 최신 우선 병합 | 앱도 같은 코드라 할 일 없음. 같이 편집 작업에서 경비를 항목별 병합으로 바꿀 예정 |
| 2026-11-28 | `7fb95a5` | `TabLocks`에 선택 함수 `whenReleased`·`exclusive`, `WriteJournal`에 `otherLiveTabs`·`whenTabClosed`·`exclusiveReplay`. 다른 탭이 닫히면 열린 탭이 남은 기록을 바로 합쳐요(잠금 `ttotteona:journal-replay`). 저장 모양 그대로 | 할 일 없음 |
| 2026-11-28 | `7fb95a5`·`4865dad` | 구글 지도(키 있을 때만, 없으면 OpenStreetMap 그대로): `@types/google.maps`(개발용), `tsconfig` types, `src/platform/googleMaps.ts`·`geocode.ts`·`flights.ts` 어댑터 추가, `vercel.json` CSP(구글 지도·aerodatabox), `.env.example` 선택 키 3개 | 앱은 지도 키 제한·CSP를 앱용으로 따로 설정해야 할 수 있어요. `VITE_FLIGHT_API_KEY`는 브라우저에 들어가니 공개 배포 전에 서버 함수로 옮기기 |
| 2026-11-28 | `7fb95a5` | `seed.ts`: 여행 중(다낭)·다녀온(타이베이) 샘플 여행 추가 | 할 일 없음 |
| 2026-11-26 | `0b0cd81` | `SharedApi.listBlocks()` 추가(추가만, 기존 함수 그대로). 설정의 차단한 작성자가 로그인 시 서버 차단 목록을 합쳐 보여 주고, 해제는 서버에서도 풀려요 | 앱도 같은 코드라 할 일 없음 |
| 2026-11-26 | `2e82588` | 로그인 상태를 `src/data/supabase/authState.ts`로 분리(`auth.ts`는 다시 내보내기만). `npm run e2e:cloud`(가짜 서버로 클라우드 흐름 E2E) 추가 | 새 코드는 로그인 상태를 `authState`에서 읽어요(첫 번들을 가볍게). 앱도 같은 코드라 그 밖에 할 일 없음 |
| 2026-11-26 | `b650f4c` | `Preferences.cloudSync` → `cloudSyncOff`(기본 false). 로그인하면 저절로 동기화 | 앱도 같은 코드라 할 일 없음. 옛 `cloudSync` 값은 읽지 않아요 |
| 2026-11-26 | `3322448` | 구글 로그인(`signInWithGoogle`, PKCE로 `/auth` 복귀) | 앱은 딥링크 복귀 주소와 앱용 OAuth 클라이언트가 필요해요(§3) |
