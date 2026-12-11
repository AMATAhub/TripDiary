# 웹·앱 함께 개발하기 (2026-11-26)

웹(Vercel)과 앱(스토어 출시용 네이티브 앱)을 여러 세션이 동시에 만들 때 서로 깨뜨리지 않기 위한 규칙이에요. 웹·앱을 건드리는 모든 세션(로컬·클라우드·담당 에이전트)이 **작업 시작 전에** 읽어요. 코드 규칙은 `docs/AGENT_GUIDE.md`, 실행 예산·테스트 규칙은 `docs/PROCESS.md`를 따라요.

## 1. 구조: 코드베이스는 하나

- 앱은 **`mobile/`의 Expo 프로젝트**로 만들고 **EAS**로 빌드·제출해요 (2026-11-28 소유자 결정, PRD V2-08의 Capacitor 계획을 바꿈). EAS는 Capacitor 앱을 빌드하지 못하고, Windows에서도 iOS 빌드를 클라우드로 돌릴 수 있어서예요. 웹 코드(`src/`)와 웹 `package.json`은 그대로 두고, `mobile/`은 자기 `package.json`·`node_modules`를 따로 가져요.
- **앱 화면 방식 (2026-11-28 소유자 결정)**: 화면 코드를 몇 벌 관리하느냐를 기준으로 골랐어요. 웹(Vercel)도 계속 서비스하는 제품이라 화면이 1벌인 방식이 유지보수가 가장 쉬워요.
  1. **지금은 A. WebView 하이브리드**: `mobile/` 앱이 웹 화면(`src/`)을 WebView로 띄우고, 웹으로는 못 하거나 부족한 것(사진 보관함, 알림, 위치, 로그인 등)만 Expo 네이티브 기능으로 붙여요. 화면 코드는 웹 1벌이라 웹을 고치면 앱도 같이 바뀌어요.
     - **WebView는 운영 주소 `https://tripdiary-ashy.vercel.app`을 띄워요** (2026-11-28 소유자 결정). 웹을 배포하면 앱 화면도 바로 바뀌고, 저장소(IndexedDB)도 웹과 같은 방식으로 써요(데이터는 기기의 Safari와 따로 저장돼요). 그래서 새 웹 코드가 **옛 버전 앱 껍데기 위에서 바로 돌아요**(§3 연결 메시지 규칙). 네트워크 없이 처음 여는 것은 안 되니, 오프라인 열기는 나중에 캐시로 따로 해요.
     - 네이티브 기능은 웹 코드에서 `src/platform/` 어댑터 뒤에서만 불러요(아래 규칙 그대로). 앱 안에서는 어댑터의 앱 구현이 WebView↔네이티브 연결로 Expo 기능을 불러요. 웹 쪽 연결 코드는 `src/platform/native/`에, 앱 쪽 받는 코드는 `mobile/`에 둬요.
     - 구글 로그인은 앱 안 WebView를 막아서, 로그인은 시스템 브라우저로 열고 `tripdiary://auth`로 돌아와요(§3).
     - 웹사이트를 감싸기만 한 앱은 Apple 심사(4.2)에서 거절될 수 있어요. 위의 네이티브 기능이 앱만의 가치예요.
  2. **앱이 주력이 되면 B. Expo 유니버설로 옮겨요**: 웹까지 React Native(Expo Router) 한 벌로 통일해서 웹·iOS·Android를 같이 만들어요. 화면이 계속 1벌이고 앱은 진짜 네이티브 부품으로 그려요. 대신 지금 웹 화면을 전부 다시 만들어야 해서, 옮길지는 그때 소유자가 정해요.
  3. **C(웹은 그대로 두고 앱 화면만 React Native)는 피해요**: 같은 기능을 웹과 앱에 두 번 만들고 둘이 어긋나서 유지보수가 가장 나빠져요. 느린 화면 하나만 RN으로 바꾸고 싶을 때도 먼저 이 문서를 고치고 소유자 확인을 받아요.
  4. **D(Swift·Kotlin 순수 네이티브)는 쓰지 않아요**: 웹·iOS·Android 3벌이 되고, 여행 기록 앱에 꼭 필요한 화면이 없어요. 아주 무거운 한 부분만 필요하면 Expo 모듈로 작게 붙여요.
  - 어느 방식이든 도메인·데이터 규칙(`src/domain/types.ts`, Supabase RPC)은 웹과 같은 것을 따라요. 방식을 바꾸려면 이 문서를 먼저 고치고 소유자 확인을 받아요.
- 플랫폼마다 달라야 하는 것(사진 보관함, 알림, 위치, 딥링크, 로그인 복귀 주소 등)은 **`src/platform/`의 어댑터 뒤에만** 둬요. 화면 코드에 `if (isNative)` 같은 갈래를 흩뿌리지 않아요.
- 앱만의 파일은 `mobile/**`에 둬요(`app.json`·`eas.json` 포함). `mobile/ios`·`mobile/android`는 EAS가 빌드 때 만드는 폴더라 git에 넣지 않아요. 웹만의 파일은 `vercel.json`, `.vercelignore`예요.

## 2. 파일 영역과 누가 고치나

| 영역 | 파일 | 규칙 |
|---|---|---|
| **공용 계약** (양쪽이 기대는 것) | `src/domain/types.ts`(데이터 스키마), `src/data/**`(저장·동기화·Supabase), `supabase/migrations/**`, 루트 `package.json`·`package-lock.json`(`mobile/`의 것은 앱 전용), `vite.config.ts`, `tsconfig.json`, `src/app/routes.tsx`, `src/ui/tokens.css` | 고치기 전에 §5 "진행 중 작업"에 적고, 한 번에 한 세션만 고쳐요. 바꾼 계약은 커밋 메시지와 §6 변경 기록에 남겨요 |
| 화면 기능 | `src/features/<기능>/**` | 기능 단위로 한 세션이 맡아요. 웹·앱 공통 화면이에요 |
| 플랫폼 어댑터 | `src/platform/**` | 인터페이스(웹 구현과 같이 쓰는 함수 모양)와 **WebView↔앱 연결 메시지의 이름·모양**(`src/platform/native/`↔`mobile/`)을 바꾸면 공용 계약으로 봐요(§3). 앱 구현 추가만이면 앱 세션이 자유롭게 |
| 웹 전용 | `vercel.json`, `.vercelignore`, `public/` 헤더 | 웹 세션 |
| 앱 전용 | `mobile/**` (Expo·EAS 설정 포함) | 앱 세션. 패키지는 `mobile/`에서 `npx expo install`로 넣어요. `mobile/app.json`의 `extra.eas.projectId`, 번들 ID(`com.amatacompany.tripdiary`), `scheme`(`tripdiary`)은 바꾸지 않아요(번들 ID는 스토어에 올리면 못 바꿔요) |

## 3. 앱은 웹보다 늦게 업데이트돼요 → 서버·데이터는 뒤로 호환

스토어 앱은 사용자가 업데이트하기 전까지 옛 버전이 계속 돌아요. 웹은 배포 즉시 바뀌어요. 그래서 **서버와 데이터 모양은 옛 앱이 깨지지 않게** 바꿔요.

- **스키마(`types.ts`)**: 필드는 기본값을 붙여 **추가만** 해요. 이름 바꾸기·지우기·뜻 바꾸기는 옛 값을 읽어 옮기는 단계를 두고(`docs/DATA_MIGRATIONS.md`), 옛 앱이 새 필드를 몰라도 지우지 않는지 확인해요(동기화는 모르는 필드를 보존해야 해요).
- **Supabase 마이그레이션**: 컬럼·테이블은 추가만, 지우기는 모든 앱 버전이 안 쓰게 된 뒤에. **RPC(`push_trip`, `publish_shared` 등)는 인자·반환 모양을 바꾸지 않고** 새 이름(`push_trip_v2`)을 만들어 나란히 둬요. RLS를 좁히는 변경은 옛 앱이 쓰는 경로를 확인한 뒤에.
- **WebView↔앱 연결 메시지**: 웹은 운영 주소에서 옛 앱 껍데기 위에서도 돌아요(§1). 그래서 메시지는 **추가만** 해요. 웹은 먼저 앱에 지원하는 기능 목록·버전을 물어보고, 없으면 웹 구현으로 돌아가요. 메시지 모양을 바꿔야 하면 RPC처럼 새 이름(`photos.pick_v2`)을 만들어 나란히 둬요. 앱 밖 브라우저에서도 웹은 그대로 동작해야 해요.
- 마이그레이션 번호는 **main의 마지막 번호 + 1**을 쓰고, 만들기 직전에 main을 받아 번호가 겹치지 않는지 봐요. 운영 DB에는 **main에 합친 뒤에만** 적용하고 `supabase/README.md` 연결 상태 표를 고쳐요.
- 인증 설정: 앱 딥링크 복귀 주소(예: `tripdiary://auth`)를 Supabase Redirect URLs에 **추가**만 하고 웹 주소(`https://tripdiary-ashy.vercel.app/auth**`, `localhost`)는 지우지 않아요. 구글 로그인도 앱용 OAuth 클라이언트를 따로 만들어 웹 클라이언트를 바꾸지 않아요.

## 4. 브랜치·합치기·배포

1. **시작**: 최신 main에서 새 브랜치를 만들어요. 오래된 브랜치를 이어 쓰지 않아요.
2. **작게, 자주 합치기**: 한 브랜치는 한 영역(§2)만. 하루를 넘기면 main을 받아 합쳐(`git merge origin/main`) 충돌을 일찍 풀어요.
3. **합치기 전**: main을 받아 합친 결과에서 `npm run verify`(+ 바꾼 화면의 E2E)를 통과시켜요. 앱 쪽 변경이면 `mobile/`에서 `npx tsc --noEmit`과 `npx expo-doctor`까지.
4. **커밋 메시지 머리말**: `웹:` / `앱:` / `공용:`(공용 계약) + 기존처럼 기능 이름. 예: `공용: 동기화 — 사진 메타 필드 추가`.
5. **배포는 main에서만**: 웹 운영 배포(`vercel deploy --prod`든 API 업로드든)는 main에 합친 커밋으로만 해요. 앱 스토어 빌드(`eas build --profile production`)와 제출(`eas submit`)도 main의 태그(`app-v1.0.0`)에서 해요. 무선 업데이트(`eas update`)도 main에서만 운영 채널로 보내요. 브랜치 상태로 운영에 올리지 않아요.
6. push·main 반영·운영 배포·스토어 제출은 소유자가 요청했을 때만 해요.
7. **프리뷰는 하나만** (2026-12-10 소유자 결정): Vercel은 `main`(운영)과 `preview` 브랜치만 배포해요(`vercel.json` `git.deploymentEnabled`). PR별 프리뷰는 없어요. `.github/workflows/preview-combine.yml`이 PR이 열리거나 바뀌거나 닫힐 때와 main이 바뀔 때마다 "최신 main + 열린 PR 전부"를 합쳐 `preview` 브랜치에 덮어쓰고, 고정 주소 하나에서 함께 봐요. 충돌하는 PR은 건너뛰고 실행 요약에 적어요. `preview` 브랜치에는 직접 커밋하지 않아요.

## 5. 진행 중 작업 (시작할 때 한 줄 추가, main에 합치면 지우기)

이 표가 세션끼리 공유하는 작업판이에요. 공용 계약을 건드리는 작업은 **시작 전에** 여기 적고 main에 먼저 올려서 다른 세션이 볼 수 있게 해요. 이 표에서 충돌이 나면 양쪽 줄을 모두 남겨요.

| 영역 | 브랜치 | 고치는 공용 파일 | 상태 |
|---|---|---|---|

## 6. 공용 계약 변경 기록 (최근 것이 위)

| 날짜 | 커밋 | 바뀐 것 | 다른 쪽이 할 일 |
|---|---|---|---|
| 2026-12-11 | `app/home-widget` (PR #51, main 반영) | 앱: 홈 화면 위젯(iOS 첫 버전). WebView↔앱 연결 메시지 추가만: 기능 `widget.snapshot_v1`·`widget.photo_v1`(iOS 앱만 알림), 웹→앱 `widget.snapshot_v1 {id, snapshot}`·`widget.photo_v1 {id, photoId, mime, data}`, 앱→웹 `widget.result_v1 {id, ok, missing?}`. 앱 딥링크 `<scheme>://widget?path=<허용 웹 경로>` 추가(`tripdiary://auth`는 그대로). 새 파일 `src/domain/widget.ts`·`src/platform/native/widget.ts`·`src/features/widget/**`, `src/app/App.tsx`(위젯 앱에서만 지연 로드)·설정 일반 탭 한 줄. `types.ts`·`src/data/**`·`routes.tsx`·루트 `package.json`은 그대로. 앱 의존성 `expo-widgets`·`@expo/ui`(iOS만 링크), 위젯 확장 번들 ID `com.amatacompany.tripdiary.ExpoWidgetsTarget`·App Group `group.com.amatacompany.tripdiary` 새로 생김(소유자 결정 2026-12-11. 테스트·개발 변형은 `.test`·`.dev`가 붙은 ID) | 웹은 위젯 기능을 알리는 앱 안에서만 보내요(브라우저·Android·옛 앱은 그대로). 새 iOS 빌드는 첫 EAS 빌드 때 소유자 Apple 계정으로 위젯 확장·App Group 서명 확인 필요 |
| 2026-12-11 | `web/flight-ticket-ocr` (PR #50, main 반영) | 항공권 캡처로 왕복 항공편 채우기(기기 안 OCR): 루트 `package.json`에 런타임 의존성 `tesseract.js` 추가(소유자 결정 2026-12-10, 캡처를 고른 뒤에만 동적 로드)·devDependency `@tesseract.js-data/eng`. `vite.config.ts` `ocrAssets`가 worker·wasm·영어 글자 데이터를 `/ocr/`로 내줘요(외부 CDN 없음). `vercel.json` CSP `script-src`에 `'wasm-unsafe-eval'`. 데이터·서버 변경 없음 | 앱도 같은 웹 코드라 할 일 없음. 앱 WebView에서 파일 고르기 창이 뜨는지 실기기 확인 필요 |
| 2026-12-10 | `claude/project-thread-v40vtu` (위치·시각 모두 없는 사진) | `src/domain/types.ts` `photoRoutePinSchema`에 선택 칸 `approx?: boolean` 추가만(좌표 없는 장소·"장소 모름"을 여행지 도시 좌표로 대신했다는 표시). 흐름 입력은 approx 핀을 장소별로 묶고(`saved.stopId = pin~<placeId 또는 city>`) 그 사이 이동은 거리 없이 보여요 | 앱도 같은 웹 코드라 할 일 없음 |
| 2026-12-10 | `claude/project-thread-v40vtu` (PR #46, main 반영) | 사진 동선 직접·자동 그리기: `src/domain/types.ts`에 `photoRoutePinSchema`·`PhotoRoutePin`, `PhotoMeta.routePin?`(`{lat,lng,time?,placeId?,source:'manual'\|'auto'}`, `.optional().catch(undefined)`) 추가만. EXIF 칸(`lat`·`lng`·`takenAt`)은 그대로 두고, 흐름 입력(`diaryFlow.flowInputFromMeta`)이 EXIF 위치가 없을 때만 핀을 써요. 서버·동기화 변경 없음(사진은 기기에만). **§3 주의**: 새 칸을 모르는 옛 번들이 `updatePhoto`를 부르면 `routePin`이 지워져요 → 사진은 "위치 없음"으로 돌아갈 뿐 EXIF·파일은 안전하고 다시 그리면 돼요 | 앱도 같은 웹 코드라 할 일 없음. 배포 직후 열려 있던 탭은 새로고침 권장 |
| 2026-12-09 | `web/text-size` (#15, main 반영) | 설정 글자 크기: `src/domain/types.ts` `preferences.textSize` 추가만(optional, 틀린 값은 버림). CSS 글자 크기는 `calc(Npx * var(--text-scale, 1))`로 써요(`tests/unit/app/textSize.test.ts`가 고정 px를 막아요) | 앱도 같은 웹 코드라 할 일 없음. 새 CSS에 고정 px `font-size`를 쓰지 않기 |
| 2026-12-02 | `feat/apple-revoke` (main 반영) | 회원탈퇴 때 Apple 토큰 철회 (심사 5.1.1(v)): `src/data/supabase/auth.ts`(탈퇴 함수에 선택 인자·Apple 확인 함수 추가만)·`authState.ts`(`AuthUser.providers?` 선택 칸)·새 `appleRevoke.ts`, 연결 메시지 추가만: 기능 이름 `auth.appleCode_v1`(iOS), `auth.appleNative_v1` 요청에 선택 칸 `withCode`·응답에 선택 칸 `authorizationCode`. 새 서버 함수 `api/apple-revoke.ts`(본문 8KB 넘으면 413 `too_large` 추가). 확인이 끝나면 `refreshSession()`으로 세션의 provider 토큰을 지워요. `GET /api/apple-revoke` → `{ configured }` 추가, 확인 표시(`ttotteona:apple-confirm`)에 세션 표지 `session` 칸 추가(옛 표시는 확인 안 한 것으로 봐요) | 서버 함수 `/api/apple-revoke`는 Vercel 환경 변수(APPLE_*)가 있어야 동작, 없으면 화면이 Apple 확인 단계를 숨겨요. iOS 앱의 code 경로는 새 iOS 빌드부터 |
| 2026-12-02 | feat/collab-2 (main 반영) | 같이 편집 남은 조각("○○님의 여행", 편집자 공개 막기): `src/data/hooks.tsx`에 `useTripOwnerName` 추가만(서버 호출·스키마 변경 없음). 리뷰 반영: `src/data/supabase/collab.ts`에 `refreshMembersQueued`·`MEMBERS_FETCH_LIMIT`(멤버 목록 동시 2개 대기열) 추가만, `membersApi.ts`가 `MEMBER_NAME_FALLBACK` 내보냄(값 그대로) | 앱도 같은 웹 코드라 할 일 없음 |
| 2026-12-02 | `app/ios-photo-location` (main 반영) | iOS 앱 사진 위치 (사진 연결): WebView↔앱 연결 메시지 추가만: 기능 `photos.pick_v1`·`photos.read_v1`(iOS 앱만 알림), 앱→웹 `photos.result_v1`·`photos.chunk_v1`, 웹→앱 답 없는 알림 `photos.release_v1 {id, refs}`(기능 `photos.release_v1`, 저장·가져오기·카메라 확인 뒤 앱 사본 지우기). 웹 `src/platform/native/photos.ts`(새 파일)·`bridge.ts`(`postBridgeNotice` 추가)·`src/platform/photos.ts`(`photoPlatform` 기존 함수 모양 그대로, `release(files)`·`analyse`의 선택 인자 `{ fileExifOnly }` 추가), 앱 `mobile/src/photoBridge.ts`·`usePhotoBridge.ts`. 기존 `auth.*_v1` 모양 그대로. 앱 의존성 `expo-image-picker`(iOS만 링크, 마이크 권한 문구 뺌) | iOS 앱 새 빌드 필요(새 네이티브 모듈 expo-image-picker). 안드로이드·브라우저는 그대로. 실기기 확인은 TestFlight에서 |
| 2026-12-02 | `feat/support-contact` (main 반영) | 고객 지원 화면 `/support` 추가(추가만): `src/app/routes.tsx` 경로 한 줄, `src/app/routeTable.ts` 매핑, `src/features/legal/`(`SUPPORT_EMAIL` 내보내기). 약관·처리방침·계정 삭제 안내의 문의 자리에 amatacop@gmail.com | 앱도 같은 웹 코드라 할 일 없음. 스토어 지원 URL은 https://tripdiary-ashy.vercel.app/support |
| 2026-12-02 | `feat/collab-1` (main 반영, `feat/plan-date-edit` 함께) | 같이 편집: `supabase/migrations/0005_*`(trip_members·trip_invites·RLS·RPC `push_trip_v2` 등, `push_trip` v1에 멤버 여행 거절 검사), `src/domain/types.ts`(선택 칸 `updatedBy`, 삭제 표식 expenses·packing, 역할), `src/domain/merge.ts`·`tombstones.ts`, `src/data/supabase/{sync,remoteTrips}.ts` + 새 `membersApi.ts`·`collab.ts`·`collabState.ts`·`collabErrors.ts`·`realtime.ts`, `src/data/store.ts`(`setActor` — 고친 항목에 `updatedBy`, 경비·준비물 `updatedAt`), `src/data/hooks.tsx`, `src/app/routes.tsx`(`/join/:token`), `src/ui/tokens.css`(같이 편집 멤버 색 `--presence-1~6`·`--presence-ink`, 라이트·다크 추가만). 후속(데이터 층, 추가만): `CloudStatus.clashes`·`heldBack`, `SyncConflict.remoteBy`, 기기 메타 `cloud:held:<uid>`·`collab:shared:<uid>`, 닉네임은 `profiles.display_name`(기존 RLS). 회차 끝 보안 수정(2026-12-01, 0005 운영 적용 전이라 파일 직접 수정): 뺀 멤버는 받은 이메일 초대로 재참여 불가(`accept_email_invite`는 지금 멤버일 때만 already_member), `remove_trip_member`가 그 사람의 대기 이메일 초대를 끔, 끝난 이메일 초대의 `email_lower`를 비움(`trip_invites_shape` 완화), `trips.updated_by` 직접 쓰기 막는 트리거 `trips_guard_updated_by`, 계정당 대기 이메일 초대 100개(TD004), 묘비가 되면 대기 초대를 끄는 트리거 `trips_revoke_invites_on_delete` — RPC 인자·반환 모양은 그대로. `src/data/hooks.tsx` 추가만: `assetUrlOf`(asset:은 `/img/`·`/bg/`만), `useJoinedTripIds`, `useOtherMemberCount`, `useCollabActions().uploadLocalCopy`가 실제로 올라갔는지 boolean으로 돌려줌. 운영 Supabase에 0005 적용(2026-12-02, 웹 배포 전), Realtime 메시지 파티션 확인. 함께: 계획 머리의 날짜 칩 → 여행 편집 날짜(`?focus=dates`), 여행 편집에서 나라·도시를 이름보다 먼저(`FIELD_ORDER`) | 옛 번들(열린 탭·PWA·옛 앱)은 같이 쓰는 여행을 올릴 때 TD001로 막혀요 → 새로고침·앱 업데이트 안내. 앱 스토어 빌드는 이 main 커밋 이후로 |
| 2026-12-02 | `fix/e2e-date-lcp` (main 반영) | `src/ui/tokens.css`: `--font-body`·`--font-display`(감자꽃·주아)에서 `'Malgun Gothic'`을 `'Pretendard Fallback'` 앞에 둠(이름 그대로, 값만). 윈도가 없는 `local()` 서체를 찾느라 첫 화면 레이아웃이 늦던 문제(모의 측정 홈 LCP 약 3.8초 → 2.7초) | 할 일 없음. 서체 목록을 새로 적을 때도 이 순서를 지켜요 |
| 2026-11-30 | `feat/login-external` (main 반영 2026-11-30) | 로그인 개편: 외부 계정(카카오·구글·Apple)만, 이메일·비밀번호 로그인·가입·재설정 함수 제거(`src/data/supabase/auth.ts`). `AuthUser.provider?`(선택 칸) 추가, `signInWithProvider`·`availableProviders`, 새 `loginFlow.ts`(돌아갈 경로 30분·같은 사이트만, 첫 실행 "나중에" 표시). WebView↔앱 연결 메시지 v1 추가(추가만): 앱이 `window.TripDiaryApp = { bridge: 1, platform, capabilities, authRedirect }`를 앱 host 화면에만 넣고, 웹→앱 `auth.openExternal_v1 {id,url}`(앱 검증: https·`qseagikryciqrebujcfw.supabase.co`·`/auth/v1/authorize`·redirect_to=authRedirect·PKCE S256)·`auth.appleNative_v1 {id,hashedNonce}`(iOS만), 앱→웹 `auth.result_v1`(`window.TripDiaryBridge.receive`). `src/ui/tokens.css`에 로그인 제공자 브랜드 색 `--brand-*` 추가만. 테스트 앱 scheme `tripdiary-test`(복귀 `tripdiary-test://auth`), Supabase Redirect URL에 `tripdiary://auth`·`tripdiary-test://auth` 추가 | 이 연결이 없는 옛 내부 빌드 앱은 로그인할 수 없어요 → 새 빌드를 설치해요. 앱 세션은 메시지 이름·모양을 바꿀 때 `_v2`를 새로 만들어요. 안드로이드 앱은 Apple 버튼을 숨겨요. 머지와 함께 Supabase Email 제공자를 꺼요(이메일 가입자 0명) |
| 2026-11-30 | `29d3cc5` (`feat/privacy-account-deletion-2026-11-29`, main 반영) | 계정 삭제 안내 화면 `/account-deletion` 추가(추가만): `src/app/routes.tsx` 경로 한 줄, `src/app/routeTable.ts` 매핑, `src/features/legal/` 화면, 개인정보 처리방침 5절에 링크 | 앱도 같은 웹 코드라 할 일 없음. Play Console의 계정 삭제 주소에는 웹을 배포하고 빈 값을 채운 뒤 `https://tripdiary-ashy.vercel.app/account-deletion`을 넣어요 |
| 2026-11-28 | `feat/photo-flow-web1` (main 반영) | 사진으로 여행 흐름 복원(웹 1차): `src/domain/types.ts`(`PhotoMeta`에 선택 칸 추가만: 정확한 순간·시각 근거·기기·GPS 시각·머문 곳 묶음), `src/platform/exif.ts`(`readPhotoFacts` 결과·`PhotoFacts`에 선택 칸 `gpsUtc`·`device` 추가만), `src/domain/countries.ts`(읽기만) · `src/data/hooks.tsx`(`useImageUrl`: 못 읽은 사진을 쓰기가 끝나면 다시 읽기, 최대 5번 — 함수 모양 그대로, `IMAGE_RETRY_MAX` 내보내기 추가) · 엔진 입력 `FlowPhotoInput.saved`(선택 칸) · `src/ui/tokens.css`(그림 여행 지도 `--board-*` 34개, 라이트·다크 추가만) · **기록할 사실(리뷰 요청)**: `PhotoMeta` 선택 칸 6개 `gpsUtc`·`device`·`instant`·`timeSource`·`localTimezone`·`stopId`(모두 `.optional().catch(undefined)`, `device`는 제어·서식 문자 `\p{Cc}\p{Cf}` 제거)와 `PHOTO_TIME_SOURCES`(`exif-offset`·`gps-utc`·`place-timezone`·`assumed-trip-tz`·`none`, 엔진 `TimeSource`와 컴파일 때 같은지 확인) · `PhotoFacts.gpsUtc?`·`device?`(`readPhotoFacts`가 EXIF `GPSDateStamp`·`GPSTimeStamp`·`Make`·`Model`도 읽어요 — 사진 안내·설정 문구에 기기 이름을 적었어요) · `hooks.tsx`의 `IMAGE_RETRY_MAX`(=5) 내보내기 · `--board-*` 토큰: 라이트 34개(스티커 테두리·그림자, 빈 사진 칸, 테이프 줄무늬 4개 추가), 다크 30개(새 4개는 라이트 값을 그대로 물려받아요) · **§3 주의**: `photoMetaSchema`는 그냥 `z.object`(모르는 칸을 버려요)라서, 새 칸을 모르는 옛 번들이 `updatePhoto`(메모·장소 바꾸기 등)를 부르면 그 사진의 새 칸 6개가 지워져요. `instant`·`timeSource`·`localTimezone`·`stopId`는 흐름을 다시 돌리면 되살릴 수 있지만 `gpsUtc`·`device`는 원본 파일 없이는 되살릴 수 없어요(흐름은 저장한 날짜·EXIF 벽시계로 다시 그려요). 앱 스토어 첫 출시 전이라 지금은 웹 번들만 해당 | 앱도 같은 웹 코드라 할 일 없음. 옛 번들이 `updatePhoto`로 사진을 고치면 새 칸(`gpsUtc`·`device` 등)이 지워질 수 있어요 — 배포 직후 열려 있던 탭은 새로고침 권장 |
| 2026-11-28 | (이 PR) | 리뷰 반영(§1·§2·§3): WebView는 운영 주소를 띄움, 웹 쪽 연결 코드 자리 `src/platform/native/`, 연결 메시지는 공용 계약·추가만·없으면 웹 구현으로, 공용 계약의 `package.json`은 루트 것. (앱 전용, 참고) 다크 모드는 기기 설정을 따름(`userInterfaceStyle: automatic`), iPhone만(`supportsTablet: false`), 제출 대상 `ascAppId` | 웹 세션은 네이티브 기능을 쓸 때 연결이 있는지 먼저 확인하고 없으면 웹 구현으로 돌아가요. 연결 메시지를 바꿀 때는 §3을 따라요 |
| 2026-11-28 | `2870f3b` (PR [#10](https://github.com/AMATAhub/TripDiary/pull/10)) | 앱 화면 방식을 정함(§1): 지금은 WebView 하이브리드, 앱이 주력이 되면 Expo 유니버설로, 앱 화면만 RN으로 따로 만드는 방식과 순수 네이티브는 피함 | 앱 세션은 웹 화면을 WebView로 띄우는 것부터 해요. 네이티브 기능은 `src/platform/` 어댑터 뒤에 둬요 |
| 2026-11-28 | `68c5a3f` (PR [#7](https://github.com/AMATAhub/TripDiary/pull/7)) | 앱 방식을 Capacitor에서 Expo(`mobile/`)·EAS로 바꿈. EAS 프로젝트 `@amatacompany/tripdiary`, 빌드 프로필 `mobile/eas.json`, 번들 ID `com.amatacompany.tripdiary`, scheme `tripdiary`. 웹 코드와 웹 `package.json`은 그대로 | 웹은 할 일 없음. 앱 세션은 `mobile/`에서 작업해요 |
| 2026-11-28 | `645bdda` (PR [#4](https://github.com/AMATAhub/TripDiary/pull/4)) | 항공편 조회 키를 서버 함수로(`api/flight`, 서버 전용 `FLIGHT_API_KEY`). 바뀐 공용 설정: `vercel.json`(rewrites에서 `api/` 제외, CSP에서 aerodatabox 제거), `vite.config.ts`(개발·미리보기 서버에 `/api/flight`), `tsconfig.json`(include `api`), `.vercelignore`(`!/api` 허용 — 서버 함수가 Vercel에 올라가게) | 네이티브 앱은 `VITE_FLIGHT_ENDPOINT`에 전체 주소(`https://<배포 주소>/api/flight`)를 넣어요. 키는 앱에 넣지 않아요 |
| 2026-11-28 | `7fb95a5` | `Trip.packing?`·`Trip.expenses?`·`Trip.expenseRates?`, `Preferences.packingTemplates?`(최대 5개), `packingItemSchema`·`expenseSchema`·`packingTemplateSchema`·`EXPENSE_CATEGORIES`, `LIMITS` 준비물 한도 — 모두 선택 칸(`.optional().catch(undefined)`), 공유 일정에는 안 들어가요. 경비는 지금 여행 단위 최신 우선 병합 | 앱도 같은 코드라 할 일 없음. 같이 편집 작업에서 경비를 항목별 병합으로 바꿀 예정 |
| 2026-11-28 | `7fb95a5` | `TabLocks`에 선택 함수 `whenReleased`·`exclusive`, `WriteJournal`에 `otherLiveTabs`·`whenTabClosed`·`exclusiveReplay`. 다른 탭이 닫히면 열린 탭이 남은 기록을 바로 합쳐요(잠금 `ttotteona:journal-replay`). 저장 모양 그대로 | 할 일 없음 |
| 2026-11-28 | `7fb95a5`·`4865dad` | 구글 지도(키 있을 때만, 없으면 OpenStreetMap 그대로): `@types/google.maps`(개발용), `tsconfig` types, `src/platform/googleMaps.ts`·`geocode.ts`·`flights.ts` 어댑터 추가, `vercel.json` CSP(구글 지도·aerodatabox), `.env.example` 선택 키 3개 | 앱은 지도 키 제한·CSP를 앱용으로 따로 설정해야 할 수 있어요. `VITE_FLIGHT_API_KEY`는 브라우저에 들어가니 공개 배포 전에 서버 함수로 옮기기 |
| 2026-11-28 | `7fb95a5` | `seed.ts`: 여행 중(다낭)·다녀온(타이베이) 샘플 여행 추가 | 할 일 없음 |
| 2026-11-26 | `0b0cd81` | `SharedApi.listBlocks()` 추가(추가만, 기존 함수 그대로). 설정의 차단한 작성자가 로그인 시 서버 차단 목록을 합쳐 보여 주고, 해제는 서버에서도 풀려요 | 앱도 같은 코드라 할 일 없음 |
| 2026-11-26 | `2e82588` | 로그인 상태를 `src/data/supabase/authState.ts`로 분리(`auth.ts`는 다시 내보내기만). `npm run e2e:cloud`(가짜 서버로 클라우드 흐름 E2E) 추가 | 새 코드는 로그인 상태를 `authState`에서 읽어요(첫 번들을 가볍게). 앱도 같은 코드라 그 밖에 할 일 없음 |
| 2026-11-26 | `b650f4c` | `Preferences.cloudSync` → `cloudSyncOff`(기본 false). 로그인하면 저절로 동기화 | 앱도 같은 코드라 할 일 없음. 옛 `cloudSync` 값은 읽지 않아요 |
| 2026-11-26 | `3322448` | 구글 로그인(`signInWithGoogle`, PKCE로 `/auth` 복귀) | 앱은 딥링크 복귀 주소와 앱용 OAuth 클라이언트가 필요해요(§3) |
