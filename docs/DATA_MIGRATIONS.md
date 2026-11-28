# 데이터 스키마와 옮기기 (migrations)

## 버전

| 버전 | 어디에 | 모양 |
| --- | --- | --- |
| v1 (원본) | localStorage `ttotteona:v1:{demo\|guest\|user:<uuid>}` = `{state, pending, revision, writerId, changeId}` · 사진 IndexedDB `keyval-store`/`keyval` 키 `photo:{scope}:{id}` · 백업 `{format:"ttotteona.travel-records", version:1, …}` | `docs/reference/legacy/LEGACY_SPEC.md` §1 |
| v2 (지금) | IndexedDB `ttotteona` (DB 버전 = `SCHEMA_VERSION`) · 백업 JSON `{app:"ttotteona", schemaVersion:2, exportedAt, trips, photos, preferences}` 또는 사진 백업 ZIP(아래 "백업 형식") | `src/domain/types.ts` (유일한 스키마) |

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
| `Place.address` | 없음 | ≤200자 | 주소(한국어 원문). 계획의 장소 자세히에서 직접 적어요. 샘플 장소는 담을 때 같이 와요 |
| `Place.local` | 없음 | `{lang(2~12자), name?(≤200), address?(≤400), note?(≤2000), source: machine·user, at}`. 모양이 틀리면 장소(여행)가 거절돼요 | 현지어·영어 번역(5회차). 한국어 원문은 그대로 두고 따로 저장해요. 장소 하나의 번역은 언어 하나(다른 언어로 저장하면 이전 칸은 지워져요, 되돌리기 있음). source `machine`은 번역 서비스(서버 함수)가 만든 글, `user`는 번역 사이트 결과를 붙여 넣었거나 고친 글(섞이면 user). 백업에는 들어가고 **공유 일정·공유 링크에는 들어가지 않아요**(개인 메모일 수 있어요) |
| `ScheduleItem.timeSource` | 없음(= `auto`) | `auto`·`user` | 시작 시각을 직접 고치면 `user` → 추천 일정이 옮기지 않아요(PRD AC-ID3-4). 계획 화면의 "직접 정한 시각" 칩을 누르면 `auto` |
| `Visit.scheduleItemId` | 없음 | id | "다녀왔어요"로 남긴 계획 항목. 같은 장소를 하루에 두 번 가도 맞는 줄에 붙어요 |
| `PhotoMeta.note` | 없음 | ≤300자 | 사진 메모. 백업에 들어가고 공유본에는 들어가지 않아요 |
| `PhotoMeta.evidence` | 없음 | 문장 ≤5개·200자 | 자동 연결 근거. 직접 연결하면 비워요 |
| `PhotoMeta.gpsUtc` | 없음 | `YYYY-MM-DDTHH:mm:ssZ`(실제 날짜·시각), ≤20자. 틀리면 이 칸만 버려요(`.catch`) | EXIF GPSDateStamp+GPSTimeStamp 위성 시각(UTC). 사진 흐름에서 offset이 없을 때 정확한 순간으로 써요(2026-11, 사진 흐름) |
| `PhotoMeta.device` | 없음 | 1~60자(앞뒤 공백 제거). 틀리면 이 칸만 버려요 | EXIF Make·Model. 기기별 시계 어긋남 제안에 써요 |
| `PhotoMeta.instant` | 없음 | 정수 epoch ms, 1900~3000년. 틀리면 이 칸만 버려요 | 정확한 촬영 순간. 근거는 `timeSource`. 다시 계산할 수 있는 값이라 지워져도 잃는 것은 없어요 |
| `PhotoMeta.timeSource` | 없음 | `exif-offset`·`gps-utc`·`place-timezone`·`assumed-trip-tz`·`none`(`PHOTO_TIME_SOURCES`, `photoFlow.ts` `TimeSource`와 컴파일 때 같은지 확인). 다른 값이면 이 칸만 버려요 | 순간을 어디서 정했는지 (확실한 순서) |
| `PhotoMeta.localTimezone` | 없음 | IANA 시간대. 틀리면 이 칸만 버려요 | 찍은 곳의 시간대 (여러 시간대 여행에서 현지 날짜·시각을 보여 줄 때) |
| `PhotoMeta.stopId` | 없음 | id(1~80자). 틀리면 이 칸만 버려요 | 사진 흐름에서 묶인 머문 곳 id(`stop-<첫 사진 id>`). 흐름을 다시 만들면 바뀔 수 있어요 |
| `Preferences.photoMatch` | `{distanceM:150, minutes:90}` | 정수 10~2000m·1~720분. 숫자로 못 읽으면(NaN·null·빈 문자열) 기본값, 범위 밖이면 범위 안으로. 통째로 틀리면 기본값 | 사진 연결 기준 |
| `Preferences.homeLayout` | 없음(= 기본 배치) | `{version, desktop[{id, visible, size: S·M·L}], mobile[{id, visible}]}`, 목록마다 ≤40개. 틀린 항목은 버리고, 통째로 틀리면 이 값만 버려요(다른 설정은 살아요). 모르는 id는 버리고 빠진 카드는 끝에 보이게 붙여요. 기본 배치와 같으면 저장하지 않아요(`undefined`) | 홈 편집 배치(이 기기, 5회차). 슬라이드쇼 속도·자동 재생·맞춤·고른 여행은 스키마가 아니라 localStorage `ttotteona:home-photos:v1`에 둬요 |
| `Preferences.displayFont` | 없음(= `gamja`) | `gamja`·`jua`·`body`. 다른 값이면 이 값만 버려요(`undefined`, 다른 설정은 살아요) | 이름 서체(5회차, 이 기기). 첫 화면 깜빡임을 막으려고 localStorage `ttotteona:display-font`에도 같이 두고 `boot.ts`가 그리기 전에 읽어요 |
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

## 닫기 직전 변경 지키기 (write journal, 3회차)

store는 화면을 먼저 바꾸고 IndexedDB 쓰기를 항목별 큐에서 뒤에 해요. 쓰기가 끝나기 전에 새로고침·탭 닫기·다른 주소로 이동하면 그 쓰기는 끝나지 못해요. 그래서:

- **기록**(`src/data/journal.ts`, `WriteJournal`): 여행 저장·삭제(`putTrip`/`updateTrip`/`removeTrip`, 탭 동기화 합치기 포함), 설정(`updatePreferences`), 사진 정보 수정(`updatePhoto`, 사진 메모)을 큐에 넣는 순간 그 항목의 **마지막 모습**을 localStorage `ttotteona:journal:v1:<탭 id>:<trip|preferences|photo>:<id>`에 동기로 남겨요. IndexedDB 저장이 끝나면 지워요. 저장이 실패해 되돌린 변경은 기록도 지워요(되돌렸다고 알린 변경이 다음 실행 때 되살아나지 않게). 같은 항목은 탭마다 마지막 하나만 남아요.
- **크기 제한**: 기록 하나 ≤ 750k자, 탭 하나의 기록 합계 ≤ 1.5M자. 넘거나 localStorage가 차서 못 남기면 같은 항목의 예전 기록도 지우고, 그 쓰기가 끝날 때까지만 `beforeunload` 경고를 띄워요(기록으로 지킬 수 있으면 경고 없이 조용히).
- **다시 넣기**(`store.init()` → `replayJournal`, `createAppStore`가 첫 화면을 그리기 전): 닫힌 탭의 기록만(살아 있는 탭은 Web Locks `ttotteona:journal-tab:<탭 id>`를 쥐고 있어서 건너뛰어요. Web Locks가 없으면 전부 — 규칙이 멱등이에요) 기록 시각 순서로, 봉투와 값을 zod(`tripSchema`·`preferencesSchema`·`photoMetaSchema`)로 검증한 뒤 `src/domain/journal.ts` 규칙으로 넣어요. 넣은 항목은 BroadcastChannel로 열린 탭에 알려요. 형식이 틀린 기록, 키와 내용이 맞지 않는 기록, 90일(삭제 표식 보관 기간)보다 오래된 기록, 전체 초기화(`clearAll`, 시각을 `ttotteona:journal-reset:v1`에 남겨요) 전에 남은 기록은 버려요. 넣다가 쓰기가 실패하면 기록을 남겨 두고 다음 실행 때 다시 시도해요.
- **충돌 규칙**(더 새로운 저장본을 덮지 않아요):
  - 여행: 저장본이 있으면 탭 동기화와 같은 `mergeTrips`로 항목 단위로 합쳐요(항목마다 더 나중 `updatedAt`, 여행 필드는 더 나중에 저장한 쪽, 삭제 표식은 합집합 → 다른 탭이 지운 항목은 되살아나지 않고, 내가 지운 항목은 지워져요). 합친 결과가 저장본과 같으면 쓰지 않아요. 저장본이 없으면: 기록 당시에도 없던 새 여행만 넣고(base rev = null), 있던 여행이면 그 사이 다른 탭이 지운 것으로 보고 넣지 않아요. 여행 삭제 기록은 저장본이 지운 시각보다 나중에 고쳐졌으면 지우지 않아요.
  - 설정: 통째로 바꾸는 값이라 `updatedAt`이 저장본보다 나중일 때만.
  - 사진 정보: 시각이 없어서 compare-and-set — 저장본이 기록 당시 모습(base)과 같을 때만 넣어요. 사진이 저장소에 없으면 넣지 않아요(파일 없는 사진 정보를 만들지 않아요).
- **디바운스 입력**: 감상 노트·사진 메모(600ms)·프로필 이름(600ms)과 계획의 장소 메모(칸을 벗어날 때 저장)는 `useSaveOnLeave`(`src/data/useSaveOnLeave.ts`)로 `pagehide`·`visibilitychange: hidden`·언마운트 때 남은 입력을 바로 store에 넘겨요 → 그 순간 기록이 남아요. 감상 노트의 예전 임시본(`ttotteona:diary-note-draft:*`)은 그대로 두었어요(그 날짜를 다시 열 때만 되살아나는 보조 수단).
- **기록하지 않는 것**: 사진 파일(Blob)과 사진 추가(`addPhoto`는 화면이 저장 끝까지 기다리는 흐름 — 다이어리 가져오기·백업 적용·프로필 사진 모두 `await`), 되돌리기 시간(6초) 안의 사진 삭제(닫으면 사진이 남아요 — 안전한 쪽), 공유 일정 저장(`putShared`/`removeShared`), `importTrips`(끝까지 기다리는 흐름). 메모리 저장소(IndexedDB를 못 쓸 때)에서는 기록하지도 넣지도 않아요(기록은 다음에 IndexedDB를 열 때를 위해 그대로 둬요).
- 한계: 살아 있는 다른 탭은 닫힌 탭의 기록을 다음 실행 때까지 받지 않아요(새 탭·새로고침에서 넣고 알려요). 계획 화면의 숫자·시각·날짜 칸은 칸을 벗어나거나 Enter를 눌러야 저장돼요(전과 같아요).
- 테스트: `tests/unit/domain/journal.test.ts`(규칙, 두 시간대), `tests/unit/data/writeJournal.test.ts`(fake-indexeddb, 기록·지우기·다시 넣기·충돌·크기·초기화), E2E `tests/e2e/save-on-unload.spec.ts`.

## 백업 형식 (`src/features/backup/`)

설정 > 계정·보안 > 기록 백업에서 두 가지로 내려받아요. 가져오기는 둘 다 같은 칸에서 받고, **확장자가 아니라 앞 4바이트**로 구분해요(`PK\x03\x04`/`PK\x05\x06` → ZIP, 나머지 → JSON).

| | 기록 내려받기 (JSON) | 사진까지 함께 내려받기 (ZIP) |
| --- | --- | --- |
| 파일 | `ttotteona-backup-YYYY-MM-DD.json` | `ttotteona-backup-YYYY-MM-DD.zip` |
| 내용 | `{app, schemaVersion, exportedAt, trips, photos, preferences}` — `photos`는 사진 **정보**(메타데이터)만 | `backup.json`(같은 JSON + `photosIncluded: true`, 프로필 배경 사진 정보 포함) + `photos/<photoId>.jpg`(저장된 사본, 긴 변 1600px) + `photos/<photoId>.thumb.jpg`(썸네일) |
| 사진 파일 | 없음. 카드·토스트·가져오기 미리보기에서 그렇다고 말해요 | 있음. 확장자는 실제 내용(JPEG/PNG/WebP/GIF/HEIC/AVIF 서명)에 맞춰요 — 앱이 만든 사본은 모두 JPEG |
| 한도 | 8MB (`LIMITS.maxImportBytes`) | ZIP 2GB, `backup.json` 8MB, 사진 한 장 20MB, 사진 10,000장, 항목 20,064개 |
| 만들기 | 동기, 한 번에 | 사진을 한 장씩 IndexedDB(`store.getPhotoBlob`)에서 꺼내 CRC-32만 계산하고 Blob 조각을 그대로 배열에 모아 `new Blob(parts)`로 묶어요(사본을 여러 벌 만들지 않아요). 장마다 화면에 양보하고 "사진 n / m장 담는 중", 멈추기 가능. 시작 전에 사진 파일 크기 합으로 예상 크기를 보여 줘요 |

ZIP 모양 (`zip.ts`, 직접 만든 최소 구현 — 런타임 의존성 없음): 압축 방식 STORE(JPEG는 이미 압축돼 있어요), 일반 목적 플래그 bit 11(UTF-8 이름), 로컬 헤더 → 데이터 → 중앙 디렉터리 → EOCD. ZIP64·데이터 기술자·암호화는 쓰지 않아요. 2GB를 넘으면 만들지 않고 알려요(32비트 크기를 부호 있는 수로 읽는 도구가 있어서 4GB가 아니라 2GB에서 멈춰요). 다른 도구로 다시 묶은 ZIP(DEFLATE)도 브라우저의 `DecompressionStream('deflate-raw')`로 읽고, `backup.json`이 한 단계 폴더 안에 있어도 받아요.

ZIP 가져오기 검증 (파일을 믿지 않아요):
- 구조: EOCD는 주석 길이가 파일 끝과 정확히 맞아야 하고, 중앙 디렉터리·로컬 헤더의 이름·방식이 서로 같아야 하고, 항목끼리 겹치면(ZIP 폭탄) 거절. ZIP64·분할·암호화 거절. 항목은 읽을 때 CRC-32 확인, DEFLATE는 적힌 크기보다 더 풀리면 멈춰요.
- 이름: UTF-8로 읽혀야 하고 `..`·`.`·빈 조각, `/`로 시작, 역슬래시, 콜론(드라이브 문자), 제어 문자, 255바이트 초과, 중복(대소문자·NFC 무시)이 하나라도 있으면 **파일 전체를 열지 않아요**. 사진은 `photos/<[A-Za-z0-9_-]{1,80}>(.thumb)?.(jpg|png|webp|gif|heic|avif)`만 받고, 그 밖의 파일·`backup.json`에 없는 사진은 건너뛴 항목으로 알려요.
- 내용: `backup.json`은 JSON 백업과 같은 검증(`parseBackupText`)을 지나요. 사진은 이미지 서명(매직 바이트)이 맞아야 하고, 아니면 "손상됐거나 사진이 아니어서 넣지 못했어요".

적용 (`applyBackup`):
- 사진을 먼저 한 장씩 `store.addPhoto(meta, {full, thumb})`로 넣고("사진 n / m장 되살리는 중"), **실제로 들어간 사진만** 여행 커버·숙소·장소 이미지의 `photo:<id>`로 남겨요(못 넣은 사진을 가리키던 참조는 비워요). 썸네일이 없거나 깨졌으면 사본을 썸네일로 써요. 저장이 한 번 실패하면(대개 저장 공간 부족) 거기서 멈추고 남은 장수를 알려요. 여행 넣기가 실패하면 방금 넣은 사진도 거둬요.
- id: `replace`와 겹치지 않는 `append`는 사진 id를 그대로 써요. `append`에서 이름을 바꿔(‘ (가져옴)’) 새 id로 넣은 여행의 사진, 또는 이 기기의 다른 사진과 id가 겹치는 사진은 새 id(`ph_…`)를 받고 그 여행의 참조도 같이 바뀌어요. 이미 있는 여행(같은 id·rev·updatedAt)에 빠진 사진은 그 여행에 되살려요.
- 중복: 같은 id의 사진이 이미 있거나, 같은 여행에 같은 SHA-256 `hash`의 사진이 이미 있으면 건너뛰고(참조는 이미 있는 사진으로 이어요) "이미 있는 사진 n장은 건너뛰었어요".
- 프로필 배경 사진(`tripId: 'profile'`): `replace`는 설정과 함께, `append`는 지금 프로필 사진이 비어 있을 때만 되살려요.
- 결과 문장: "사진 n장을 파일까지 되살렸어요." / "이미 있는 사진 n장은 건너뛰었어요." / "사진 n장은 파일이 손상됐거나 사진이 아니어서 넣지 못했어요." / "사진 n장은 기기에 저장하지 못했어요." / "사진 n장은 파일이 없어 옮기지 않았어요."(JSON처럼 파일이 없는 사진 정보).
- JSON 가져오기는 예전 그대로예요: 이 기기에 같은 id의 사진 파일이 남아 있을 때만 사진 정보를 연결하고, 없으면 사진 정보와 그 사진을 가리키는 커버를 빼요.

테스트: `tests/unit/data/zip.test.ts`(CRC 표준 벡터, 왕복, UTF-8 이름, python `zipfile`·Info-ZIP `zip`/`unzip`과 서로 읽기, 위험한 ZIP), `tests/unit/data/backupZip.test.ts`(내보내기·가져오기·적용), E2E `tests/e2e/backup-photos.spec.ts`·`regression-p14-p27.spec.ts` P27·`core-flow.spec.ts`.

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
