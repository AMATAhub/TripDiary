# 데이터 스키마와 옮기기 (migrations)

## 버전

| 버전 | 어디에 | 모양 |
| --- | --- | --- |
| v1 (원본) | localStorage `ttotteona:v1:{demo\|guest\|user:<uuid>}` = `{state, pending, revision, writerId, changeId}` · 사진 IndexedDB `keyval-store`/`keyval` 키 `photo:{scope}:{id}` · 백업 `{format:"ttotteona.travel-records", version:1, …}` | `docs/reference/legacy/LEGACY_SPEC.md` §1 |
| v2 (지금) | IndexedDB `ttotteona` (DB 버전 = `SCHEMA_VERSION`) · 백업 `{app:"ttotteona", schemaVersion:2, exportedAt, trips, photos, preferences}` | `src/domain/types.ts` (유일한 스키마) |

## v1 → v2 대응 (`src/domain/legacy.ts`)

- 여행: `cities[]` → `destinations[]`(`resolveDestination`, "일본·교토" 같은 입력은 나라·도시로 나눔), `status:"archived"` → `archived`, `companion` 연인→커플·동료→친구, `accommodation` → `lodging.name`, `sourceAuthor/sourceShareId` → `origin`, `id`가 `demo-`로 시작 → `isSample: true`. 날짜가 뒤바뀌면 바로잡고, 시간대가 틀리면 도시 시간대 → `Asia/Seoul`.
- 버리는 필드: `mode`, `pace`, 출발·도착 좌표, 장소 `providerId`·세부 영업시간(요일별 → 가장 이른 여는 시각~가장 늦은 닫는 시각, `hoursVerified:false`), 일정 `reason/warnings/order`, 방문 `source`·좌표, `bookmarks`, `notifications`, `selectedTripId`, 아바타 data URL.
- 지우지 않으려고 옮기는 것: 일정 메모 → 장소 메모 뒤 `일정 메모(MM-DD HH:mm): …`, 장소 주소 → 장소 메모 `주소: …`.
- 사진 메모 → `PhotoMeta.note`(300자). 300자를 넘으면 앞 300자만 사진에 넣고, 잃지 않도록 전문을 그날 하루 메모 뒤 `사진 메모 전문 · 파일명: …`로도 붙여요. 사진 `metadata.evidence` → `PhotoMeta.evidence`(최대 5줄·200자).
- 장소 `sensitive: true`("민감한 위치 · 공유 제외") → `Place.shareExclude: true`.
- 설정 `matchDistance`·`matchMinutes` → `preferences.photoMatch.distanceM`·`minutes`. 새 앱 값이 아직 기본값(150m·90분)일 때만, 유한한 숫자일 때만, 범위(10~2000m·1~720분) 안으로 맞춰 옮겨요(NaN·null은 무시 — 원본 B15).
- 장소: 우선순위 3 필수→1, 2 높음→2, 1 보통→2, 0→3. 분류는 7개로, 나머지는 `기타`. Google 축약 장소의 (0,0) 좌표는 버림.
- 일정: `locked` → `fixed`, `end = time + duration`(23:59에서 멈춤), 같은 날 앞 일정에서 오는 `routes`(source `manual`) → `travelMinutes` + `travelSource:"user"`.
- 이미지: 외부 URL·data URL은 쓰지 않음(외부 이미지·base64 금지). 원본 교토 사진만 `asset:/img/kyoto-a|b.webp`, 원본 대표 사진(`cover:true`, 없으면 첫 사진)을 옮겼으면 `photo:<id>`.
- id는 그대로 둠 → 다시 실행해도 같은 id라 중복이 생기지 않음(멱등). 쓸 수 없는 id(공백, 80자 초과)만 원래 값의 해시로 정해진 새 id.
- 항목 하나가 이상하면 그 항목만 빼고 `skipped: [{what, reason}]`에 남김. 여행을 버리는 건 날짜·id를 읽을 수 없을 때뿐.

## v2 안에서 더한 필드 (2회차, `SCHEMA_VERSION`은 2 그대로)

모두 `.optional()` 또는 `.default()`라서 지금까지의 IndexedDB 기록·v2 백업·원본 옮기기 결과가 그대로 검증을 통과해요. 모양이 바뀌는 변환이 없고 IndexedDB store 구조도 그대로라서 버전을 올리지 않았어요(올리면 DB 버전이 바뀌어 이전 버전 앱이 같은 DB를 못 열고, 이전 버전 앱이 새 백업을 "더 새로운 버전"으로 거절해요). 이전 버전 앱이 새 기록을 읽으면 모르는 필드는 zod가 버리고 나머지는 그대로 읽어요.

| 필드 | 기본값 | 검증 | 뜻 |
| --- | --- | --- | --- |
| `Trip.deleted` | 없음(= 빈 표식) | `{places, schedule, visits, notes}` 각각 id(메모는 날짜) → ISO 시각, 종류별 ≤2000개. **형식이 틀리면 표식만 버리고 여행은 살려요**(`.catch`) | 삭제 표식(tombstone). 아래 "삭제 표식" 참고 |
| `Place.shareExclude` | 없음(= false) | boolean | 공유에서 빼기. 공유본에서 이 장소와 그 일정이 빠져요 |
| `ScheduleItem.timeSource` | 없음(= `auto`) | `auto`·`user` | 시작 시각을 직접 고치면 `user` → 추천 일정이 옮기지 않아요(PRD AC-ID3-4). 계획 화면의 "직접 정한 시각" 칩을 누르면 `auto` |
| `Visit.scheduleItemId` | 없음 | id | "다녀왔어요"로 남긴 계획 항목. 같은 장소를 하루에 두 번 가도 맞는 줄에 붙어요 |
| `PhotoMeta.note` | 없음 | ≤300자 | 사진 메모. 백업에 들어가고 공유본에는 들어가지 않아요 |
| `PhotoMeta.evidence` | 없음 | 문장 ≤5개·200자 | 자동 연결 근거. 직접 연결하면 비워요 |
| `Preferences.photoMatch` | `{distanceM:150, minutes:90}` | 정수 10~2000m·1~720분. 숫자로 못 읽으면(NaN·null·빈 문자열) 기본값, 범위 밖이면 범위 안으로. 통째로 틀리면 기본값 | 사진 연결 기준 |
| `Preferences.notifications.readIds` | `[]` | 문자열 ≤160자, 최근 300개 | 알림함에서 읽은 알림 id |
| `SharedItinerary.tripId` | 없음 | id | 이 기기에서 내놓은 공유본의 원래 여행. 같은 여행을 다시 내놓으면 토큰을 유지하고 내용만 바꿔요. **서버로는 보내지 않아요**(클라우드 publish에서 빼고, 결과를 기기에 남길 때만 붙여요) |

백업: 위 필드는 모두 `exportBackup`에 그대로 들어가고 `parseBackupFile`·`applyBackup`으로 돌아와요(`tests/unit/data/backupNewFields.test.ts`). 공유 일정(`SharedItinerary`)은 백업 대상이 아니라 `tripId`는 백업에 없어요.

### 삭제 표식 (`src/domain/tombstones.ts`)

- 기록: `store.putTrip`(= `updateTrip`)이 저장 직전에 이전 여행과 비교해, 없어진 장소·일정·방문 기록·하루 메모마다 `deleted.<종류>[id] = 지금`을 남겨요. 화면의 삭제 경로(계획의 장소·일정 지우기와 장소에 딸린 일정, 다이어리의 방문 기록 지우기·하루 메모 비우기, 추천 일정 적용으로 빠진 일정, 충돌에서 고르기)가 모두 이 한 곳을 지나서 따로 표시할 필요가 없어요. `importTrips`(백업 적용·클라우드 받기·데모 시드)는 파일·서버의 표식을 그대로 써요.
- 되돌리기: 표식이 있는 항목이 다시 들어오면 표식을 지우고 그 항목의 `updatedAt`을 지금(시계가 같으면 표식+1ms)으로 올려요 → 아직 표식을 가진 탭·기기와 합쳐도 남아요.
- 합치기(`mergeTrips` = 탭 동기화, `mergeWithBase` = 클라우드): 표식은 양쪽 합집합(같은 키는 나중 시각). 항목은 `updatedAt > 표식`일 때만 남아요(지운 뒤 고침 → 남음, 고친 뒤 지움 → 지워짐, 같은 시각 → 지워짐). 장소가 지워졌는데 그 장소를 가리키는 일정이 표식보다 나중에 고쳐졌으면 장소를 되살려요. 클라우드는 base 3방향 비교에서 "한쪽 삭제 vs 다른 쪽 수정"을 여전히 충돌로 알려 사용자가 고를 수 있어요.
- 탭 동기화(`store.handleSync`)는 이제 저장 중이 아니어도 항상 합치고, 합친 결과가 저장소와 다를 때만 다시 저장해요(같은 시각 충돌도 내용 순서로 정해서 두 탭이 같은 답을 내요 → 끝없이 주고받지 않아요).
- 정리: 저장할 때 90일 지난 표식과 종류별 2000개를 넘는 오래된 표식을 지워요. 90일보다 오래 꺼져 있던 기기의 낡은 사본과 합치면 그때 지운 항목이 돌아올 수 있어요(알려진 한계).
- 한계: 여행 필드(이름·날짜 등)는 항목 단위가 아니라 탭 동기화에서는 더 나중에 저장한 쪽을 따라요(클라우드는 base로 3방향 비교).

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
