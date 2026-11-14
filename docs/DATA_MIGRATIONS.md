# 데이터 스키마와 옮기기 (migrations)

## 버전

| 버전 | 어디에 | 모양 |
| --- | --- | --- |
| v1 (원본) | localStorage `ttotteona:v1:{demo\|guest\|user:<uuid>}` = `{state, pending, revision, writerId, changeId}` · 사진 IndexedDB `keyval-store`/`keyval` 키 `photo:{scope}:{id}` · 백업 `{format:"ttotteona.travel-records", version:1, …}` | `docs/reference/legacy/LEGACY_SPEC.md` §1 |
| v2 (지금) | IndexedDB `ttotteona` (DB 버전 = `SCHEMA_VERSION`) · 백업 `{app:"ttotteona", schemaVersion:2, exportedAt, trips, photos, preferences}` | `src/domain/types.ts` (유일한 스키마) |

## v1 → v2 대응 (`src/domain/legacy.ts`)

- 여행: `cities[]` → `destinations[]`(`resolveDestination`, "일본·교토" 같은 입력은 나라·도시로 나눔), `status:"archived"` → `archived`, `companion` 연인→커플·동료→친구, `accommodation` → `lodging.name`, `sourceAuthor/sourceShareId` → `origin`, `id`가 `demo-`로 시작 → `isSample: true`. 날짜가 뒤바뀌면 바로잡고, 시간대가 틀리면 도시 시간대 → `Asia/Seoul`.
- 버리는 필드: `mode`, `pace`, 출발·도착 좌표, 장소 `sensitive`·`providerId`·세부 영업시간(요일별 → 가장 이른 여는 시각~가장 늦은 닫는 시각, `hoursVerified:false`), 일정 `reason/warnings/order`, 방문 `source`·좌표, `bookmarks`, `notifications`, `selectedTripId`, 아바타 data URL.
- 지우지 않으려고 옮기는 것: 일정 메모 → 장소 메모 뒤 `일정 메모(MM-DD HH:mm): …`, 장소 주소 → 장소 메모 `주소: …`, 사진 메모 → 그날 하루 메모 `사진 메모 · 파일명: …`.
- 장소: 우선순위 3 필수→1, 2 높음→2, 1 보통→2, 0→3. 분류는 7개로, 나머지는 `기타`. Google 축약 장소의 (0,0) 좌표는 버림.
- 일정: `locked` → `fixed`, `end = time + duration`(23:59에서 멈춤), 같은 날 앞 일정에서 오는 `routes`(source `manual`) → `travelMinutes` + `travelSource:"user"`.
- 이미지: 외부 URL·data URL은 쓰지 않음(외부 이미지·base64 금지). 원본 교토 사진만 `asset:/img/kyoto-a|b.webp`, 원본 대표 사진(`cover:true`, 없으면 첫 사진)을 옮겼으면 `photo:<id>`.
- id는 그대로 둠 → 다시 실행해도 같은 id라 중복이 생기지 않음(멱등). 쓸 수 없는 id(공백, 80자 초과)만 원래 값의 해시로 정해진 새 id.
- 항목 하나가 이상하면 그 항목만 빼고 `skipped: [{what, reason}]`에 남김. 여행을 버리는 건 날짜·id를 읽을 수 없을 때뿐.

## 첫 실행 옮기기 (`src/data/migrations/legacyLocalStorage.ts`)

`migrateLegacyData(store)` — `createAppStore()`에서 첫 실행 샘플을 넣기 **전에** 한 번 불러요.
모든 범위(`user:*` → `guest` → `demo` 순서, 같은 여행 id는 앞의 것)를 읽고, 샘플 여행은 사용자가 사진을 붙이지 않았으면 옮기지 않아요(새 앱이 자기 샘플을 넣어요). 원본이 "빈 여행장"이었으면 `legacyHadEmptyJournal: true` → 샘플을 넣지 않아도 돼요. 설정은 새 앱에서 아직 한 번도 고치지 않았을 때만 닉네임·알림·방해 금지 시간·차단 목록·권한 기록(`ttotteona:permission-history:v1`)을 얹어요.

## 원본은 절대 지우지 않아요

- 옮기기는 원본 localStorage 키와 `keyval-store` DB를 **읽기만** 해요. DB가 없으면 만들지도 않아요(upgradeneeded에서 취소).
- 다 끝났을 때만 `repo.setMeta('legacy-migrated', {at, scopes, trips, photos})`를 남겨요. 여행 저장이 실패하면 표시 없이 `status:'failed'`, 메시지 "이전 기록을 옮기지 못했어요. 원래 기록은 그대로 남아 있어요." → 다음 실행 때 다시 시도(같은 id라 중복 없음). 사진 일부만 실패하면 `partial`, 역시 표시 없이 다음에 그 사진만 다시 시도.
- 원본 키를 정리하는 일은 이 앱이 하지 않아요. 지우고 싶다면 사용자가 직접 확인한 뒤 별도 기능으로(되돌릴 수 없는 동작 → 확인창).
- 같은 규칙이 IndexedDB 업그레이드에도 적용돼요: `idbRepository.ts`의 `upgrade()`는 store를 덧붙이기만 하고 지우지 않아요.

## v3를 더할 때

1. `src/domain/types.ts`에서 스키마를 고치고 `SCHEMA_VERSION = 3`. 새 필드는 `.default()`/`.optional()`로 넣어서 v2 기록이 그대로 검증을 통과하게 해요.
2. 모양이 바뀌는 변환이 필요하면 `src/domain/migrate-v2-v3.ts` 같은 순수 함수(입력 `unknown`, 항목별 건너뛰기)를 만들고 테스트를 먼저 써요.
3. IndexedDB 구조가 바뀌면 `idbRepository.ts`의 `upgrade(db, oldVersion)`에 `if (oldVersion < 3) { … }`를 덧붙여요. 기존 store를 지우지 말고 새 store로 복사한 뒤 표시(`setMeta('v3-migrated')`)를 남겨요. 실패하면 표시 없이 원본 store를 그대로 읽어요.
4. 백업: `backupSchema.schemaVersion` 상한이 `SCHEMA_VERSION`을 따라가요. `parseBackupFile`은 더 높은 버전 파일을 "더 새로운 버전" 메시지로 거절하고, 낮은 버전(1·2)은 변환 함수를 거쳐 받아요. v2 백업 테스트 파일을 지우지 말고 회귀 테스트로 남겨요.
