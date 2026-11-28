# LEGACY SPEC — 또떠나(ttotteona) 원본 번들 역분석

> 대상: `stripped.html` (Vite 단일 파일, 앱 코드 약 600KB + 라이브러리). 정적 분석만 수행(실행 없음).
> 표기: **확인** = 코드에서 직접 읽음. **★** = 추론. **미확인** = 코드에서 확인하지 못함.
> 인용은 최소 식별 스니펫(난독화된 식별자는 무시). 샘플·탐색 데이터는 `sample-data.json`, `explore-data.json` 참조.

---

## 0. 가장 중요한 사실 (먼저 읽기)

1. **이 빌드는 Supabase가 연결되어 있지 않다.** `Eu=void 0, Du=void 0, Ou=!!Eu` → `Ou=false`, 클라이언트 `Au=null`. 앱 컨텍스트에서 `demo = !Ou = true`. 따라서 실제로 동작하는 저장 범위(scope)는 `demo` 하나뿐이고 localStorage 키는 **`ttotteona:v1:demo`** 한 개다. 로그인 버튼은 `disabled:d||!Ou` 로 항상 비활성. 클라우드·공유·회원탈퇴·Google 장소 코드는 번들에 있으나 **도달 불가**(재작성 시 "연결 시 동작 명세"로만 참고).
2. 라우터는 **HashRouter**(`/#/plan`). 앱 상태는 전부 클라이언트(localStorage + IndexedDB + sessionStorage). 서버 의존 로직(추천 알고리즘 등)은 없고 전부 브라우저 순수 함수다.
3. 첫 실행(저장값 없음)이면 **샘플 데이터(교토 3개 여행)로 시작**한다. "빈 여행장으로 시작"을 누르면 영구히 빈 상태가 되고 샘플은 다시 안 나온다(저장소 삭제 전까지).
4. 날짜 계산은 Temporal 폴리필(`PlainDate`, `ZonedDateTime`…)로 한다. "오늘"은 두 가지가 섞여 있다: `pr()`=Asia/Seoul 고정, `HT()`=여행 timezone 기준(§3.3, 버그 목록 B7).
5. 사용 라이브러리: React + React Router(hash), supabase-js 2.119.0(미사용 상태), Leaflet/react-leaflet + OSM 타일, exifr(EXIF), Temporal polyfill, lucide 아이콘, Capacitor(Camera·Geolocation·LocalNotifications·App; 네이티브 분기 `fb=isNativePlatform()`).

---

## 1. 데이터 모델

### 1.1 영속 위치 총정리

| 위치 | 키 | 내용 | 비고 |
|---|---|---|---|
| localStorage | `ttotteona:v1:{scope}` (scope ∈ `demo`\|`guest`\|`user:<uuid>`; 이 빌드는 `demo`만) | **앱 전체 상태 봉투** (§1.2) | 상태가 바뀔 때마다 동기 전체 직렬화 |
| localStorage | `ttotteona:permission-history:v1` | `{photos?,location?,notifications?}` → 값 `granted\|limited\|denied\|prompt\|revoked` | 한 번 허용된 권한이 거절/미요청으로 바뀌면 `revoked`로 표시 |
| localStorage | `ttotteona:notification-ids:{tripId}` | `number[]` (예약한 로컬 알림 ID) | **네이티브 전용**. 웹에선 안 씀 |
| localStorage | `ttotteona:native-auth-intent:v1` | `{nonce:uuid, createdAt:ms, recovery:boolean}` | 네이티브 인증 딥링크 CSRF 방지. 1시간(3.6e6ms) 유효 |
| localStorage | `sb-<projectref>-auth-token` (+`-user`) | Supabase 세션 | 미연결 빌드라 키 이름 자체가 `""` |
| sessionStorage | `ttotteona:trip-form:v1:{scope}:{tripId \| "new:"+URLSearchParams}` | 여행 폼 임시저장 `{version:1, base, fields, cities}` (§1.8) | **localStorage 아님 — 탭 단위** |
| sessionStorage | `ttotteona:diary-date:{encodeURIComponent(scope)}:{encodeURIComponent(tripId)}` | 다이어리에서 마지막으로 본 날짜 `YYYY-MM-DD` | |
| sessionStorage | `diary-expanded` | `string[]` (사진이 펼쳐진 타임라인 항목 id) | |
| IndexedDB | DB `keyval-store` / store `keyval` (idb-keyval 방식, 버전 기본) | key `photo:{scope}:{photoId}` → **Blob(JPEG)** | 사진 원본 사본(긴 변 ≤1600px) |
| window 이벤트 | `ttotteona:permissions` (CustomEvent) | 권한 상태 변경 알림 | 저장소 키 아님 |
| (문자열 상수) | `ttotteona.travel-records` | **백업 JSON의 `format` 값** | localStorage 키가 아님 |

- 프로필 사진은 별도 저장소가 아니라 `preferences.avatarDataUrl`(data URL)로 **상태 JSON 안에** 들어간다.
- BroadcastChannel: 앱 코드에서 직접 사용하지 않음(Supabase auth 라이브러리 내부만). 탭 간 변경은 **`storage` 이벤트**로 감지(§3.9).
- 사진 바이너리는 상태 JSON에 없다(메타데이터만).

### 1.2 `ttotteona:v1:demo` — 봉투(envelope)

```jsonc
{
  "state": { /* AppState, §1.3 */ },
  "pending": false,        // 클라우드에 아직 못 올린 변경이 있는가 (demo에서는 항상 false로 정리됨)
  "revision": 12,          // 정수 ≥0, 쓸 때마다 +1 (로컬 변경 카운터)
  "writerId": "<uuid>",    // 쓴 탭/세션 식별자
  "changeId": "<uuid>"     // 쓸 때마다 새 uuid
}
```
읽기 시 `{state:…}` 키가 없으면 레거시로 보고 `{state: <raw>, pending:false, revision:0}`로 승격. 검증 실패면 예외 `지원하지 않거나 손상된 저장 형식입니다.` → "읽을 수 없음" 모드(§3.9).

### 1.3 AppState

```ts
interface AppState {
  version: 1;
  trips: Trip[];
  selectedTripId?: string;        // 마지막으로 연 여행 (archived면 무시되고 자동 선택)
  bookmarks: string[];            // 저장한 여행지 id("kyoto") + 저장한 공유일정 id("sample-share-kyoto")
  photos: PhotoRecord[];
  notifications: Notice[];        // 앱 알림함
  blockedAuthors: string[];       // authorId(uuid) 또는 작성자 이름 문자열
  preferences: Preferences;
}
```
초기값 `cr()`: `{version:1,trips:[],bookmarks:[],photos:[],notifications:[],preferences:{nickname:"여행자",style:"느긋한 산책",cloudSync:false,notifications:false,quietStart:"22:00",quietEnd:"08:00",matchDistance:150,matchMinutes:90},blockedAuthors:[]}`

```ts
interface Preferences {
  nickname: string;               // maxLength 30
  style: string;                  // "느긋한 산책"|"문화와 예술"|"맛집 탐방"|"자연과 모험"|"가족 여행"
  cloudSync: boolean;             // 사진 클라우드 동기화 (demo/비로그인에서는 disabled)
  notifications: boolean;         // 여행 일정 알림 스위치
  quietStart: string;             // "HH:mm" 방해금지 시작 (기본 22:00)
  quietEnd: string;               // "HH:mm" (기본 08:00)
  matchDistance: number;          // m, 기본 150 (UI min10 max2000)
  matchMinutes: number;           // 분, 기본 90 (UI min1 max720)
  avatarDataUrl?: string;         // 256px JPEG q0.8 data URL
  autoOrganize?: boolean;         // 사진 자동 정리 (기본 false/undefined)
  reminderLeadMinutes?: number;   // 0|5|15|30|60 (기본 15; 코드는 0..1440로 clamp)
  maxNotificationsPerDay?: number;// 1|3|5|8|12 (기본 8; 코드는 1..48로 clamp)
}
interface Notice { id: string; title: string; body: string; createdAt: string /*ISO*/; read: boolean; }
```
저장 시 검증(`yb`)이 요구하는 필수 필드: preferences 문자열 4개(`nickname,style,quietStart,quietEnd`), 숫자 2개(`matchDistance,matchMinutes`), 불리언 2개(`cloudSync,notifications`); 모든 배열 요소 타입. 선택 필드(`avatarDataUrl,autoOrganize,reminder*`, `selectedTripId`)는 검증 안 함.

### 1.4 Trip

```ts
interface Trip {
  id: string;                     // crypto.randomUUID() (샘플은 "demo-…")
  name: string;                   // 폼 maxLength 100, 공백만 불가
  cities: string[];               // "국가·도시" 입력을 쉼표로 split → trim → 빈값 제거 → Set 중복 제거
  startDate: string; endDate: string;   // "YYYY-MM-DD" (현지 달력 날짜, 시각 없음)
  timezone: string;               // IANA, 기본 "Asia/Seoul" (Intl.DateTimeFormat으로 검증)
  status: "upcoming"|"active"|"completed"|"archived"; // 저장 값. 실제 표시 상태는 파생(§3.3)
  cover?: string;                 // 이미지 URL/데이터 (새 여행엔 없음 → 화면에서 바다 사진 img04로 대체)
  companion: string;              // "혼자"|"연인"|"친구"|"가족"|"동료" (기본 "혼자")
  mode: "WALK"|"DRIVE"|"TRANSIT"; // 이동수단 (기본 WALK)
  pace: "relaxed"|"balanced"|"active"; // 기본 balanced
  dayStart: string; dayEnd: string;    // "HH:mm" 기본 09:00 / 18:00. dayEnd ≤ dayStart면 다음날로 해석
  accommodation?: string;         // "숙소 (기본 비공개)"
  origin?: {lat:number,lng:number};    // 출발 좌표 (둘 다 있거나 둘 다 없어야 함)
  arrival?: {lat:number,lng:number};   // 도착/숙소 복귀 좌표
  sourceAuthor?: string;          // 공유 일정에서 가져온 경우
  sourceShareId?: string;         // 〃 (백업에는 저장 안 됨 — B4)
  places: Place[]; items: ItineraryItem[]; visits: Visit[]; routes: Route[];
  dayNotes: Record<string /*YYYY-MM-DD*/, string>;   // "Dear, my journey" 감상
}
```
**없는 필드(확인):** 예산(budget), 여행 스타일 필드(trip 단위 style), 보관일, 공유 설정. "스타일"은 Preferences.style 에만 있다. 여행 보관은 `status:"archived"` 하나로 표현.

### 1.5 Place

```ts
interface Place {
  id: string;
  name: string; city: string; country: string;
  lat: number; lng: number;        // |lat|≤90, |lng|≤180
  timezone: string;                // IANA; 직접 등록 시 trip.timezone, 샘플 "Asia/Tokyo"
  category: string;                // 샘플: 문화|산책|맛집|자연, 직접등록: "직접 등록", 지도 방문기록: "방문 기록"
  provider: "sample"|"google"|"manual";
  providerId?: string;
  duration: number;                // 체류 분. 장소 카드 입력 15..720 step15 / 일정 모달 1..1440
  priority: 1|2|3;                 // 1 보통 / 2 높음 / 3 필수  (공유 복사본은 항상 2)
  preferredTime?: "HH:mm";         // 선호 방문 시간
  note?: string;
  sensitive?: boolean;             // "숙소·집 등 민감한 위치로 표시 (공유 제외)"
  address?: string; image?: string; website?: string; sourceUrl?: string;
  hours?: Record<"0"|…|"6", {open:"HH:mm", close:"HH:mm"|"24:00"}[]>; // 0=일요일. 빈 배열=휴무, 키 없음=정보 없음
  specialHours?: Record<"YYYY-MM-DD", {open,close}[]>;  // 날짜별 특별 영업/휴무 ([]=휴무)
  hoursValidThrough?: string;      // specialHours 유효 마지막 날짜
  checkedAt?: string;
  // google 전용(런타임에서만, 저장 시 제거): rating,userRatingCount,reviews[],attributions[],photoAttributions[],photoError
}
```
`provider:"google"` 장소는 저장(클라우드 `save_app_state`, 백업)할 때 `Ev()`가 `{id,provider,providerId,name:"저장한 Google 장소",city:"",country:"",timezone,category:"정보 다시 불러오기",lat:0,lng:0,duration,priority,preferredTime,note,sensitive}` 로 축약(Google 약관 대응). 이 상태의 장소(`KE()`)는 추천·충돌검사에서 제외되고 "정보 재조회 필요" 안내.

### 1.6 ItineraryItem (일정)

```ts
interface ItineraryItem {
  id: string;
  placeId: string;
  date: string;                    // YYYY-MM-DD (장소 현지 날짜)
  time: string;                    // HH:mm (장소 현지 시각, 시작)
  duration: number;                // 분 (종료시각은 저장 안 함 = time+duration)
  travelMinutes: number;           // 직전 장소→여기 이동 분 (0..2880)
  travelSource: "api"|"manual"|"estimate"|"none";
  locked: boolean;                 // "고정"(예약 포함). 재추천에서 보존
  note: string;
  reason: string;                  // 추천 근거 문구
  order: number;                   // 전체 시간순 인덱스
  checkedAt?: string; sourceUrl?: string;
  warnings?: string[];             // 영업정보/추정 경고 문구
}
```
예약(reservation) 전용 필드는 **없다** — "예약 추가"는 `locked:true` 일정이며 reason이 `사용자가 직접 고정한 예약입니다. 운영시간과 이동 충돌을 확인해 주세요.`. 시작시간/종료시간 쌍, priority, 이동수단별 필드 없음(priority는 Place).

### 1.7 Visit / Route / PhotoRecord

```ts
interface Visit {                 // 실제 방문 기록
  id: string; name: string;       // maxLength 150
  date: string; time: string; note: string;
  source: "manual"|"photo";
  placeId?: string; itineraryItemId?: string; lat?: number; lng?: number;
}
interface Route { fromId: string; toId: string; minutes: number /*0..2880*/; source: "api"|"manual"|"estimate"; }
// fromId/toId = place id. 저장은 manual(직접 입력)만 실질 사용. source:"api" 는 저장·백업에서 제거.

interface PhotoRecord {
  id: string; tripId: string;
  hash: string;                   // SHA-256 hex (원본 파일 바이트). 전 여행 통틀어 중복 거부
  name: string;                   // 원본 파일명
  mime: "image/jpeg";             // 저장 사본은 항상 JPEG
  size: number;                   // 변환된 Blob 크기
  date: string; time: string;     // 배치된 날짜/시각 (사용자 확인값)
  note: string;                   // 사진 메모
  metadata: { confidence: "high"|"medium"|"low"; evidence: string[];
              originalLocalTime?: string /*YYYY-MM-DDTHH:mm:ss*/; utcTime?: string; offset?: string;
              lat?: number; lng?: number; timezone?: string };
  itemId?: string; visitId?: string;   // 연결 대상(일정 or 방문 기록)
  cover?: boolean;                // 여행 대표 사진 (여행당 1개)
  storagePath?: string;           // 클라우드 업로드된 경우 "<userId>/…"
}
```
- 사진 저장: **IndexedDB Blob** (`photo:{scope}:{id}`) — dataURL 아님. 표시할 때 `URL.createObjectURL`. IDB에 없고 `storagePath`가 있으면 `private-photos` 버킷 서명 URL(120초)로 폴백.
- 여행 대표 이미지: `photos.find(cover) ?? photos[0]` 의 Blob → 없으면 `trip.cover` → 없으면 img04.

### 1.8 여행 폼 임시저장 (sessionStorage)

```json
{"version":1,"base":"<gE(existing)=JSON of 14 form fields | \"new\">","fields":{"name":"","cities":[],"startDate":"","endDate":"","timezone":"","companion":"","mode":"","pace":"","dayStart":"","dayEnd":"","accommodation":"","status":"","origin":null,"arrival":null},"cities":"쉼표 입력 원문 문자열"}
```
- 필드 14개: `name,cities,startDate,endDate,timezone,companion,mode,pace,dayStart,dayEnd,accommodation,status,origin,arrival`.
- 현재 값이 최초 값과 같으면 키 삭제, 다르면 기록. 다시 열면 "작성하던 여행 설정이 있어요" 배너. `base`가 달라졌으면(그 사이 여행이 다른 화면에서 수정됨) 복구 거부.
- 키 정리 `xb(scope)`: `ttotteona:trip-form:v1:{scope}:` 접두 키 전부 삭제(데모 초기화·계정 전환 시).

### 1.9 백업 JSON (설정 > 계정·보안 > "여행 기록 백업")

파일명 `ttotteona-travel-records-YYYY-MM-DD.json`, 2칸 들여쓰기, MIME `application/json`.

```jsonc
{
  "format": "ttotteona.travel-records",   // 정확히 일치해야 함
  "version": 1,                            // 정확히 1
  "createdAt": "2026-11-14T03:00:00.000Z",// 문자열 ≤100자
  "photosIncluded": false,                 // 정확히 false여야 import 가능
  "trips": [ {
    "id","name","cities":[…],"startDate","endDate","timezone","status",
    "cover"?,                              // /images/(coast|italy|japan|kyoto).jpg 만 통과, 그 외 삭제 (B4)
    "companion","mode","dayStart","dayEnd","pace",
    "origin"?:{lat,lng},"arrival"?:{lat,lng},"accommodation"?,"sourceAuthor"?,
    "places":[Place…(google은 축약)],"items":[…],"visits":[…],
    "routes":[{fromId,toId,minutes,source}] (source:"api" 제외),
    "dayNotes":{"YYYY-MM-DD":"…"}
  } ]
}
```
**포함하지 않음(확인, UI 문구 그대로):** "사진 파일과 사진 메모, 프로필·계정 설정은 포함하지 않습니다." (+ bookmarks, notifications, blockedAuthors, selectedTripId, 사진 PhotoRecord 전부)

**내보내기:** `MA(state)` = 위 객체를 만든 뒤 **자기 자신의 검증기 `jA`를 통과시켜** 정규화(화이트리스트 재구성). 검증 실패 시 에러 메시지가 화면에 표시되고 다운로드 안 됨. 여행이 0개면 버튼 disabled.

**가져오기 검증(`jA`):**
1. 파일 크기 > 8,388,608바이트(8MiB) → `기록 파일은 8MB 이하로 선택해 주세요. 사진 원본은 별도로 보관해 주세요.` (파일 객체 크기 + 문자열 UTF-8 길이 둘 다 검사)
2. `JSON.parse` 실패 → `JSON 기록 파일을 읽지 못했어요. 또떠나에서 내려받은 파일을 선택해 주세요.`
3. `format/version/photosIncluded` 불일치 → `지원하지 않는 기록 파일입니다. 또떠나의 ‘여행 기록 백업’에서 내려받은 파일을 선택해 주세요.`
4. 이후 모든 형식 오류는 `여행 기록 파일의 {항목} 형식을 확인해 주세요.` ({항목}: 파일/여행 목록/여행/장소/일정/방문 기록/날짜/시각/시간대/좌표/식별자 중복 등)
5. 한도: 여행 ≤1000, 장소/여행 ≤500, 일정/여행 ≤2000, 방문/여행 ≤2000, 이동구간/여행 ≤5000, dayNotes ≤731개, 영업시간 구간/요일 ≤20, 여행 기간 ≤730일(초과 시 거부), 요일 키 `0-6`, specialHours 키는 날짜(≤366개).
6. 값 범위: 날짜 `YYYY-MM-DD` 실존 검증(`toISOString` 왕복), 시각 `HH:mm`(`close`는 `24:00` 허용), duration 0..1440, priority 0..3, travelMinutes 0..2880, route.minutes 0..2880, order 0..100000, lat ±90 / lng ±180, 열거형(`provider,status,mode,pace,travelSource,source`), 문자열 길이(companion·category·장소ID 등 100~300, 기본 8MB), timezone Intl 검증, id 공백 불가·중복 불가(장소/일정/방문/여행 각각).
7. 참조 무결성: 일정의 `placeId`·route의 `fromId/toId`가 없는 장소면 **전체 거부**; 방문의 `placeId`/`itineraryItemId` 댕글링은 조용히 `undefined`로 정리.
8. 알 수 없는 추가 키는 **버려짐**(화이트리스트).
9. 비어 있으면 `이 파일에는 가져올 여행 기록이 없어요.`

**가져오기 동작:** 미리보기 모달(`기록을 새 여행으로 가져올까요?` — 파일명, `여행 N개 · 일정 N개 · 방문 기록 N개 · 하루 메모 N개`, 여행별 이름·기간) → "새 사본으로 가져오기": 모든 id를 새 UUID로 재발급(장소·일정·방문·여행, 상호 참조 매핑 유지), 이름 `slice(0,91)+" (가져옴)"`, 기존 여행에 **append**(덮어쓰기 없음), `selectedTripId`=첫 가져온 여행. 성공 토스트 `{n}개 여행을 새 사본으로 추가했어요. 기존 기록은 그대로입니다.`; 저장 실패 시 `화면에 기록을 추가했지만 기기에 저장하지 못했어요. 새로고침하지 말고 위 저장 안내를 확인하거나 현재 기록을 내려받아 주세요.` 가져오기는 `demo || user` 일 때만 가능(항상 가능).

### 1.10 그 밖의 데이터

- **권한(permissions)**: 저장되는 것은 `permission-history`뿐. 실시간 권한 상태 객체 `{photos,location,notifications,photoScope:"selected-only",notificationDelivery:"native-local"|"web-push-not-configured"|"inbox-only"}` 는 메모리(+`ttotteona:permissions` 이벤트). 웹: photos는 항상 `"prompt"`, location은 `navigator.permissions.query({name:"geolocation"})`, notifications는 `Notification.permission`(default→prompt).
- **알림 설정**: Preferences의 `notifications, quietStart, quietEnd, reminderLeadMinutes, maxNotificationsPerDay` (별도 키 없음).
- **공유 일정(shared itinerary)** (서버/샘플 공통 뷰모델): `{id, author, authorId?, title, city, country, month:"YYYY-MM", days:number, style:string, cover, sample?:true, token?, trip: Trip(공유 가능한 부분), photos?:[{id,url,note,date}]}`
- **저장한 공유 일정**: `bookmarks` 배열에 공유 일정 id를 여행지 id와 같은 배열로 저장(구분 없음).
- **차단한 작성자**: `blockedAuthors` — 서버 모드는 authorId(uuid, `/^[a-f0-9-]{36}$/` 이면 "차단한 여행자"로 표시), 샘플은 작성자 이름.
- **알림함 항목**: `Notice`. 생성 지점: 샘플 시작 시 `welcome`; "추천 일정을 적용했어요"(본문 `{여행명} · {n}개 일정. 영업정보는 방문 전에 다시 확인하세요.`); Google 정보 재조회 실패(`provider-refresh-failed`).

---

## 2. 화면 / 라우트 인벤토리

공통 셸: 상단 헤더 = 로고(`또떠나 ttotteona`, 클릭→`/`), 데스크톱 nav `홈·내 여행·여행 다이어리·탐색`(`/plan`은 "내 여행" 활성, `/shared*`는 "탐색" 활성), 빠른 검색(`placeholder 어디로 떠날까요?`, 제출 시 `/explore?q=`), 알림 벨(`/settings?tab=notifications`, 안 읽은 알림 있으면 점), 프로필 메뉴(`<details>`; 닉네임 + `이 브라우저의 여행장|나의 계정|로그인 전`; 항목 프로필 편집/알림함/권한 관리/계정·보안/도움말·개인정보 → `/settings?tab=…`, 비로그인·비데모면 로그인), `새 여행 계획` 버튼(`/trips/new`). 모바일 하단 nav 4개(홈/내 여행/여행 다이어리/탐색). 데모 배너 `prototype-note`: "이 브라우저에만 저장됩니다.{ · 샘플 여행 포함}" + 링크 `기록 백업`(→`/settings?tab=security`). 오프라인 배너 `오프라인입니다. 저장된 여행과 메모를 볼 수 있어요. 지도·경로 연결은 제한됩니다.` 푸터: `계획은 가볍게, 추억은 오래.` + 저장 상태 문구(점 + syncStatus) + `도움말 & 개인정보`(→`/settings?tab=help`). 스킵 링크 `본문으로 건너뛰기`. 로딩 `여행장을 펼치고 있어요…` / 상태 로딩 `여행을 불러오고 있어요…`. 에러 경계 `화면을 불러오지 못했어요` / `저장된 데이터는 유지됩니다. 화면을 새로고침해 주세요.` / `다시 불러오기`. 404: eyebrow `BACK TO YOUR JOURNAL`, 제목 `페이지를 찾지 못했어요`, `주소를 확인하거나 홈에서 여행을 이어가세요.` + 빈상태 `이 페이지는 아직 여행 중이에요` / `홈으로 돌아가 다음 여행을 이어가 보세요.` / `홈으로`. 토스트: 단일 `role=status`, **5.5초 후 자동 소멸**(새 토스트는 덮어씀). 문서 제목 `또떠나 · {홈|여행 계획|여행 다이어리|내 여행|캘린더|여행지 탐색|공유 일정|설정}` (그 외 `나만의 여행`). 라우트 전환 시 스크롤 복원(history POP이면 기억한 위치, 아니면 0), `main`에 포커스.

공통 빈상태 컴포넌트 `nw`: 아이콘 + h3(title) + p(body) + (선택) 파란 버튼 `{label=여행 만들기}` →to. 모달 `tw`: `<dialog>` showModal, 배경 클릭·Esc·닫기(aria-label `닫기`)로 닫힘, 닫히면 이전 포커스 복원.

### 2.1 `/` 홈 ("personal-home")
- eyebrow `MY LITTLE TRAVEL JOURNAL`, h1 `나의 여행, 한 페이지씩.` 버튼 `지난 여행 기록`(→`/trips/new?intent=memory`), 이어 쓸 여행 `g`가 있으면 `기록 이어쓰기`(→/diary), 없고 샘플 완료여행이 있으면 `샘플 다이어리 둘러보기 ›`, 둘 다 없으면 `여행지 둘러보기`(→/explore). 힌트 `사진 없이 짧은 글부터 남겨도 좋아요.` + ` 이어 쓸 여행 · {이름}`.
  - 이어 쓸 여행 g: 선택된 trip이 있고 샘플이 아니면 그것, 아니면 샘플 제외 완료여행 중 첫째, 아니면 샘플 제외 첫 여행.
- **카드1 프로필**: 배경=아바타(없으면 img04) 위 그라디언트. `내 프로필`, 설정 링크(aria `프로필 수정`), 아바타 없으면 닉네임 첫 글자 모노그램, `THE JOURNEY IS YOURS`, 닉네임, `style` 또는 `나의 속도로, 나만의 여행`, `{m}번의 여행 · {f}장의 사진`, 샘플 포함 시 `샘플 여행은 제외한 내 기록`.
- **카드2 `내 예정 일정`** (6개월 타임라인, 컴포넌트 `WT`): 우측 pill `{연도}년`(또는 `2026–2027년`)→`/calendar`; `이전 6개월`/`다음 6개월` 버튼(기준 = 오늘 월 −1부터 6개월 창, 6개월 단위 이동); `{월}월 — {월}월`; 가로 12분할이 아니라 6칸 월 헤더, 여행 칩 = 아직 완료 안 됐고(`!HT.completed`) 보관 안 됐고 기간이 창과 겹치는 것들, startDate순. 칩 위치 `left = clamp(0..5)(시작월−창시작월)*100/6 + 0.6 %`, `top = idx*49+12`, 컨테이너 최소높이 `max(132, n*49)`. 칩 텍스트 `도시 · 도시`(없으면 이름) + `MM.DD — MM.DD`, 클릭 → 여행 선택 후 `/plan`. 비면 `아직 비어 있는 계절 / 새 여행을 담아보세요 +`(→/trips/new). 하단 `날짜별 달력으로 보기 ↗`.
- **카드3 `다음 여행` / `지금 여행 중`**: 대상 h = 보관/완료 아닌 여행 중 샘플 뒤로, startDate 오름차순 첫째. 샘플이면 `샘플 여행` pill. 도시(필기체), `{시작} — {MM-DD}` + pill(D-day 배지, §3.3), 미니 지도(Leaflet) + 커버 이미지(`여행 분위기 참고 사진`), 하단 `{여행명} ›` (upcoming→/plan, 여행 중→/diary). 비면 `다음 설렘을 기다리는 중` + `여행 만들기 +`.
- **카드4 `지난 여행`**: `모두 보기`(→`/trips?filter=completed`). 스택 카드(커버=대표사진 or trip.cover, 샘플 pill `샘플 여행`, 도시, 이름, 기간, `{동행} · 사진 {n}장`), 이전/다음 버튼(aria `이전 여행 카드`/`다음 여행 카드`, 1개 이하면 disabled), 카운터 `{i} / {n}` 또는 `아직 기록된 여행이 없어요`. 정렬: 샘플 뒤, endDate 내림차순. 비면 `첫 추억을 기다리는 페이지 / 지난 여행을 등록해 보세요`(→/trips/new?intent=memory).
- **카드5 `내 여행 지도`**: select(aria `지도 기록 선택`) `방문한 곳`|`다음 여행`; 좌측 통계 3칸 `다녀온 여행 {m}`, `기록한 방문 {b}`, `소중한 사진 {f}`; 지도. 범례 `내가 남긴 위치 기록만 표시해요 · 샘플 여행 제외` / `{샘플 여행의|다음 여행의} 예정 장소예요`. 빈 상태 문구: visited `내 발자국이 모이는 지도 / 방문 기록에 위치를 남기면 이곳에서 다시 볼 수 있어요.` (+`다이어리 열기`|`첫 여행 기록하기`), planned `다음 여행에 가고 싶은 곳 / 여행에 장소를 담으면 이곳에 표시돼요.`(+`장소 담으러 가기`|`새 여행 계획`).
- 통계 정의(확인): `m`=샘플 제외·보관 제외·**완료(HT.completed)** 여행 수; `b`=샘플 제외 여행들의 `visits` 중 좌표(방문 자신의 lat/lng, 없으면 연결 장소 좌표)가 있는 것의 수; `f`=샘플 제외 여행에 속한 photos 수. 샘플 판정 = 데모 모드 && id가 `demo-`로 시작. **"다닌 날" 같은 통계는 코드에 없음(확인).**

### 2.2 `/trips` 내 여행
- eyebrow `MY TRAVEL COLLECTION`, h1 `내 여행`, 설명 `떠날 날의 설렘도, 돌아온 날의 여운도 이곳에.` 버튼 `지난 여행 기록`, `새 여행 계획`.
- 배너 `NEXT CHAPTER / 곧 떠나는 여행`: 표시상태가 upcoming|active인 여행(보관 제외, startDate순) 각각 썸네일+`이름`+`YYYY.MM.DD — MM.DD · 계획 이어하기 ↗`(→/plan). 없으면 `새로운 여행을 계획해 보세요 +`.
- 검색 `내 여행 찾기`(placeholder `여행 이름이나 도시로 검색`, `?q=`, 지우기 버튼 aria `내 여행 검색 지우기`): `이름+도시`를 NFKC 정규화·ko-KR 소문자 비교 부분일치.
- 탭(`?filter=`): `전체`(all=보관 제외 모두)·`예정`(upcoming)·`여행 중`(active)·`지난 여행`(completed)·`보관함`(archived). **기본값 completed**(잘못된 값도 completed). 카운트 줄 `{지난 여행} · {n}개 · “{q}” 검색 결과`(role=status). 정렬 endDate 내림차순.
- 카드: 썸네일(보관 아님→링크 완료면 /diary 아니면 /plan; 보관이면 링크 없음), pill(`예정된 여행|여행 중|지난 여행|보관된 여행`), 샘플이면 `샘플 여행`, 이름, `도시 · 도시`(없으면 `목적지 미정`), 기간 `YYYY.MM.DD — MM.DD`. 버튼: `다이어리 ›`, `일정 계획`(예정이면 일정 계획이 primary), 수정(`{이름} 수정`→`/trips/:id/edit`), 보관/복원(`{이름} 보관`/`복원`), 보관된 것만 삭제(`{이름} 삭제`). 보관된 여행은 `복원 후 열기 ›`.
  - 보관 토글: `status: archived ↔ 파생상태(HT)로 복원`. 확인창 없음, 실행취소 없음.
  - 복원 후 열기(`x`): status를 파생값으로 쓰고 완료면 /diary, 아니면 /plan.
- 삭제 모달 `이 여행을 삭제할까요?` — `{이름}의 일정과 앱 사진 사본·공유 링크가 함께 삭제됩니다. 휴대폰 원본은 유지됩니다.` `취소` / `여행 삭제 확인`(진행 중 `삭제 중…`). 순서: `saveNow()` → (서버모드) 클라우드 사진·공유 삭제 → IDB 사진 삭제 → 상태에서 trip·photos 제거(+selectedTripId 해제) → 토스트 `여행과 앱의 관련 사진 사본·공유를 삭제했습니다.`
- 빈 상태: 검색 결과 없음 `찾는 여행이 보이지 않아요 / 다른 이름이나 도시로 검색하거나 여행 분류를 바꿔보세요.` + 버튼 `검색 지우기`·`전체 여행에서 찾기`·`보관함에서 찾기`; 필터별: completed `다녀온 여행을 한 권씩 모아보세요 / 다녀온 곳과 날짜만 정하면, 사진 없이도 나의 여행장을 시작할 수 있어요.`(`지난 여행 기록하기`), archived `보관한 여행이 없어요 / 여행 카드의 보관 버튼을 누르면 여기서 다시 찾을 수 있어요.`(`전체 여행 보기`), 그 외 `이곳에는 아직 여행이 없어요 / 새 여행을 만들거나 다른 분류의 여행을 확인해 보세요.`(`새 여행 계획`).

### 2.3 `/trips/new`, `/trips/:id/edit` 여행 폼
- 쿼리: `?intent=memory`(지난 여행 기록 모드), `?date=YYYY-MM-DD`(시작일), `?city=`, `?timezone=`(IANA, 틀리면 Asia/Seoul).
- 제목: 수정 `여행 수정` / 기록 `지난 여행 기록하기` / 신규 `어디로 떠나볼까요?`; eyebrow `A NEW ADVENTURE`. 설명 3종: `저장한 여행 정보를 확인하고 필요한 부분만 바꿔보세요.` / `다녀온 날짜와 장소를 적으면, 사진과 추억을 담을 여행장이 열려요.` / `여행지와 날짜부터 정해요. 나머지는 나중에 바꿔도 괜찮아요.`
- 초기값(신규): 이름 `나의 새로운 여행`(memory: `다시 펼쳐보는 여행`), 시작일 = `?date` 또는 오늘+8(memory: 오늘−1), 종료일 = 시작+2(memory: 시작+0), 상태 upcoming(memory: completed). 없는 id → `여행을 찾을 수 없어요 / 삭제되었거나 이 계정에 없는 여행입니다.` + `내 여행에서 다시 선택해 주세요 / 저장된 다른 여행은 그대로 유지됩니다.`(`내 여행으로`).
- 필드: `여행 이름`(required, maxLength 100), `국가·도시 (쉼표로 여러 곳 입력)`(required, placeholder `일본 교토, 오사카`), **2개월 범위 달력**(`여행 기간` legend; 출발일/종료일 요약, `{N}박 {N+1}일` 배지, 클릭 2회 또는 포인터 드래그, 화살표/Home/End/PageUp/PageDown 키보드, Esc로 선택 취소; 안내 `출발일과 종료일을 차례로 누르거나 날짜 사이를 드래그하세요.`; 상태 `종료일을 선택해 주세요. 같은 날을 다시 누르면 당일 여행이 됩니다.` / `{시작} ~ {종료} 선택됨`; `선택 취소`; 모바일 ≤650px는 1개월), `현재 설정` 요약줄(`동행 · 이동수단 · 시작–종료 · tz`).
- `여행 스타일·세부 설정`(details, `선택 · 나중에 변경할 수 있어요`): `여행지의 현지 시간`(IANA datalist: Asia/Seoul, Asia/Tokyo, Europe/Paris, America/New_York, Pacific/Honolulu; 도움말 `한국은 Asia/Seoul, 일본은 Asia/Tokyo예요. 해외여행은 현지 시간대를 확인해 주세요.`), `함께하는 사람`(혼자/연인/친구/가족/동료), `이동수단`(도보/자동차/`대중교통 · 경로 확인 필요`), `여행 속도`(느긋하게/적당하게/알차게), `하루 시작`, `하루 마무리`(time), `숙소 (기본 비공개)`(placeholder `숙소 이름이나 주소`), `여행 상태`(예정/여행 중/완료/보관). 하위 details `출발·도착 좌표 설정`(위도 −90..90, 경도 −180..180, step any; 안내 `실제 경로 계산에 사용할 좌표입니다. 모르면 비워 두고 지도에서 장소를 선택하세요.`).
- 임시저장 배너: `작성하던 여행 설정이 있어요 / 저장하지 않고 나간 내용을 이어서 작성할 수 있어요.` `이어서 작성`·`임시 내용 버리기`; 하단 `작성 내용은 이 탭에 임시 저장됐어요. 아래 버튼을 눌러 여행에 반영하세요.`
- 버튼: `취소`(→/trips, 임시저장 삭제), 제출 `변경 저장` / `여행장 만들기`(memory) / `여행 만들기`. 종료일 미선택 중에는 disabled.
- **검증 순서와 메시지(확인):**
  1. 범위 선택 중 → `달력에서 종료일을 선택해 여행 기간을 완성해 주세요.`
  2. 로그인도 데모도 아님 → `/auth`로 이동
  3. 수정인데 다른 화면에서 변경됨 → `다른 화면에서 여행 설정이 변경됐어요. 새로고침한 뒤 최신 설정을 확인해 주세요.`
  4. 이름 공백 → `여행 이름을 입력해 주세요. 공백만 입력할 수는 없어요.`
  5. 도시 0개 → `국가나 도시를 하나 이상 입력해 주세요.`
  6. 날짜 형식 → `올바른 여행 날짜를 선택해 주세요.`
  7. tz → `여행 지역 시간대를 확인해 주세요. 예: Asia/Seoul, Asia/Tokyo`
  8. 종료<시작 → `종료일은 출발일 이후로 정해 주세요.`
  9. 기간 > 90일 차이 → `한 여행은 최대 90박 91일로 나누어 만들어 주세요.`
  10. dayEnd==dayStart → `하루 활동 시작과 종료를 서로 다르게 정해 주세요. 종료가 더 이르면 다음날로 계산됩니다.`
  11. 수정으로 기간 축소 시 기존 일정·방문·하루메모(비어있지 않은)·사진이 새 기간 밖 → `저장한 일정·방문·사진·메모가 새 여행 기간 밖에 있어요. 기록의 날짜를 먼저 조정하거나 여행 기간을 유지해 주세요.`
  12. 좌표 한쪽만 → `{출발|도착} 위도와 경도를 모두 입력하거나 두 칸을 모두 비워 주세요.` / 범위 → `{출발|도착} 좌표의 범위를 확인해 주세요.`
  13. 저장 실패 → `기기에 저장하지 못했어요. 작성 내용은 유지됩니다. 저장 공간을 확인한 뒤 다시 시도하거나 기록을 백업해 주세요.`
  - 오류가 시간대/좌표 관련이면 해당 details 자동 펼침. 입력창에서 Enter는 폼 제출 대신 막힘(조합 중 제외).
  - 성공: 토스트 memory/완료=`여행장을 만들었어요. 사진과 추억을 채워보세요.` 그 외 `여행을 저장했어요. 가고 싶은 장소를 골라보세요.` → 완료/기록=`/diary`, 보관=`/trips?filter=archived`, 그 외 `/plan`.

### 2.4 `/plan` 여행 계획
- 래퍼 크럼 `내 여행 / 일정 계획 · 이 여행의 다이어리 ↗`. 여행 없음: `나만의 여행 계획` + 지도 + `어디로 떠날까요? / 먼저 여행 날짜를 정하면 가고 싶은 장소를 담을 수 있어요.`(→/trips/new).
- 헤더: eyebrow `MAKE YOUR OWN WAY`, h1=여행명, `{시작} — {종료} · {tz} · 나만의 속도로, 차근차근`, select(aria `선택한 여행`).
- `나의 여행 설정` 요약 카드(`여행 정보는 여기서 확인하고 언제든 바꿀 수 있어요.`, 버튼 `여행 설정`): 국가·도시 / 여행 기간 / 여행 상태 + details `동행·이동·숙소 등 세부 설정 보기`(함께하는 사람, 이동수단, 여행 속도, 하루 활동 시간 `HH:mm ~ [다음 날 ]HH:mm`, 여행 지역 시간대, `숙소 · 기본 비공개`(`아직 정하지 않았어요`), 출발/도착 좌표).
- 좌측 사이드바 탭: `가고 싶은 곳 {n}` / `날짜별 일정 {n}`.
  - **가고 싶은 곳**: 안내 `장소를 담은 뒤 날짜와 시간을 정해요.`; 버튼 `이름과 지도 핀으로 직접 추가`, `직접 일정 추가`(장소 있을 때). 도시에 교토/kyoto가 없으면 안내 `{도시} 장소 이름 검색은 아직 준비 중이에요 / 위치나 좌표를 알고 있다면 직접 등록할 수 있어요. 아래 예시는 교토 여행 체험용입니다.` + 토글 `교토 샘플 장소 보기/접기`. 교토 여행이면 바로 검색 UI: 검색창 `교토 샘플 안에서 검색`(버튼 `검색`/`검색 중…`; **샘플 6곳에서 `이름 도시 분류` 문자열 `includes` 부분일치**), 카테고리 칩 `전체·문화·산책·맛집·자연`, 안내 `교토 샘플 장소 · 운영시간은 체험용입니다. 실제 장소 정보와 다를 수 있어요.`, 결과 행(썸네일, 이름, `도시 · 분류`, `+`/`✓` 추가 버튼). 이미 담음 토스트 `이미 담아둔 장소예요.`, 추가 `{이름}을 가고 싶은 곳에 추가했어요.`. 빈 결과 `검색 결과가 없어요`/`{분류} 분류에 맞는 장소가 없어요` + `다른 검색어를 입력하거나 지도에서 위치를 눌러 장소를 추가해 보세요.`(`전체 분류 보기`).
  - 장소 상세 모달(제목=장소명): 이미지(없으면 img05) + `여행 분위기 참고 사진 · 실제 장소 전경이 아닙니다.`, 주소(`주소 확인 필요`), 영업시간 표(월~일 순, `정보 없음`/`휴무`, 캡션 `일반 영업시간 · 장소 현지 시간 ({tz})`), 문구 `샘플 운영시간 · 실제 방문 전 확인 필요 · 예약 필요 여부 확인 필요`, `입장 마감·예약 가능한 시간은 영업시간과 다를 수 있어요. 방문 전 공식 안내를 확인해 주세요.`, `정보 확인일: {checkedAt|미확인} · 혼잡 정보 없음`, 버튼 `공식 홈페이지`, `길찾기`(Google Maps dir 링크), `가고 싶은 곳에 추가`/`이미 담은 장소`.
  - `내가 담은 장소 {n}`: 빈 `첫 장소를 담아보세요 / 장소를 담으면 날짜와 시간을 직접 정하거나 추천 초안을 만들 수 있어요.` 각 항목: `{이름} · 상세 설정`(→모달), 제거(aria `{이름} 제거` — **확인·실행취소 없음**, 해당 장소의 일정·이동구간도 함께 삭제), `체류 [분]`(min15 max720 step15, clamp), `우선순위`(`보통`1/`높음`2/`필수`3), `일정 추가`, `{이름} 예약 추가`(고정 일정).
  - 방문 선호 모달 `{이름} · 방문 선호`: `장소 시간대 (여러 국가 여행용)`, `선호 방문 시간`, `장소 메모`, 체크 `숙소·집 등 민감한 위치로 표시 (공유 제외)`, `방문 선호 저장`; 실패 토스트 `IANA 시간대를 확인해 주세요.`
  - 직접 장소 추가 모달 `나만의 장소 추가`: `장소 이름`, 위도/경도(required), 안내 `장소를 등록하려면 위치가 필요해요. 지도에서 위치를 누르면 좌표가 채워집니다. 배경 지도가 보이지 않으면 확인한 위도·경도를 직접 입력해 주세요. 운영시간·예약 필요 여부는 확인 필요로 기록합니다.` 버튼 `가고 싶은 곳에 추가`. 생성값 `{id:uuid,name,city:cities[0]??"",country:"",timezone:trip.tz,lat,lng,category:"직접 등록",provider:"manual",duration:60,priority:1}`. 이름 비면 토스트 `장소 이름을 입력해 주세요.`
  - **날짜별 일정**: 필터 select(aria `날짜별 일정 필터`: `전체 날짜`+각 날짜), 링크 `다이어리 ›`, 버튼 `직접 일정 추가`; 초안 있으면 박스 `추천 초안 / 아직 저장되지 않았어요. 확인 후 일정에 적용해 주세요.`; 일정 카드(드래그 가능=고정 아님): `MM-DD`, 시간, `{n}분`, 장소명(`장소 확인 필요`), reason, 메모, `이동 {n}분 · {실제 경로|직접 입력|추정|없음}`, warnings, 버튼 `시간·날짜 수정`, 고정/고정해제(aria `{이름} 고정|고정 해제`), 삭제(토스트 `일정을 삭제했어요. 저장한 장소는 유지됩니다.`), 위/아래(고정이면 disabled). 순서 바꾸기=두 항목의 date·time·order 교환; 고정 항목이면 `고정한 일정은 고정을 해제한 뒤 이동해 주세요.` 빈 `아직 비어 있는 일정`/`{날짜}에는 아직 일정이 없어요` + `직접 일정 추가로 날짜와 시간을 정하거나 아래에서 추천 초안을 만들어 보세요.` / `먼저 가고 싶은 장소를 담으면 일정을 만들 수 있어요.`(`장소 담으러 가기`).
  - 충돌 박스 `확인이 필요한 충돌`(목록), 미배정 박스 `미배정 · {장소명}` + 사유.
  - 하단: `추천 일정 만들기`(일정이 이미 있으면 `고정하지 않은 일정 다시 추천`; 진행 `조건을 확인하고 있어요…`; 장소 0개면 disabled), 초안 있을 때 `일정에 적용`/`초안 취소`, 직전 변경 되돌리기 `변경 취소`(그 여행의 마지막 일정 스냅샷 1단계; 장소 제거 시 초기화됨).
  - 일정 편집 모달 `일정 시간과 메모`: `일정에 넣을 장소`(바꾸면 duration도 장소값으로), 안내 `장소 현지 시간으로 입력하세요. 저장하면 운영시간·이동 충돌을 확인합니다. 고정하지 않은 일정은 다음 추천에서 바뀔 수 있어요.`, 날짜(min/max=여행기간), 시작 시간, `체류시간 (분)`(1..1440), `이동시간 (분)`(0..2880 → travelSource manual), 메모, 체크 `이 일정 고정`, 버튼 `저장하고 충돌 재검사`.
- 우측: 지도 카드 `마음이 향하는 곳을 담아보세요` + `{n}곳`, 캡션 `지도의 빈 곳을 누르면 직접 장소를 추가할 수 있어요. · 혼잡 정보 없음`; details `이동시간 직접 입력 · 경로 미지원 구간`(안내 `직접 입력한 시간도 추천 시 충돌 검사에 사용합니다. 점선은 도로 경로가 아닙니다.`; 장소 목록 인접쌍 `A → B` 입력 `분` 0..2880 — 담은 순서 기준 인접쌍만); 안내 `추천은 여행을 위한 초안이에요. / 일반 영업시간과 날짜별 특별 휴무는 다를 수 있어요. 확정되지 않은 정보는 확인이 필요하다고 표시하며, 실제 가격이나 혼잡도를 만들어내지 않아요.`
- 초안 무효화: 초안 생성 시점의 조건 스냅샷(`pD`: 기간·tz·dayStart/End·mode·pace·origin·arrival·places·routes·items)이 바뀌면 초안을 닫고 `장소·이동시간·여행 설정이 바뀌어 이전 추천 초안을 닫았어요. 변경한 조건으로 다시 추천해 주세요.` Google 정보 재조회 필요 장소가 있으면 추천 거부: `저장한 Google 장소의 최신 정보가 필요합니다. 인터넷 연결 후 다시 로그인하거나 장소를 재검색해 주세요.`
- 적용 토스트 `일정을 적용했어요. 캘린더와 다이어리에서도 볼 수 있습니다.`

### 2.5 `/calendar` 캘린더
- eyebrow `DAYS TO LOOK FORWARD TO`, h1 `여행 캘린더`, `달력 속 작은 표시 하나가, 기다리는 하루를 만들어요.` 카드 제목 `내 여행 달력`(같은 컴포넌트의 비-full 모드 제목은 `내 예정 일정`이지만 홈은 별도 타임라인을 쓰므로 실제로는 full 모드만 사용됨). 헤더 `일정 추가` 아이콘(→/trips/new). `이전 달`/`{Y}년 {M}월`/`다음 달`/`오늘`. 필터 select `여행별 필터`(`모든 여행` + 보관 제외 여행들; 선택 시 그 여행 시작월로 이동, 지난 여행이면 `지난 기록 포함` 자동 체크), 체크 `지난 기록 포함`(기본: 선택 여행 endDate<오늘이면 on). 기본 월 = 선택 여행의 시작월(없으면 오늘 월).
- 표시 대상: 보관 제외 && (모든 여행 또는 선택 여행) && (지난 기록 포함 || endDate ≥ 오늘). 날짜 칸 = 일월화수목금토(일요일 클래스), 여행 기간 칸은 `in-trip` + 점, 오늘 `is-today`, full 모드는 칸 안에 `{여행명}<br>{n}개 일정`(그날 items 수).
- 칸 클릭: 해당 날짜 여행 ≥2개 → 모달 `{날짜} · 기록할 여행 선택` / `같은 날짜에 여행이 여러 개 있어요. 열고 싶은 여행을 골라주세요.`; 1개 → 선택 후 `/diary?date=`; 0개 → `/trips/new?date=YYYY-MM-DD` (+ 과거면 `&intent=memory`).
- 범례: `{첫 표시 여행명}` + `MM.DD – MM.DD`, 없으면 `아직 예정된 여행이 없어요`.

### 2.6 `/diary` 여행 다이어리
- 여행 없음: `기록할 여행을 먼저 골라주세요 / 다녀온 여행을 등록하면 사진이나 일정 없이도 감상을 남길 수 있어요.`(`지난 여행 기록하기`).
- 헤더 eyebrow `MOMENTS TO KEEP`, h1 `여행 다이어리`, `사진도, 한 줄 감상도. 나만의 여행을 날짜별로 남겨보세요.` select(aria `다이어리 여행 선택`), 버튼 `감상 쓰기`(감상 textarea 포커스·스크롤), `사진 가져오기`(파일 선택; 네이티브는 시스템 선택기 최대 500장), 문구 `사진 없이 감상만 남겨도 좋아요.` 화면 전체가 **드롭존**(파일 드롭→가져오기). 파일 입력 `accept="image/jpeg,image/png,image/heic,image/heif" multiple`(aria `여행 사진 파일 선택`).
- 책 표지: 배경=대표사진, eyebrow `PAGES OF MY JOURNEY`, 여행명, `{시작} — {종료} · {도시}`, 칩 `내 여행 사진`|`여행 분위기 참고 사진`.
- 날짜 이동: `이전 일`/`다음날` 버튼(경계에서 disabled), `DAY {n}`(n = 시작일로부터 +1), date input(min/max=여행기간), tz 표시. 쿼리 `?date=`(여행 기간 안이어야 함), 없으면 sessionStorage 마지막 날짜, 없으면 시작일. 가로 칩 nav `기록한 날`: dayNotes(공백 제외)·visits·photos가 있는 날짜 `M.D`(aria `{M}.{D} 기록 보기 · {Y}년`).
- 빈 날 CTA 버튼 `사진으로 채우는 오늘의 페이지 / 사진을 가져오고, 오래 기억할 순간을 남겨보세요.`
- 탭: `하루 기록`(일정) | `사진 앨범`(사진) | `지도`; 우측 `방문 기록 추가`. 일정 탭에 그날 계획이 있으면 체크 `계획도 함께 보기 {n}개`(기본: 여행이 아직 완료 전이면 on, 완료면 off).
  - 타임라인: 계획 항목(`예정`, pill `계획`, `예정 체류 {n}분 · 실제 방문시간은 별도 기록`) + 방문 항목(`실제 방문 기록`/`사진으로 추가한 방문 기록`, pill `방문`)을 시간순. 항목 버튼: `사진보기 {n}장`/`사진닫기`/`사진 추가`, 계획에는 `실제 방문 기록`, 방문에는 `기록 수정`·`기록 삭제`. 
  - `따로 남긴 사진 {n}장`: 일정/방문에 안 묶인 사진 (`일정이나 방문 기록에 연결되지 않은 사진도 이 날짜에 함께 보관돼요.` / `계획에 연결한 사진과 별도로 남긴 사진도 이 날짜에서 볼 수 있어요.`).
  - 빈 `오늘의 순간을 남겨볼까요? / ‘방문 기록 추가’로 다녀온 곳을 적거나, ‘감상 쓰기’로 하루를 남겨보세요.` / 사진 탭 `아직 이 날짜의 사진이 없어요 / 사진을 가져오거나, 사진 없이 한 줄 감상만 남겨도 좋아요.`
  - 직전 가져오기 되돌리기 박스 `최근 사진 가져오기를 되돌릴 수 있어요.` `가져오기 실행 취소`(그 가져오기로 생긴 사진·방문 기록 삭제; 페이지 이동/다른 날 선택 시 소멸).
- 방문 기록 모달 `오늘의 방문 기록` / `방문 기록 수정`: 안내 `{날짜} · {tz}의 실제 방문 기록입니다. 예정 일정은 변경되지 않아요.`; `방문 장소·기록 제목`(required maxLength 150), `실제 방문시간`(time), `남기고 싶은 메모`; 버튼 `기록 저장`/`기록 수정 저장`; 검증 토스트 `기록 제목을 입력해 주세요.` / `실제 방문시간을 입력해 주세요.`; 성공 `방문 기록을 남겼어요.`/`방문 기록을 수정했어요.` 계획 항목에서 열면 제목·시간·장소 좌표를 미리 채움(itineraryItemId·placeId·lat·lng 연결).
- 삭제 모달 `이 방문 기록을 삭제할까요?` — `{이름}의 방문 기록을 삭제합니다. 연결된 사진은 해당 날짜의 사진 앨범에 남고, 예정 일정은 유지됩니다.` `방문 기록 삭제 확인` → 토스트 `방문 기록을 삭제했어요. 연결된 사진은 사진 앨범에 남아 있어요.`
- 오른쪽: 카드 `Dear, my journey`(필기체) / h2 `오늘은 어떤 하루였나요?` / textarea(aria `오늘의 감상`, placeholder `잊고 싶지 않은 장면을 적어보세요…`, **maxLength 없음**, 입력할 때마다 즉시 저장 = `dayNotes[date]`), 상태줄 `이 브라우저에 자동 저장됩니다.`|`작성 내용은 자동 저장됩니다.`|저장 문제 시 `아직 저장을 확인하지 못했어요. 화면 상단의 저장 안내를 확인해 주세요.`; 요약 카드(`{y} · 사진 {n}장`, `전체 일정 보기 ›`); 안내 `선택한 사진만 분석합니다. 촬영일·GPS가 없으면 직접 지정해 주세요. 파일 수정일이나 현재 위치로 촬영 정보를 추측하지 않습니다.`
- **사진 정리 미리보기 모달**(제목 `사진 정리 미리보기`, wide): `원본 분석 → 연결 확인 → 적용. 사진은 이 기기에 저장되며 {사용자가 켠 클라우드 동기화로 비공개 업로드됩니다.|클라우드로 업로드하지 않습니다.}`; 진행 `progress {i} / {n}` + `취소`; 체크 `시간대 없는 촬영 시각이 {tz}의 현지 시각임을 확인합니다`(켜면 전체 재매칭 시 confirmedTimezone=여행 tz); 행: 파일명, pill(`중복 제외`|`실패`|`기존 일정 연결`|`새 방문 후보`|`직접 확인`), 사유 문장, 입력 날짜/시간/연결 대상(select: `새 방문 기록으로 추가` + 이 여행의 일정들 `날짜 시간 장소명` + 방문 기록들 `이름 · 방문 기록`), 체크 `이 사진의 날짜·시간·연결 대상을 확인했습니다`; HEIC/HEIF는 `HEIC/HEIF 미리보기는 이 환경에서 지원하지 않습니다. 원본 메타데이터를 유지한 JPEG로 변환해 다시 선택해 주세요.`; 버튼 `실패한 파일 다시 분석`, `{n}장 적용`(진행 `사진을 안전하게 저장하는 중…`). 적용 토스트 `{n}장을 정리했어요. 예정시간은 변경하지 않았습니다.{ {m}장 재확인이 필요해요.}`; 검증 `여행 기간 안의 날짜를 선택해 주세요.` / `사진의 시간을 입력해 주세요.` / `현재 여행에 있는 연결 대상이나 새 방문 기록을 선택해 주세요.` / `사진의 연결 내용을 확인해 주세요.`; 동시 가져오기 `현재 사진 저장이 끝난 뒤 다음 사진을 가져와 주세요.`
- 사진 라이트박스 `사진 속 여행`: 이전/다음 사진, `{date} · {time}`, `사진 메모` textarea(즉시 저장), 버튼 `대표 사진`(여행 내 단일 cover, 토스트 `이 여행의 대표 사진으로 설정했어요.`), `연결 해제`(`일정 연결만 해제했습니다. 사진 탭에는 남아 있어요.`), `앱 저장 사진 삭제`(`앱에 저장한 사진만 삭제했어요. 기기 원본은 그대로입니다.`; 확인창 없음). 썸네일 로딩 `사진 불러오는 중…`, 실패 `사진을 불러오지 못했어요`.

### 2.7 `/explore` (+ `?tab=shared`, `/shared`, `/shared/:token`)
- `ExploreHub`: eyebrow `A LITTLE INSPIRATION`, h1 `다음 이야기를 찾아서`, `좋은 계절과 먼저 다녀온 여행자의 기록에서 영감을 얻어요.` 탭(`aria-label 탐색 메뉴`) `여행지 · 언제 떠나면 좋을까` | `먼저 다녀온 여행자 · 공유 일정`(`?tab=shared`).
- **여행지 탭**(`CA`): 검색 `여행지 검색`(placeholder `어떤 도시가 궁금한가요?`, `?q=`), 월 select(`1월`..`12월`, `?month=`, 기본=이번 달), 버튼 `저장한 곳`(`?saved=1`, aria-pressed). details `계절 정보 · 교토·도쿄 제공`(`다른 도시도 검색해서 직접 여행을 만들 수 있어요.` / `일반적인 계절 정보이며 실시간 날씨·혼잡도·가격에 따른 추천이나 정렬은 제공하지 않습니다.`). 제목 `{M}월에 살펴볼 여행지` | `저장한 여행지` + `{n}곳`. 카드: 이미지(`{도시} 여행 분위기 참고 사진`), 저장 하트(aria `{도시} 저장`, bookmarks 토글), pill `{season}`(선택월이 months에 있을 때) 아니면 `정보 준비 중`; eyebrow=국가, h2 `{도시}<span>{months.join(" · ")}월 추천</span>`, 본문 `reason` 또는 `{M}월의 지역별 계절 자료는 아직 확인 중입니다. 확인된 11월 자료를 참고할 수 있습니다.`; details `계절 정보의 출처와 확인일`(`일본정부관광국 JNTO ↗` · `{checkedAt} 확인` / `일반 계절 정보 · 실제 여행 날짜의 예보가 아닙니다.`); 버튼 `이곳으로 여행 계획 만들기` → `/trips/new?city={encoded}&timezone={tz}`. 필터: `도시+국가` 소문자 부분일치(+저장한 곳). 월 필터는 목록을 걸러내지 않고 pill/문구만 바꿈. 빈 상태 `아직 소개하지 않은 여행지예요`(저장 모드 `조건에 맞는 저장한 여행지가 없어요`) / `소개된 여행지만 등록할 수 있는 것은 아니에요. 원하는 목적지로 직접 여행을 만들 수 있어요.` 버튼 `입력한 곳으로 여행 만들기`(→/trips/new?city=)|`새 여행 만들기` + `검색·저장 필터 초기화`. 하단 히어로 `일상에서 한 걸음, 새로운 나에게 한 걸음.` / `어디로든 떠날 수 있는 날을 위해.` + 안내 `사진은 분위기 참고용이며 실시간 전경이 아닙니다. 이미지: Unsplash · 검증된 시즌 자료부터 순차적으로 제공됩니다.`
- **공유 일정 탭**(`vA`): 제목 `여행자의 작은 안내서` / `먼저 다녀온 여행자의 발자국에서, 나만의 다음 여행을 찾아요.` eyebrow `JOURNEYS WORTH SHARING`; 우측 버튼 `내 일정 공유`(데모: `공유 미리보기`; 선택 여행이 있을 때). 컨트롤: 검색 `도시 또는 여행 제목 검색`(제목+도시+국가 **대소문자 구분** includes), select `모든 방문 월`(1월..12월; `month.endsWith("MM")`), `모든 스타일`(산책/문화/맛집; `style.includes`), `모든 일수`(`3일 이하`/`7일 이하`; `days<=N`), 정렬(`최근 방문순`=month 내림차순 / `짧은 일정순`=days 오름차순), 토글 `저장한 일정`/`전체 보기`. 차단된 작성자 제외. 카드: 커버, pill `샘플 공개 일정`|`완료된 공개 여행`, 저장 아이콘(aria `{제목} 저장`), eyebrow `{city} · {month} · {days}일`, 제목, `{author} · {style}`, 버튼 `일정 보기 ›`. 빈 `아직 공개된 여행이 없어요 / 완료한 여행 중 원하는 날짜와 장소만 골라 공유할 수 있어요.` 데모에서는 샘플 1건만(`explore-data.json`).
  - 상세 모달(제목=일정 제목): `{author} · {month} · {days}일 · 샘플 데이터`, 항목 행 `날짜 시간 / 장소명 / n분`, 사진 그리드(서버), 안내 `새 날짜의 운영시간과 경로를 다시 확인하는 독립된 초안으로 복사합니다. 원본과 사진은 수정·복제하지 않습니다.`, `내 여행 시작일`(date, 기본 오늘+8), 버튼 `내 여행으로 가져오기`/`신고`/`작성자 차단`. 가져오기 토스트 `내 여행으로 독립 복사했어요. 새 날짜의 영업시간·교통을 다시 추천해 주세요.{ 확인할 충돌이 있습니다.}` → `/plan`. 복사 로직 `iA`: §3.8. 신고(샘플): `샘플 일정은 신고 대상이 아닙니다.`, 실제: `신고가 접수되었습니다.`(사유 고정 `부적절한 공개 내용`). 차단: 서버 authorId 있으면 `block` 호출 후 blockedAuthors에 추가, 모달 닫기.
  - 공유하기 모달: 제목 `공유하기 전에 확인해 주세요`(데모 `내 일정 공유 미리보기`); 데모 안내 `테스트 모드에서는 공개될 내용을 미리 볼 수 있어요. 실제 공유 링크는 만들어지지 않습니다.`; `기본은 나만 보기입니다. 숙소·집·향후 동선·방문 기록은 제외합니다. 사진은 아래에서 직접 선택한 것만 GPS 정보를 지운 사본으로 공유합니다.` `공개 범위`(`링크를 아는 사람`=link / `전체 공개 · 완료된 여행만`=public), 체크 `선택한 일정 메모 포함`, `공유할 날짜`(체크박스들), `공유할 장소`(sensitive는 disabled), `공유할 사진 · 기본 제외`(클라우드 동기화된 사진만), 미리보기 박스 `공개 미리보기 · {n}개 일정`, 경고 `클라우드 저장을 마친 뒤 공유해 주세요. 현재: {syncStatus}`, 버튼 `선택한 항목 공유`/`공유 중…`(데모 `미리보기 닫기`). 데모에서 실제 공유 시도 토스트 `샘플 모드에서는 공개하지 않습니다. 실제 링크 발급은 로그인과 서버 연결 후 사용할 수 있어요.`; 성공 `선택한 항목만 공유했습니다. 언제든 공유를 중지할 수 있어요.`
  - 섹션 `내가 공유한 일정`: 행 `제목` + `공유 링크 열기`(→`/shared/{token}`), 버튼 `링크 재발급`(토스트 `기존 링크를 취소하고 새 링크를 발급했어요.`), `공유 중지`(`공유를 중지했어요.`).
  - `/shared/:token`: 데모면 에러 `공유 링크를 열려면 Supabase 연결이 필요합니다.`; 서버면 `get{token}`로 불러와 모달 자동 오픈. `/shared`(토큰 없음)은 크럼 `탐색 / 여행자 일정` + 같은 화면.

### 2.8 `/settings?tab=…` (기본 profile; 잘못된 값→profile)
상단 퀵링크 카드 3개(`내 여행`, `캘린더`, `공유 일정`→`/explore?tab=shared`). 좌측 메뉴 `프로필·권한 관리·알림함·계정·보안·도움말·개인정보`. eyebrow `YOUR TRAVEL SPACE`, h1 `설정`, `나의 여행 취향과 소중한 기록을 관리해요.`
- **profile** `내 프로필`: 아바타(또는 첫 글자), 닉네임, 부제(`샘플 체험 계정 · 기기 저장`|이메일|`둘러보는 여행자`), `프로필 사진 변경`(file image/jpeg,png; >5MB 토스트 `프로필 사진은 5MB 이하로 선택해 주세요.`; 변환 실패 `JPEG/PNG 사진을 다시 선택해 주세요.`; 256px q0.8 dataURL), `닉네임`(maxLength 30), `선호 여행 스타일`(5개 옵션), 버튼 `저장한 여행지 보기`(→/explore?saved=1). 데모면 박스 `샘플 데이터 체험 모드 / 실제 회원 계정이 아닙니다. 이 브라우저에만 저장되며 클라우드와 분리됩니다.` + `빈 여행장으로 시작` → 확인 모달 `빈 여행장으로 시작할까요?` / `이 브라우저의 데모 여행과 사진을 지우고 새로 시작합니다.` / 버튼 `빈 여행장으로 시작` → 토스트 `빈 여행장으로 시작합니다.`
- **permissions** `내가 선택하는 접근 권한` / `필요한 순간에 목적별로 선택해요. 거절해도 수동 여행 기록은 사용할 수 있어요.` 행: 사진(상태 · `선택한 사진만 가져오기`, 버튼 `사진 선택`→/diary), 현재 위치(`길찾기 출발점 확인에만 사용해요. 촬영 위치로 쓰지 않아요.`, 버튼 `위치 확인`→토스트 `현재 위치를 확인했어요: {lat.3}, {lng.3}`), 기기 알림(버튼 `알림 권한 확인`, 토스트 `알림 지원과 권한 상태를 확인했습니다. 미지원 환경에서는 앱 알림함을 사용해요.`), 사진 클라우드 동기화 스위치(데모/비로그인 disabled; `켜면 이후 적용하는 선택 사진의 사본과 메타데이터를 비공개 Storage에 저장합니다.` / `끄더라도 이미 업로드한 사진은 자동 삭제되지 않습니다.`). 상태 라벨: `미요청|일부 허용|허용|거절|철회됨|지원 안 됨|확인 중`. 버튼 `권한 상태 새로고침`, `앱 저장 사진 모두 삭제`(모달 `앱에 저장한 사진을 삭제할까요?` / `앱에 복사하거나 업로드한 사진을 삭제합니다. 기기의 원본 사진은 삭제하지 않습니다.` → 토스트 `앱의 사진 사본을 삭제했습니다. 기기 원본은 그대로입니다.`), details `권한을 바꾸고 싶어요`. `사진 매칭 기준`: 체크 `촬영시각·GPS가 확실하고 기존 일정이 하나로 일치하면 자동 적용`, 안내 `불확실한 사진은 미리보기에서 직접 확인합니다. 자동 적용 후 실행 취소할 수 있어요.`, `최대 거리 (미터)`(10~2000), `시간 차이 (분)`(1~720).
- **notifications** `알림함` + `모두 읽음`; 스위치 `여행 일정 알림`(`지원되는 네이티브 기기에서는 아래에서 선택한 시간 전에 안내합니다. 브라우저 백그라운드 푸시는 아직 연결되지 않았습니다.`; 켜면 토스트 `지원되는 기기에서는 권한 확인 후 알림을 예약합니다.`), `방문 몇 분 전 알림`(`정시`,`5분 전`,`15분 전`,`30분 전`,`60분 전`), `하루 최대 알림 수`(`1회·3회·5회·8회·12회`), `방해금지 시작 (여행지 시간)`, `방해금지 종료`; 알림 행(클릭=읽음, 안 읽음 점, `toLocaleString("ko-KR")`), 빈 `아직 도착한 알림이 없어요.`
- **security** `계정과 소중한 기록`: 안내(데모 `현재 데이터는 데모 저장소에만 저장됩니다.` / 서버 `개인 여행과 사진은 로그인한 본인만 접근할 수 있도록 서버 접근 정책을 사용합니다.` + `오프라인에서는 저장된 일정과 메모를 열람할 수 있어요. 지도·실시간 경로에는 인터넷 연결이 필요합니다.`), **여행 기록 백업**(§1.9: 제목 `여행 기록 백업`, 설명 `여행 설정·저장한 장소·일정·방문 기록·날짜별 메모를 JSON 파일로 보관하고 다시 가져올 수 있어요.`, 버튼 `여행 기록 내려받기`/`기록 파일 가져오기`(`파일 확인 중…`), 작은 글씨 `파일 하나에 최대 1,000개 여행·8MB까지 보관할 수 있어요. 가져온 여행은 이름에 ‘가져옴’을 붙여 추가합니다. 기존 여행은 덮어쓰지 않아요. 파일에는 숙소·메모 등 개인 기록이 담기므로 보관할 곳을 확인해 주세요.`, 완료 `{n}개 여행을 추가했어요. 내 여행에서 확인하기 ↗`), 로그인 전 `이메일 로그인`(→/auth), 로그인 후 이메일+`비밀번호 재설정`(→/auth?mode=reset)+`로그아웃`(토스트 `로그아웃했어요. 기기의 계정 캐시도 정리했습니다.`)+`회원탈퇴 · 내 데이터 삭제`(모달 `회원탈퇴와 데이터 삭제` / `내 비공개 사진·여행·계정과 공유 링크를 삭제합니다. 이 작업은 되돌릴 수 없습니다.` + 입력 `확인을 위해 ‘회원탈퇴’를 입력해 주세요` 일치해야 활성), `차단한 작성자` 목록(`차단 해제`).
- **help** `편안한 여행을 위한 안내`: details 4개 — `샘플과 실제 연결은 어떻게 다른가요?`, `개인정보 안내`, `이용 안내·출처`, `앱 설치와 오프라인` (본문 전문은 소스에서 verbatim 필요 시 이 파일 §5의 해당 문구 참조). 하단 `사진 다이어리로 돌아가기`.

### 2.9 `/auth` (`?mode=login|signup|reset|update`)
좌측 사진(img04) + 필기체 `Collect moments, not things.` 우측 카드: eyebrow `WELCOME TO 또떠나`, h1 모드별 `다시 만나 반가워요|첫 여행을 함께해요|비밀번호를 잊으셨나요?|새 비밀번호 설정`, `여행의 시작부터 추억의 마지막 장까지.`; 미연결 경고 `이 프로토타입에서는 이메일 로그인이 아직 연결되지 않았습니다. 로그인 없이 여행 계획과 다이어리를 체험할 수 있으며, 기록은 이 브라우저에 저장됩니다.` 필드 `이메일`(update 모드 제외), `비밀번호`(reset 제외, minLength 8), 제출 `로그인|회원가입|재설정 메일 보내기|비밀번호 변경`(처리 중 `처리 중…`; **이 빌드는 항상 disabled**), 링크 `로그인/회원가입`, `비밀번호 재설정`, `연결된 제공자의 로그인만 표시합니다.`, `먼저 둘러보기 ›`(로그인 상태 `홈으로`). 성공/오류 메시지: `가입 확인 메일을 보냈습니다. 받은 편지함에서 인증해 주세요.` / `비밀번호 재설정 메일을 요청했습니다. 받은 편지함을 확인해 주세요.` / `비밀번호를 변경했습니다.`(→`/settings?tab=security`) / `반가워요. 여행을 이어가 볼까요?`(→`/`). Supabase 오류는 `error.message` 원문 표시.

---

## 3. 도메인 규칙 / 알고리즘

### 3.1 상수
`HE=10`분(이동 후 여유), 점심 구간 `UE=750(12:30)`~`WE=795(13:15)`, 일일 최대 방문 `GE={relaxed:4, balanced:6, active:8}`, 시간 격자 15분, 기본 일정 체류 60, 장소 체류 15..720(카드)/1..1440(일정). `mr`=기본 영업시간 09:00–17:00 모든 요일(샘플 전용).

### 3.2 이동시간 추정 `kE(trip, from, to)`
```
if from.id && from.id == to.id: return {minutes:0, source:"manual"}
route = trip.routes.find(fromId==from.id && toId==to.id)
if route && isFinite(route.minutes) && route.minutes>=0: return route            // 사용자가 입력한 값 우선
d = haversine(from,to) in meters   // R = 6371000 (12742e3 = 2R), asin 대신 atan2 사용
if trip.mode=="TRANSIT" || d > (mode=="WALK" ? 15000 : 100000):
    return {minutes: Infinity, source:"estimate"}                                // "경로 확인 필요"
speed = (mode=="WALK") ? 70 : 450                                                // m/분 (도보 4.2km/h, 차 27km/h)
minutes = max( d>30 ? 5 : 0 , ceil( d*1.3 / speed / 5 ) * 5 )                    // 직선거리×1.3, 5분 올림
return {minutes, source:"estimate"}
```
`IE`: 다음 일정이 `travelSource=="manual"`이고 `travelMinutes`가 유효하면 그 값을 우선(= 일정 모달의 "이동시간").

### 3.3 여행 상태 / D-day (`HT`)
```
today  = date of now in TRIP.timezone                     // dv(now, trip.timezone)
r      = days(today → trip.startDate)                      // 양수=아직 안 옴
completed = trip.status=="completed" || trip.endDate < today
upcoming  = !completed && r > 0
title = completed ? "다녀온 여행" : upcoming ? "다가오는 여행" : "여행 중"
badge = completed ? "여행 완료" : upcoming ? "D − {r}" : r==0 ? "오늘 출발" : "여행 {1-r}일 차"
next  = (!completed) ? first item with startInstant >= now (장소 tz 기준) : undefined
```
화면용 4분류 `C(trip)`: `archived` → "archived", `HT.completed` → "completed", `HT.upcoming` → "upcoming", 그 외 "active". 저장된 `status`의 upcoming/active는 **무시**되고 파생값이 쓰임(저장 status가 의미 있는 값은 `completed`·`archived`뿐 — completed는 미래 날짜여도 "지난 여행"으로 강제). 보관 복원 시 파생값을 다시 status에 기록.
선택 여행(`trip`) 결정: `selectedTripId`가 보관 아닌 여행이면 그것, 아니면 보관 제외 중 `endDate>=오늘(KST)`인 것 중 startDate 가장 빠른 것, 없으면 endDate 가장 늦은 것.

### 3.4 추천 일정 `VE(trip)` — 자동 배치 (의사코드)
```
days = dateRange(startDate,endDate)                 // 731일 초과 예외
result = { items: trip.items.filter(locked).copy, unassigned: [], conflicts: [] }
fixedPlaceIds = set(result.items.placeId)
queue = unique(trip.places by id)
        .filter(p => !fixedPlaceIds.has(p.id))      // 고정 일정이 이미 있는 장소는 재배치 대상 아님
        .sort(priority DESC, id ASC)                // 필수(3) > 높음(2) > 보통(1), 동률은 id 사전순
for place in queue:
   if place is google-stub(정보 다시 불러오기):  unassigned("Google 장소 최신 정보를 아직 불러오지 못했습니다. 온라인에서 장소 정보를 다시 확인해 주세요."); continue
   if !(1 <= place.duration <= 1440):          unassigned("체류시간은 1~1440분이어야 합니다."); continue
   placed = null; occupied = sortedByStart(result.items as {item,place,start,end})   // 고정 + 이미 배치된 것
   for day in days:                              // 첫날부터 채움 (지리적 군집화 없음 ★)
       t0 = dayStart(분), t1 = dayEnd(분); if t1 <= t0: t1 += 1440
       slots = [t0, t0+15, … , t1]               // 15분 격자 (floor((t1-t0)/15)+1개)
       if place.preferredTime: slots.sort(by |slot - preferredTime| asc)    // 가까운 시각 우선
       for s in slots:
           date = (s >= 1440) ? day+1 : day; if date > endDate: continue
           cand = { id:`${tripId}:${placeId}:${date}`, placeId, date, time:HH:mm(s mod 24h), duration:place.duration,
                    travelMinutes:0, travelSource:"none", locked:false, note:place.note??"", order:0,
                    checkedAt, sourceUrl, warnings: RE(place,date) }
           error = zE(trip, place, toInterval(cand), occupied)      // §3.5 의 규칙 하나라도 위반하면 문자열 반환
           if !error: cand.reason = `${duration}분 체류와 이동 여유 10분을 확보했습니다. ${hours있음?"제공된 영업시간 안에 배치했습니다.":"영업시간은 직접 확인해 주세요."}${preferredTime?" 선호 시간대에 가까운 빈 시간을 우선했습니다.":""}`
                      placed = cand; break (두 루프 모두)
           else lastReason = error; errors.add(error)
   if placed: result.items.push(placed)
   else unassigned(`${errors(‘하루 활동시간보다’로 시작하는 것 제외)[0..3].join(" ") || "여행기간 안에 영업시간·이동시간·식사시간을 만족하는 빈 시간이 없습니다. 날짜를 늘리거나 체류시간을 줄여 주세요."} 날짜·이동시간·체류시간을 조정해 다시 추천할 수 있어요.`)
// 후처리
ordered = all items sorted by (start asc, id asc)
for i: item.order=i; item.travelMinutes = kE/IE(prevPlace or origin → place).minutes if finite else 0
       item.travelSource = that.source ?? "none"; if source=="estimate": warnings += "직선거리 기반 이동 추정입니다. 실제 길찾기로 재확인하세요."
result.items = ordered + (ordered에 없는 기존 고정 항목)
result.conflicts = detectConflicts(trip, result.items)          // §3.6
```
- **중요한 특성(확인):** 비고정 기존 일정은 모두 버려지고 처음부터 재배치. 고정(`locked`) 일정만 보존(날짜·시각 그대로, 배치 대상에서 제외). 같은 장소를 하루에 여러 번 넣지 않음(장소당 1개 일정). 같은 날 같은 장소 id 충돌은 `id`가 `${tripId}:${placeId}:${date}`.
- 영업정보 경고 `RE(place,date)`: 요일 영업시간 없음 → `영업시간 확인 필요 — 추천 초안입니다.`; `date > hoursValidThrough` → `특별 영업시간 확인 범위 밖입니다. 출발 전에 재확인하세요.`; 샘플 → `샘플 운영시간입니다. 실제 영업정보가 아닙니다.`; 항상 `혼잡 정보 없음`.
- 영업시간 처리 `NE(place,date)` → 절대 시각(분 단위 epoch) 구간 배열: 해당 요일 `hours` + 전날 심야 연장(자정 넘기는 구간: close ≤ open 또는 `24:00`) + 다음날 `00:00` 시작 구간 병합; `specialHours[date]` 가 `[]`이면 휴무; `hoursValidThrough` 이후엔 특별시간 무시; 인접 구간 병합. `hours` 자체가 `undefined`면 **영업시간 검사를 하지 않음**(=영업 중으로 간주, 경고만).
- 모든 시각 연산은 장소 timezone으로 절대 시각(UTC 분)으로 변환(`pv`)해 비교. DST로 존재하지 않거나 모호한 시각은 `disambiguation:"reject"`로 에러 처리(`일광절약시간 변경으로 시각이 불명확합니다. 다른 시간을 선택하세요.`).

### 3.5 후보 슬롯 검사 `zE` (순서대로 첫 위반 메시지 반환)
1. 하루 활동 구간(`jE`: 날짜 기준 dayStart~dayEnd(다음날 연장 가능)) 밖 → `하루 활동시간보다 체류시간이 깁니다.`
2. 영업 구간(`NE`) 있고 어느 구간에도 [start,end]가 안 들어감 → `휴무 또는 영업시간·중간 휴게시간 밖입니다.`
3. 식사 보호: 장소 분류가 `food|restaurant|cafe|식사|음식|맛집|카페`(정규식 i)가 **아니고** 시작분 < 13:15 && 시작분+duration > 12:30 → `12:30–13:15 식사·휴식 시간을 확보할 수 없습니다.`
4. 같은 날·같은 장소 timezone의 기존 일정 수 ≥ `GE[pace]` → `여행 속도에 따른 하루 최대 방문 수를 넘습니다.`
5. 바로 앞 일정(시작이 더 이른 것 중 마지막): 이동시간 무한 → `이전 장소에서 경로를 확인할 수 없습니다. 경로 조회 또는 수동 이동시간이 필요합니다.`; `start < prev.end + 이동 + 10` → `이전 일정의 체류·이동·여유시간과 충돌합니다.`
6. 바로 뒤 일정: 이동시간 무한 → `다음 장소까지 경로를 확인할 수 없습니다. 경로 조회 또는 수동 이동시간이 필요합니다.`; `end + 이동 + 10 > next.start` → `다음 고정 일정까지 이동시간이 부족합니다.`
7. 그날 첫 일정이고 `origin` 있음: 이동 무한 → `출발지에서 이동시간을 입력하거나 경로를 조회해 주세요.`; `start < 활동시작 + 이동` → `출발지에서 이동할 시간이 부족합니다.`
8. 그날 마지막 일정이고 `arrival` 있음: 이동 무한 → `도착지·숙소 복귀 이동시간을 확인해 주세요.`; `end + 이동 > 활동종료` → `도착지·숙소 복귀시간을 확보할 수 없습니다.`

### 3.6 충돌 감지 `BE(trip, items=trip.items)` (일정 편집·가져오기·추천 후 표시)
항목별: ① 장소 없음 `일정에 연결된 장소가 없습니다.` ② Google 축약 장소 `{이름 (날짜 시간)}: Google 장소 최신 정보를 다시 불러온 뒤 영업시간과 경로를 재검사해 주세요.` ③ 중복 ID `…: 중복 일정 ID입니다.` ④ 기간 밖 `…: 여행기간 밖입니다.` ⑤ duration≤0 `…: 체류시간을 확인하세요.` ⑥ 하루 활동시간 밖 `…: 하루 활동시간 밖입니다.` ⑦ 영업 충돌 `…: 휴무·영업 종료·중간 휴게시간과 충돌합니다.` ⑧ DST `…: 시간대 또는 일광절약시간 때문에 시각을 확정할 수 없습니다.` (라벨 `{장소명} ({날짜} {시각})`)
쌍(시간순 인접): 이동 유한 → `end+이동+10 > 다음 start` 이면 `{A} → {B}: 체류·이동 {m}분·여유 10분이 겹칩니다.`, 이동 무한 → `{A} → {B}: 이동시간 확인 필요`
날짜별: 방문 수 > GE[pace] → `{날짜}: 하루 최대 방문 수({n}곳)를 넘습니다.`; origin 있으면 첫 일정 `{날짜}: 출발지에서 첫 장소까지 이동시간이 부족하거나 미확인입니다.`; arrival 있으면 마지막 `{날짜}: 도착지·숙소 복귀시간이 부족하거나 미확인입니다.`
결과는 문자열 Set(중복 제거). 점심 시간 규칙은 **감지(BE)에는 없고 배치(zE)에만** 있음. 충돌이 있어도 저장은 막지 않음(경고 박스에만 표시).

### 3.7 사진 ↔ 일정/방문 매칭
**파일 분석 `Fk`:** 0바이트 → `빈 파일입니다. 원본 사진을 다시 선택해 주세요.`; >20,971,520B → `사진 한 장은 20MB 이하로 선택해 주세요.`; 매직바이트로 MIME 판정(JPEG `FF D8 FF`, PNG, HEIC `ftyp(heic|heix|hevc|hevx)`, HEIF `ftyp(mif1|msf1)`), 불명 → `실제 파일 형식을 확인할 수 없습니다. JPEG 또는 PNG 원본으로 변환해 주세요.`; SHA-256; exifr(tiff,exif,gps; reviveValues:false). 표시 가능은 JPEG/PNG만(`displaySupported`). 이미 가져온 해시(전 여행) → `duplicate`(중복 제외). 파일 사이에 `setTimeout 0`로 UI 양보.
**메타데이터 해석 `Pk`:** `DateTimeOriginal`(`YYYY:MM:DD HH:mm:ss` → ISO 로컬), `OffsetTimeOriginal`(`±HH:MM`, ≤14시) 있으면 UTC 확정(`utcTime`). GPS(`latitude/longitude`) 범위 검증. 파일 수정일·현재 기기 위치는 **절대 사용 안 함**(증거 문구에 명시). confidence: `high`=UTC확정+GPS, `medium`=촬영 로컬시각만 있음(offset·GPS 중 하나라도 없음), `low`=촬영시각 없음. 증거 문장: `EXIF 정보 없음 — 날짜와 장소를 직접 지정해 주세요.` / `EXIF DateTimeOriginal 촬영 현지 시각` / `EXIF OffsetTimeOriginal로 UTC 확정` / `UTC offset 없음 — 여행지 시간대를 확인해야 합니다.` / `촬영일시 없음 — 파일 수정일은 사용하지 않습니다.` / `사진 GPS 없음 — 현재 기기 위치로 대체하지 않습니다.` / `사진 EXIF GPS 좌표` 등.
**매칭 `Lk(meta, trip, {maxDistanceMeters, maxMinutes, confirmedTimezone})`:** (기본 인자 200m/120분, 앱은 설정값 150m/90분으로 호출)
```
R = max(1,maxDist); M = max(1,maxMin)
when = resolveTime(meta, trip.timezone, confirmedTimezone ?? trip.timezone)   // 사진 시각을 여행 tz 날짜/시각으로
if when.error                → needs-review(reason)
if UTC offset 없고 confirmedTimezone 없음 → needs-review "촬영 UTC offset이 없습니다. 원본 현지 시각의 시간대를 확인해 주세요."
if GPS 없음: 날짜가 여행기간 밖 → outside-trip "여행기간 밖의 사진입니다. 다른 여행 연결 또는 제외를 선택하세요."
             그 외 → needs-review "사진 GPS가 없습니다. 일정 또는 지도에서 장소를 직접 선택하세요."
near = trip.places.filter(not google-stub && haversine(photoGPS, place) <= R)
cands = []
for place in near:   (place tz로 사진 시각 재해석; 날짜가 여행기간 밖이면 skip, anyInRange=true)
   for item of trip.items(placeId==place): if photoMin ∈ [itemStart - M, itemStart + duration + M] → cand{itemId}
   for visit of trip.visits(placeId==place): if |photoMin - visitMin| <= M → cand{visitId}
if photo has UTC: for visit without placeId but with lat/lng: if dist<=R && |photoMin - visitMin(trip tz)|<=M → cand{visitId}
cands.length>1 → needs-review "가까운 장소 또는 방문이 여러 개입니다. 연결할 항목을 선택해 주세요."
cands.length==1 → matched "촬영시각과 사진 GPS가 {R}m·{M}분 범위에서 일치합니다. 예정시간은 변경하지 않습니다."
!anyInRange && 날짜 밖 → outside-trip
near.length>1 → needs-review "사진 주변에 여러 장소가 있습니다. 위치만으로 장소를 확정하지 않습니다."
else → new-visit (placeId=near[0] 또는 없음) "확인 가능한 촬영시각과 사진 GPS가 있는 계획 밖 방문 후보입니다. 적용 전 확인해 주세요."
```
**적용:** 미리보기에서 `include = !error && !duplicate && displaySupported && status ∈ {matched,new-visit}` 이 기본 체크, 사용자는 날짜/시간/연결대상을 수정하고 행별 "확인했습니다"를 체크해야 적용 가능(수정하면 확인 해제). `target==="new"`면 새 Visit 생성(이름 = 매칭 장소명 또는 `사진으로 남긴 순간`, 메모 `사진으로 추가한 방문 기록`, source `photo`, 같은 날짜·시각·GPS면 하나의 방문 기록으로 묶음). 사진은 `zk(file, 1600, 0.86)` = EXIF 방향 보정 후 긴 변 1600px로 축소, 흰 배경 JPEG로 재인코딩해 IDB에 저장(원본 EXIF는 사본에 남지 않음). `evidence`에 `미리보기에서 사용자 확인`(또는 자동정리면 `사용자가 켠 높은 신뢰도 자동 정리`) 추가. **예정 일정의 시간은 절대 바꾸지 않음.** 자동 정리(`autoOrganize`): 분석 직후 `status=="matched" && confidence=="high"` 인 것만 확인 없이 적용(이후 `가져오기 실행 취소` 가능). 같은 hash가 상태에 이미 있으면 적용 단계에서도 skip. 클라우드 동기화가 켜져 있으면(서버 모드만) 업로드 후 로컬 저장; 중도 실패 시 롤백(IDB·서버 삭제).

### 3.8 공유 복사 / 공유 payload
**공유 가능 본문 `$k(trip, {dates, placeIds, includeNotes, author}, today)`:** 장소에서 `sensitive` 및 분류가 `/숙소|호텔|집|lodging|hotel|home/i` 인 것 제외, 선택된 placeIds만; 일정은 **오늘 이전(`date < today`) 날짜**이면서 선택된 날짜·장소만; 메모는 `includeNotes`일 때만(≤2000자); 방문 기록·사진 GPS·dayNotes·숙소·origin/arrival 모두 제외; Google 장소는 좌표 0; 문자열 길이 잘라내기(이름200, 도시100…). 결과 trip: status "completed", dayStart/End 09:00/18:00, pace balanced, `sourceAuthor`. → 이 미리보기와 실제 서버 payload의 일치 여부는 **미확인**(서버 함수 소스 없음).
**공유 일정을 내 여행으로 복사 `iA(shared, startDate)`:** 시작일 검증(`올바른 여행 시작일을 선택해 주세요.`), 날짜 오프셋 = 새 시작일 − 원본 시작일(일 단위), 새 trip id, 이름 `{제목} · 나의 여행`, status upcoming, 장소 id 재발급(Google은 유지), 일정 id 재발급·날짜 이동·`locked:false`·travel 0/none·reason `공유 일정에서 복사한 초안이에요. 새 날짜의 영업시간·휴무·교통 재확인이 필요해요.`·warnings `공유 일정 복사: 날짜별 운영시간·이동시간을 재조회한 뒤 추천을 다시 실행해 주세요.`, 방문/이동구간/dayNotes/숙소/출발·도착 비움, `BE`로 충돌 계산해 각 일정 warnings에 덧붙임.

### 3.9 저장 · 탭 간 변경 처리 · 복구
- **쓰기:** `update(fn)` → 상태 계산 → `revision++` → `localStorage.setItem(key, JSON.stringify({state: Ev(state), pending, revision, writerId, changeId}))` 즉시(동기). 성공하면 `lastRaw` 갱신. 실패(쿼터 등)면 `storageIssue{kind:"write-failed"}` 배너 + 상태줄 `기기 저장 실패 · 기록 백업 필요`. 준비 전(`ready=false`)에는 업데이트 무시(false 반환).
- **쓰기 전 검증:** 쓰기 직전에 현재 localStorage 값과 마지막으로 읽은/쓴 값을 비교(`Sb`: 두 봉투의 `state`를 JSON 문자열로 비교). 다르면(=다른 탭이 썼음) **쓰기를 멈추고 conflict 모드**.
- **storage 이벤트:** 같은 키가 바뀌면 같은 비교; 다르면 conflict. (BroadcastChannel 미사용.)
- **conflict 배너** `다른 탭에서 기록이 바뀌었어요` / `다른 탭에서 여행 기록이 바뀌었어요. 현재 화면의 기록은 그대로 유지하며 저장을 멈췄습니다. 필요한 기록을 파일로 보관한 뒤 다른 탭의 기록을 불러와 주세요. 자동으로 합치거나 덮어쓰지 않습니다.` 버튼 `현재 기록 파일로 보관`(→설정 보안 탭), `다른 탭 기록 불러오기` → 확인 모달 `다른 탭의 저장 기록을 불러올까요?` / `현재 화면에서 아직 저장하지 못한 변경은 다른 탭의 저장 기록으로 바뀝니다. 현재 변경도 필요하면 취소한 뒤 먼저 파일로 보관해 주세요. 두 기록을 자동으로 합치지는 않습니다.` (`취소` / `다른 탭 기록으로 전환`). 상태줄 `다른 탭 변경 감지 · 저장 중지`, 불러오기 후 `다른 탭의 저장 기록을 불러왔어요`.
- **읽을 수 없음(unreadable):** 시작 시 JSON/검증 실패 → 원본 raw를 보존(덮어쓰지 않음), 화면은 빈 상태(`cr()`)로 시작, 배너 `기존 저장 기록을 확인해 주세요` / `기존 저장 기록을 읽지 못했어요. 원본은 덮어쓰지 않고 보관합니다. 원본을 내려받은 뒤 현재 화면의 기록으로 저장을 다시 시작할 수 있어요.` 버튼 `기존 파일 보관`(→`ttotteona-unreadable-original-YYYY-MM-DD.json`), `현재 기록으로 저장 재개` → 모달 `기기 저장을 다시 시작할까요?` / `읽을 수 없었던 기존 저장 파일을 현재 화면의 기록으로 바꿉니다. 현재 기록이 비어 있으면 빈 여행장이 저장됩니다. 기존 파일이 필요하면 먼저 ‘기존 파일 보관’으로 내려받아 주세요.` (`현재 기록으로 저장`). 이 상태에서 편집은 `원본 보존 중 · 변경 내용 저장 대기`.
- **write-failed 배너** `아직 이 기기에 저장되지 않았어요` + 본문 + `저장 다시 시도`, `기록 파일로 보관`. `beforeunload` 경고는 (미저장 변경 && 저장 실패) 일 때만.
- **상태줄(syncStatus) 문구 모음:** `불러오는 중`, `이 기기에 저장`, `이 기기에 저장됨`, `로그인 후 저장`, `저장 중`, `클라우드 저장됨`, `클라우드 연결됨`, `기기에 저장됨`, `기기에 저장 · 동기화 대기/중/재시도 필요`, `오프라인 · 기기 저장 데이터`, `기기 저장 실패 · 기록 백업 필요`, `기기 저장 확인 실패 · 동기화 보류`, `원본 보존 중 · 저장 재개 필요`, `다른 탭 변경 감지 · 저장 중지` 등. (푸터에 표시)
- **새 버전 안내**(서비스워커 업데이트 훅 `pw`): 배너 `새 버전이 준비됐어요` — 상황별 문구, 버튼 `저장 확인 후 업데이트`(`저장 확인 중…`). 이 빌드에서 SW 등록 코드는 보이지 않음(미확인).
- **초기 상태:** 저장값 없음 → 데모면 `lr()` 샘플 상태(§5), 저장값 읽기 실패면 `cr()`. 서버 모드 병합: 로컬에 `pending` 변경이 있으면 **로컬 상태 우선**(클라우드 무시), 없으면 클라우드 payload 우선; 필드 단위 병합 없음(전체 교체, last-write-wins) ★.

### 3.10 알림 스케줄링 `cb(trip, prefs, now)`
```
if !prefs.notifications || trip.status in (archived, completed): none          // 저장된 status 기준(파생 아님)
lead = clamp(round(prefs.reminderLeadMinutes ?? 15), 0, 1440); perDay = clamp(round(prefs.maxNotificationsPerDay ?? 8), 1, 48)
for item of trip.items:
   place = ...; if !place → skip; key = `${trip.id}:${item.id}` (중복 skip)
   fire = zoned(item.date item.time in (place.timezone||trip.timezone), disambiguation reject) − lead분
   if fire <= now || inQuietHours(HH:mm(fire in that tz), quietStart, quietEnd) → skip     // 방해금지: 같은 시각이면 비활성; 22:00→08:00 같이 자정 넘김 지원
   id = FNV-1a(key) % 2147483646 + 1  (충돌 시 +1)
   {id, key, title:"또떠나 · 다음 일정", body:`${place.name} · ${item.time} (${tz})`, at, localDate}
sort by at; 하루(localDate)당 perDay개까지; 전체 최대 48개
```
- 전체 여행 합산에도 같은 하루 상한과 48개 상한을 다시 적용. 예약 직전 해당 여행의 기존 예약 취소(`lb`), 안드로이드 채널 `trip-reminders`(`여행 일정 안내`, importance 3, `사용자가 허용한 여행 일정 알림`), `allowWhileIdle:false`, 비정확 알람. 예약 ID는 `ttotteona:notification-ids:{tripId}`에 기록. 2회 재시도 후 실패 `기기 알림 예약에 실패했습니다. 앱 알림함은 계속 사용할 수 있습니다.`; 갱신 실패 토스트 `기기 알림을 갱신하지 못했어요. 앱 알림함은 계속 사용할 수 있습니다. 앱을 다시 열면 재시도합니다.`
- 재예약 트리거: 일정/장소/상태/시간대/알림 설정 변경 시 650ms 디바운스(`m` 서명 = 여행별 id·status·tz·items[id,placeId,date,time]·places[id,name,tz]).
- **웹에서는 예약이 없음(확인):** `fb=false`면 `db`가 즉시 `웹 푸시는 미설정입니다. 앱 알림함을 이용하세요. 앱 종료 후 브라우저 알림은 예약하지 않습니다.` 반환. 웹에서 알림함에 쌓이는 것은 위 3종 수동 알림뿐.
- 권한 요청 순서: 스위치 ON → `ib()` 권한 요청(웹은 항상 `"unsupported"` 반환) → 상태 갱신 → `preferences.notifications=true`. OFF → 모든 예약·전달된 알림 삭제.

### 3.11 지도 (Leaflet)
OSM 타일 `https://tile.openstreetmap.org/{z}/{x}/{y}.png`(`referrerPolicy strict-origin-when-cross-origin`); 타일 오류 또는 `file:` 프로토콜이면 배경 없이 핀만(`배경 지도를 불러오지 못했어요. 연결 또는 지도 제공자의 접근 제한을 확인해 주세요.` + `저장된 핀과 일정은 유지됩니다.` + `지도 다시 시도`; file: 은 `로컬 HTML에서는 배경 지도를 제공하지 않습니다. 웹 버전에서 확인해 주세요.`; mini는 `배경 지도 없음`). 캡션 `온라인 지도`|`배경 지도 없이 위치 표시` + `· 점선은 개략 연결선`. 번호 마커(색 4종 `#df78a3 #5d9d97 #759acf #d9a253`을 날짜 순번 %4), 날짜별 점선 폴리라인(`6 9`, weight 3), 팝업 `{이름}` + `{날짜} · {시각}`|`가고 싶은 곳`. 장소 있으면 `fitBounds(padding 45, maxZoom 13)`, 없으면 `setView([25,20],2)`. 경도는 날짜변경선 보정(`NT`). 지도 클릭 → `onPin`으로 좌표(경도 정규화) 전달해 "나만의 장소 추가" 모달.

---

## 4. Supabase 사용 명세 (이 빌드에서는 비활성, 연결 시 동작)

| 항목 | 값 |
|---|---|
| 환경값 | URL/anon key 자리가 빌드 시 비어 있음(`void 0`). 있으면 `createClient(url,key,{auth:{storageKey:"sb-<ref>-auth-token",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})` |
| 테이블 | `app_states` — 컬럼 `owner_id`(uuid, =auth user id), `payload`(jsonb, AppState). 조회: `.from("app_states").select("payload").eq("owner_id",uid).maybeSingle()` |
| RPC | `save_app_state(state: AppState)` (저장 전 `Ev()`로 Google 상세 제거). 호출은 사용자 JWT로 만든 비영속 클라이언트 |
| Edge Functions (`functions.invoke`) | `maps` {action:"details", placeId, includePhoto, includeReviews?} / {action:"photo", name:"places/<id>/photos/<id>"} → `{photoUri}`; `photos` (multipart FormData: `file`, `metadata`=JSON(PhotoRecord)) → `{path}` 또는 `{duplicate:true,id}` 또는 `{error}`; `photos` {action:"delete",id}, {action:"delete-trip",tripId}; `share` {action:"publish",tripId,visibility:"link"|"public",options:{dates,placeIds,includeNotes,photoIds,author}} / "list"→`{trips}` / "mine"→`{trips}` / "get",token / "revoke",id / "rotate",id→`{token}` / "report",id,reason / "block"|"unblock",authorId; `account-delete` {confirmation:"DELETE_MY_ACCOUNT"} |
| Storage | 버킷 `private-photos`, 경로 `<userId>/…`, 읽기는 `createSignedUrl(path,120)` |
| Realtime | **사용 안 함**(앱 코드에 `.channel()` 호출 없음; 라이브러리만 번들) |
| Auth 흐름 | `signUp({email,password,options:{emailRedirectTo}})`, `resetPasswordForEmail(email,{redirectTo: …?mode=update})`, `signInWithPassword`, `updateUser({password})`, `signOut({scope:"local"})`; `PASSWORD_RECOVERY` 이벤트 → 비밀번호 변경 모드. 웹 redirect = `${location.origin}/auth` (+`?mode=update`) — **해시 라우터와 불일치 가능(B1)**. 네이티브 redirect = `app.ttotteona.travel://auth?ttn_state=<nonce>[&mode=update]`; 수신(appUrlOpen/launchUrl) 시 길이 ≤24000, 호스트/경로/포트/계정정보 검증, 쿼리·해시 파라미터 중복 거부, nonce 일치·1시간 유효·`error` 파라미터 없음, `code`(PKCE, ≤4096, 문자집합 제한) 또는 `access_token+refresh_token`(≤16000/4096) 중 정확히 하나 → 세션 교환 → 사용자 재확인 → 성공 토스트 `이메일 인증을 완료했어요. 여행을 이어가 보세요.` / 복구 `본인 확인을 마쳤어요. 새 비밀번호를 설정해 주세요.`, 실패 `인증 링크를 처리하지 못했어요. 같은 기기의 로그인 화면에서 인증 메일을 다시 요청해 주세요.` (중복 처리는 SHA-256 해시로 방지) |
| 세션 보조 | `Nu()`: 오프라인이면 캐시된 사용자(localStorage의 `sb-…-auth-token`에서 uuid 검증) 유지, 무효 세션 코드(`bad_jwt,invalid_jwt,session_not_found,refresh_token_not_found,refresh_token_already_used,user_not_found,user_banned`)면 로컬 로그아웃. `online` 이벤트에서 재확인 |
| 동기화 병합 | §3.9: 디바운스 500ms → `save_app_state`; 실패 시 `pending` 유지·재시도(`online` 이벤트); 계정 전환 시 이전 계정의 IDB 사진 캐시·알림 정리; 로그아웃 시 `saveNow` → 알림 취소 → signOut → 로컬 사진 캐시 삭제 |
| 공유 토큰 생성 | **서버(`share` 함수)가 발급**. 클라이언트는 `publish`로 선택 옵션만 전달, 응답의 `token`으로 `/shared/{token}` 링크 구성; `rotate`로 재발급(기존 취소), `revoke`로 중지. 토큰 포맷·만료는 **미확인** |
| Google 장소 | `maps` 함수 응답을 `xv()`로 변환(영업시간 periods → 요일별 구간, currentOpeningHours → 7일 `specialHours`, `hoursValidThrough`=오늘+6일, 평점·리뷰 5개 등). 이 빌드의 UI는 Google 장소 **검색** 호출이 없음(샘플 필터만) — 상세 조회(`Sv`)와 사진 URL 검증(`googleusercontent.com`)만 남아 있음 |

---

## 5. 마이크로카피 (화면별 핵심 문구는 §2에 verbatim 수록). 추가 원문

도움말 탭 원문(그대로):
- 샘플과 실제 연결은 어떻게 다른가요? → `샘플 여행과 운영시간은 사용 방법을 보여주기 위한 예시이며 실제 정보가 아닙니다. 지금 입력한 여행과 메모는 이 브라우저에 저장됩니다. 다른 기기로 옮기려면 계정·보안에서 여행 기록 파일을 내려받아 가져오세요. 사진 파일은 별도로 보관해야 합니다. 지도와 장소 정보는 인터넷 연결과 제공 서비스에 따라 사용할 수 있어요.`
- 개인정보 안내 → `선택한 사진의 촬영시각·위치, 입력한 일정과 메모를 여행 정리에 사용합니다. 원본 분석은 기기에서 수행하고, 사용자가 동기화를 켜야 사진 사본을 비공개 서버에 전송합니다. 공유할 때는 별도 허용한 날짜·장소·메모만 공개합니다. 원본 사진이나 실시간 위치는 자동 공개하지 않습니다.` / `사진 접근 철회, 동기화 해제, 저장 데이터 삭제는 서로 다른 기능입니다. 계정 내보내기와 회원탈퇴는 계정·보안에서 할 수 있습니다.`
- 이용 안내·출처 → `본 앱은 개발용 구현입니다. 운영자 연락처와 정식 약관·개인정보 처리방침은 서비스 출시 시 운영자가 확정해야 합니다. 운영시간과 교통 사정은 변할 수 있으므로 방문 전 확인해 주세요.` / `지도: OpenStreetMap 기여자 / 설정 시 Google Maps. 사진: Unsplash의 여행 분위기 참고 이미지. 계절 자료: 일본정부관광국 JNTO(2026-11-12 확인).`
- 앱 설치와 오프라인 → `HTTPS 환경에서 브라우저의 ‘앱 설치’ 또는 iOS Safari의 ‘홈 화면에 추가’를 사용할 수 있어요. 처음 불러온 뒤 저장된 일정·메모와 앱 화면을 오프라인에서 열람할 수 있습니다. 지도 타일과 Google 응답은 미리 내려받지 않습니다.`

권한 안내 상수 `_b`:
- photos: `선택한 사진만 로컬로 분석합니다. iOS 설정 → 또떠나 → 사진, Android 설정 → 앱 → 또떠나 → 권한에서 변경하세요. 권한 철회는 가져온 사본을 삭제하지 않습니다.`
- location: `현재 위치는 길찾기 출발지에만 사용합니다. 거절하면 지정한 출발지·직전 장소를 사용합니다. 브라우저 주소창 사이트 설정 또는 기기 앱 권한에서 변경하세요.`
- notifications: `알림함은 권한 없이 사용할 수 있습니다. 네이티브 일정 알림은 기기 권한이 필요합니다. 웹 푸시 서버는 별도 설정해야 합니다.`
- cloud: `클라우드 동기화는 로그인 후 별도로 선택합니다. 동기화 해제는 이미 업로드한 사본을 지우지 않습니다. 사진 삭제나 회원탈퇴로 저장된 사본을 삭제하세요.`
- 권한 변경 안내 `Android: 설정 → 앱 → 또떠나 → 권한. iOS: 설정 → 앱 → 또떠나. 웹: 주소창의 사이트 설정에서 변경하세요. 앨범 전체 지속 검색과 앱 종료 후 웹 알림은 지원하지 않습니다.`

위치 오류: `이 브라우저에서는 현재 위치를 사용할 수 없습니다.` / `위치 권한을 거절했습니다. 출발지나 직전 장소를 사용할 수 있습니다.` / `현재 위치를 확인하지 못했습니다. 잠시 후 다시 시도하세요.` / `위치 권한이 없습니다. 출발지 또는 직전 장소를 사용하세요.` 사진 선택기(네이티브): `웹에서는 사진 파일 선택 또는 드래그 앤 드롭을 사용하세요.`, `사진 선택을 취소했습니다.`, `선택한 사진만 가져옵니다. 시스템 선택기가 변환한 파일은 원본 촬영정보가 없을 수 있어 날짜·위치를 확인해야 합니다. 원본 메타데이터가 필요하면 원본 파일을 직접 선택하세요.`

톤: 해요체, 안심시키는 설명("기존 여행은 덮어쓰지 않아요", "예정시간은 변경하지 않았습니다"), 불확실한 정보는 "확인 필요"로 정직하게 표기, 영문 eyebrow(대문자 소형) + 필기체 영문 장식(`Dear, my journey`, `Collect moments, not things.`, `THE JOURNEY IS YOURS`).

---

## 6. 샘플 모드 (교토)

- **생성:** 앱 시작 시 `ttotteona:v1:demo`가 **없으면**(그리고 읽기 오류도 아니면) `lr()` 결과로 시작. 키를 즉시 쓰지는 않음(첫 변경 시 저장). 내용(날짜는 모두 `오늘(KST)` 기준 상대): ① `demo-kyoto` "가을빛을 따라, 교토" 오늘+8 ~ +11, 일정 4개 ② `demo-kyoto-memory` "골목마다 남겨둔 교토" completed, 오늘−45 ~ +3, 일정 4 + 방문 2 + 하루메모 1 ③ `demo-spring-memory` "봄날의 작은 산책" completed, 오늘−180 ~ +2, 일정·방문·메모 없음, 커버 img06. `selectedTripId="demo-kyoto"`, 알림 `welcome` 1건. 추가로 장소 카탈로그 6곳(검색용, 상태 밖 상수), 공유 샘플 1건(`sample-public-trip`, 2025-11-15~18, 상수), 여행지 2곳(상수). 전부 `sample-data.json`/`explore-data.json`.
- **플래그:** trip에 isSample 필드 없음. 판정 = `demo && id.startsWith("demo-")`. 장소는 `provider:"sample"`(영업시간 경고 `샘플 운영시간입니다…`), 공유 샘플은 `sample:true`. 홈 통계·"이어 쓸 여행"에서 제외되고 카드에 `샘플 여행` pill. 배너 `…· 샘플 여행 포함`. 샘플 여행도 일반 여행처럼 편집·삭제(보관 후)·사진 추가 가능(특별 보호 없음).
- **종료:** 설정 > 프로필 > `빈 여행장으로 시작`(확인 모달) → IDB의 `photo:demo:*` 삭제 + 임시저장(sessionStorage 폼 드래프트) 삭제 + 상태를 `cr()`(빈 상태)로 교체·저장. 이후 샘플은 복원 불가(브라우저 저장소를 지우기 전까지). 개별로 샘플 여행을 보관→삭제해도 됨. 데모에서 `로그인`은 항상 불가, 공유는 미리보기만, 클라우드 동기화 스위치는 disabled.
- 샘플 일정의 알고리즘 상수: 일정 i = 장소 i(기요미즈데라, 산넨자카, 기온 거리, 니시키 시장), 날짜 = 시작일 + floor(i/2), 시각 홀수 i `13:30` (이동 20분 `estimate`), 짝수 i `09:30`, reason `샘플 일정 · 실제 운영시간과 경로 재확인 필요`.

---

## 7. 버그 · 데이터 손실 위험 · 불일치 (코드 근거)

| # | 내용 | 근거 |
|---|---|---|
| B1 | 웹 인증 복귀 주소가 해시 라우터와 맞지 않음 ★: `emailRedirectTo`/`redirectTo`가 `${origin}/auth`(+`?mode=update`)인데 라우터는 `/#/auth`. 서버 rewrite가 없으면 404, 있어도 Supabase 해시 토큰(`detectSessionInUrl`)과 해시 라우팅이 충돌 | `new URL(fb?hb:`${window.location.origin}/auth`)`, `createHashHistory` 기반 `Lt` |
| B2 | 로그인 UI가 영구 비활성인데 안내 문구가 두 곳에 흩어져 있음(`Ou=false` → 버튼 `disabled:d||!Ou`). 재작성 시 인증을 붙이면 `/trips/new`의 `else if(!a&&!o)c("/auth")` 분기와 일관성 필요 | `Eu=void 0` |
| B3 | 백업 내보내기가 자기 검증기를 통과해야 해서, 검증에 걸리는 상태가 하나라도 있으면 **백업 자체가 실패**(예: 일정 `warnings` 항목 100개 초과 시 `영업시간`/일정 안내 형식 오류, 장소 수 500 초과, 일정 2000 초과, 8MB 초과). 사용자는 원인 항목을 알 수 없음(`여행 기록 파일의 {항목} 형식을 확인해 주세요.`) | `MA` → `jA(JSON.stringify(…))` |
| B4 | 백업/가져오기에서 **커버 이미지·장소 이미지가 사라짐**: `cover`·`place.image`는 `^/images/(coast\|italy\|japan\|kyoto).jpg$` 패턴만 통과, 그 외(현재 샘플의 data URL 등)는 `undefined`. `sourceShareId`, 장소의 평점/리뷰, 사진 PhotoRecord, bookmarks, preferences, selectedTripId도 백업에 없음 → 백업은 **전체 복원이 아님** | `JA=e=>…/^\/images\/(coast\|italy\|japan\|kyoto)\.jpg$/` |
| B5 | 사진은 **IndexedDB에만** 있고 백업에 없음 → 브라우저 저장소 정리/기기 변경 시 영구 손실. `navigator.storage.persist()` 요청 없음(AUDIT P8). 사진 메모도 백업 제외 | `photosIncluded:!1` |
| B6 | 상태 전체를 한 JSON으로 매 변경마다 동기 저장(감상 textarea는 **키 입력마다**). 아바타 data URL까지 포함 → localStorage ~5MB 쿼터에 취약, 입력 지연 가능 ★ | `onChange:e=>a({...t,dayNotes:{…}})` → `ie()` |
| B7 | "오늘" 기준 불일치: 홈 타임라인·캘린더·새 여행 기본 날짜·선택 여행 결정은 **KST 고정(`pr()`)**, 여행 상태·D-day는 **여행 timezone(`HT`)**. 해외 여행 중 자정 근처에 "여행 중/지난 여행" 분류와 캘린더 표시가 어긋날 수 있음 | `dr()` vs `dv(now,trip.timezone)` |
| B8 | 저장된 `status`와 표시 상태가 이중 관리. 폼의 `여행 상태`에서 `완료`를 고르면 미래 여행도 영구히 "지난 여행"이 되고 알림이 꺼짐(`cb`는 저장 status만 봄). `active`/`upcoming` 선택은 사실상 무효 | `HT`, `cb`의 `e.status===\`completed\`` |
| B9 | 장소 제거에 확인·실행취소 없음 + 연결된 일정·이동구간 동시 삭제 + 직전 "변경 취소" 스냅샷 초기화(`A(void 0)`). 사진 삭제(`앱 저장 사진 삭제`)·일정 삭제·보관도 확인 없음(일정 삭제는 `변경 취소`로 1단계 복구 가능) | planner `제거` onClick |
| B10 | "고정하지 않은 일정 다시 추천" 적용 시 **직접 추가한 비고정 일정도 전부 사라짐**(초안 적용 = `items: f.items`). 초안 상태에서 취소 가능하나 적용 후엔 `변경 취소` 1회만 | `VE` 시작부 `items: e.items.filter(e=>e.locked)` |
| B11 | 추천 알고리즘은 지리적 군집/동선 최적화가 없음(우선순위·id순으로 첫날 가능한 첫 슬롯에 채움) ★ → 같은 날 멀리 떨어진 장소를 묶어도 이동 추정(최대 도보 15km, 차 100km)만 통과하면 허용. 대중교통 모드는 이동이 `∞`이라 사실상 직접 입력 없이는 둘 이상 배치 불가 | `kE`: `e.mode==="TRANSIT"` → `minutes:1/0` |
| B12 | 점심 보호(12:30–13:15)가 배치(`zE`)에만 있고 수동 편집·충돌 감지(`BE`)에는 없음 | `BE` 본문에 `UE/WE` 미사용 |
| B13 | `이동시간 직접 입력`은 **장소 담은 순서의 인접쌍**(`places.slice(1)`)만 노출 → 일정 순서와 무관. 충돌 계산엔 `fromId→toId` 일치하는 경로만 사용 | `e.places.slice(1).map((t,r)=>…places[r])` |
| B14 | 사진 정리: 파일 수정일을 쓰지 않는 정책은 좋으나, 시간대 없는 EXIF는 "여행 tz 현지시각" 체크 전엔 항상 직접 확인 필요 → 대량 가져오기 UX 부담. HEIC/HEIF는 받아 놓고 실패 처리(변환 없음) | `Ik`, `displaySupported` |
| B15 | 설정 입력 상한 불일치: `matchDistance` 입력 min10/max2000이지만 핸들러는 `Math.max(10,…)`만 적용(상한·NaN 방어 없음), `matchMinutes`도 동일. 값이 비면 `NaN`→JSON `null`→**다음 로드에서 상태 검증 실패(`Eb` finite 숫자 필수)로 전체 상태가 "읽을 수 없음"** 처리될 위험 ★ | `C({matchDistance:Math.max(10,+e.target.value)})`, `yb`의 `Eb(t,["matchDistance","matchMinutes"])` |
| B16 | 일정 편집 모달의 체류시간/이동시간 입력도 `+e.target.value`(상한 없음, 비면 0). 0 체류시간은 `체류시간을 확인하세요.` 충돌로만 표시됨. 장소 `duration`은 clamp되지만 일정 `duration`은 clamp 안 됨 | modal `onChange:e=>re({...D,duration:+e.target.value})` |
| B17 | 탭 충돌 시 **자동 병합 없음**, 저장 중지(의도된 설계). 두 탭을 동시에 쓰는 사용자는 한쪽 변경을 수동으로 포기하거나 파일로 보관해야 함. 비교는 `state` JSON 문자열 동일성만 보므로 `revision/writerId`만 다른 쓰기는 충돌로 보지 않음 | `Sb` |
| B18 | (서버 모드) 여행 삭제는 `Nv`(클라우드 사진·공유 삭제)가 실패하면 로컬 삭제까지 중단 → 오프라인에서 삭제 불가. 데모 모드는 `Nv`를 건너뜀 | `S()` 의 `o\|\|await Nv(…)` |
| B19 | 새 여행을 과거 날짜로 `intent` 없이 만들면 저장 status는 `upcoming`인데 표시는 파생으로 "지난 여행". 폼의 `여행 상태` select는 계속 `예정`으로 보여 불일치 | `TE` 초기값 vs `C()` |
| B20 | 검색 대소문자 처리 일관성 없음: 내 여행 검색은 NFKC+소문자, 공유 일정 검색은 **대소문자 구분** `includes`, 장소 샘플 검색도 구분 | `.normalize("NFKC").toLocaleLowerCase("ko-KR")` vs `` `${title}${city}${country}`.includes(m) `` |
| B21 | 접근성/품질: 월 필터가 여행지 목록을 걸러내지 않음(11월 외엔 "정보 준비 중"만 표시). 프로필 사진 파일 입력은 브라우저 기본 UI | `u=vr.filter(city,saved)` (월 미사용) |
| B22 | 클라이언트 신뢰 가능한 서버 계약 미확인: 공유 payload 필터링이 서버에서도 동일하게 적용되는지는 소스 부재로 **미확인** | `share` 함수 호출만 존재 |
| B23 | 서비스워커/오프라인: 도움말은 "오프라인 열람 가능"이라고 하지만 번들에서 SW 등록 코드는 `window.location.protocol!==\`file:\`&&\`serviceWorker\`in navigator` 평가식뿐(등록 호출 없음) → 실제 오프라인 캐시는 **미확인** | 마지막 줄 |

---

## 8. 재작성 시 체크리스트 요약
1. 저장 모델: 상태 봉투 `{state,pending,revision,writerId,changeId}` + 검증 + 불러오기 실패 시 원본 보존/다운로드 + 쓰기 전 일치 확인(다른 탭 충돌 시 저장 중단). 사진은 IndexedDB Blob, 키 `photo:{scope}:{id}`.
2. 상태(예정/여행 중/지난/보관)는 **파생**: 보관 > (저장 completed 또는 종료일 < 여행 tz 오늘) > 시작일 > 0 → D − n > 그 외 `오늘 출발`/`여행 n일 차`.
3. 추천 일정: §3.4~3.6의 상수(15분 격자, 10분 여유, 12:30–13:15 점심 보호, 속도별 4/6/8곳, 거리 1.3배·70m/분·450m/분·5분 올림, 도보 15km/차 100km 한계, TRANSIT 불가)를 그대로 유지하거나 의도적으로 바꿀 것.
4. 사진 매칭: EXIF DateTimeOriginal+OffsetTimeOriginal+GPS, 기본 150m/90분, 모호하면 반드시 사용자 확인, 파일 수정일/현재 위치 금지, SHA-256 중복 제거, 긴 변 1600px JPEG(q0.86) 저장.
5. 백업: `{format:"ttotteona.travel-records",version:1,createdAt,photosIncluded:false,trips}` + 8MiB·1000여행 한도 + 화이트리스트 검증 + 새 사본(새 UUID, ` (가져옴)`)으로만 추가. (B4 같은 손실은 재작성에서 개선 대상.)
6. 문구 톤과 모든 토스트/모달 카피는 §2·§5 그대로 사용.
